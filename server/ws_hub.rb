# frozen_string_literal: true

require 'socket'
require 'digest/sha1'
require 'base64'
require 'json'

module IskOrg
  class WsHub
    GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'

    attr_reader :port

    def initialize(port:, db_loader:)
      @port = port
      @db_loader = db_loader
      @clients = {} # socket => { actor_id:, mutex:, rooms: [] }
      @lock = Mutex.new
      @server = nil
    end

    def start
      @server = TCPServer.new('127.0.0.1', @port)
      Thread.new do
        loop do
          client = @server.accept
          Thread.new(client) { |sock| handle_client(sock) }
        end
      end
      true
    rescue StandardError => e
      warn "WsHub start warning: #{e.message}"
      false
    end

    def broadcast_to_users(user_ids, payload)
      target_set = user_ids.map(&:to_s)
      json = JSON.generate(payload)
      snapshot = @lock.synchronize { @clients.select { |_s, meta| target_set.include?(meta[:actor_id]) } }
      snapshot.each { |sock, meta| send_text_safe(sock, meta[:mutex], json) }
    end

    def broadcast_to_room(room_name, payload, exclude_sock: nil)
      json = JSON.generate(payload)
      snapshot = @lock.synchronize do
        @clients.select do |sock, meta|
          meta[:rooms].include?(room_name) && (exclude_sock.nil? || sock != exclude_sock)
        end
      end
      snapshot.each { |sock, meta| send_text_safe(sock, meta[:mutex], json) }
    end

    def room_members(room_name)
      @lock.synchronize do
        @clients.values
                .select { |meta| meta[:rooms].include?(room_name) }
                .map { |meta| { 'id' => meta[:actor_id], 'name' => meta[:actor_name], 'initials' => meta[:actor_initials] } }
                .uniq { |u| u['id'] }
      end
    end

    def broadcast_all(payload)
      json = JSON.generate(payload)
      snapshot = @lock.synchronize { @clients.dup }
      snapshot.each { |sock, meta| send_text_safe(sock, meta[:mutex], json) }
    end

    private

    def handle_client(sock)
      request_line = sock.gets("\r\n")
      return sock.close if request_line.nil?

      headers = {}
      while (line = sock.gets("\r\n"))
        break if line == "\r\n"

        k, v = line.split(':', 2)
        headers[k.strip.downcase] = v.strip if k && v
      end

      actor_id = extract_actor_id(request_line)
      key = headers['sec-websocket-key']

      db = @db_loader.call
      actor = (db['members'] || []).find { |m| m['id'] == actor_id && !m['isOffboarded'] }

      if key.nil? || actor.nil?
        sock.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n")
        sock.close
        return
      end

      accept = Base64.strict_encode64(Digest::SHA1.digest("#{key}#{GUID}"))
      sock.write(
        "HTTP/1.1 101 Switching Protocols\r\n" \
        "Upgrade: websocket\r\n" \
        "Connection: Upgrade\r\n" \
        "Sec-WebSocket-Accept: #{accept}\r\n\r\n"
      )

      client_mutex = Mutex.new
      @lock.synchronize do
        @clients[sock] = {
          actor_id: actor['id'],
          actor_name: actor['name'],
          actor_initials: actor['avatarInitials'],
          mutex: client_mutex,
          rooms: []
        }
      end

      send_text_safe(sock, client_mutex, JSON.generate({ type: 'ws:connected', actorId: actor['id'] }))

      while (frame = read_frame(sock))
        opcode, payload = frame
        case opcode
        when 0x8 # Close
          break
        when 0x9 # Ping
          send_frame_raw(sock, client_mutex, 0xA, payload)
        when 0x1 # Text
          handle_incoming_message(sock, actor, payload)
        end
      end
    rescue StandardError
      # Client disconnected
    ensure
      left_rooms = @lock.synchronize do
        meta = @clients.delete(sock)
        meta ? meta[:rooms].dup : []
      end
      left_rooms.each { |r| emit_room_presence(r) }
      sock.close rescue nil
    end

    def emit_room_presence(room)
      return unless room.start_with?('doc:')

      file_id = room.sub(/\Adoc:/, '')
      broadcast_to_room(room, {
        type: 'doc:presence',
        fileId: file_id,
        users: room_members(room)
      })
    end

    def extract_actor_id(request_line)
      path_part = request_line.split(' ')[1].to_s
      return nil unless path_part.include?('?')

      query = path_part.split('?', 2)[1]
      query.split('&').each do |pair|
        k, v = pair.split('=', 2)
        return v if k == 'actorId'
      end
      nil
    end

    def handle_incoming_message(sock, actor, raw)
      msg = JSON.parse(raw)
      case msg['type']
      when 'room:join'
        room = msg['room'].to_s
        return if room.empty?

        if room.start_with?('doc:')
          file_id = room.sub(/\Adoc:/, '')
          db = @db_loader.call
          file_rec = (db['driveFiles'] || []).find { |f| f['id'] == file_id && !f['trashed'] }
          return unless file_rec && defined?(IskOrg::Drive) && IskOrg::Drive.can_view?(db, actor, file_rec)
        elsif room.start_with?('meet:')
          room_id = room.sub(/\Ameet:/, '')
          db = @db_loader.call
          mroom = (db['meetRooms'] || []).find { |r| r['id'] == room_id }
          return unless mroom && defined?(IskOrg::Meet) && IskOrg::Meet.can_access_room?(actor, mroom)
        end

        @lock.synchronize do
          meta = @clients[sock]
          meta[:rooms] << room if meta && !meta[:rooms].include?(room)
        end
        emit_room_presence(room)
      when 'room:leave'
        room = msg['room'].to_s
        @lock.synchronize do
          meta = @clients[sock]
          meta[:rooms].delete(room) if meta
        end
        emit_room_presence(room)
      when 'doc:cursor'
        file_id = msg['fileId'].to_s
        room = "doc:#{file_id}"
        return if file_id.empty?

        broadcast_to_room(room, {
          type: 'doc:cursor',
          fileId: file_id,
          actorId: actor['id'],
          actorName: actor['name'],
          actorInitials: actor['avatarInitials'],
          range: msg['range']
        }, exclude_sock: sock)
      when 'doc:delta'
        file_id = msg['fileId'].to_s
        room = "doc:#{file_id}"
        return if file_id.empty?

        db = @db_loader.call
        file_rec = (db['driveFiles'] || []).find { |f| f['id'] == file_id && !f['trashed'] }
        return unless file_rec && defined?(IskOrg::Drive) && IskOrg::Drive.can_edit?(db, actor, file_rec)

        broadcast_to_room(room, {
          type: 'doc:delta',
          fileId: file_id,
          actorId: actor['id'],
          actorName: actor['name'],
          delta: msg['delta']
        }, exclude_sock: sock)
      when 'chat:typing'
        channel_id = msg['channelId'].to_s
        return if channel_id.empty?

        db = @db_loader.call
        channel = (db['chatChannels'] || []).find { |c| c['id'] == channel_id }
        return unless channel && (channel['memberIds'] || []).include?(actor['id'])

        recipients = (channel['memberIds'] || []).reject { |id| id == actor['id'] }
        broadcast_to_users(recipients, {
          type: 'chat:typing',
          channelId: channel_id,
          senderId: actor['id'],
          senderName: actor['name']
        })
      end
    rescue JSON::ParserError
      nil
    end

    def read_frame(sock)
      head = sock.read(2)
      return nil if head.nil? || head.bytesize < 2

      b1, b2 = head.bytes
      opcode = b1 & 0x0f
      masked = (b2 & 0x80) != 0
      len = b2 & 0x7f

      if len == 126
        ext = sock.read(2)
        return nil if ext.nil? || ext.bytesize < 2

        len = ext.unpack1('n')
      elsif len == 127
        ext = sock.read(8)
        return nil if ext.nil? || ext.bytesize < 8

        len = ext.unpack1('Q>')
      end

      mask = masked ? sock.read(4)&.bytes : nil
      return nil if masked && (mask.nil? || mask.length < 4)

      payload = len > 0 ? sock.read(len) : ''.b
      return nil if payload.nil? || payload.bytesize < len

      if masked
        unmasked = payload.bytes.each_with_index.map { |byte, idx| byte ^ mask[idx % 4] }
        payload = unmasked.pack('C*')
      end

      [opcode, payload.force_encoding('UTF-8')]
    end

    def send_text_safe(sock, mutex, text)
      send_frame_raw(sock, mutex, 0x1, text)
    end

    def send_frame_raw(sock, mutex, opcode, data)
      bytes = data.to_s.b
      len = bytes.bytesize
      header = if len < 126
                 [0x80 | opcode, len].pack('CC')
               elsif len <= 65_535
                 [0x80 | opcode, 126, len].pack('CCn')
               else
                 [0x80 | opcode, 127, len].pack('CCQ>')
               end
      mutex.synchronize do
        sock.write(header + bytes)
      end
    rescue StandardError
      nil
    end
  end
end
