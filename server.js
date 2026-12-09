const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const {
  db,
  hashPassword,
  verifyPassword,
  initializeDatabase
} = require('./db/database');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');
const MAX_BODY_BYTES = 8 * 1024 * 1024; // 8 MB for base64 image uploads
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB decoded image limit

const ALLOWED_CATEGORIES = new Set([
  'Damaged Roads',
  'Garbage Overflow',
  'Water Leakage',
  'Blocked Drainage',
  'Broken Streetlights',
  'Other Civic Issue'
]);

const ALLOWED_STATUSES = new Set(['Pending', 'In Progress', 'Resolved']);
const ALLOWED_PRIORITIES = new Set(['Low', 'Medium', 'High', 'Critical']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

initializeDatabase();

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const cookies = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let totalBytes = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request payload too large (max 8 MB).'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON payload.'), { statusCode: 400 }));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function getAuthenticatedUser(req) {
  const cookies = parseCookies(req);
  const token = cookies.cc_session;
  if (!token) return null;

  const row = db.prepare(`
    SELECT u.id, u.full_name, u.email, u.phone, u.ward_area, u.role, u.created_at
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > datetime('now')
  `).get(token);

  if (!row) return null;
  return { ...row, sessionToken: token };
}

function createSessionCookie(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare(`
    INSERT INTO sessions (token, user_id, expires_at)
    VALUES (?, ?, datetime('now', '+7 days'))
  `).run(token, userId);

  return `cc_session=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${7 * 24 * 60 * 60}; SameSite=Lax`;
}

function clearSessionCookie(token) {
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  return 'cc_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax';
}

function saveBase64Image(photoData) {
  if (!photoData) return null;
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(String(photoData).trim());
  if (!match) {
    throw Object.assign(new Error('Invalid image format. Only PNG, JPG, and WEBP images are supported.'), { statusCode: 400 });
  }
  const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    throw Object.assign(new Error('Image size must be under 5 MB.'), { statusCode: 400 });
  }

  const filename = `${Date.now()}-${crypto.randomUUID()}.${ext}`;
  const fullPath = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(fullPath, buffer);
  return `/uploads/${filename}`;
}

function deleteUploadedFile(photoPath) {
  if (!photoPath || typeof photoPath !== 'string') return;
  if (!photoPath.startsWith('/uploads/')) return;
  const filename = photoPath.slice('/uploads/'.length);
  const resolved = path.resolve(UPLOADS_DIR, filename);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) return;
  if (fs.existsSync(resolved)) {
    fs.unlinkSync(resolved);
  }
}

function generateTrackingCode() {
  const year = new Date().getFullYear();
  const seqRow = db.prepare("SELECT seq FROM sqlite_sequence WHERE name = 'complaints'").get();
  const maxRow = db.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM complaints').get();
  let nextNum = Math.max(seqRow ? Number(seqRow.seq) : 0, Number(maxRow.max_id)) + 1;
  while (db.prepare('SELECT 1 FROM complaints WHERE tracking_code = ?').get(`CC-${year}-${String(nextNum).padStart(4, '0')}`)) {
    nextNum += 1;
  }
  return `CC-${year}-${String(nextNum).padStart(4, '0')}`;
}

function sanitizeUser(user) {
  return {
    id: user.id,
    full_name: user.full_name,
    email: user.email,
    phone: user.phone,
    ward_area: user.ward_area,
    role: user.role,
    created_at: user.created_at
  };
}

