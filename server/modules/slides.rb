# frozen_string_literal: true

require 'securerandom'
require 'time'

module IskOrg
  module Slides
    def self.ensure_collections(db)
      IskOrg::Drive.ensure_collections(db)
      db['slideDecks'] ||= {}
    end

    def self.default_deck(title)
      {
        'theme' => 'up-maroon',
        'slides' => [
          {
            'id' => "sl-#{SecureRandom.hex(3)}",
            'title' => title.to_s,
            'notes' => 'Opening title slide',
            'elements' => [
              { 'id' => "el-#{SecureRandom.hex(3)}", 'type' => 'shape', 'shapeKind' => 'badge', 'x' => 60, 'y' => 54, 'w' => 230, 'h' => 36, 'text' => 'UP DILIMAN · ISKORG', 'bg' => '#7b1113', 'color' => '#ffffff', 'fontSize' => 13, 'bold' => true },
              { 'id' => "el-#{SecureRandom.hex(3)}", 'type' => 'text', 'x' => 60, 'y' => 120, 'w' => 660, 'h' => 90, 'text' => title.to_s, 'fontSize' => 36, 'bold' => true, 'color' => '#1a1111', 'bg' => 'transparent' },
              { 'id' => "el-#{SecureRandom.hex(3)}", 'type' => 'text', 'x' => 60, 'y' => 225, 'w' => 580, 'h' => 50, 'text' => 'Association of Business Administration Majors (ABAM) · AY 2026–2027', 'fontSize' => 18, 'bold' => false, 'color' => '#534242', 'bg' => 'transparent' }
            ]
          },
          {
            'id' => "sl-#{SecureRandom.hex(3)}",
            'title' => 'Key Highlights',
            'notes' => 'Summary points',
            'elements' => [
              { 'id' => "el-#{SecureRandom.hex(3)}", 'type' => 'text', 'x' => 60, 'y' => 52, 'w' => 600, 'h' => 56, 'text' => 'Key Objectives & Deliverables', 'fontSize' => 28, 'bold' => true, 'color' => '#7b1113', 'bg' => 'transparent' },
              { 'id' => "el-#{SecureRandom.hex(3)}", 'type' => 'shape', 'shapeKind' => 'rect', 'x' => 60, 'y' => 130, 'w' => 310, 'h' => 160, 'text' => '600+ UP Diliman Participants\n12 Industry Speakers', 'bg' => '#fdf2f2', 'color' => '#7b1113', 'fontSize' => 16, 'bold' => true },
              { 'id' => "el-#{SecureRandom.hex(3)}", 'type' => 'shape', 'shapeKind' => 'rect', 'x' => 400, 'y' => 130, 'w' => 310, 'h' => 160, 'text' => '8 Partner Booths\nPlatinum / Gold Tiers', 'bg' => '#fdf2f2', 'color' => '#7b1113', 'fontSize' => 16, 'bold' => true }
            ]
          }
        ]
      }
    end

    def self.mount(server, ws_hub: nil)
      server.mount_proc '/api/slides' do |req, res|
        path = req.path.sub(%r{\A/api/slides}, '')
        method = req.request_method

        DB_MUTEX.synchronize do
          db = load_db
          ensure_collections(db)
          actor = find_actor(db, req)

          if actor.nil? || actor['isOffboarded']
            json_response(res, 403, { error: 'Access Revoked: Valid active account required for IskOrg Slides.' })
            next
          end

          if method == 'GET' && (path.empty? || path == '/')
            decks = db['driveFiles']
                    .select { |f| !f['trashed'] && f['kind'] == 'slide' && IskOrg::Drive.can_view?(db, actor, f) }
                    .map do |f|
                      deck = db['slideDecks'][f['id']] || {}
                      IskOrg::Drive.serialize_item(db, actor, f, 'file').merge(
                        'slideCount' => (deck['slides'] || []).length,
                        'theme' => deck['theme'] || 'up-maroon',
                        'updatedByName' => deck['updatedByName']
                      )
                    end
            json_response(res, 200, { ok: true, decks: decks })
          elsif method == 'POST' && (path.empty? || path == '/')
            handle_create(db, actor, req, res)
          elsif path =~ %r{\A/([^/]+)\z}
            file_id = Regexp.last_match(1)
            case method
            when 'GET' then handle_get(db, actor, file_id, res)
            when 'PUT' then handle_save(db, actor, file_id, req, res)
            else json_response(res, 405, { error: 'Method not allowed' })
            end
          else
            json_response(res, 404, { error: 'Slides endpoint not found.' })
          end
        end
      end
    end

    def self.handle_create(db, actor, req, res)
      body = parse_body(req)
      raw_title = body['title'].to_s.strip
      title = raw_title.empty? ? 'Untitled Presentation' : raw_title
      file_name = title.end_with?('.slide') ? title : "#{title}.slide"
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
      file_id = "dfile-slide-#{SecureRandom.hex(4)}"
      deck = default_deck(title).merge(
        'fileId' => file_id,
        'updatedById' => actor['id'],
        'updatedByName' => actor['name'],
        'updatedAt' => now
      )

      file_rec = {
        'id' => file_id,
        'name' => IskOrg::Drive.safe_filename(file_name),
        'kind' => 'slide',
        'mimeType' => 'application/vnd.iskorg.slide',
        'sizeBytes' => 4096,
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
      db['slideDecks'][file_id] = deck
      add_audit(db, actor['name'], 'Created IskOrg Slide Deck', file_rec['name'], 'Slides')
      save_db(db)

      json_response(res, 201, {
        ok: true,
        file: IskOrg::Drive.serialize_item(db, actor, file_rec, 'file'),
        deck: deck
      })
    end

    def self.handle_get(db, actor, file_id, res)
      file_rec = db['driveFiles'].find { |f| f['id'] == file_id && f['kind'] == 'slide' && !f['trashed'] }
      if file_rec.nil?
        json_response(res, 404, { error: 'Presentation not found.' })
        return
      end
      unless IskOrg::Drive.can_view?(db, actor, file_rec)
        json_response(res, 403, { error: 'Access Restricted: You do not have permission to view this presentation.' })
        return
      end

      deck = db['slideDecks'][file_id] ||= default_deck(file_rec['name'].sub(/\.slide\z/i, '')).merge(
        'fileId' => file_id,
        'updatedById' => file_rec['ownerId'],
        'updatedByName' => 'Author',
        'updatedAt' => file_rec['updatedAt']
      )

      json_response(res, 200, {
        ok: true,
        file: IskOrg::Drive.serialize_item(db, actor, file_rec, 'file'),
        deck: deck
      })
    end

    def self.handle_save(db, actor, file_id, req, res)
      file_rec = db['driveFiles'].find { |f| f['id'] == file_id && f['kind'] == 'slide' && !f['trashed'] }
      if file_rec.nil?
        json_response(res, 404, { error: 'Presentation not found.' })
        return
      end
      unless IskOrg::Drive.can_edit?(db, actor, file_rec)
        json_response(res, 403, { error: 'Access Restricted: Edit clearance required to update this presentation.' })
        return
      end

      body = parse_body(req)
      now = Time.now.utc.iso8601
      deck = db['slideDecks'][file_id] ||= default_deck(file_rec['name'])
      deck['theme'] = body['theme'].to_s unless body['theme'].to_s.empty?
      deck['slides'] = body['slides'] if body['slides'].is_a?(Array) && !body['slides'].empty?
      deck['updatedById'] = actor['id']
      deck['updatedByName'] = actor['name']
      deck['updatedAt'] = now

      file_rec['sizeBytes'] = [2048, JSON.generate(deck).bytesize].max
      file_rec['updatedAt'] = now
      save_db(db)

      json_response(res, 200, {
        ok: true,
        file: IskOrg::Drive.serialize_item(db, actor, file_rec, 'file'),
        deck: deck
      })
    end
  end
end
