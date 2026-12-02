# frozen_string_literal: true

require 'securerandom'
require 'time'

module IskOrg
  module Docs
    def self.ensure_collections(db)
      IskOrg::Drive.ensure_collections(db)
      db['docContents'] ||= {}
    end

    def self.default_delta(title)
      {
        'ops' => [
          { 'insert' => title.to_s },
          { 'insert' => "\n", 'attributes' => { 'header' => 1 } },
          { 'insert' => "Start collaborating with your UP Diliman team...\n" }
        ]
      }
    end

    def self.mount(server, ws_hub:)
      server.mount_proc '/api/docs' do |req, res|
        path = req.path.sub(%r{\A/api/docs}, '')
        method = req.request_method

        DB_MUTEX.synchronize do
          db = load_db
          ensure_collections(db)
          actor = find_actor(db, req)

          if actor.nil? || actor['isOffboarded']
            json_response(res, 403, { error: 'Access Revoked: Valid active account required for IskOrg Docs.' })
            next
          end

          if method == 'GET' && (path.empty? || path == '/')
            docs = db['driveFiles']
                   .select { |f| !f['trashed'] && f['kind'] == 'doc' && IskOrg::Drive.can_view?(db, actor, f) }
                   .map do |f|
                     content = db['docContents'][f['id']] || {}
                     IskOrg::Drive.serialize_item(db, actor, f, 'file').merge(
                       'snippet' => content['plainText'].to_s[0, 140],
                       'updatedByName' => content['updatedByName']
                     )
                   end
            json_response(res, 200, { ok: true, docs: docs })
          elsif method == 'POST' && (path.empty? || path == '/')
            handle_create(db, actor, req, res)
          elsif path =~ %r{\A/([^/]+)\z}
            file_id = Regexp.last_match(1)
            if method == 'GET'
              handle_get(db, actor, file_id, res)
            elsif method == 'PUT'
              handle_save(db, actor, file_id, req, res, ws_hub)
            else
              json_response(res, 405, { error: 'Method not allowed' })
            end
          else
            json_response(res, 404, { error: 'Docs endpoint not found.' })
          end
        end
      end
    end

    def self.handle_create(db, actor, req, res)
      body = parse_body(req)
      raw_title = body['title'].to_s.strip
      title = raw_title.empty? ? 'Untitled Document' : raw_title
      file_name = title.end_with?('.doc') ? title : "#{title}.doc"
      folder_id = body['folderId'].to_s
      folder_id = nil if folder_id.empty? || folder_id == 'root'

      dept_id = actor['departmentId']
      if folder_id
        parent = db['driveFolders'].find { |f| f['id'] == folder_id }
        unless parent && IskOrg::Drive.can_edit?(db, actor, parent)
          json_response(res, 403, { error: 'Access Restricted: Edit permission required on destination folder.' })
          return
        end
        dept_id = parent['departmentId'] || dept_id
      end

      now = Time.now.utc.iso8601
      file_id = "dfile-doc-#{SecureRandom.hex(4)}"
      delta = body['delta'].is_a?(Hash) ? body['delta'] : default_delta(title)
      plain = body['plainText'].to_s.strip
      plain = title if plain.empty?

      file_rec = {
        'id' => file_id,
        'name' => IskOrg::Drive.safe_filename(file_name),
        'kind' => 'doc',
        'mimeType' => 'application/vnd.iskorg.doc',
        'sizeBytes' => plain.bytesize + 512,
        'storageKey' => nil,
        'folderId' => folder_id,
        'departmentId' => dept_id,
        'ownerId' => actor['id'],
        'permissions' => body['permissions'].is_a?(Array) ? body['permissions'] : [],
        'starredBy' => [],
        'trashed' => false,
        'createdAt' => now,
        'updatedAt' => now
      }

      db['driveFiles'].unshift(file_rec)
      db['docContents'][file_id] = {
        'fileId' => file_id,
        'delta' => delta,
        'plainText' => plain,
        'updatedById' => actor['id'],
        'updatedByName' => actor['name'],
        'updatedAt' => now,
        'revisions' => [
          { 'id' => "rev-#{SecureRandom.hex(3)}", 'author' => actor['name'], 'at' => now, 'note' => 'Created document' }
        ]
      }

      add_audit(db, actor['name'], 'Created IskOrg Doc', file_rec['name'], 'Docs')
      save_db(db)

      json_response(res, 201, {
        ok: true,
        file: IskOrg::Drive.serialize_item(db, actor, file_rec, 'file'),
        doc: db['docContents'][file_id]
      })
    end

    def self.handle_get(db, actor, file_id, res)
      file_rec = db['driveFiles'].find { |f| f['id'] == file_id && f['kind'] == 'doc' && !f['trashed'] }
      if file_rec.nil?
        json_response(res, 404, { error: 'Document not found.' })
        return
      end

      unless IskOrg::Drive.can_view?(db, actor, file_rec)
        json_response(res, 403, { error: 'Access Restricted: You do not have permission to view this document.' })
        return
      end

      doc = db['docContents'][file_id] ||= {
        'fileId' => file_id,
        'delta' => default_delta(file_rec['name'].sub(/\.doc\z/i, '')),
        'plainText' => file_rec['name'],
        'updatedById' => file_rec['ownerId'],
        'updatedByName' => 'Author',
        'updatedAt' => file_rec['updatedAt'],
        'revisions' => []
      }

      json_response(res, 200, {
        ok: true,
        file: IskOrg::Drive.serialize_item(db, actor, file_rec, 'file'),
        doc: doc
      })
    end

    def self.handle_save(db, actor, file_id, req, res, ws_hub)
      file_rec = db['driveFiles'].find { |f| f['id'] == file_id && f['kind'] == 'doc' && !f['trashed'] }
      if file_rec.nil?
        json_response(res, 404, { error: 'Document not found.' })
        return
      end

      unless IskOrg::Drive.can_edit?(db, actor, file_rec)
        json_response(res, 403, { error: 'Access Restricted: You only have view/comment clearance on this document.' })
        return
      end

      body = parse_body(req)
      now = Time.now.utc.iso8601
      doc = db['docContents'][file_id] ||= { 'fileId' => file_id, 'revisions' => [] }

      if body.key?('title') && !body['title'].to_s.strip.empty?
        t = body['title'].to_s.strip
        file_rec['name'] = IskOrg::Drive.safe_filename(t.end_with?('.doc') ? t : "#{t}.doc")
      end

      doc['delta'] = body['delta'] if body['delta'].is_a?(Hash)
      doc['plainText'] = body['plainText'].to_s if body.key?('plainText')
      doc['updatedById'] = actor['id']
      doc['updatedByName'] = actor['name']
      doc['updatedAt'] = now

      if body['saveSnapshot']
        doc['revisions'] ||= []
        doc['revisions'].unshift({
          'id' => "rev-#{SecureRandom.hex(3)}",
          'author' => actor['name'],
          'at' => now,
          'note' => body['snapshotNote'].to_s.strip.empty? ? 'Saved snapshot' : body['snapshotNote'].to_s.strip
        })
        doc['revisions'] = doc['revisions'].first(20)
      end

      file_rec['sizeBytes'] = [512, doc['plainText'].to_s.bytesize + 512].max
      file_rec['updatedAt'] = now

      save_db(db)

      ws_hub&.broadcast_to_room("doc:#{file_id}", {
        type: 'doc:saved',
        fileId: file_id,
        updatedAt: now,
        updatedByName: actor['name']
      })

      json_response(res, 200, {
        ok: true,
        file: IskOrg::Drive.serialize_item(db, actor, file_rec, 'file'),
        doc: doc
      })
    end
  end
end
