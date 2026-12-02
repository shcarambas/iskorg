#!/usr/bin/env ruby
# frozen_string_literal: true

require 'webrick'
require 'json'
require 'fileutils'
require 'securerandom'
require 'time'
require 'digest'

$stdout.sync = true

# Enable PATCH and DELETE on WEBrick mount_proc handlers in Ruby 2.6
WEBrick::HTTPServlet::ProcHandler.class_eval do
  alias_method :do_PATCH, :do_GET unless method_defined?(:do_PATCH)
  alias_method :do_DELETE, :do_GET unless method_defined?(:do_DELETE)
end

ROOT_DIR = File.expand_path(__dir__)
PUBLIC_DIR = File.join(ROOT_DIR, 'public')
SEED_PATH = File.join(ROOT_DIR, 'data', 'seed.json')
DATA_DIR = ENV['DATA_DIR'] && !ENV['DATA_DIR'].empty? ? File.expand_path(ENV['DATA_DIR']) : File.join(ROOT_DIR, 'data')
DB_PATH = File.join(DATA_DIR, 'db.json')

FileUtils.mkdir_p(DATA_DIR)
FileUtils.cp(SEED_PATH, DB_PATH) unless File.exist?(DB_PATH)

DB_MUTEX = Mutex.new

def load_db
  raw = File.read(DB_PATH, encoding: 'UTF-8')
  data = JSON.parse(raw)
  data['accessGrants'] ||= []
  data['orgApplications'] ||= []
  data['passwordResets'] ||= {}
  data['memberSchedules'] ||= []
  data['driveFolders'] ||= []
  data['driveFiles'] ||= []
  data['chatChannels'] ||= []
  data['chatMessages'] ||= []
  data['chatReadState'] ||= {}
  data['docContents'] ||= {}
  data['mailMessages'] ||= []
  data['mailStates'] ||= {}
  data['meetRooms'] ||= []
  data['sheetWorkbooks'] ||= {}
  data['slideDecks'] ||= {}
  data
end

def save_db(data)
  File.write(DB_PATH, JSON.pretty_generate(data), encoding: 'UTF-8')
end

def json_response(res, status, payload)
  res.status = status
  res['Content-Type'] = 'application/json; charset=utf-8'
  res['Cache-Control'] = 'no-store'
  res.body = JSON.generate(payload)
end

def parse_body(req)
  return {} if req.body.nil? || req.body.strip.empty?

  JSON.parse(req.body)
rescue JSON::ParserError
  {}
end

def find_actor(db, req)
  actor_id = req['X-Actor-Id'] || req['x-actor-id']
  db['members'].find { |m| m['id'] == actor_id }
end

def org_leader?(actor)
  !actor.nil? && !actor['isOffboarded'] && %w[president execom].include?(actor['role'])
end

def add_audit(db, actor_name, action, target, category)
  db['auditLogs'] ||= []
  db['auditLogs'].unshift({
    'id' => "al-#{SecureRandom.hex(4)}",
    'timestamp' => Time.now.utc.iso8601,
    'actorName' => actor_name,
    'action' => action,
    'target' => target,
    'category' => category
  })
  db['auditLogs'] = db['auditLogs'].first(50)
end

def add_notification(db, recipient_id, type, title, message)
  db['notifications'] ||= []
  notif = {
    'id' => "n-#{SecureRandom.hex(4)}",
    'recipientId' => recipient_id,
    'type' => type,
    'title' => title,
    'message' => message,
    'createdAt' => Time.now.utc.iso8601,
    'read' => false
  }
  db['notifications'].unshift(notif)
  if defined?(WS_HUB) && WS_HUB
    WS_HUB.broadcast_to_users([recipient_id], { type: 'notif:new', notification: notif })
  end
  notif
end

host = ENV['HOST'] && !ENV['HOST'].empty? ? ENV['HOST'] : '0.0.0.0'
port = (ENV['PORT'] || 4173).to_i
ws_port = (ENV['WS_PORT'] || 4174).to_i
ws_enabled = ENV['DISABLE_WS'] != '1' && ENV['RENDER'].nil?

MIME_TYPES = {
  '.html' => 'text/html; charset=utf-8',
  '.css' => 'text/css; charset=utf-8',
  '.js' => 'application/javascript; charset=utf-8',
  '.json' => 'application/json; charset=utf-8',
  '.svg' => 'image/svg+xml',
  '.png' => 'image/png',
  '.ico' => 'image/x-icon'
}.freeze

server = WEBrick::HTTPServer.new(
  Port: port,
  BindAddress: host,
  AccessLog: [],
  Logger: WEBrick::Log.new($stdout, WEBrick::Log::WARN)
)

server.mount_proc '/' do |req, res|
  if req.path.start_with?('/api/')
    json_response(res, 404, { error: "API endpoint not found: #{req.path}" })
    next
  end

  req_path = req.path == '/' ? '/index.html' : req.path
  safe_rel = req_path.sub(%r{\A/+}, '')
  full_path = File.expand_path(safe_rel, PUBLIC_DIR)

  if !full_path.start_with?(PUBLIC_DIR) || !File.file?(full_path)
    full_path = File.join(PUBLIC_DIR, 'index.html')
  end

  ext = File.extname(full_path).downcase
  bytes = File.binread(full_path)
  res.status = 200
  res['Content-Type'] = MIME_TYPES[ext] || 'application/octet-stream'
  res['Content-Length'] = bytes.bytesize.to_s
  res['Cache-Control'] = 'no-store'
  res.body = bytes
