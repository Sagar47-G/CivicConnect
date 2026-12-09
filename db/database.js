const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = path.join(__dirname, 'civicconnect.db');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

const db = new DatabaseSync(DB_PATH);

/**
 * Hash a plaintext password with a random 16-byte salt using scrypt.
 * @param {string} password
 * @returns {string}
 */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verify a plaintext password against a stored `salt:hash` string.
 * @param {string} password
 * @param {string} storedHash
 * @returns {boolean}
 */
function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

/**
 * Initialize schema and seed demo users & realistic sample complaints once.
 */
function initializeDatabase() {
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  // Migrate existing databases created before newer columns were added
  const hasComplaintsTable = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'complaints'")
    .get();
  if (hasComplaintsTable) {
    const columns = db.prepare('PRAGMA table_info(complaints)').all();
    if (!columns.some((col) => col.name === 'priority')) {
      db.exec(
        "ALTER TABLE complaints ADD COLUMN priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Critical'))"
      );
    }
    if (!columns.some((col) => col.name === 'resolution_photo_path')) {
      db.exec('ALTER TABLE complaints ADD COLUMN resolution_photo_path TEXT');
    }
  }

  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);

  // Purge expired sessions on startup
  db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();

  const existingUsers = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (existingUsers.count > 0) {
    return;
  }

  const insertUser = db.prepare(`
    INSERT INTO users (full_name, email, phone, ward_area, password_hash, role)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const adminRes = insertUser.run(
    'Municipal Administrator',
    'admin@civicconnect.in',
    '9845012345',
    'Mangaluru City Central',
    hashPassword('Admin@123'),
    'admin'
  );

  const resident1Res = insertUser.run(
    'Sujan Nagekar',
    'resident@civicconnect.in',
    '9880123456',
    'Adyar / Ward 14',
    hashPassword('Resident@123'),
    'resident'
  );

  const resident2Res = insertUser.run(
    'Abhishek Yadav',
    'abhishek@civicconnect.in',
    '9740112233',
    'Kankanady / Ward 22',
    hashPassword('Resident@123'),
    'resident'
  );

  const adminId = Number(adminRes.lastInsertRowid);
  const res1Id = Number(resident1Res.lastInsertRowid);
  const res2Id = Number(resident2Res.lastInsertRowid);

  const insertComplaint = db.prepare(`
    INSERT INTO complaints (
      tracking_code, user_id, category, title, location, description,
      photo_path, priority, status, admin_remarks, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertHistory = db.prepare(`
    INSERT INTO complaint_history (
      complaint_id, old_status, new_status, remarks, changed_by, changed_at
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);

  const samples = [
    {
      tracking_code: 'CC-2026-0001',
      user_id: res1Id,
      category: 'Damaged Roads',
      title: 'Deep pothole near Adyar Bus Stop',
      location: 'NH-75 Service Road, Near Adyar Bus Stop, Mangaluru',
      description: 'Large pothole formed after heavy rain, causing two-wheeler skids and traffic slowdown during peak college hours.',
      priority: 'High',
      status: 'In Progress',
      admin_remarks: 'Inspection completed by road maintenance team; patching material scheduled for tomorrow morning.',
      created_at: '2026-12-03 09:15:00',
      updated_at: '2026-12-05 14:30:00',
      history: [
        { old_status: null, new_status: 'Pending', remarks: 'Complaint registered by resident.', changed_by: res1Id, changed_at: '2026-12-03 09:15:00' },
        { old_status: 'Pending', new_status: 'In Progress', remarks: 'Inspection completed by road maintenance team; patching material scheduled for tomorrow morning.', changed_by: adminId, changed_at: '2026-12-05 14:30:00' }
      ]
    },
    {
      tracking_code: 'CC-2026-0002',
      user_id: res1Id,
      category: 'Garbage Overflow',
      title: 'Overflowing waste bin at Market Cross',
      location: 'Main Market Cross Road, Opposite Primary School',
      description: 'Community garbage bin has not been cleared for 3 days, resulting in foul smell and stray animals scattering waste.',
      priority: 'Medium',
      status: 'Resolved',
      admin_remarks: 'Sanitation truck cleared the bin and disinfected the surrounding area.',
      created_at: '2026-12-01 08:20:00',
      updated_at: '2026-12-02 16:45:00',
      history: [
        { old_status: null, new_status: 'Pending', remarks: 'Complaint registered by resident.', changed_by: res1Id, changed_at: '2026-12-01 08:20:00' },
        { old_status: 'Pending', new_status: 'In Progress', remarks: 'Assigned to Ward 14 sanitation crew.', changed_by: adminId, changed_at: '2026-12-01 12:10:00' },
        { old_status: 'In Progress', new_status: 'Resolved', remarks: 'Sanitation truck cleared the bin and disinfected the surrounding area.', changed_by: adminId, changed_at: '2026-12-02 16:45:00' }
      ]
    },
    {
      tracking_code: 'CC-2026-0003',
      user_id: res2Id,
      category: 'Water Leakage',
      title: 'Broken drinking water pipeline valve',
      location: 'Kankanady 2nd Cross, Near Community Hall',
      description: 'Continuous clean water leakage from a cracked pipeline joint since morning, wasting potable water and flooding the footpath.',
      priority: 'Critical',
      status: 'Pending',
      admin_remarks: '',
      created_at: '2026-12-06 11:05:00',
      updated_at: '2026-12-06 11:05:00',
      history: [
        { old_status: null, new_status: 'Pending', remarks: 'Complaint registered by resident.', changed_by: res2Id, changed_at: '2026-12-06 11:05:00' }
      ]
    },
    {
      tracking_code: 'CC-2026-0004',
      user_id: res1Id,
      category: 'Blocked Drainage',
      title: 'Clogged stormwater drain near junction',
      location: 'Valachil Main Junction, Ward 14',
      description: 'Plastic debris and silt have blocked the stormwater drain grate, causing water stagnation along the street edge.',
      priority: 'High',
      status: 'Pending',
      admin_remarks: '',
      created_at: '2026-12-07 08:40:00',
      updated_at: '2026-12-07 08:40:00',
      history: [
        { old_status: null, new_status: 'Pending', remarks: 'Complaint registered by resident.', changed_by: res1Id, changed_at: '2026-12-07 08:40:00' }
      ]
    },
    {
      tracking_code: 'CC-2026-0005',
      user_id: res2Id,
      category: 'Broken Streetlights',
      title: 'Three non-functional streetlights on lane',
      location: 'Valencia Church Road, Poles #14 to #16',
      description: 'Streetlights have remained off for the past week, making the pedestrian stretch completely dark after 6:30 PM.',
      priority: 'Low',
      status: 'Resolved',
      admin_remarks: 'Faulty timer relay and two LED fixtures replaced by electrical unit.',
      created_at: '2026-11-28 19:30:00',
      updated_at: '2026-11-30 17:15:00',
      history: [
        { old_status: null, new_status: 'Pending', remarks: 'Complaint registered by resident.', changed_by: res2Id, changed_at: '2026-11-28 19:30:00' },
        { old_status: 'Pending', new_status: 'In Progress', remarks: 'Electrical maintenance team dispatched for inspection.', changed_by: adminId, changed_at: '2026-11-29 10:00:00' },
        { old_status: 'In Progress', new_status: 'Resolved', remarks: 'Faulty timer relay and two LED fixtures replaced by electrical unit.', changed_by: adminId, changed_at: '2026-11-30 17:15:00' }
      ]
    }
  ];

  for (const item of samples) {
    const res = insertComplaint.run(
      item.tracking_code,
      item.user_id,
      item.category,
      item.title,
      item.location,
      item.description,
      null,
      item.priority,
      item.status,
      item.admin_remarks,
      item.created_at,
      item.updated_at
    );
    const complaintId = Number(res.lastInsertRowid);
    for (const h of item.history) {
      insertHistory.run(complaintId, h.old_status, h.new_status, h.remarks, h.changed_by, h.changed_at);
    }
  }
}

module.exports = {
  db,
  DB_PATH,
  hashPassword,
  verifyPassword,
  initializeDatabase
};