function serveStaticFile(res, baseDir, relativePath) {
  const safeRel = path.normalize(relativePath).replace(/^(\.\.(\/|\\|$))+/, '');
  const fullPath = path.resolve(baseDir, safeRel);
  if (!fullPath.startsWith(baseDir + path.sep) && fullPath !== baseDir) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(fullPath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  fs.createReadStream(fullPath).pipe(res);
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method;

  // Health check verifying live SQLite query
  if (pathname === '/api/health' && method === 'GET') {
    const check = db.prepare('SELECT 1 AS ok').get();
    return sendJson(res, 200, { status: 'ok', database: check.ok === 1 ? 'connected' : 'error' });
  }

  // Public dashboard overview stats
  if (pathname === '/api/stats' && method === 'GET') {
    const totals = db.prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN status = 'In Progress' THEN 1 ELSE 0 END) AS in_progress,
        SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS resolved
      FROM complaints
    `).get();

    const byCategory = db.prepare(`
      SELECT category, COUNT(*) AS count
      FROM complaints
      GROUP BY category
      ORDER BY count DESC
    `).all();

    const priorityCounts = db.prepare(`
      SELECT
        SUM(CASE WHEN priority = 'Critical' THEN 1 ELSE 0 END) AS critical,
        SUM(CASE WHEN priority = 'High' THEN 1 ELSE 0 END) AS high,
        SUM(CASE WHEN priority = 'Medium' THEN 1 ELSE 0 END) AS medium,
        SUM(CASE WHEN priority = 'Low' THEN 1 ELSE 0 END) AS low
      FROM complaints
    `).get();

    return sendJson(res, 200, {
      total: totals.total || 0,
      pending: totals.pending || 0,
      in_progress: totals.in_progress || 0,
      resolved: totals.resolved || 0,
      byCategory,
      byPriority: {
        critical: priorityCounts.critical || 0,
        high: priorityCounts.high || 0,
        medium: priorityCounts.medium || 0,
        low: priorityCounts.low || 0
      }
    });
  }

  // Register new resident account
  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await readJsonBody(req);
    const fullName = String(body.full_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const wardArea = String(body.ward_area || '').trim();
    const password = String(body.password || '');

    if (fullName.length < 2) {
      return sendJson(res, 400, { error: 'Full name must be at least 2 characters.' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(res, 400, { error: 'Please enter a valid email address.' });
    }
    if (!/^[0-9+\-\s]{7,15}$/.test(phone)) {
      return sendJson(res, 400, { error: 'Please enter a valid phone number.' });
    }
    if (wardArea.length < 2) {
      return sendJson(res, 400, { error: 'Please enter your ward or locality name.' });
    }
    if (password.length < 6 || password.length > 8) {
      return sendJson(res, 400, { error: 'Password must be between 6 and 8 characters.' });
    }

    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      return sendJson(res, 409, { error: 'An account with this email already exists.' });
    }

    const result = db.prepare(`
      INSERT INTO users (full_name, email, phone, ward_area, password_hash, role)
      VALUES (?, ?, ?, ?, ?, 'resident')
    `).run(fullName, email, phone, wardArea, hashPassword(password));

    const userId = Number(result.lastInsertRowid);
    const user = db.prepare('SELECT id, full_name, email, phone, ward_area, role, created_at FROM users WHERE id = ?').get(userId);
    const cookie = createSessionCookie(userId);

    return sendJson(res, 201, { user: sanitizeUser(user), message: 'Registration successful.' }, { 'Set-Cookie': cookie });
  }

  // Login resident or admin
  if (pathname === '/api/auth/login' && method === 'POST') {
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const expectedRole = body.role ? String(body.role).trim() : null;

    if (!email || !password) {
      return sendJson(res, 400, { error: 'Email and password are required.' });
    }

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return sendJson(res, 401, { error: 'Invalid email or password.' });
    }

    if (expectedRole && user.role !== expectedRole) {
      return sendJson(res, 403, {
        error: expectedRole === 'admin'
          ? 'This account is a Resident account. Please use the Resident Login tab.'
          : 'This account is an Administrator account. Please use the Admin Login tab.'
      });
    }

    const cookie = createSessionCookie(user.id);
    return sendJson(res, 200, { user: sanitizeUser(user), message: 'Logged in successfully.' }, { 'Set-Cookie': cookie });
  }

  // Logout
  if (pathname === '/api/auth/logout' && method === 'POST') {
    const cookies = parseCookies(req);
    const cookie = clearSessionCookie(cookies.cc_session);
    return sendJson(res, 200, { message: 'Logged out.' }, { 'Set-Cookie': cookie });
  }

  // Current user session check
  if (pathname === '/api/auth/me' && method === 'GET') {
    const user = getAuthenticatedUser(req);
    if (!user) {
      return sendJson(res, 401, { error: 'Not authenticated.' });
    }
    return sendJson(res, 200, { user: sanitizeUser(user) });
  }

  // Change password (for logged-in resident or admin)
  if (pathname === '/api/auth/change-password' && method === 'POST') {
    const user = getAuthenticatedUser(req);
    if (!user) {
      return sendJson(res, 401, { error: 'Authentication required.' });
    }

    const body = await readJsonBody(req);
    const currentPassword = String(body.current_password || '');
    const newPassword = String(body.new_password || '');

    if (!currentPassword || !newPassword) {
      return sendJson(res, 400, { error: 'Current password and new password are required.' });
    }
    if (newPassword.length < 6 || newPassword.length > 8) {
      return sendJson(res, 400, { error: 'New password must be between 6 and 8 characters.' });
    }

    const dbUser = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(user.id);
    if (!dbUser || !verifyPassword(currentPassword, dbUser.password_hash)) {
      return sendJson(res, 401, { error: 'Current password is incorrect.' });
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
    return sendJson(res, 200, { message: 'Password updated successfully.' });
  }

  // List complaints
  if (pathname === '/api/complaints' && method === 'GET') {
    const user = getAuthenticatedUser(req);
    const scope = urlObj.searchParams.get('scope') || 'community';
    const status = urlObj.searchParams.get('status') || '';
    const category = urlObj.searchParams.get('category') || '';
    const priority = urlObj.searchParams.get('priority') || '';
    const sort = urlObj.searchParams.get('sort') || (scope === 'all' ? 'priority' : 'newest');
    const search = (urlObj.searchParams.get('search') || '').trim();

    if ((scope === 'mine' || scope === 'all') && !user) {
      return sendJson(res, 401, { error: 'Authentication required.' });
    }
    if (scope === 'all' && user.role !== 'admin') {
      return sendJson(res, 403, { error: 'Administrator access required.' });
    }

    const where = [];
    const params = [];

    if (scope === 'mine') {
      where.push('c.user_id = ?');
      params.push(user.id);
    }
    if (status && ALLOWED_STATUSES.has(status)) {
      where.push('c.status = ?');
      params.push(status);
    }
    if (category && ALLOWED_CATEGORIES.has(category)) {
      where.push('c.category = ?');
      params.push(category);
    }
    if (priority && ALLOWED_PRIORITIES.has(priority)) {
      where.push('c.priority = ?');
      params.push(priority);
    }
    if (search) {
      where.push('(c.tracking_code LIKE ? OR c.title LIKE ? OR c.location LIKE ? OR c.description LIKE ?)');
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const selectReporter = scope === 'all'
      ? 'u.full_name AS reporter_name, u.email AS reporter_email, u.phone AS reporter_phone, u.ward_area AS reporter_ward'
      : 'u.full_name AS reporter_name, u.ward_area AS reporter_ward';

    const orderBy = sort === 'priority'
      ? `ORDER BY CASE c.priority
           WHEN 'Critical' THEN 1
           WHEN 'High' THEN 2
           WHEN 'Medium' THEN 3
           WHEN 'Low' THEN 4
           ELSE 5
         END ASC, c.created_at DESC, c.id DESC`
      : 'ORDER BY c.created_at DESC, c.id DESC';

    const rows = db.prepare(`
      SELECT
        c.id, c.tracking_code, c.user_id, c.category, c.title, c.location,
        c.description, c.photo_path, c.resolution_photo_path, c.priority, c.status, c.admin_remarks,
        c.created_at, c.updated_at,
        ${selectReporter}
      FROM complaints c
      JOIN users u ON u.id = c.user_id
      ${whereClause}
      ${orderBy}
    `).all(...params);

    return sendJson(res, 200, { complaints: rows });
  }

  // Submit new complaint
  if (pathname === '/api/complaints' && method === 'POST') {
    const user = getAuthenticatedUser(req);
    if (!user) {
      return sendJson(res, 401, { error: 'Please log in to submit a complaint.' });
    }

    const body = await readJsonBody(req);
    const category = String(body.category || '').trim();
    const title = String(body.title || '').trim();
    const location = String(body.location || '').trim();
    const description = String(body.description || '').trim();
    const priority = String(body.priority || 'Medium').trim();
    const photoData = body.photoData || null;

    if (!ALLOWED_CATEGORIES.has(category)) {
      return sendJson(res, 400, { error: 'Please select a valid problem category.' });
    }
    if (!ALLOWED_PRIORITIES.has(priority)) {
      return sendJson(res, 400, { error: 'Please select a valid priority level (Low, Medium, High, Critical).' });
    }
    if (title.length < 5 || title.length > 140) {
      return sendJson(res, 400, { error: 'Issue title must be between 5 and 140 characters.' });
    }
    if (location.length < 4 || location.length > 200) {
      return sendJson(res, 400, { error: 'Please provide clear location details (4-200 characters).' });
    }
    if (description.length < 10 || description.length > 2000) {
      return sendJson(res, 400, { error: 'Description must be between 10 and 2000 characters.' });
    }

    const photoPath = saveBase64Image(photoData);
    const trackingCode = generateTrackingCode();

    const insertRes = db.prepare(`
      INSERT INTO complaints (
        tracking_code, user_id, category, title, location, description, photo_path, priority, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Pending')
    `).run(trackingCode, user.id, category, title, location, description, photoPath, priority);

    const complaintId = Number(insertRes.lastInsertRowid);

    db.prepare(`
      INSERT INTO complaint_history (complaint_id, old_status, new_status, remarks, changed_by)
      VALUES (?, NULL, 'Pending', ?, ?)
    `).run(complaintId, `Complaint registered with ${priority} priority.`, user.id);

    const created = db.prepare(`
      SELECT c.*, u.full_name AS reporter_name, u.ward_area AS reporter_ward
      FROM complaints c
      JOIN users u ON u.id = c.user_id
      WHERE c.id = ?
    `).get(complaintId);

    return sendJson(res, 201, { complaint: created, message: `Complaint submitted (${trackingCode}).` });
  }

  // Complaint detail + status history
  const detailMatch = /^\/api\/complaints\/(\d+)$/.exec(pathname);
  if (detailMatch && method === 'GET') {
    const complaintId = Number(detailMatch[1]);
    const user = getAuthenticatedUser(req);
    const isAdmin = user && user.role === 'admin';

    const complaint = db.prepare(`
      SELECT
        c.id, c.tracking_code, c.user_id, c.category, c.title, c.location,
        c.description, c.photo_path, c.resolution_photo_path, c.priority, c.status, c.admin_remarks,
        c.created_at, c.updated_at,
        u.full_name AS reporter_name,
        u.ward_area AS reporter_ward
        ${isAdmin ? ', u.email AS reporter_email, u.phone AS reporter_phone' : ''}
      FROM complaints c
      JOIN users u ON u.id = c.user_id
      WHERE c.id = ?
    `).get(complaintId);

    if (!complaint) {
      return sendJson(res, 404, { error: 'Complaint not found.' });
    }

    const history = db.prepare(`
      SELECT h.id, h.old_status, h.new_status, h.remarks, h.changed_at, u.full_name AS actor_name, u.role AS actor_role
      FROM complaint_history h
      JOIN users u ON u.id = h.changed_by
      WHERE h.complaint_id = ?
      ORDER BY h.changed_at ASC, h.id ASC
    `).all(complaintId);

    return sendJson(res, 200, { complaint, history });
  }

  // Delete complaint (owner while Pending, or admin)
  if (detailMatch && method === 'DELETE') {
    const user = getAuthenticatedUser(req);
    if (!user) {
      return sendJson(res, 401, { error: 'Authentication required.' });
    }
    const complaintId = Number(detailMatch[1]);
    const existing = db.prepare('SELECT * FROM complaints WHERE id = ?').get(complaintId);
    if (!existing) {
      return sendJson(res, 404, { error: 'Complaint not found.' });
    }
    if (user.role !== 'admin') {
      if (existing.user_id !== user.id) {
        return sendJson(res, 403, { error: 'You can only withdraw your own complaints.' });
      }
      if (existing.status !== 'Pending') {
        return sendJson(res, 400, { error: 'Only Pending complaints can be withdrawn.' });
      }
    }

    db.prepare('DELETE FROM complaints WHERE id = ?').run(complaintId);
    deleteUploadedFile(existing.photo_path);
    deleteUploadedFile(existing.resolution_photo_path);
    return sendJson(res, 200, { message: 'Complaint removed successfully.' });
  }

  // Admin status update
  const statusMatch = /^\/api\/complaints\/(\d+)\/status$/.exec(pathname);
  if (statusMatch && method === 'PATCH') {
    const user = getAuthenticatedUser(req);
    if (!user) {
      return sendJson(res, 401, { error: 'Authentication required.' });
    }
    if (user.role !== 'admin') {
      return sendJson(res, 403, { error: 'Only administrators can update complaint status.' });
    }

    const complaintId = Number(statusMatch[1]);
    const existing = db.prepare('SELECT * FROM complaints WHERE id = ?').get(complaintId);
    if (!existing) {
      return sendJson(res, 404, { error: 'Complaint not found.' });
    }

    const body = await readJsonBody(req);
    const newStatus = String(body.status || '').trim();
    const newPriority = body.priority ? String(body.priority).trim() : existing.priority;
    const remarks = String(body.admin_remarks || '').trim();
    const resolutionPhotoData = body.resolutionPhotoData || null;
    const removeResolutionPhoto = Boolean(body.removeResolutionPhoto);

    if (!ALLOWED_STATUSES.has(newStatus)) {
      return sendJson(res, 400, { error: 'Status must be Pending, In Progress, or Resolved.' });
    }
    if (!ALLOWED_PRIORITIES.has(newPriority)) {
      return sendJson(res, 400, { error: 'Priority must be Low, Medium, High, or Critical.' });
    }
    if (remarks.length > 1000) {
      return sendJson(res, 400, { error: 'Remarks must be under 1000 characters.' });
    }

    let nextResolutionPhoto = existing.resolution_photo_path || null;
    let uploadedNewProof = false;
    if (resolutionPhotoData) {
      nextResolutionPhoto = saveBase64Image(resolutionPhotoData);
      uploadedNewProof = true;
    } else if (removeResolutionPhoto) {
      nextResolutionPhoto = null;
    }

    db.prepare(`
      UPDATE complaints
      SET status = ?, priority = ?, admin_remarks = ?, resolution_photo_path = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(newStatus, newPriority, remarks, nextResolutionPhoto, complaintId);

    if ((uploadedNewProof || removeResolutionPhoto) && existing.resolution_photo_path && existing.resolution_photo_path !== nextResolutionPhoto) {
      deleteUploadedFile(existing.resolution_photo_path);
    }

    const priorityNote = newPriority !== existing.priority
      ? `[Priority: ${existing.priority} -> ${newPriority}] `
      : '';
    const proofNote = uploadedNewProof ? '[Resolution proof photo attached] ' : '';
    const historyRemark = `${priorityNote}${proofNote}${remarks || `Status updated to ${newStatus}.`}`.trim();

    db.prepare(`
      INSERT INTO complaint_history (complaint_id, old_status, new_status, remarks, changed_by)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      complaintId,
      existing.status,
      newStatus,
      historyRemark,
      user.id
    );

    const updated = db.prepare(`
      SELECT c.*, u.full_name AS reporter_name, u.email AS reporter_email, u.phone AS reporter_phone, u.ward_area AS reporter_ward
      FROM complaints c
      JOIN users u ON u.id = c.user_id
      WHERE c.id = ?
    `).get(complaintId);

    return sendJson(res, 200, { complaint: updated, message: `Status updated to ${newStatus}.` });
  }

  return sendJson(res, 404, { error: 'API endpoint not found.' });
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(urlObj.pathname);

    if (pathname.startsWith('/api/')) {
      return await handleApi(req, res, urlObj);
    }

    if (pathname.startsWith('/uploads/')) {
      const rel = pathname.slice('/uploads/'.length);
      return serveStaticFile(res, UPLOADS_DIR, rel);
    }

    // Friendly page routes
    const routeMap = {
      '/': 'index.html',
      '/login': 'login.html',
      '/dashboard': 'dashboard.html',
      '/admin': 'admin.html'
    };
    const relPath = routeMap[pathname] || pathname.replace(/^\/+/, '');
    return serveStaticFile(res, PUBLIC_DIR, relPath);
  } catch (err) {
    const status = err.statusCode || 500;
    console.error(`[${new Date().toISOString()}] Request error:`, err);
    if (!res.headersSent) {
      return sendJson(res, status, { error: err.message || 'Internal server error.' });
    }
    res.end();
  }
});

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`CivicConnect server running at http://${HOST}:${PORT}`);
  });
}

module.exports = { server };