end

server.mount_proc '/api/health' do |_req, res|
  json_response(res, 200, { ok: true, time: Time.now.utc.iso8601 })
end

server.mount_proc '/api/state' do |req, res|
  if req.request_method != 'GET'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  DB_MUTEX.synchronize do
    db = load_db
    json_response(res, 200, db)
  end
end

server.mount_proc '/api/reset' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  DB_MUTEX.synchronize do
    FileUtils.cp(SEED_PATH, DB_PATH)
    db = load_db
    json_response(res, 200, db)
  end
end

server.mount_proc '/api/login' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  email = body['email'].to_s.strip.downcase
  member_id = body['memberId'].to_s.strip
  password = body['password'].to_s
  sso = body['sso'] == true

  DB_MUTEX.synchronize do
    db = load_db
    member = if !member_id.empty?
               db['members'].find { |m| m['id'] == member_id }
             else
               db['members'].find { |m| m['email'].downcase == email }
             end

    if member.nil?
      json_response(res, 401, { error: 'Invalid university email or unrecognized IskOrg ABAM account.' })
    elsif member['isOffboarded']
      json_response(res, 403, {
        error: 'Access Revoked: This alumni account was offboarded and no longer has active org permissions.',
        code: 'ACCOUNT_REVOKED',
        member: member
      })
    elsif member_id.empty? && !sso
      expected_ok = if member['passwordHash'] && !member['passwordHash'].to_s.empty?
                      Digest::SHA256.hexdigest(password) == member['passwordHash']
                    else
                      password == 'upd-2027'
                    end
      if expected_ok
        json_response(res, 200, { ok: true, member: member })
      else
        json_response(res, 401, { error: 'Incorrect password. Use "Forgot password?" to reset it.' })
      end
    else
      json_response(res, 200, { ok: true, member: member })
    end
  end
end

server.mount_proc '/api/password-reset/request' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  email = body['email'].to_s.strip.downcase

  if email.empty?
    json_response(res, 400, { error: 'Please enter your UP Mail address.' })
    next
  end

  DB_MUTEX.synchronize do
    db = load_db
    member = db['members'].find { |m| m['email'].to_s.downcase == email }
    if member.nil?
      json_response(res, 404, { error: 'No IskOrg account found for that UP Mail address.' })
      next
    end
    if member['isOffboarded']
      json_response(res, 403, { error: 'This alumni account was offboarded and cannot reset its password.' })
      next
    end

    code = rand(100_000..999_999).to_s
    db['passwordResets'] ||= {}
    db['passwordResets'][member['id']] = {
      'code' => code,
      'expiresAt' => (Time.now + 900).utc.iso8601
    }
    add_audit(db, member['name'], 'Requested Password Reset', member['email'], 'Auth')
    save_db(db)
    json_response(res, 200, {
      ok: true,
      email: member['email'],
      memberName: member['name'],
      demoCode: code
    })
  end
end

server.mount_proc '/api/password-reset/confirm' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  email = body['email'].to_s.strip.downcase
  code = body['code'].to_s.strip
  new_password = body['newPassword'].to_s

  if email.empty? || code.empty? || new_password.empty?
    json_response(res, 400, { error: 'UP Mail, reset code, and new password are required.' })
    next
  end

  if new_password.length < 6
    json_response(res, 400, { error: 'New password must be at least 6 characters.' })
    next
  end

  DB_MUTEX.synchronize do
    db = load_db
    member = db['members'].find { |m| m['email'].to_s.downcase == email }
    if member.nil?
      json_response(res, 404, { error: 'No IskOrg account found for that UP Mail address.' })
      next
    end
    if member['isOffboarded']
      json_response(res, 403, { error: 'This alumni account was offboarded and cannot reset its password.' })
      next
    end

    entry = (db['passwordResets'] || {})[member['id']]
    if entry.nil? || entry['code'].to_s != code
      json_response(res, 400, { error: 'Invalid reset code. Please check the code and try again.' })
      next
    end

    if Time.parse(entry['expiresAt'].to_s) <= Time.now
      json_response(res, 400, { error: 'Reset code has expired. Please request a new code.' })
      next
    end

    member['passwordHash'] = Digest::SHA256.hexdigest(new_password)
    db['passwordResets'].delete(member['id'])
    add_audit(db, member['name'], 'Reset Account Password', member['email'], 'Auth')
    save_db(db)
    json_response(res, 200, {
      ok: true,
      message: 'Password reset successfully. You can now sign in with your new password.'
    })
  end
end

