# frozen_string_literal: true

require 'securerandom'
require 'time'
require 'csv'

module IskOrg
  module Sheets
    def self.ensure_collections(db)
      IskOrg::Drive.ensure_collections(db)
      db['sheetWorkbooks'] ||= {}
    end

    def self.default_workbook(title)
      {
        'activeSheetIndex' => 0,
        'sheets' => [
          {
            'name' => 'Sheet1',
            'rows' => 20,
            'cols' => 8,
            'cells' => {
              'A1' => { 'raw' => title.to_s, 'format' => { 'bold' => true, 'bg' => '#fdf2f2', 'color' => '#7b1113' } },
              'A2' => { 'raw' => 'Item', 'format' => { 'bold' => true } },
              'B2' => { 'raw' => 'Amount', 'format' => { 'bold' => true, 'align' => 'right' } },
              'A3' => { 'raw' => 'Sample Line 1', 'format' => {} },
              'B3' => { 'raw' => '1500', 'format' => { 'align' => 'right', 'numFmt' => 'currency' } },
              'A4' => { 'raw' => 'Sample Line 2', 'format' => {} },
              'B4' => { 'raw' => '2500', 'format' => { 'align' => 'right', 'numFmt' => 'currency' } },
              'A5' => { 'raw' => 'Total', 'format' => { 'bold' => true } },
              'B5' => { 'raw' => '=SUM(B3:B4)', 'format' => { 'bold' => true, 'align' => 'right', 'numFmt' => 'currency' } }
            }
          }
        ]
      }
    end

    def self.mount(server, ws_hub: nil)
      server.mount_proc '/api/sheets' do |req, res|
        path = req.path.sub(%r{\A/api/sheets}, '')
        method = req.request_method

        DB_MUTEX.synchronize do
          db = load_db
          ensure_collections(db)
          actor = find_actor(db, req)

          if actor.nil? || actor['isOffboarded']
            json_response(res, 403, { error: 'Access Revoked: Valid active account required for IskOrg Sheets.' })
            next
          end

          if method == 'GET' && (path.empty? || path == '/')
            sheets = db['driveFiles']
                     .select { |f| !f['trashed'] && f['kind'] == 'sheet' && IskOrg::Drive.can_view?(db, actor, f) }
                     .map do |f|
                       wb = db['sheetWorkbooks'][f['id']] || {}
                       IskOrg::Drive.serialize_item(db, actor, f, 'file').merge(
                         'updatedByName' => wb['updatedByName']
                       )
                     end
            json_response(res, 200, { ok: true, sheets: sheets })
          elsif method == 'POST' && (path.empty? || path == '/')
            handle_create(db, actor, req, res)
          elsif path =~ %r{\A/([^/]+)/export\z} && method == 'GET'
            handle_export_csv(db, actor, Regexp.last_match(1), res)
          elsif path =~ %r{\A/([^/]+)\z}
            file_id = Regexp.last_match(1)
            case method
            when 'GET' then handle_get(db, actor, file_id, res)
            when 'PUT' then handle_save(db, actor, file_id, req, res)
            else json_response(res, 405, { error: 'Method not allowed' })
            end
          else
            json_response(res, 404, { error: 'Sheets endpoint not found.' })
          end
        end
      end
    end

    def self.handle_create(db, actor, req, res)
      body = parse_body(req)
      raw_title = body['title'].to_s.strip
      title = raw_title.empty? ? 'Untitled Spreadsheet' : raw_title
      file_name = title.end_with?('.sheet') ? title : "#{title}.sheet"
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
      file_id = "dfile-sheet-#{SecureRandom.hex(4)}"
      wb = default_workbook(title).merge(
        'fileId' => file_id,
        'updatedById' => actor['id'],
        'updatedByName' => actor['name'],
        'updatedAt' => now
      )

      file_rec = {
        'id' => file_id,
        'name' => IskOrg::Drive.safe_filename(file_name),
        'kind' => 'sheet',
        'mimeType' => 'application/vnd.iskorg.sheet',
        'sizeBytes' => 2048,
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
      db['sheetWorkbooks'][file_id] = wb
      add_audit(db, actor['name'], 'Created IskOrg Sheet', file_rec['name'], 'Sheets')
      save_db(db)

      json_response(res, 201, {
        ok: true,
        file: IskOrg::Drive.serialize_item(db, actor, file_rec, 'file'),
        workbook: wb
      })
    end

    def self.handle_get(db, actor, file_id, res)
      file_rec = db['driveFiles'].find { |f| f['id'] == file_id && f['kind'] == 'sheet' && !f['trashed'] }
      if file_rec.nil?
        json_response(res, 404, { error: 'Spreadsheet not found.' })
        return
      end

      unless IskOrg::Drive.can_view?(db, actor, file_rec)
        json_response(res, 403, { error: 'Access Restricted: You do not have permission to view this spreadsheet.' })
        return
      end

      wb = db['sheetWorkbooks'][file_id] ||= default_workbook(file_rec['name'].sub(/\.sheet\z/i, '')).merge(
        'fileId' => file_id,
        'updatedById' => file_rec['ownerId'],
        'updatedByName' => 'Author',
        'updatedAt' => file_rec['updatedAt']
      )

      json_response(res, 200, {
        ok: true,
        file: IskOrg::Drive.serialize_item(db, actor, file_rec, 'file'),
        workbook: wb
      })
    end

    def self.handle_save(db, actor, file_id, req, res)
      file_rec = db['driveFiles'].find { |f| f['id'] == file_id && f['kind'] == 'sheet' && !f['trashed'] }
      if file_rec.nil?
        json_response(res, 404, { error: 'Spreadsheet not found.' })
        return
      end

      unless IskOrg::Drive.can_edit?(db, actor, file_rec)
        json_response(res, 403, { error: 'Access Restricted: Edit clearance required to update this spreadsheet.' })
        return
      end

      body = parse_body(req)
      now = Time.now.utc.iso8601
      wb = db['sheetWorkbooks'][file_id] ||= default_workbook(file_rec['name'])
      wb['sheets'] = body['sheets'] if body['sheets'].is_a?(Array) && !body['sheets'].empty?
      wb['activeSheetIndex'] = body['activeSheetIndex'].to_i if body.key?('activeSheetIndex')
      wb['updatedById'] = actor['id']
      wb['updatedByName'] = actor['name']
      wb['updatedAt'] = now

      file_rec['sizeBytes'] = [1024, JSON.generate(wb).bytesize].max
      file_rec['updatedAt'] = now
      save_db(db)

      json_response(res, 200, {
        ok: true,
        file: IskOrg::Drive.serialize_item(db, actor, file_rec, 'file'),
        workbook: wb
      })
    end

    def self.handle_export_csv(db, actor, file_id, res)
      file_rec = db['driveFiles'].find { |f| f['id'] == file_id && f['kind'] == 'sheet' && !f['trashed'] }
      if file_rec.nil?
        json_response(res, 404, { error: 'Spreadsheet not found.' })
        return
      end
      unless IskOrg::Drive.can_view?(db, actor, file_rec)
        json_response(res, 403, { error: 'Access Restricted.' })
        return
      end

      wb = db['sheetWorkbooks'][file_id] || default_workbook(file_rec['name'])
      sheet = wb['sheets'][wb['activeSheetIndex'].to_i] || wb['sheets'].first
      cells = sheet['cells'] || {}
      rows = sheet['rows'].to_i
      cols = sheet['cols'].to_i

      csv_str = CSV.generate do |csv|
        (1..rows).each do |r|
          row_vals = (0...cols).map do |c|
            col_letter = (65 + c).chr
            cell = cells["#{col_letter}#{r}"]
            cell ? (cell['computed'] || cell['raw']).to_s : ''
          end
          csv << row_vals
        end
      end

      res.status = 200
      res['Content-Type'] = 'text/csv; charset=utf-8'
      res['Content-Length'] = csv_str.bytesize.to_s
      res['Content-Disposition'] = "attachment; filename=\"#{IskOrg::Drive.safe_filename(file_rec['name'])}.csv\""
      res.body = csv_str
    end
  end
end
