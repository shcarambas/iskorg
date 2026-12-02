# frozen_string_literal: true

require 'base64'
require 'fileutils'
require 'securerandom'
require 'time'

module IskOrg
  module Drive
    UPLOADS_DIR = File.expand_path('../uploads', __dir__)
    FileUtils.mkdir_p(UPLOADS_DIR)

    MAX_UPLOAD_BYTES = ((ENV['MAX_UPLOAD_MB'] || 10).to_i * 1024 * 1024)

    ALLOWED_EXTENSIONS = %w[
      .pdf .png .jpg .jpeg .webp .gif .txt .csv .md .docx .xlsx .pptx
    ].freeze

    ALLOWED_MIME_PREFIXES = %w[
      application/pdf
      image/png
      image/jpeg
      image/webp
      image/gif
      text/plain
      text/csv
      text/markdown
      application/vnd.openxmlformats-officedocument
      application/octet-stream
    ].freeze

    LEVEL_RANK = {
      'none' => 0,
      'view' => 1,
      'comment' => 2,
      'edit' => 3
    }.freeze

    def self.max_level(a, b)
      LEVEL_RANK[a.to_s] >= LEVEL_RANK[b.to_s] ? a.to_s : b.to_s
    end

    def self.ensure_collections(db)
      db['driveFolders'] ||= []
      db['driveFiles'] ||= []
    end

    def self.safe_filename(name)
      base = File.basename(name.to_s).gsub(/[^\w.\- ()]/, '_').strip
      base.empty? ? 'untitled' : base
    end

    def self.allowed_upload?(filename, mime_type)
      ext = File.extname(filename).downcase
      return false unless ALLOWED_EXTENSIONS.include?(ext)

      mt = mime_type.to_s.downcase
      return true if mt.empty?

      ALLOWED_MIME_PREFIXES.any? { |prefix| mt.start_with?(prefix) }
    end

    def self.effective_permission(db, actor, item)
      return 'none' if actor.nil? || actor['isOffboarded']
      return 'edit' if %w[president execom].include?(actor['role'])
      return 'edit' if item['ownerId'] == actor['id']
      return 'edit' if actor['role'] == 'dept_president' && item['departmentId'] && item['departmentId'] == actor['departmentId']

      best = 'none'
      (item['permissions'] || []).each do |perm|
        matched = case perm['targetType']
                  when 'user' then perm['targetId'] == actor['id']
                  when 'department' then perm['targetId'] == actor['departmentId']
                  when 'role' then perm['targetId'] == actor['role'] || (perm['targetId'] == 'execom' && actor['role'] == 'president')
                  when 'org' then true
                  else false
                  end
        best = max_level(best, perm['level']) if matched
      end

      # Inherit permission from parent folder if higher
      if item['folderId']
        parent = (db['driveFolders'] || []).find { |f| f['id'] == item['folderId'] }
        if parent
          parent_level = effective_permission(db, actor, parent)
          best = max_level(best, parent_level)
        end
      end

      best
    end

    def self.can_view?(db, actor, item)
      LEVEL_RANK[effective_permission(db, actor, item)] >= LEVEL_RANK['view']
    end

    def self.can_edit?(db, actor, item)
      LEVEL_RANK[effective_permission(db, actor, item)] >= LEVEL_RANK['edit']
    end

    def self.can_share?(db, actor, item)
      return false if actor.nil? || actor['isOffboarded']
      return true if %w[president execom].include?(actor['role']) || item['ownerId'] == actor['id']
      return true if actor['role'] == 'dept_president' && item['departmentId'] == actor['departmentId']

      can_edit?(db, actor, item)
    end

    def self.serialize_item(db, actor, item, kind_tag)
      perm = effective_permission(db, actor, item)
      item.merge(
        'itemType' => kind_tag,
        'effectivePermission' => perm,
        'canShare' => can_share?(db, actor, item)
      )
    end

    def self.mount(server)
      server.mount_proc '/api/drive' do |req, res|
        path = req.path.sub(%r{\A/api/drive}, '')
        method = req.request_method

        # Handle binary download separately outside JSON response
        if method == 'GET' && path =~ %r{\A/files/([^/]+)/download\z}
          file_id = Regexp.last_match(1)
          handle_download(req, res, file_id)
          next
        end

        DB_MUTEX.synchronize do
          db = load_db
          ensure_collections(db)
          actor = find_actor(db, req)

          if actor.nil? || actor['isOffboarded']
            json_response(res, 403, { error: 'Access Revoked: Valid active account required for IskOrg Drive.' })
            next
          end

          case [method, path]
          when ['GET', '/items']
            handle_list_items(db, actor, req, res)
          when ['POST', '/folders']
            handle_create_folder(db, actor, req, res)
          when ['POST', '/upload']
            handle_upload(db, actor, req, res)
          else
            if path =~ %r{\A/items/([^/]+)/share\z} && method == 'POST'
              handle_share(db, actor, Regexp.last_match(1), req, res)
            elsif path =~ %r{\A/items/([^/]+)\z} && method == 'PATCH'
              handle_update_item(db, actor, Regexp.last_match(1), req, res)
            elsif path =~ %r{\A/items/([^/]+)\z} && method == 'DELETE'
              handle_delete_item(db, actor, Regexp.last_match(1), req, res)
            else
              json_response(res, 404, { error: 'Drive endpoint not found.' })
            end
          end
        end
      end
    end

    def self.handle_list_items(db, actor, req, res)
      query_params = WEBrick::HTTPUtils.parse_query(req.query_string.to_s)
      folder_id = query_params['folderId'].to_s
      folder_id = nil if folder_id.empty? || folder_id == 'root'
      search = query_params['q'].to_s.strip.downcase
      view = query_params['view'].to_s # all | my | shared | dept | starred | trash
      kind_filter = query_params['kind'].to_s

      folders = db['driveFolders'].select { |f| can_view?(db, actor, f) }
      files = db['driveFiles'].select { |f| can_view?(db, actor, f) }

      if view == 'trash'
        folders = folders.select { |f| f['trashed'] }
        files = files.select { |f| f['trashed'] }
      else
        folders = folders.reject { |f| f['trashed'] }
        files = files.reject { |f| f['trashed'] }

        if !search.empty?
          folders = folders.select { |f| f['name'].downcase.include?(search) }
          files = files.select { |f| f['name'].downcase.include?(search) }
        elsif view == 'flat'
          folders = []
          # Keep all non-trashed accessible files across all folders
        elsif view == 'my'
          folders = folders.select { |f| f['ownerId'] == actor['id'] && f['parentId'].nil? }
          files = files.select { |f| f['ownerId'] == actor['id'] && f['folderId'].nil? }
        elsif view == 'shared'
          folders = folders.select { |f| f['ownerId'] != actor['id'] }
          files = files.select { |f| f['ownerId'] != actor['id'] }
        elsif view == 'starred'
          folders = folders.select { |f| (f['starredBy'] || []).include?(actor['id']) }
          files = files.select { |f| (f['starredBy'] || []).include?(actor['id']) }
        else
          folders = folders.select { |f| f['parentId'] == folder_id }
          files = files.select { |f| f['folderId'] == folder_id }
        end
      end

      files = files.select { |f| f['kind'] == kind_filter } unless kind_filter.empty? || kind_filter == 'all'

      # Build breadcrumbs when inside a folder
      breadcrumbs = []
      cursor_id = folder_id
      guard = 0
      while cursor_id && guard < 12
        guard += 1
        f = db['driveFolders'].find { |x| x['id'] == cursor_id }
        break unless f

        breadcrumbs.unshift({ 'id' => f['id'], 'name' => f['name'] }) if can_view?(db, actor, f)
        cursor_id = f['parentId']
      end

      total_bytes = db['driveFiles'].reject { |f| f['trashed'] }.sum { |f| f['sizeBytes'].to_i }

      json_response(res, 200, {
        ok: true,
        folderId: folder_id,
        breadcrumbs: breadcrumbs,
        folders: folders.map { |f| serialize_item(db, actor, f, 'folder') },
        files: files.map { |f| serialize_item(db, actor, f, 'file') },
        storageUsedBytes: total_bytes,
        maxUploadBytes: MAX_UPLOAD_BYTES,
        allowedExtensions: ALLOWED_EXTENSIONS
      })
    end

    def self.handle_create_folder(db, actor, req, res)
      body = parse_body(req)
      name = safe_filename(body['name'])
      parent_id = body['parentId'].to_s
      parent_id = nil if parent_id.empty? || parent_id == 'root'

      if name == 'untitled' && body['name'].to_s.strip.empty?
        json_response(res, 400, { error: 'Folder name is required.' })
        return
      end

      dept_id = body['departmentId'].to_s
      dept_id = actor['departmentId'] if dept_id.empty?

      if parent_id
        parent = db['driveFolders'].find { |f| f['id'] == parent_id }
        unless parent && can_edit?(db, actor, parent)
          json_response(res, 403, { error: 'Access Restricted: You need edit permission on the parent folder.' })
          return
        end
        dept_id = parent['departmentId'] || dept_id
      end

      now = Time.now.utc.iso8601
      folder = {
        'id' => "df-#{SecureRandom.hex(4)}",
        'name' => name,
        'parentId' => parent_id,
        'departmentId' => dept_id,
        'ownerId' => actor['id'],
        'permissions' => body['permissions'].is_a?(Array) ? body['permissions'] : [],
        'starredBy' => [],
        'trashed' => false,
        'createdAt' => now,
        'updatedAt' => now
      }

      db['driveFolders'].unshift(folder)
      add_audit(db, actor['name'], 'Created Drive Folder', folder['name'], 'Drive')
      save_db(db)
      json_response(res, 201, { ok: true, folder: serialize_item(db, actor, folder, 'folder') })
    end

    def self.handle_upload(db, actor, req, res)
      body = parse_body(req)
      raw_name = body['name'].to_s.strip
      mime_type = body['mimeType'].to_s.strip
      folder_id = body['folderId'].to_s
      folder_id = nil if folder_id.empty? || folder_id == 'root'
      content_b64 = body['contentBase64'].to_s

      if raw_name.empty? || content_b64.empty?
        json_response(res, 400, { error: 'File name and content are required.' })
        return
      end

      name = safe_filename(raw_name)
      unless allowed_upload?(name, mime_type)
        json_response(res, 400, {
          error: "Unsupported or blocked file type (#{File.extname(name)}). Allowed: #{ALLOWED_EXTENSIONS.join(', ')}"
        })
        return
      end

      begin
        bytes = Base64.strict_decode64(content_b64.sub(/\Adata:[^;]+;base64,/, ''))
      rescue ArgumentError
        json_response(res, 400, { error: 'Invalid base64 file encoding.' })
        return
      end

      if bytes.bytesize > MAX_UPLOAD_BYTES
        json_response(res, 413, { error: "File exceeds #{MAX_UPLOAD_BYTES / (1024 * 1024)} MB upload limit." })
        return
      end

      dept_id = actor['departmentId']
      if folder_id
        parent = db['driveFolders'].find { |f| f['id'] == folder_id }
        unless parent && can_edit?(db, actor, parent)
          json_response(res, 403, { error: 'Access Restricted: You do not have upload permission in this folder.' })
          return
        end
        dept_id = parent['departmentId'] || dept_id
      end

      file_id = "dfile-#{SecureRandom.hex(4)}"
      storage_key = "#{file_id}_#{name}"
      File.binwrite(File.join(UPLOADS_DIR, storage_key), bytes)

      now = Time.now.utc.iso8601
      file_record = {
        'id' => file_id,
        'name' => name,
        'kind' => 'upload',
        'mimeType' => mime_type.empty? ? 'application/octet-stream' : mime_type,
        'sizeBytes' => bytes.bytesize,
        'storageKey' => storage_key,
        'folderId' => folder_id,
        'departmentId' => dept_id,
        'ownerId' => actor['id'],
        'permissions' => [],
        'starredBy' => [],
        'trashed' => false,
        'createdAt' => now,
        'updatedAt' => now
      }

      db['driveFiles'].unshift(file_record)
      add_audit(db, actor['name'], 'Uploaded Drive File', "#{name} (#{(bytes.bytesize / 1024.0).ceil} KB)", 'Drive')
      save_db(db)
      json_response(res, 201, { ok: true, file: serialize_item(db, actor, file_record, 'file') })
    end

    def self.handle_download(req, res, file_id)
      DB_MUTEX.synchronize do
        db = load_db
        ensure_collections(db)
        actor = find_actor(db, req)

        # Also support ?actorId= query param for direct browser download links
        if actor.nil?
          qp = WEBrick::HTTPUtils.parse_query(req.query_string.to_s)
          actor = db['members'].find { |m| m['id'] == qp['actorId'] }
        end

        if actor.nil? || actor['isOffboarded']
          json_response(res, 403, { error: 'Access Revoked.' })
          return
        end

        file_rec = db['driveFiles'].find { |f| f['id'] == file_id }
        if file_rec.nil?
          json_response(res, 404, { error: 'File not found.' })
          return
        end

        unless can_view?(db, actor, file_rec)
          json_response(res, 403, { error: 'Access Restricted: You do not have permission to download this file.' })
          return
        end

        if file_rec['storageKey']
          disk_path = File.expand_path(file_rec['storageKey'], UPLOADS_DIR)
          if disk_path.start_with?(UPLOADS_DIR) && File.file?(disk_path)
            bytes = File.binread(disk_path)
            res.status = 200
            res['Content-Type'] = file_rec['mimeType'] || 'application/octet-stream'
            res['Content-Length'] = bytes.bytesize.to_s
            res['Content-Disposition'] = "attachment; filename=\"#{safe_filename(file_rec['name'])}\""
            res['X-Content-Type-Options'] = 'nosniff'
            res['Cache-Control'] = 'no-store'
            res.body = bytes
            return
          end
        end

        # Fallback text export for seeded sample records without binary upload on disk
        sample_body = "IskOrg Drive Placeholder Preview\nFile: #{file_rec['name']}\nKind: #{file_rec['kind']}\nDepartment: #{file_rec['departmentId'] || 'All Departments'}\n"
        res.status = 200
        res['Content-Type'] = 'text/plain; charset=utf-8'
        res['Content-Length'] = sample_body.bytesize.to_s
        res['Content-Disposition'] = "attachment; filename=\"#{safe_filename(file_rec['name'])}.txt\""
        res['X-Content-Type-Options'] = 'nosniff'
        res.body = sample_body
      end
    end

    def self.find_any_item(db, item_id)
      folder = db['driveFolders'].find { |f| f['id'] == item_id }
      return [folder, 'folder'] if folder

      file = db['driveFiles'].find { |f| f['id'] == item_id }
      return [file, 'file'] if file

      [nil, nil]
    end

    def self.handle_update_item(db, actor, item_id, req, res)
      item, kind_tag = find_any_item(db, item_id)
      if item.nil?
        json_response(res, 404, { error: 'Drive item not found.' })
        return
      end

      body = parse_body(req)

      # Starring only requires view permission
      if body.key?('starred') && body.keys == ['starred']
        unless can_view?(db, actor, item)
          json_response(res, 403, { error: 'Access Restricted.' })
          return
        end
        item['starredBy'] ||= []
        if body['starred']
          item['starredBy'] << actor['id'] unless item['starredBy'].include?(actor['id'])
        else
          item['starredBy'].delete(actor['id'])
        end
        save_db(db)
        json_response(res, 200, { ok: true, item: serialize_item(db, actor, item, kind_tag) })
        return
      end

      unless can_edit?(db, actor, item)
        json_response(res, 403, { error: 'Access Restricted: Edit permission required to modify this item.' })
        return
      end

      if body.key?('name') && !body['name'].to_s.strip.empty?
        item['name'] = safe_filename(body['name'])
      end

      if body.key?('folderId')
        target_parent = body['folderId'].to_s
        target_parent = nil if target_parent.empty? || target_parent == 'root'
        if target_parent == item['id']
          json_response(res, 400, { error: 'Cannot move a folder into itself.' })
          return
        end
        if target_parent
          dest = db['driveFolders'].find { |f| f['id'] == target_parent }
          unless dest && can_edit?(db, actor, dest)
            json_response(res, 403, { error: 'Access Restricted: Edit permission required on destination folder.' })
            return
          end
        end
        if kind_tag == 'folder'
          item['parentId'] = target_parent
        else
          item['folderId'] = target_parent
        end
      end

      item['trashed'] = !!body['trashed'] if body.key?('trashed')
      item['updatedAt'] = Time.now.utc.iso8601

      add_audit(db, actor['name'], 'Updated Drive Item', item['name'], 'Drive')
      save_db(db)
      json_response(res, 200, { ok: true, item: serialize_item(db, actor, item, kind_tag) })
    end

    def self.handle_delete_item(db, actor, item_id, req, res)
      item, kind_tag = find_any_item(db, item_id)
      if item.nil?
        json_response(res, 404, { error: 'Drive item not found.' })
        return
      end

      qp = WEBrick::HTTPUtils.parse_query(req.query_string.to_s)
      permanent = qp['permanent'] == 'true'

      unless can_edit?(db, actor, item)
        json_response(res, 403, { error: 'Access Restricted: You do not have permission to delete this item.' })
        return
      end

      if permanent
        unless %w[president execom].include?(actor['role']) || item['ownerId'] == actor['id']
          json_response(res, 403, { error: 'Only the item owner or President can permanently delete items.' })
          return
        end

        if kind_tag == 'file'
          if item['storageKey']
            disk_path = File.expand_path(item['storageKey'], UPLOADS_DIR)
            File.delete(disk_path) if disk_path.start_with?(UPLOADS_DIR) && File.file?(disk_path)
          end
          db['driveFiles'].reject! { |f| f['id'] == item_id }
        else
          db['driveFolders'].reject! { |f| f['id'] == item_id }
          db['driveFiles'].each { |f| f['folderId'] = nil if f['folderId'] == item_id }
          db['driveFolders'].each { |f| f['parentId'] = nil if f['parentId'] == item_id }
        end
        add_audit(db, actor['name'], 'Permanently Deleted Drive Item', item['name'], 'Drive')
      else
        item['trashed'] = true
        item['updatedAt'] = Time.now.utc.iso8601
        add_audit(db, actor['name'], 'Moved Drive Item to Trash', item['name'], 'Drive')
      end

      save_db(db)
      json_response(res, 200, { ok: true })
    end

    def self.handle_share(db, actor, item_id, req, res)
      item, kind_tag = find_any_item(db, item_id)
      if item.nil?
        json_response(res, 404, { error: 'Drive item not found.' })
        return
      end

      unless can_share?(db, actor, item)
        json_response(res, 403, { error: 'Access Restricted: You do not have permission to manage sharing for this item.' })
        return
      end

      body = parse_body(req)
      raw_perms = body['permissions'].is_a?(Array) ? body['permissions'] : []

      cleaned = raw_perms.map do |p|
        tt = p['targetType'].to_s
        tid = p['targetId'].to_s
        lvl = p['level'].to_s
        next nil unless %w[user department role org].include?(tt) && %w[view comment edit].include?(lvl)
        next nil if tt != 'org' && tid.empty?

        { 'targetType' => tt, 'targetId' => tt == 'org' ? 'all' : tid, 'level' => lvl }
      end.compact

      old_user_targets = (item['permissions'] || []).select { |p| p['targetType'] == 'user' }.map { |p| p['targetId'] }
      item['permissions'] = cleaned
      item['updatedAt'] = Time.now.utc.iso8601

      cleaned.each do |p|
        if p['targetType'] == 'user' && !old_user_targets.include?(p['targetId']) && p['targetId'] != actor['id']
          add_notification(
            db,
            p['targetId'],
            'drive_share',
            "Drive Item Shared by #{actor['name']}",
            "#{actor['name']} granted you #{p['level']} access to \"#{item['name']}\"."
          )
        end
      end

      add_audit(db, actor['name'], 'Updated Drive Sharing', "#{item['name']} (#{cleaned.length} rules)", 'Drive')
      save_db(db)
      json_response(res, 200, { ok: true, item: serialize_item(db, actor, item, kind_tag), state: db })
    end
  end
end