server.mount_proc '/api/org-applications' do |req, res|
  if req.request_method == 'GET'
    qp = WEBrick::HTTPUtils.parse_query(req.query_string.to_s)
    q = qp['q'].to_s.strip.downcase
    DB_MUTEX.synchronize do
      db = load_db
      apps = (db['orgApplications'] || []).select do |a|
        q.empty? ||
          a['id'].to_s.downcase == q ||
          a['presidentEmail'].to_s.downcase == q ||
          a['orgName'].to_s.downcase.include?(q) ||
          a['shortName'].to_s.downcase == q
      end.map do |a|
        {
          'id' => a['id'],
          'orgName' => a['orgName'],
          'shortName' => a['shortName'],
          'campus' => a['campus'],
          'academicYear' => a['academicYear'],
          'category' => a['category'],
          'presidentName' => a['presidentName'],
          'presidentEmail' => a['presidentEmail'],
          'status' => a['status'],
          'submittedAt' => a['submittedAt'],
          'resolvedBy' => a['resolvedBy'],
          'resolvedAt' => a['resolvedAt']
        }
      end
      json_response(res, 200, { ok: true, applications: apps })
    end
    next
  end

  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  org_name = body['orgName'].to_s.strip
  short_name = body['shortName'].to_s.strip
  campus = body['campus'].to_s.strip
  academic_year = body['academicYear'].to_s.strip
  category = body['category'].to_s.strip
  pres_name = body['presidentName'].to_s.strip
  pres_email = body['presidentEmail'].to_s.strip.downcase
  purpose = body['purpose'].to_s.strip

  if org_name.empty? || pres_name.empty? || pres_email.empty?
    json_response(res, 400, { error: 'Organization name, president name, and UP Mail are required.' })
    next
  end

  unless pres_email.match?(/\A[^@\s]+@up\.edu\.ph\z/i)
    json_response(res, 400, { error: 'President email must be a valid @up.edu.ph UP Mail address.' })
    next
  end

  DB_MUTEX.synchronize do
    db = load_db
    app_record = {
      'id' => "orgapp-#{SecureRandom.hex(3)}",
      'orgName' => org_name,
      'shortName' => short_name.empty? ? org_name.split.map { |w| w[0] }.join.upcase[0, 6] : short_name,
      'campus' => campus.empty? ? 'UP Diliman' : campus,
      'academicYear' => academic_year.empty? ? (db.dig('organization', 'academicYear') || 'AY 2026–2027') : academic_year,
      'category' => category.empty? ? 'Academic' : category,
      'presidentName' => pres_name,
      'presidentEmail' => pres_email,
      'purpose' => purpose,
      'status' => 'Pending Review',
      'submittedAt' => Time.now.utc.iso8601
    }

    db['orgApplications'] ||= []
    db['orgApplications'].unshift(app_record)
    add_audit(db, pres_name, 'Submitted Org Access Application', "#{org_name} (#{pres_email})", 'Registration')
    save_db(db)
    json_response(res, 201, { ok: true, application: app_record, state: db })
  end
end

server.mount_proc '/api/org-applications/resolve' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded'] || !org_leader?(actor)
      json_response(res, 403, { error: 'Only the President can review organization access applications.' })
      next
    end

    app_record = (db['orgApplications'] || []).find { |a| a['id'] == body['applicationId'] }
    if app_record.nil?
      json_response(res, 404, { error: 'Application not found.' })
      next
    end

    decision = body['decision'] == 'Approved' ? 'Approved' : 'Declined'
    app_record['status'] = decision
    app_record['resolvedBy'] = actor['name']
    app_record['resolvedAt'] = Time.now.utc.iso8601

    add_audit(db, actor['name'], "#{decision} Org Access Application", app_record['orgName'], 'Registration')
    save_db(db)
    json_response(res, 200, { ok: true, application: app_record, state: db })
  end
end

server.mount_proc '/api/members' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end

    unless org_leader?(actor) || actor['role'] == 'dept_president'
      json_response(res, 403, { error: 'Only the President and Assistant Vice Presidents (AVPs) can add members.' })
      next
    end

    name = body['name'].to_s.strip
    email = body['email'].to_s.strip.downcase
    role_title = body['roleTitle'].to_s.strip
    batch = body['batch'].to_s.strip

    if name.empty? || email.empty?
      json_response(res, 400, { error: 'Member name and UP Mail are required.' })
      next
    end

    unless email.match?(/\A[^@\s]+@up\.edu\.ph\z/i)
      json_response(res, 400, { error: 'Email must be a valid @up.edu.ph UP Mail address.' })
      next
    end

    if db['members'].any? { |m| m['email'].to_s.downcase == email }
      json_response(res, 400, { error: "A member with UP Mail #{email} is already registered." })
      next
    end

    requested_role = body['role'].to_s.strip
    role = if org_leader?(actor) && %w[dept_president member].include?(requested_role)
             requested_role
           else
             'member'
           end

    department_id = if org_leader?(actor)
                      body['departmentId'].to_s.strip
                    else
                      actor['departmentId'].to_s.strip
                    end

    unless db['departments'].any? { |d| d['id'] == department_id }
      json_response(res, 400, { error: 'Valid department is required.' })
      next
    end

    initials = name.split.map { |w| w[0] }.join.upcase[0, 2]
    initials = 'MB' if initials.empty?
    dept = db['departments'].find { |d| d['id'] == department_id }

    member = {
      'id' => "u-#{SecureRandom.hex(3)}",
      'name' => name,
      'email' => email,
      'avatarInitials' => initials,
      'role' => role,
      'roleTitle' => role_title.empty? ? (role == 'dept_president' ? "Assistant Vice President for #{dept['name']}" : "#{dept['shortName']} Member") : role_title,
      'departmentId' => department_id,
      'batch' => batch.empty? ? 'Batch 2028 · BS Business Administration' : batch,
      'joinedYear' => db.dig('organization', 'academicYear') || 'AY 2026–2027',
      'isOffboarded' => false,
      'offboardedAt' => nil
    }

    db['members'] << member
    add_audit(db, actor['name'], 'Added Member via UP Mail', "#{name} (#{email}) -> #{dept['shortName']}", 'RBAC')
    add_notification(
      db,
      member['id'],
      'welcome',
      'Added to IskOrg Workspace',
      "#{actor['name']} linked your UP Mail (#{email}) to #{dept['name']}."
    )
    save_db(db)
    json_response(res, 201, { ok: true, member: member, state: db })
  end
