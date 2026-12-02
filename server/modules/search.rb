# frozen_string_literal: true

module IskOrg
  module Search
    def self.mount(server)
      server.mount_proc '/api/search' do |req, res|
        if req.request_method != 'GET'
          json_response(res, 405, { error: 'Method not allowed' })
          next
        end

        DB_MUTEX.synchronize do
          db = load_db
          actor = find_actor(db, req)

          if actor.nil? || actor['isOffboarded']
            json_response(res, 403, { error: 'Access Revoked: Valid active account required.' })
            next
          end

          qp = WEBrick::HTTPUtils.parse_query(req.query_string.to_s)
          q = qp['q'].to_s.strip.downcase
          if q.empty?
            json_response(res, 200, { ok: true, query: '', files: [], folders: [], mail: [], chat: [], meet: [], org: [] })
            next
          end

          # 1. Drive Files (including Docs, Sheets, Slides + Doc body text)
          files = (db['driveFiles'] || []).map do |f|
            next nil if f['trashed'] || !IskOrg::Drive.can_view?(db, actor, f)

            doc_text = f['kind'] == 'doc' ? (db.dig('docContents', f['id'], 'plainText').to_s) : ''
            hay = "#{f['name']} #{f['kind']} #{doc_text}".downcase
            next nil unless hay.include?(q)

            {
              'id' => f['id'],
              'name' => f['name'],
              'kind' => f['kind'],
              'departmentId' => f['departmentId'],
              'snippet' => doc_text.empty? ? "Drive #{f['kind']}" : doc_text[0, 100]
            }
          end.compact.first(12)

          # 2. Drive Folders
          folders = (db['driveFolders'] || []).map do |f|
            next nil if f['trashed'] || !IskOrg::Drive.can_view?(db, actor, f)
            next nil unless f['name'].to_s.downcase.include?(q)

            {
              'id' => f['id'],
              'name' => f['name'],
              'departmentId' => f['departmentId']
            }
          end.compact.first(8)

          # 3. Internal Mail
          mail = (db['mailMessages'] || []).map do |m|
            st = (db['mailStates'] || {})["#{m['id']}:#{actor['id']}"]
            next nil unless st

            sender = (db['members'] || []).find { |u| u['id'] == m['fromId'] }
            hay = "#{m['subject']} #{m['body']} #{sender ? sender['name'] : ''}".downcase
            next nil unless hay.include?(q)

            {
              'id' => m['id'],
              'subject' => m['subject'],
              'folder' => st['folder'],
              'fromName' => sender ? sender['name'] : 'Member',
              'snippet' => m['body'].to_s.gsub(/\s+/, ' ').strip[0, 100]
            }
          end.compact.first(10)

          # 4. Chat Messages
          accessible_channels = (db['chatChannels'] || []).select { |c| IskOrg::Chat.can_access_channel?(actor, c) }
          channel_map = {}
          accessible_channels.each { |c| channel_map[c['id']] = c }

          chat = (db['chatMessages'] || []).map do |msg|
            ch = channel_map[msg['channelId']]
            next nil unless ch

            sender = (db['members'] || []).find { |u| u['id'] == msg['senderId'] }
            hay = "#{msg['body']} #{ch['name']} #{sender ? sender['name'] : ''}".downcase
            next nil unless hay.include?(q)

            {
              'id' => msg['id'],
              'channelId' => ch['id'],
              'channelName' => ch['kind'] == 'channel' ? "##{ch['name']}" : ch['name'],
              'senderName' => sender ? sender['name'] : 'Member',
              'snippet' => msg['body'].to_s[0, 100],
              'createdAt' => msg['createdAt']
            }
          end.compact.reverse.first(10)

          # 5. Meet Rooms
          meet = (db['meetRooms'] || []).map do |r|
            next nil unless IskOrg::Meet.can_access_room?(actor, r)

            hay = "#{r['title']} #{r['code']}".downcase
            next nil unless hay.include?(q)

            {
              'id' => r['id'],
              'code' => r['code'],
              'title' => r['title'],
              'status' => r['status']
            }
          end.compact.first(6)

          # 6. Org Hub (Partners + Tasks)
          org = []
          if org_leader?(actor) || actor['departmentId'] == 'marketing'
            (db['partners'] || []).each do |p|
            project_titles = Array(p['projectIds']).map do |eid|
              ev = (db['events'] || []).find { |e| e['id'] == eid }
              ev && ev['title']
            end.compact
            custom_proj = p['customProject'].to_s.strip
            project_titles << custom_proj unless custom_proj.empty?
            proj_text = project_titles.join(' ')
            if "#{p['name']} #{p['industry']} #{p['summary']} #{proj_text}".downcase.include?(q)
              subtitle = "#{p['tier']} · #{p['pipelineStage']}"
              subtitle += " · #{project_titles.join(', ')}" unless project_titles.empty?
                org << { 'type' => 'partner', 'id' => p['id'], 'title' => p['name'], 'subtitle' => subtitle }
              end
            end
          end
          (db['tasks'] || []).each do |t|
            visible = %w[president execom].include?(actor['role']) || t['departmentId'] == actor['departmentId'] || t['assigneeId'] == actor['id']
            if visible && "#{t['title']} #{t['notes']}".downcase.include?(q)
              org << { 'type' => 'task', 'id' => t['id'], 'title' => t['title'], 'subtitle' => "#{t['status']} · Due #{t['dueDate']}" }
            end
          end

          json_response(res, 200, {
            ok: true,
            query: qp['q'].to_s,
            files: files,
            folders: folders,
            mail: mail,
            chat: chat,
            meet: meet,
            org: org.first(8)
          })
        end
      end
    end
  end
end
