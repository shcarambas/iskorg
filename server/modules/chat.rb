# frozen_string_literal: true

require 'securerandom'
require 'time'

module IskOrg
  module Chat
    def self.ensure_collections(db)
      db['chatChannels'] ||= []
      db['chatMessages'] ||= []
      db['chatReadState'] ||= {}
    end

    def self.can_access_channel?(actor, channel)
      return false if actor.nil? || actor['isOffboarded'] || channel.nil?
      return true if (channel['memberIds'] || []).include?(actor['id'])
      return true if %w[president execom].include?(actor['role']) && channel['kind'] == 'channel'

      false
    end

    def self.unread_count_for(db, actor_id, channel)
      last_read = db.dig('chatReadState', "#{channel['id']}:#{actor_id}").to_s
      (db['chatMessages'] || []).count do |m|
        m['channelId'] == channel['id'] &&
          m['senderId'] != actor_id &&
          (last_read.empty? || m['createdAt'].to_s > last_read)
      end
    end

    def self.serialize_channel(db, actor, channel)
      msgs = (db['chatMessages'] || []).select { |m| m['channelId'] == channel['id'] }
      last_msg = msgs.max_by { |m| m['createdAt'].to_s }
      channel.merge(
        'unreadCount' => unread_count_for(db, actor['id'], channel),
        'lastMessage' => last_msg ? { 'body' => last_msg['body'], 'createdAt' => last_msg['createdAt'], 'senderId' => last_msg['senderId'] } : nil
      )
    end

    def self.serialize_message(db, actor, msg)
      sender = (db['members'] || []).find { |m| m['id'] == msg['senderId'] }
      attachments = (msg['attachmentFileIds'] || []).map do |fid|
        f = (db['driveFiles'] || []).find { |df| df['id'] == fid && !df['trashed'] }
        next nil unless f

        can_dl = IskOrg::Drive.can_view?(db, actor, f)
        {
          'id' => f['id'],
          'name' => f['name'],
          'kind' => f['kind'],
          'sizeBytes' => f['sizeBytes'],
          'canView' => can_dl
        }
      end.compact

      msg.merge(
        'senderName' => sender ? sender['name'] : 'Unknown',
        'senderInitials' => sender ? sender['avatarInitials'] : '?',
        'senderRoleTitle' => sender ? sender['roleTitle'] : '',
        'attachments' => attachments
      )
    end

    def self.extract_mentions(db, body_text, explicit_ids)
      ids = Array(explicit_ids).map(&:to_s).reject(&:empty?)
      text = body_text.to_s.downcase
      (db['members'] || []).each do |m|
        next if m['isOffboarded']

        full = "@#{m['name'].downcase}"
        first = "@#{m['name'].split(' ').first.to_s.downcase}"
        if text.include?(full) || (!first.empty? && text.match?(/(?:\A|\s)#{Regexp.escape(first)}(?:\b|\s|\z)/))
          ids << m['id']
        end
      end
      ids.uniq
    end

    def self.mount(server, ws_hub:)
      server.mount_proc '/api/chat' do |req, res|
        path = req.path.sub(%r{\A/api/chat}, '')
        method = req.request_method

        DB_MUTEX.synchronize do
          db = load_db
          ensure_collections(db)
          actor = find_actor(db, req)

          if actor.nil? || actor['isOffboarded']
            json_response(res, 403, { error: 'Access Revoked: Valid active account required for IskOrg Chat.' })
            next
          end

          case [method, path]
          when ['GET', '/channels']
            channels = db['chatChannels']
                       .select { |c| can_access_channel?(actor, c) }
                       .map { |c| serialize_channel(db, actor, c) }
            total_unread = channels.sum { |c| c['unreadCount'].to_i }
            json_response(res, 200, { ok: true, channels: channels, totalUnread: total_unread })

          when ['POST', '/channels']
            handle_create_channel(db, actor, req, res, ws_hub)

          when ['GET', '/messages']
            qp = WEBrick::HTTPUtils.parse_query(req.query_string.to_s)
            channel_id = qp['channelId'].to_s
            channel = db['chatChannels'].find { |c| c['id'] == channel_id }
            unless channel && can_access_channel?(actor, channel)
              json_response(res, 403, { error: 'Access Restricted: You are not a member of this channel.' })
              next
            end

            msgs = db['chatMessages']
                   .select { |m| m['channelId'] == channel_id }
                   .sort_by { |m| m['createdAt'].to_s }
                   .map { |m| serialize_message(db, actor, m) }
            json_response(res, 200, { ok: true, channel: serialize_channel(db, actor, channel), messages: msgs })

          when ['POST', '/messages']
            handle_post_message(db, actor, req, res, ws_hub)

          when ['POST', '/read']
            body = parse_body(req)
            channel_id = body['channelId'].to_s
            channel = db['chatChannels'].find { |c| c['id'] == channel_id }
            unless channel && can_access_channel?(actor, channel)
              json_response(res, 403, { error: 'Access Restricted.' })
              next
            end
            db['chatReadState']["#{channel_id}:#{actor['id']}"] = Time.now.utc.iso8601
            save_db(db)
            json_response(res, 200, { ok: true })

          else
            json_response(res, 404, { error: 'Chat endpoint not found.' })
          end
        end
      end
    end

    def self.handle_create_channel(db, actor, req, res, ws_hub)
      body = parse_body(req)
      kind = %w[dm group channel].include?(body['kind'].to_s) ? body['kind'].to_s : 'channel'

      if kind == 'dm'
        target_id = body['targetMemberId'].to_s
        target = db['members'].find { |m| m['id'] == target_id && !m['isOffboarded'] }
        if target.nil? || target['id'] == actor['id']
          json_response(res, 400, { error: 'Select an active member to start a direct message.' })
          next_return = true
          return if next_return
        end

        pair = [actor['id'], target['id']].sort
        existing = db['chatChannels'].find { |c| c['kind'] == 'dm' && (c['memberIds'] || []).sort == pair }
        if existing
          json_response(res, 200, { ok: true, channel: serialize_channel(db, actor, existing) })
          return
        end

        channel = {
          'id' => "ch-dm-#{SecureRandom.hex(4)}",
          'kind' => 'dm',
          'name' => target['name'],
          'departmentId' => nil,
          'memberIds' => pair,
          'createdById' => actor['id'],
          'createdAt' => Time.now.utc.iso8601
        }
        db['chatChannels'] << channel
        save_db(db)
        ws_hub&.broadcast_to_users(pair, { type: 'chat:channel_created', channelId: channel['id'] })
        json_response(res, 201, { ok: true, channel: serialize_channel(db, actor, channel) })
        return
      end

      if kind == 'group'
        group_name = body['name'].to_s.strip[0, 60]
        if group_name.empty?
          json_response(res, 400, { error: 'Group chat name is required.' })
          return
        end

        member_ids = (Array(body['memberIds']).map(&:to_s).reject(&:empty?) + [actor['id']]).uniq
        member_ids = member_ids.select { |id| db['members'].any? { |m| m['id'] == id && !m['isOffboarded'] } }

        if member_ids.length < 2
          json_response(res, 400, { error: 'Select at least 1 other member for the group chat.' })
          return
        end

        channel = {
          'id' => "ch-grp-#{SecureRandom.hex(4)}",
          'kind' => 'group',
          'name' => group_name,
          'departmentId' => nil,
          'memberIds' => member_ids,
          'createdById' => actor['id'],
          'createdAt' => Time.now.utc.iso8601
        }
        db['chatChannels'] << channel
        add_audit(db, actor['name'], 'Created Private Group Chat', group_name, 'Chat')
        save_db(db)
        ws_hub&.broadcast_to_users(member_ids, { type: 'chat:channel_created', channelId: channel['id'] })
        json_response(res, 201, { ok: true, channel: serialize_channel(db, actor, channel) })
        return
      end

      unless %w[president execom dept_president].include?(actor['role'])
        json_response(res, 403, { error: 'Only the President or Assistant Vice Presidents can create group channels.' })
        return
      end

      raw_name = body['name'].to_s.strip.downcase.gsub(/[^a-z0-9\- ]/, '').gsub(/\s+/, '-')
      if raw_name.empty?
        json_response(res, 400, { error: 'Channel name is required.' })
        return
      end

      dept_id = body['departmentId'].to_s
      dept_id = nil if dept_id.empty?
      member_ids = Array(body['memberIds']).map(&:to_s).reject(&:empty?)
      member_ids << actor['id']
      member_ids = member_ids.uniq.select { |id| db['members'].any? { |m| m['id'] == id && !m['isOffboarded'] } }

      channel = {
        'id' => "ch-#{SecureRandom.hex(4)}",
        'kind' => 'channel',
        'name' => raw_name,
        'departmentId' => dept_id,
        'memberIds' => member_ids,
        'createdById' => actor['id'],
        'createdAt' => Time.now.utc.iso8601
      }
      db['chatChannels'] << channel
      add_audit(db, actor['name'], 'Created Chat Channel', "##{raw_name}", 'Chat')
      save_db(db)
      ws_hub&.broadcast_to_users(member_ids, { type: 'chat:channel_created', channelId: channel['id'] })
      json_response(res, 201, { ok: true, channel: serialize_channel(db, actor, channel) })
    end

    def self.handle_post_message(db, actor, req, res, ws_hub)
      body = parse_body(req)
      channel_id = body['channelId'].to_s
      text = body['body'].to_s.strip
      attachment_ids = Array(body['attachmentFileIds']).map(&:to_s).reject(&:empty?).uniq

      channel = db['chatChannels'].find { |c| c['id'] == channel_id }
      unless channel && can_access_channel?(actor, channel)
        json_response(res, 403, { error: 'Access Restricted: You cannot post to this channel.' })
        return
      end

      if text.empty? && attachment_ids.empty?
        json_response(res, 400, { error: 'Message text or Drive attachment is required.' })
        return
      end

      # Validate attached Drive files and grant view access to channel members
      valid_file_ids = []
      attachment_ids.each do |fid|
        file_rec = (db['driveFiles'] || []).find { |f| f['id'] == fid && !f['trashed'] }
        next unless file_rec && IskOrg::Drive.can_view?(db, actor, file_rec)

        valid_file_ids << fid
        file_rec['permissions'] ||= []
        (channel['memberIds'] || []).each do |mid|
          next if mid == actor['id']
          already = file_rec['permissions'].any? { |p| p['targetType'] == 'user' && p['targetId'] == mid }
          file_rec['permissions'] << { 'targetType' => 'user', 'targetId' => mid, 'level' => 'view' } unless already
        end
      end

      mention_ids = extract_mentions(db, text, body['mentionIds'])
      now = Time.now.utc.iso8601
      msg = {
        'id' => "cmsg-#{SecureRandom.hex(4)}",
        'channelId' => channel_id,
        'senderId' => actor['id'],
        'body' => text,
        'mentions' => mention_ids,
        'attachmentFileIds' => valid_file_ids,
        'meetRoomId' => body['meetRoomId'],
        'createdAt' => now
      }

      db['chatMessages'] << msg
      db['chatReadState']["#{channel_id}:#{actor['id']}"] = now

      # Notify mentioned members (in-app + live WS push)
      mention_ids.each do |mid|
        next if mid == actor['id']
        next unless (channel['memberIds'] || []).include?(mid) || channel['kind'] == 'channel'

        channel_label = case channel['kind']
                        when 'dm' then 'Direct Message'
                        when 'group' then channel['name']
                        else "##{channel['name']}"
                        end
        add_notification(
          db,
          mid,
          'chat_mention',
          "Mentioned by #{actor['name']} in #{channel_label}",
          text.empty? ? "#{actor['name']} shared a Drive file with you." : text[0, 140]
        )
      end

      save_db(db)

      recipients = (channel['memberIds'] || []).dup
      # Include President for group channels
      if channel['kind'] == 'channel'
        db['members'].each { |m| recipients << m['id'] if %w[president execom].include?(m['role']) && !m['isOffboarded'] }
      end
      recipients.uniq!

      ws_hub&.broadcast_to_users(recipients, {
        type: 'chat:message',
        channelId: channel_id,
        message: serialize_message(db, actor, msg)
      })

      json_response(res, 201, { ok: true, message: serialize_message(db, actor, msg) })
    end
  end
end