end

server.mount_proc '/api/members/profile' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end

    if body.key?('nickname')
      nick = body['nickname'].to_s.strip
      actor['nickname'] = nick.empty? ? nil : nick[0, 32]
    end

    if body.key?('presenceStatus')
      status = body['presenceStatus'].to_s.strip
      unless %w[active busy away offline].include?(status)
        json_response(res, 400, { error: 'Presence status must be active, busy, away, or offline.' })
        next
      end
      actor['presenceStatus'] = status
    end

    if body.key?('customStatus')
      custom_status = body['customStatus'].to_s.strip
      actor['customStatus'] = custom_status.empty? ? nil : custom_status[0, 60]
    end

    if body.key?('darkMode')
      actor['darkMode'] = body['darkMode'] == true
    end

    if body.key?('customBgColor')
      bg = body['customBgColor'].to_s.strip
      if bg.empty?
        actor['customBgColor'] = nil
      elsif bg.match?(/\A#[0-9a-fA-F]{6}\z/)
        actor['customBgColor'] = bg
      else
        json_response(res, 400, { error: 'Background color must be a valid hex color (e.g. #fdfbfb).' })
        next
      end
    end

    if body.key?('avatarUrl')
      avatar = body['avatarUrl'].to_s.strip
      if avatar.empty?
        actor['avatarUrl'] = nil
      elsif avatar.start_with?('data:image/') && avatar.bytesize <= 1_000_000
        actor['avatarUrl'] = avatar
      else
        json_response(res, 400, { error: 'Invalid photo format or file too large (max ~1MB).' })
        next
      end
    end

    save_db(db)
    json_response(res, 200, { ok: true, member: actor, state: db })
  end
end

server.mount_proc '/api/schedules' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end

    requested_member_id = body['memberId'].to_s.strip
    target_member = if requested_member_id.empty? || requested_member_id == actor['id']
                      actor
                    else
                      m = db['members'].find { |u| u['id'] == requested_member_id && !u['isOffboarded'] }
                      if m.nil?
                        json_response(res, 404, { error: 'Target member not found.' })
                        next
                      end
                      can_assign = org_leader?(actor) || (actor['role'] == 'dept_president' && actor['departmentId'] == m['departmentId'])
                      unless can_assign
                        json_response(res, 403, { error: 'You can only add schedules for yourself or members of your department.' })
                        next
                      end
                      m
                    end

    title = body['title'].to_s.strip
    date = body['date'].to_s.strip
    start_time = body['startTime'].to_s.strip
    end_time = body['endTime'].to_s.strip
    category = body['category'].to_s.strip
    category = 'Available' if category.empty?

    if title.empty? || !date.match?(/\A\d{4}-\d{2}-\d{2}\z/)
      json_response(res, 400, { error: 'Schedule title and valid date (YYYY-MM-DD) are required.' })
      next
    end

    dept_id = target_member['departmentId'].to_s.strip
    dept_id = body['departmentId'].to_s.strip if dept_id.empty?
    dept_id = db['departments'].first&.dig('id') if dept_id.empty?

    entry = {
      'id' => "sch-#{SecureRandom.hex(3)}",
      'memberId' => target_member['id'],
      'departmentId' => dept_id,
      'title' => title[0, 80],
      'date' => date,
      'startTime' => start_time.empty? ? '09:00' : start_time,
      'endTime' => end_time.empty? ? '10:00' : end_time,
      'category' => category
    }

    db['memberSchedules'] ||= []
    db['memberSchedules'] << entry
    db['memberSchedules'].sort_by! { |s| [s['date'].to_s, s['startTime'].to_s] }
    add_audit(db, actor['name'], 'Added Department Schedule', "#{target_member['name']}: #{entry['title']} (#{entry['date']})", 'Calendar')
    save_db(db)
    json_response(res, 201, { ok: true, schedule: entry, state: db })
  end
end

server.mount_proc '/api/schedules/delete' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end

    schedule_id = body['scheduleId'].to_s.strip
    entry = (db['memberSchedules'] || []).find { |s| s['id'] == schedule_id }
    if entry.nil?
      json_response(res, 404, { error: 'Schedule entry not found.' })
      next
    end

    can_delete = entry['memberId'] == actor['id'] ||
                 org_leader?(actor) ||
                 (actor['role'] == 'dept_president' && actor['departmentId'] == entry['departmentId'])
    unless can_delete
      json_response(res, 403, { error: 'You do not have permission to delete this schedule entry.' })
      next
    end

    db['memberSchedules'].reject! { |s| s['id'] == schedule_id }
    save_db(db)
    json_response(res, 200, { ok: true, state: db })
  end
end

server.mount_proc '/api/members/transfer' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end

    target = db['members'].find { |m| m['id'] == body['memberId'] }
    requested_role = body['role'].to_s
    valid_roles = %w[president dept_president member]
    next_role = org_leader?(actor) && valid_roles.include?(requested_role) ? requested_role : target&.dig('role')
    raw_dept = body['departmentId'].to_s.strip
    new_dept_id = next_role == 'president' ? nil : raw_dept
    dept_exists = new_dept_id.nil? || db['departments'].any? { |d| d['id'] == new_dept_id }

    unless target && dept_exists
      json_response(res, 404, { error: 'Member or valid department not found.' })
      next
    end

    is_leader = org_leader?(actor)
    is_relevant_dept_pres = actor['role'] == 'dept_president' &&
                             (actor['departmentId'] == target['departmentId'] || actor['departmentId'] == new_dept_id)

    unless is_leader || is_relevant_dept_pres
      json_response(res, 403, {
        error: 'Access Restricted: Only the President or the relevant Assistant Vice President can edit department assignments.'
      })
      next
    end

    if is_leader && valid_roles.include?(requested_role) && requested_role != target['role']
      if requested_role == 'president'
        existing_pres = db['members'].find { |m| m['id'] != target['id'] && !m['isOffboarded'] && m['role'] == 'president' }
        if existing_pres
          json_response(res, 400, { error: "There can only be 1 President (#{existing_pres['name']} holds this role). Reassign them first." })
          next
        end
      elsif target['role'] == 'president'
        other_pres = db['members'].any? { |m| m['id'] != target['id'] && !m['isOffboarded'] && m['role'] == 'president' }
        unless other_pres
          json_response(res, 400, { error: 'The organization must retain 1 active President.' })
          next
        end
      end
      target['role'] = requested_role
      target['roleTitle'] = 'President' if requested_role == 'president'
    end

    old_dept = db['departments'].find { |d| d['id'] == target['departmentId'] }&.dig('shortName') || 'President'
    new_dept = new_dept_id ? (db['departments'].find { |d| d['id'] == new_dept_id }&.dig('shortName') || 'Department') : 'President'

    target['departmentId'] = new_dept_id
    target['roleTitle'] = body['roleTitle'] if body['roleTitle'] && !body['roleTitle'].strip.empty?

    add_audit(db, actor['name'], 'Updated Member Assignment', "#{target['name']} (#{old_dept} → #{new_dept})", 'RBAC')
    add_notification(
      db,
      target['id'],
      'system',
      'Assignment Updated',
      "#{actor['name']} updated your assignment to #{new_dept} (#{target['roleTitle']})."
    )
    save_db(db)
    json_response(res, 200, { ok: true, member: target, state: db })
  end
end

server.mount_proc '/api/members/offboard' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    unless org_leader?(actor)
      json_response(res, 403, { error: 'Only the President can offboard or reactivate members.' })
      next
    end

    target = db['members'].find { |m| m['id'] == body['memberId'] }
    if target.nil?
      json_response(res, 404, { error: 'Member not found.' })
      next
    end
    if target['id'] == actor['id']
      json_response(res, 400, { error: 'You cannot offboard your own active session.' })
      next
    end
    if target['role'] == 'president'
      json_response(res, 400, { error: 'Cannot offboard the active President without assigning a successor first.' })
      next
    end

    new_status = body.key?('isOffboarded') ? !!body['isOffboarded'] : !target['isOffboarded']
    target['isOffboarded'] = new_status
    target['offboardedAt'] = new_status ? Time.now.strftime('%Y-%m-%d') : nil

    action_label = new_status ? 'Offboarded Member (Access Revoked)' : 'Reactivated Member Account'
    add_audit(db, actor['name'], action_label, "#{target['name']} · Historical logs preserved", 'RBAC')
    save_db(db)
    json_response(res, 200, { ok: true, member: target, state: db })
  end
end

server.mount_proc '/api/tasks' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    unless org_leader?(actor) || actor['role'] == 'dept_president'
      json_response(res, 403, { error: 'Only the President or Assistant Vice Presidents can create and delegate tasks.' })
      next
    end

    dept_id = body['departmentId'] || actor['departmentId']
    if actor['role'] == 'dept_president' && dept_id != actor['departmentId']
      json_response(res, 403, { error: 'Assistant Vice Presidents can only delegate tasks within their own department.' })
      next
    end

    task = {
      'id' => "t-#{SecureRandom.hex(3)}",
      'title' => body['title'].to_s.strip,
      'eventId' => body['eventId'],
      'departmentId' => dept_id,
      'assigneeId' => body['assigneeId'],
      'assignedById' => actor['id'],
      'dueDate' => body['dueDate'],
      'status' => 'In-Progress',
      'priority' => body['priority'] || 'Medium',
      'stagnantDays' => 0,
      'nudgeCount' => 0,
      'lastNudgedAt' => nil,
      'notes' => body['notes'].to_s
    }

    if task['title'].empty? || task['assigneeId'].to_s.empty?
      json_response(res, 400, { error: 'Task title and assignee are required.' })
      next
    end

    db['tasks'].unshift(task)
    assignee = db['members'].find { |m| m['id'] == task['assigneeId'] }
    add_notification(
      db,
      task['assigneeId'],
      'task',
      "New Task Assigned by #{actor['name']}",
      "\"#{task['title']}\" (Due #{task['dueDate']})."
    )
    add_audit(db, actor['name'], 'Delegated Task', "#{task['title']} → #{assignee ? assignee['name'] : 'Member'}", 'Task')
    save_db(db)
    json_response(res, 201, { ok: true, task: task, state: db })
  end
end

server.mount_proc '/api/tasks/update' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end

    task = db['tasks'].find { |t| t['id'] == body['taskId'] }
    if task.nil?
      json_response(res, 404, { error: 'Task not found.' })
      next
    end

    can_edit = org_leader?(actor) ||
               (actor['role'] == 'dept_president' && actor['departmentId'] == task['departmentId']) ||
               task['assigneeId'] == actor['id']

    unless can_edit
      json_response(res, 403, { error: 'You do not have permission to update this task.' })
      next
    end

    task['status'] = body['status'] if %w[Completed In-Progress Overdue].include?(body['status'])
    task['stagnantDays'] = 0 if task['status'] == 'Completed'
    task['notes'] = body['notes'] if body.key?('notes')

    add_audit(db, actor['name'], "Marked Task #{task['status']}", task['title'], 'Task')
    save_db(db)
    json_response(res, 200, { ok: true, task: task, state: db })
  end
end

server.mount_proc '/api/tasks/nudge' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    unless org_leader?(actor) || actor['role'] == 'dept_president'
      json_response(res, 403, { error: 'Only the President or Assistant Vice Presidents can send follow-up nudges.' })
      next
    end

    task = db['tasks'].find { |t| t['id'] == body['taskId'] }
    if task.nil?
      json_response(res, 404, { error: 'Task not found.' })
      next
    end

    if actor['role'] == 'dept_president' && actor['departmentId'] != task['departmentId']
      json_response(res, 403, { error: 'You can only nudge tasks assigned within your department.' })
      next
    end

    assignee = db['members'].find { |m| m['id'] == task['assigneeId'] }
    custom_note = body['message'].to_s.strip
    task['nudgeCount'] = (task['nudgeCount'] || 0) + 1
    task['lastNudgedAt'] = Time.now.utc.iso8601

    notif_msg = if custom_note.empty?
                  "Reminder for \"#{task['title']}\" (Due #{task['dueDate']}). Please post an update or upload deliverables."
                else
                  "#{custom_note} — regarding \"#{task['title']}\""
                end

    add_notification(db, task['assigneeId'], 'nudge', "Follow-Up Nudge from #{actor['name']}", notif_msg)
    add_audit(db, actor['name'], 'Sent Follow-Up Nudge', "#{assignee ? assignee['name'] : 'Assignee'} · #{task['title']}", 'Task')
    save_db(db)
    json_response(res, 200, { ok: true, task: task, state: db })
  end
end

server.mount_proc '/api/access-requests' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end

    request_record = {
      'id' => "ar-#{SecureRandom.hex(4)}",
      'requesterId' => actor['id'],
      'resourceType' => body['resourceType'] || 'resource',
      'resourceId' => body['resourceId'].to_s,
      'resourceName' => body['resourceName'].to_s,
      'targetDepartmentId' => body['targetDepartmentId'],
      'reason' => body['reason'].to_s.strip.empty? ? 'Cross-department coordination request.' : body['reason'].to_s.strip,
      'status' => 'Pending',
      'createdAt' => Time.now.utc.iso8601
    }

    db['accessRequests'] ||= []
    db['accessRequests'].unshift(request_record)

    # Notify President and relevant Assistant Vice President
    approvers = db['members'].select do |m|
      !m['isOffboarded'] && (org_leader?(m) || (m['role'] == 'dept_president' && m['departmentId'] == request_record['targetDepartmentId']))
    end
    approvers.each do |approver|
      add_notification(
        db,
        approver['id'],
        'access_request',
        "Access Request: #{request_record['resourceName']}",
        "#{actor['name']} requested access to \"#{request_record['resourceName']}\"."
      )
    end

    add_audit(db, actor['name'], 'Requested Restricted Access', request_record['resourceName'], 'RBAC')
    save_db(db)
    json_response(res, 201, { ok: true, accessRequest: request_record, state: db })
  end
end

server.mount_proc '/api/access-requests/resolve' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    unless org_leader?(actor) || actor['role'] == 'dept_president'
      json_response(res, 403, { error: 'Only the President or Assistant Vice Presidents can resolve access requests.' })
      next
    end

    ar = (db['accessRequests'] || []).find { |r| r['id'] == body['requestId'] }
    if ar.nil?
      json_response(res, 404, { error: 'Access request not found.' })
      next
    end

    if actor['role'] == 'dept_president' && ar['targetDepartmentId'] && ar['targetDepartmentId'] != actor['departmentId']
      json_response(res, 403, { error: 'You can only approve access requests for your own department.' })
      next
    end

    decision = body['decision'] == 'Approved' ? 'Approved' : 'Declined'
    ar['status'] = decision
    ar['resolvedBy'] = actor['name']
    ar['resolvedAt'] = Time.now.utc.iso8601

    if decision == 'Approved'
      db['accessGrants'] ||= []
      db['accessGrants'] << {
        'memberId' => ar['requesterId'],
        'resourceType' => ar['resourceType'],
        'resourceId' => ar['resourceId'],
        'grantedBy' => actor['name']
      }
    end

    add_notification(
      db,
      ar['requesterId'],
      'system',
      "Access Request #{decision}",
      "#{actor['name']} #{decision.downcase} your request for \"#{ar['resourceName']}\"."
    )
    add_audit(db, actor['name'], "#{decision} Access Request", ar['resourceName'], 'RBAC')
    save_db(db)
    json_response(res, 200, { ok: true, accessRequest: ar, state: db })
  end
end

server.mount_proc '/api/partners/logs' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end

    unless org_leader?(actor) || actor['departmentId'] == 'marketing'
      json_response(res, 403, { error: 'Only Marketing members or the President can log partner updates.' })
      next
    end

    partner = db['partners'].find { |p| p['id'] == body['partnerId'] }
    if partner.nil?
      json_response(res, 404, { error: 'Partner not found.' })
      next
    end

    new_entry = {
      'id' => "ph-#{SecureRandom.hex(4)}",
      'academicYear' => db.dig('organization', 'academicYear') || 'AY 2026–2027',
      'date' => Time.now.strftime('%Y-%m-%d'),
      'pocId' => actor['id'],
      'pocName' => actor['name'],
      'tier' => body['tier'] || partner['tier'],
      'amount' => (body['amount'] || partner['currentAmount']).to_i,
      'status' => body['status'] || partner['pipelineStage'],
      'note' => body['note'].to_s.strip,
      'attachment' => body['attachment'].to_s.strip.empty? ? nil : body['attachment'].to_s.strip
    }

    partner['pipelineStage'] = new_entry['status']
    partner['tier'] = new_entry['tier']
    partner['currentAmount'] = new_entry['amount']
    if body.key?('projectIds')
      valid_event_ids = (db['events'] || []).map { |ev| ev['id'] }
      partner['projectIds'] = Array(body['projectIds']).map(&:to_s).select { |id| valid_event_ids.include?(id) }.uniq
    end
    if body.key?('customProject')
      partner['customProject'] = body['customProject'].to_s.strip
    end
    partner['history'].unshift(new_entry)

    add_audit(db, actor['name'], 'Logged Partnership Update', "#{partner['name']} (#{new_entry['status']})", 'CRM')
    save_db(db)
    json_response(res, 201, { ok: true, partner: partner, state: db })
  end
end

server.mount_proc '/api/partners/projects' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end
    unless org_leader?(actor) || actor['departmentId'] == 'marketing'
      json_response(res, 403, { error: 'Only Marketing members or the President can update sponsored projects.' })
      next
    end

    partner = db['partners'].find { |p| p['id'] == body['partnerId'] }
    if partner.nil?
      json_response(res, 404, { error: 'Partner not found.' })
      next
    end

    valid_event_ids = (db['events'] || []).map { |ev| ev['id'] }
    project_ids = Array(body['projectIds']).map(&:to_s).select { |id| valid_event_ids.include?(id) }.uniq
    custom_project = body['customProject'].to_s.strip

    partner['projectIds'] = project_ids
    partner['customProject'] = custom_project

    project_labels = project_ids.map { |id| ev = db['events']&.find { |e| e['id'] == id }; ev && ev['title'] }.compact
    project_labels << custom_project unless custom_project.empty?
    summary_label = project_labels.empty? ? 'General Org Support' : project_labels.join(', ')

    add_audit(db, actor['name'], 'Updated Sponsored Projects', "#{partner['name']} -> #{summary_label}", 'CRM')
    save_db(db)
    json_response(res, 200, { ok: true, partner: partner, state: db })
  end
end

server.mount_proc '/api/partners' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end
    unless org_leader?(actor) || actor['departmentId'] == 'marketing'
      json_response(res, 403, { error: 'Only Marketing members or the President can add new partners.' })
      next
    end

    valid_event_ids = (db['events'] || []).map { |ev| ev['id'] }
    project_ids = Array(body['projectIds']).map(&:to_s).select { |id| valid_event_ids.include?(id) }.uniq
    custom_project = body['customProject'].to_s.strip

    partner = {
      'id' => "p-#{SecureRandom.hex(3)}",
      'name' => body['name'].to_s.strip,
      'industry' => body['industry'].to_s.strip.empty? ? 'Technology' : body['industry'].to_s.strip,
      'tier' => body['tier'] || 'Silver',
      'pipelineStage' => body['pipelineStage'] || 'Outreach',
      'currentAmount' => body['currentAmount'].to_i,
      'ownerId' => actor['id'],
      'contactName' => body['contactName'].to_s.strip,
      'contactEmail' => body['contactEmail'].to_s.strip,
      'nextFollowUp' => body['nextFollowUp'] || '2026-12-10',
      'projectIds' => project_ids,
      'customProject' => custom_project,
      'confidentialMoa' => true,
      'summary' => body['summary'].to_s.strip,
      'history' => [
        {
          'id' => "ph-#{SecureRandom.hex(4)}",
          'academicYear' => db.dig('organization', 'academicYear') || 'AY 2026–2027',
          'date' => Time.now.strftime('%Y-%m-%d'),
          'pocId' => actor['id'],
          'pocName' => actor['name'],
          'tier' => body['tier'] || 'Silver',
          'amount' => body['currentAmount'].to_i,
          'status' => body['pipelineStage'] || 'Outreach',
          'note' => body['summary'].to_s.strip.empty? ? 'Initial sponsor record created.' : body['summary'].to_s.strip,
          'attachment' => nil
        }
      ]
    }

    if partner['name'].empty?
      json_response(res, 400, { error: 'Partner name is required.' })
      next
    end

    db['partners'].unshift(partner)
    add_audit(db, actor['name'], 'Added Partner Record', partner['name'], 'CRM')
    save_db(db)
    json_response(res, 201, { ok: true, partner: partner, state: db })
  end
end

server.mount_proc '/api/library/approve' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end

    file = db['libraryFiles'].find { |f| f['id'] == body['fileId'] }
    if file.nil?
      json_response(res, 404, { error: 'File not found.' })
      next
    end

    can_approve = org_leader?(actor) || (actor['role'] == 'dept_president' && actor['departmentId'] == file['departmentId'])
    unless can_approve
      json_response(res, 403, { error: 'Only the President or the Assistant Vice President of this library can approve files.' })
      next
    end

    file['approved'] = true
    file['approvedBy'] = actor['name']
    add_audit(db, actor['name'], 'Approved Library Document', file['title'], 'Library')
    save_db(db)
    json_response(res, 200, { ok: true, file: file, state: db })
  end
end

server.mount_proc '/api/library/versions' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end

    file = db['libraryFiles'].find { |f| f['id'] == body['fileId'] }
    if file.nil?
      json_response(res, 404, { error: 'File not found.' })
      next
    end

    can_edit = org_leader?(actor) || actor['departmentId'] == file['departmentId']
    unless can_edit
      json_response(res, 403, { error: 'You do not have write permission to this department repository.' })
      next
    end

    version_tag = body['version'].to_s.strip
    note = body['note'].to_s.strip
    handover = body['handoverNote'].to_s.strip
    if version_tag.empty? || note.empty?
      json_response(res, 400, { error: 'Version label and changelog note are required.' })
      next
    end

    file['currentVersion'] = version_tag
    file['handoverNote'] = handover unless handover.empty?
    file['versions'].unshift({
      'version' => version_tag,
      'date' => Time.now.strftime('%Y-%m-%d'),
      'author' => actor['name'],
      'note' => note
    })

    add_audit(db, actor['name'], "Published #{version_tag}", file['title'], 'Library')
    save_db(db)
    json_response(res, 201, { ok: true, file: file, state: db })
  end
end

server.mount_proc '/api/budgets/overall' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end
    unless org_leader?(actor) || actor['departmentId'] == 'finance'
      json_response(res, 403, { error: 'Only Finance members or the President can update the overall organization budget.' })
      next
    end

    amount = body['overallBudget'].to_i
    if amount <= 0
      json_response(res, 400, { error: 'Overall budget must be a positive amount.' })
      next
    end

    db['organization'] ||= {}
    db['organization']['overallBudget'] = amount
    add_audit(db, actor['name'], 'Updated Overall Org Budget', "₱#{amount}", 'Finance')
    save_db(db)
    json_response(res, 200, { ok: true, organization: db['organization'], state: db })
  end
end

server.mount_proc '/api/budgets/expenses' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  body = parse_body(req)
  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor.nil? || actor['isOffboarded']
      json_response(res, 403, { error: 'Access denied.' })
      next
    end
    unless org_leader?(actor) || actor['departmentId'] == 'finance'
      json_response(res, 403, { error: 'Only Finance members or the President have access to organization funds.' })
      next
    end

    expense = {
      'id' => "exp-#{SecureRandom.hex(3)}",
      'date' => Time.now.strftime('%Y-%m-%d'),
      'departmentId' => body['departmentId'] || actor['departmentId'],
      'eventId' => body['eventId'] || 'ev-summit',
      'description' => body['description'].to_s.strip,
      'category' => body['category'] || 'Operations',
      'amount' => body['amount'].to_i,
      'status' => body['status'] || 'Pending Reimbursement',
      'submittedById' => actor['id'],
      'receiptRef' => body['receiptRef'].to_s.strip.empty? ? "OR-#{rand(10000..99999)}" : body['receiptRef'].to_s.strip
    }

    if expense['description'].empty? || expense['amount'] <= 0
      json_response(res, 400, { error: 'Description and positive amount are required.' })
      next
    end

    db['expenses'].unshift(expense)
    ev = db['events'].find { |e| e['id'] == expense['eventId'] }
    ev['actualExpenses'] = ev['actualExpenses'].to_i + expense['amount'] if ev
    add_audit(db, actor['name'], 'Logged Expense Entry', "#{expense['description']} (₱#{expense['amount']})", 'Finance')
    save_db(db)
    json_response(res, 201, { ok: true, expense: expense, state: db })
  end
end

server.mount_proc '/api/notifications/read' do |req, res|
  if req.request_method != 'POST'
    json_response(res, 405, { error: 'Method not allowed' })
    next
  end

  DB_MUTEX.synchronize do
    db = load_db
    actor = find_actor(db, req)
    if actor
      db['notifications'].each do |n|
        n['read'] = true if n['recipientId'] == actor['id']
      end
      save_db(db)
    end
    json_response(res, 200, { ok: true, state: db })
  end
end

require_relative 'server/ws_hub'
WS_HUB = ws_enabled ? IskOrg::WsHub.new(port: ws_port, db_loader: method(:load_db)) : nil
WS_HUB&.start

server.mount_proc '/api/ws-info' do |_req, res|
  json_response(res, 200, { ok: true, wsEnabled: ws_enabled, wsPort: ws_enabled ? ws_port : nil })
end

require_relative 'server/modules/drive'
IskOrg::Drive.mount(server)

require_relative 'server/modules/chat'
IskOrg::Chat.mount(server, ws_hub: WS_HUB)

require_relative 'server/modules/docs'
IskOrg::Docs.mount(server, ws_hub: WS_HUB)

require_relative 'server/modules/mail'
IskOrg::Mail.mount(server, ws_hub: WS_HUB)

require_relative 'server/modules/meet'
IskOrg::Meet.mount(server, ws_hub: WS_HUB)

require_relative 'server/modules/sheets'
IskOrg::Sheets.mount(server, ws_hub: WS_HUB)

require_relative 'server/modules/slides'
IskOrg::Slides.mount(server, ws_hub: WS_HUB)

require_relative 'server/modules/search'
IskOrg::Search.mount(server)

trap('INT') { server.shutdown }
trap('TERM') { server.shutdown }

puts "ABAM IskOrg running at http://#{host}:#{port}#{ws_enabled ? " (WS ws://127.0.0.1:#{ws_port})" : ' (WS disabled)'}"
server.start
