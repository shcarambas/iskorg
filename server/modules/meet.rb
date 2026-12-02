# frozen_string_literal: true

require 'securerandom'
require 'time'

module IskOrg
  module Meet
    def self.ensure_collections(db)
      db['meetRooms'] ||= []
    end

    def self.jitsi_domain
      d = ENV['JITSI_DOMAIN'].to_s.strip
      d.empty? ? 'meet.jit.si' : d
    end

    def self.can_access_room?(actor, room)
      return false if actor.nil? || actor['isOffboarded'] || room.nil?
      return true if %w[president execom].include?(actor['role'])
      return true if room['hostId'] == actor['id']
      return true if room['orgOpen']
      return true if (room['invitedIds'] || []).include?(actor['id'])
      return true if (room['participantIds'] || []).include?(actor['id'])

      false
    end

    def self.serialize_room(db, room)
      host = (db['members'] || []).find { |m| m['id'] == room['hostId'] }
      participants = (room['participantIds'] || []).map do |pid|
        m = (db['members'] || []).find { |x| x['id'] == pid }
        m ? { 'id' => m['id'], 'name' => m['name'], 'initials' => m['avatarInitials'], 'roleTitle' => m['roleTitle'] } : nil
      end.compact
      invited = (room['invitedIds'] || []).map do |iid|
        m = (db['members'] || []).find { |x| x['id'] == iid }
        m ? { 'id' => m['id'], 'name' => m['name'] } : nil
      end.compact

      room.merge(
        'hostName' => host ? host['name'] : 'Host',
        'participants' => participants,
        'invitedList' => invited,
        'jitsiDomain' => jitsi_domain
      )
    end

    def self.mount(server, ws_hub:)
      server.mount_proc '/api/meet' do |req, res|
        path = req.path.sub(%r{\A/api/meet}, '')
        method = req.request_method

        DB_MUTEX.synchronize do
          db = load_db
          ensure_collections(db)
          actor = find_actor(db, req)

          if actor.nil? || actor['isOffboarded']
            json_response(res, 403, { error: 'Access Revoked: Valid active account required for IskOrg Meet.' })
            next
          end

          if method == 'GET' && path == '/rooms'
            rooms = db['meetRooms']
                    .select { |r| can_access_room?(actor, r) }
                    .sort_by { |r| r['createdAt'].to_s }
                    .reverse
                    .map { |r| serialize_room(db, r) }
            json_response(res, 200, { ok: true, jitsiDomain: jitsi_domain, rooms: rooms })
          elsif method == 'POST' && path == '/rooms'
            handle_create_room(db, actor, req, res, ws_hub)
          elsif path =~ %r{\A/rooms/([^/]+)/join\z} && method == 'POST'
            handle_join(db, actor, Regexp.last_match(1), res, ws_hub)
          elsif path =~ %r{\A/rooms/([^/]+)/chat\z} && method == 'POST'
            handle_room_chat(db, actor, Regexp.last_match(1), req, res, ws_hub)
          elsif path =~ %r{\A/rooms/([^/]+)/end\z} && method == 'POST'
            handle_end_room(db, actor, Regexp.last_match(1), res, ws_hub)
          elsif path =~ %r{\A/rooms/([^/]+)\z} && method == 'GET'
            room_key = Regexp.last_match(1)
            room = db['meetRooms'].find { |r| r['id'] == room_key || r['code'] == room_key }
            if room.nil?
              json_response(res, 404, { error: 'Meeting room not found.' })
              next
            end
            unless can_access_room?(actor, room)
              json_response(res, 403, { error: 'Access Restricted: You are not invited to this meeting room.' })
              next
            end
            json_response(res, 200, { ok: true, room: serialize_room(db, room) })
          else
            json_response(res, 404, { error: 'Meet endpoint not found.' })
          end
        end
      end
    end

    def self.handle_create_room(db, actor, req, res, ws_hub)
      body = parse_body(req)
      title = body['title'].to_s.strip
      channel_id = body['channelId'].to_s
      event_id = body['eventId'].to_s
      invited_ids = Array(body['invitedIds']).map(&:to_s).reject(&:empty?)
      org_open = !!body['orgOpen']

      channel = channel_id.empty? ? nil : (db['chatChannels'] || []).find { |c| c['id'] == channel_id }
      if channel
        unless IskOrg::Chat.can_access_channel?(actor, channel)
          json_response(res, 403, { error: 'Access Restricted: You cannot start a Meet for this channel.' })
          return
        end
        invited_ids = (invited_ids + (channel['memberIds'] || [])).uniq
        title = "Meet: #{channel['kind'] == 'dm' ? 'Direct Sync' : "##{channel['name']}"}" if title.empty?
      end

      ev = event_id.empty? ? nil : (db['events'] || []).find { |e| e['id'] == event_id }
      if ev
        title = "#{ev['title']} — Sync" if title.empty?
        org_open = true
      end

      title = "#{actor['name']}'s IskOrg Sync" if title.empty?
      invited_ids << actor['id']
      invited_ids = invited_ids.uniq.select { |id| db['members'].any? { |m| m['id'] == id && !m['isOffboarded'] } }

      code = "upd-#{SecureRandom.hex(3)}"
      now = Time.now.utc.iso8601
      room = {
        'id' => "meet-#{SecureRandom.hex(4)}",
        'code' => code,
        'title' => title,
        'hostId' => actor['id'],
        'channelId' => channel ? channel['id'] : nil,
        'eventId' => ev ? ev['id'] : nil,
        'invitedIds' => invited_ids,
        'participantIds' => [actor['id']],
        'orgOpen' => org_open,
        'jitsiRoomName' => "IskOrg-UPDiliman-#{code}",
        'status' => 'active',
        'messages' => [
          {
            'id' => "mm-#{SecureRandom.hex(3)}",
            'senderId' => actor['id'],
            'senderName' => actor['name'],
            'body' => "#{actor['name']} started the meeting room.",
            'createdAt' => now
          }
        ],
        'createdAt' => now,
        'endedAt' => nil
      }

      db['meetRooms'].unshift(room)

      # Post invite card in linked Chat channel
      if channel
        cmsg = {
          'id' => "cmsg-#{SecureRandom.hex(4)}",
          'channelId' => channel['id'],
          'senderId' => actor['id'],
          'body' => "Started a video meeting: #{title} (Join code: #{code})",
          'mentions' => [],
          'attachmentFileIds' => [],
          'meetRoomId' => room['id'],
          'createdAt' => now
        }
        db['chatMessages'] ||= []
        db['chatMessages'] << cmsg
        ws_hub&.broadcast_to_users(invited_ids, {
          type: 'chat:message',
          channelId: channel['id'],
          message: IskOrg::Chat.serialize_message(db, actor, cmsg)
        })
      end

      # Notify invited members
      notify_ids = invited_ids.reject { |id| id == actor['id'] }
      notify_ids.each do |mid|
        add_notification(
          db,
          mid,
          'meet_invite',
          "Meeting Invite from #{actor['name']}",
          "#{title} · Code: #{code}"
        )
      end

      add_audit(db, actor['name'], 'Started Meet Room', "#{title} (#{code})", 'Meet')
      save_db(db)

      ws_hub&.broadcast_to_users(notify_ids, { type: 'meet:invite', room: serialize_room(db, room) })
      json_response(res, 201, { ok: true, room: serialize_room(db, room) })
    end

    def self.handle_join(db, actor, room_key, res, ws_hub)
      room = db['meetRooms'].find { |r| r['id'] == room_key || r['code'] == room_key }
      if room.nil?
        json_response(res, 404, { error: 'Meeting room not found.' })
        return
      end
      unless can_access_room?(actor, room)
        json_response(res, 403, { error: 'Access Restricted: You are not invited to join this meeting.' })
        return
      end

      room['participantIds'] ||= []
      room['participantIds'] << actor['id'] unless room['participantIds'].include?(actor['id'])
      save_db(db)

      ser = serialize_room(db, room)
      ws_hub&.broadcast_to_room("meet:#{room['id']}", { type: 'meet:update', room: ser })
      json_response(res, 200, { ok: true, room: ser })
    end

    def self.handle_room_chat(db, actor, room_id, req, res, ws_hub)
      room = db['meetRooms'].find { |r| r['id'] == room_id }
      if room.nil?
        json_response(res, 404, { error: 'Meeting room not found.' })
        return
      end
      unless can_access_room?(actor, room)
        json_response(res, 403, { error: 'Access Restricted.' })
        return
      end

      body = parse_body(req)
      text = body['body'].to_s.strip
      if text.empty?
        json_response(res, 400, { error: 'Message cannot be empty.' })
        return
      end

      msg = {
        'id' => "mm-#{SecureRandom.hex(4)}",
        'senderId' => actor['id'],
        'senderName' => actor['name'],
        'body' => text,
        'createdAt' => Time.now.utc.iso8601
      }
      room['messages'] ||= []
      room['messages'] << msg
      save_db(db)

      ws_hub&.broadcast_to_room("meet:#{room['id']}", { type: 'meet:chat', roomId: room['id'], message: msg })
      json_response(res, 201, { ok: true, message: msg })
    end

    def self.handle_end_room(db, actor, room_id, res, ws_hub)
      room = db['meetRooms'].find { |r| r['id'] == room_id }
      if room.nil?
        json_response(res, 404, { error: 'Meeting room not found.' })
        return
      end
      unless room['hostId'] == actor['id'] || %w[president execom].include?(actor['role'])
        json_response(res, 403, { error: 'Only the meeting host or President can end this meeting.' })
        return
      end

      room['status'] = 'ended'
      room['endedAt'] = Time.now.utc.iso8601
      add_audit(db, actor['name'], 'Ended Meet Room', room['title'], 'Meet')
      save_db(db)

      ser = serialize_room(db, room)
      ws_hub&.broadcast_to_room("meet:#{room['id']}", { type: 'meet:update', room: ser })
      json_response(res, 200, { ok: true, room: ser })
    end
  end
end
