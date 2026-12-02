# frozen_string_literal: true

require 'securerandom'
require 'time'

module IskOrg
  module Mail
    VALID_FOLDERS = %w[inbox sent drafts trash].freeze

    def self.ensure_collections(db)
      db['mailMessages'] ||= []
      db['mailStates'] ||= {}
    end

    def self.member_lookup(db, id)
      (db['members'] || []).find { |m| m['id'] == id }
    end

    def self.resolve_member_ids(db, list)
      Array(list).map do |entry|
        s = entry.to_s.strip
        next nil if s.empty?

        found = (db['members'] || []).find { |m| !m['isOffboarded'] && (m['id'] == s || m['email'].downcase == s.downcase) }
        found ? found['id'] : nil
      end.compact.uniq
    end

    def self.parse_recipient_inputs(db, member_input, external_input)
      member_ids = resolve_member_ids(db, member_input)
      external_emails = []
      invalid_tokens = []

      raw_items = external_input.is_a?(Array) ? external_input : external_input.to_s.split(/[,;\n]+/)
      raw_items.each do |raw|
        s = raw.to_s.strip
        next if s.empty?

        found = (db['members'] || []).find { |m| !m['isOffboarded'] && m['email'].to_s.downcase == s.downcase }
        if found
          member_ids << found['id'] unless member_ids.include?(found['id'])
        elsif s.match?(/\A[^@\s]+@[^@\s]+\.[^@\s]+\z/)
          email = s.downcase
          external_emails << email unless external_emails.include?(email)
        else
          invalid_tokens << s
        end
      end

      [member_ids.uniq, external_emails.uniq, invalid_tokens.uniq]
    end

    def self.serialize_attachments(db, actor, file_ids)
      Array(file_ids).map do |fid|
        f = (db['driveFiles'] || []).find { |df| df['id'] == fid && !df['trashed'] }
        next nil unless f

        {
          'id' => f['id'],
          'name' => f['name'],
          'kind' => f['kind'],
          'sizeBytes' => f['sizeBytes'],
          'canView' => IskOrg::Drive.can_view?(db, actor, f)
        }
      end.compact
    end

    def self.serialize_mail(db, actor, mail, user_state)
      sender = member_lookup(db, mail['fromId'])
      to_members = (mail['toIds'] || []).map { |id| member_lookup(db, id) }.compact
      cc_members = (mail['ccIds'] || []).map { |id| member_lookup(db, id) }.compact
      ext_to = (mail['externalTo'] || []).map { |email| { 'id' => nil, 'name' => email, 'email' => email, 'external' => true } }
      ext_cc = (mail['externalCc'] || []).map { |email| { 'id' => nil, 'name' => email, 'email' => email, 'external' => true } }

      mail.merge(
        'folder' => user_state['folder'],
        'read' => !!user_state['read'],
        'fromName' => sender ? sender['name'] : 'Unknown',
        'fromEmail' => sender ? sender['email'] : '',
        'fromInitials' => sender ? sender['avatarInitials'] : '?',
        'toList' => to_members.map { |m| { 'id' => m['id'], 'name' => m['name'], 'email' => m['email'], 'external' => false } } + ext_to,
        'ccList' => cc_members.map { |m| { 'id' => m['id'], 'name' => m['name'], 'email' => m['email'], 'external' => false } } + ext_cc,
        'externalTo' => mail['externalTo'] || [],
        'externalCc' => mail['externalCc'] || [],
        'attachments' => serialize_attachments(db, actor, mail['attachmentFileIds']),
        'snippet' => mail['body'].to_s.gsub(/\s+/, ' ').strip[0, 110]
      )
    end

    def self.folder_counts(db, actor_id)
      counts = { 'inboxUnread' => 0, 'inboxTotal' => 0, 'sentTotal' => 0, 'draftsTotal' => 0, 'trashTotal' => 0 }
      (db['mailMessages'] || []).each do |mail|
        st = db['mailStates']["#{mail['id']}:#{actor_id}"]
        next unless st

        case st['folder']
        when 'inbox'
          counts['inboxTotal'] += 1
          counts['inboxUnread'] += 1 unless st['read']
        when 'sent'
          counts['sentTotal'] += 1
        when 'drafts'
          counts['draftsTotal'] += 1
        when 'trash'
          counts['trashTotal'] += 1
        end
      end
      counts
    end

    def self.mount(server, ws_hub:)
      server.mount_proc '/api/mail' do |req, res|
        path = req.path.sub(%r{\A/api/mail}, '')
        method = req.request_method

        DB_MUTEX.synchronize do
          db = load_db
          ensure_collections(db)
          actor = find_actor(db, req)

          if actor.nil? || actor['isOffboarded']
            json_response(res, 403, { error: 'Access Revoked: Valid active account required for IskOrg Mail.' })
            next
          end

          if method == 'GET' && (path.empty? || path == '/')
            handle_list(db, actor, req, res)
          elsif method == 'POST' && path == '/send'
            handle_send(db, actor, req, res, ws_hub)
          elsif method == 'POST' && path == '/draft'
            handle_save_draft(db, actor, req, res)
          elsif path =~ %r{\A/([^/]+)\z}
            mail_id = Regexp.last_match(1)
            case method
            when 'GET' then handle_get(db, actor, mail_id, res)
            when 'PATCH' then handle_patch(db, actor, mail_id, req, res)
            when 'DELETE' then handle_delete(db, actor, mail_id, res)
            else json_response(res, 405, { error: 'Method not allowed' })
            end
          else
            json_response(res, 404, { error: 'Mail endpoint not found.' })
          end
        end
      end
    end

    def self.handle_list(db, actor, req, res)
      qp = WEBrick::HTTPUtils.parse_query(req.query_string.to_s)
      folder = qp['folder'].to_s
      folder = 'inbox' unless VALID_FOLDERS.include?(folder)
      query = qp['q'].to_s.strip.downcase

      items = db['mailMessages'].map do |mail|
        st = db['mailStates']["#{mail['id']}:#{actor['id']}"]
        next nil unless st && st['folder'] == folder

        ser = serialize_mail(db, actor, mail, st)
        unless query.empty?
          hay = "#{ser['subject']} #{ser['body']} #{ser['fromName']} #{ser['toList'].map { |t| t['name'] }.join(' ')}".downcase
          next nil unless hay.include?(query)
        end
        ser
      end.compact.sort_by { |m| m['updatedAt'].to_s }.reverse

      json_response(res, 200, {
        ok: true,
        folder: folder,
        counts: folder_counts(db, actor['id']),
        messages: items
      })
    end

    def self.handle_get(db, actor, mail_id, res)
      mail = db['mailMessages'].find { |m| m['id'] == mail_id }
      st = mail ? db['mailStates']["#{mail_id}:#{actor['id']}"] : nil
      if mail.nil? || st.nil?
        json_response(res, 404, { error: 'Mail message not found or access restricted.' })
        return
      end

      unless st['read']
        st['read'] = true
        save_db(db)
      end

      thread = db['mailMessages']
               .select { |m| m['threadId'] == mail['threadId'] && db['mailStates']["#{m['id']}:#{actor['id']}"] }
               .sort_by { |m| m['createdAt'].to_s }
               .map { |m| serialize_mail(db, actor, m, db['mailStates']["#{m['id']}:#{actor['id']}"]) }

      json_response(res, 200, {
        ok: true,
        message: serialize_mail(db, actor, mail, st),
        thread: thread,
        counts: folder_counts(db, actor['id'])
      })
    end

    def self.validate_and_share_attachments(db, actor, raw_ids, recipient_ids)
      valid = []
      Array(raw_ids).map(&:to_s).uniq.each do |fid|
        next if fid.empty?

        f = (db['driveFiles'] || []).find { |df| df['id'] == fid && !df['trashed'] }
        next unless f && IskOrg::Drive.can_view?(db, actor, f)

        valid << fid
        f['permissions'] ||= []
        recipient_ids.each do |rid|
          next if rid == actor['id']
          already = f['permissions'].any? { |p| p['targetType'] == 'user' && p['targetId'] == rid }
          f['permissions'] << { 'targetType' => 'user', 'targetId' => rid, 'level' => 'view' } unless already
        end
      end
      valid
    end

    def self.handle_save_draft(db, actor, req, res)
      body = parse_body(req)
      draft_id = body['draftId'].to_s
      to_ids, external_to, invalid_to = parse_recipient_inputs(db, body['toIds'], body['externalTo'])
      cc_ids, external_cc, invalid_cc = parse_recipient_inputs(db, body['ccIds'], body['externalCc'])
      invalid_all = (invalid_to + invalid_cc).uniq
      unless invalid_all.empty?
        json_response(res, 400, { error: "Invalid email address: #{invalid_all.join(', ')}" })
        return
      end
      subject = body['subject'].to_s.strip
      text = body['body'].to_s
      attachments = Array(body['attachmentFileIds']).map(&:to_s).reject(&:empty?).uniq
      now = Time.now.utc.iso8601

      if !draft_id.empty?
        existing = db['mailMessages'].find { |m| m['id'] == draft_id && m['fromId'] == actor['id'] && m['isDraft'] }
        if existing
          existing['toIds'] = to_ids
          existing['ccIds'] = cc_ids
          existing['externalTo'] = external_to
          existing['externalCc'] = external_cc
          existing['subject'] = subject.empty? ? '(No Subject)' : subject
          existing['body'] = text
          existing['attachmentFileIds'] = attachments
          existing['updatedAt'] = now
          save_db(db)
          st = db['mailStates']["#{existing['id']}:#{actor['id']}"]
          json_response(res, 200, { ok: true, message: serialize_mail(db, actor, existing, st), counts: folder_counts(db, actor['id']) })
          return
        end
      end

      mail_id = "mail-#{SecureRandom.hex(4)}"
      draft = {
        'id' => mail_id,
        'threadId' => body['threadId'].to_s.empty? ? "thr-#{SecureRandom.hex(4)}" : body['threadId'].to_s,
        'fromId' => actor['id'],
        'toIds' => to_ids,
        'ccIds' => cc_ids,
        'externalTo' => external_to,
        'externalCc' => external_cc,
        'subject' => subject.empty? ? '(No Subject)' : subject,
        'body' => text,
        'attachmentFileIds' => attachments,
        'inReplyToId' => body['inReplyToId'],
        'isDraft' => true,
        'createdAt' => now,
        'updatedAt' => now
      }

      db['mailMessages'].unshift(draft)
      db['mailStates']["#{mail_id}:#{actor['id']}"] = { 'folder' => 'drafts', 'read' => true }
      save_db(db)
      json_response(res, 201, { ok: true, message: serialize_mail(db, actor, draft, db['mailStates']["#{mail_id}:#{actor['id']}"]), counts: folder_counts(db, actor['id']) })
    end

    def self.handle_send(db, actor, req, res, ws_hub)
      body = parse_body(req)
      to_ids, external_to, invalid_to = parse_recipient_inputs(db, body['toIds'], body['externalTo'])
      raw_cc_ids, raw_ext_cc, invalid_cc = parse_recipient_inputs(db, body['ccIds'], body['externalCc'])
      cc_ids = raw_cc_ids - to_ids
      external_cc = raw_ext_cc - external_to
      invalid_all = (invalid_to + invalid_cc).uniq

      unless invalid_all.empty?
        json_response(res, 400, { error: "Invalid email address: #{invalid_all.join(', ')}" })
        return
      end

      all_recipients = (to_ids + cc_ids).uniq
      all_external = (external_to + external_cc).uniq

      if all_recipients.empty? && all_external.empty?
        json_response(res, 400, { error: 'At least one recipient (internal member or external email) is required.' })
        return
      end

      subject = body['subject'].to_s.strip
      subject = '(No Subject)' if subject.empty?
      text = body['body'].to_s.strip
      if text.empty?
        json_response(res, 400, { error: 'Email message body cannot be empty.' })
        return
      end

      now = Time.now.utc.iso8601
      attachments = validate_and_share_attachments(db, actor, body['attachmentFileIds'], all_recipients)

      in_reply_to_id = body['inReplyToId'].to_s
      parent_mail = in_reply_to_id.empty? ? nil : db['mailMessages'].find { |m| m['id'] == in_reply_to_id }
      thread_id = parent_mail ? parent_mail['threadId'] : "thr-#{SecureRandom.hex(4)}"

      draft_id = body['draftId'].to_s
      mail = nil
      if !draft_id.empty?
        mail = db['mailMessages'].find { |m| m['id'] == draft_id && m['fromId'] == actor['id'] && m['isDraft'] }
      end

      if mail
        mail['toIds'] = to_ids
        mail['ccIds'] = cc_ids
        mail['externalTo'] = external_to
        mail['externalCc'] = external_cc
        mail['subject'] = subject
        mail['body'] = text
        mail['attachmentFileIds'] = attachments
        mail['isDraft'] = false
        mail['updatedAt'] = now
      else
        mail = {
          'id' => "mail-#{SecureRandom.hex(4)}",
          'threadId' => thread_id,
          'fromId' => actor['id'],
          'toIds' => to_ids,
          'ccIds' => cc_ids,
          'externalTo' => external_to,
          'externalCc' => external_cc,
          'subject' => subject,
          'body' => text,
          'attachmentFileIds' => attachments,
          'inReplyToId' => in_reply_to_id.empty? ? nil : in_reply_to_id,
          'isDraft' => false,
          'createdAt' => now,
          'updatedAt' => now
        }
        db['mailMessages'].unshift(mail)
      end

      db['mailStates']["#{mail['id']}:#{actor['id']}"] = { 'folder' => 'sent', 'read' => true }

      all_recipients.each do |rid|
        # Preserve sender's own sent copy if sender included themselves
        unless rid == actor['id']
          db['mailStates']["#{mail['id']}:#{rid}"] = { 'folder' => 'inbox', 'read' => false }
        end

        add_notification(
          db,
          rid,
          'new_mail',
          "New Mail from #{actor['name']}: #{subject}",
          text[0, 120]
        ) unless rid == actor['id']
      end

      total_count = all_recipients.length + all_external.length
      ext_note = all_external.empty? ? '' : " (#{all_external.length} external)"
      add_audit(db, actor['name'], 'Sent Mail', "#{subject} → #{total_count} recipient(s)#{ext_note}", 'Mail')
      save_db(db)

      notify_targets = all_recipients.reject { |rid| rid == actor['id'] }
      ws_hub&.broadcast_to_users(notify_targets, {
        type: 'mail:new',
        mailId: mail['id'],
        subject: subject,
        fromName: actor['name']
      })

      st = db['mailStates']["#{mail['id']}:#{actor['id']}"]
      json_response(res, 201, {
        ok: true,
        message: serialize_mail(db, actor, mail, st),
        counts: folder_counts(db, actor['id'])
      })
    end

    def self.handle_patch(db, actor, mail_id, req, res)
      mail = db['mailMessages'].find { |m| m['id'] == mail_id }
      st = mail ? db['mailStates']["#{mail_id}:#{actor['id']}"] : nil
      if mail.nil? || st.nil?
        json_response(res, 404, { error: 'Mail message not found.' })
        return
      end

      body = parse_body(req)
      st['read'] = !!body['read'] if body.key?('read')
      if body.key?('folder') && VALID_FOLDERS.include?(body['folder'].to_s)
        st['folder'] = body['folder'].to_s
      end
      save_db(db)

      json_response(res, 200, {
        ok: true,
        message: serialize_mail(db, actor, mail, st),
        counts: folder_counts(db, actor['id'])
      })
    end

    def self.handle_delete(db, actor, mail_id, res)
      key = "#{mail_id}:#{actor['id']}"
      st = db['mailStates'][key]
      if st.nil?
        json_response(res, 404, { error: 'Mail message not found.' })
        return
      end

      if st['folder'] == 'trash'
        db['mailStates'].delete(key)
      else
        st['folder'] = 'trash'
      end
      save_db(db)
      json_response(res, 200, { ok: true, counts: folder_counts(db, actor['id']) })
    end
  end
end
