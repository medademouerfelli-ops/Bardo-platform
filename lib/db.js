'use strict';
// One async interface, two engines:
//  - Vercel / production: Postgres through Neon (set DATABASE_URL, added automatically by the Vercel Neon integration)
//  - Local: built-in SQLite file (data/bardo.db), no setup
const path = require('path');
const PG_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL;
const dialect = PG_URL ? 'pg' : 'sqlite';
let all;

if (dialect === 'pg') {
  const { neon } = require('@neondatabase/serverless');
  const sql = neon(PG_URL);
  all = async (text, params = []) => { let i = 0; return sql.query(text.replace(/\?/g, () => '$' + (++i)), params.map(p => p === undefined ? null : p)); };
} else {
  process.removeAllListeners('warning');
  const { DatabaseSync } = require('node:sqlite');
  const fs = require('fs'); const file = process.env.SQLITE_FILE || path.join(__dirname, '..', 'data', 'bardo.db');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const d = new DatabaseSync(file); d.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');
  all = async (text, params = []) => d.prepare(text).all(...params.map(p => p === undefined ? null : p)).map(r => ({ ...r }));
}

const db = {
  dialect,
  all,
  get: async (t, p) => (await all(t, p))[0] || null,
  run: async (t, p) => { await all(t, p); },
  // INSERT ... RETURNING id works in both engines
  insert: async (t, p) => (await all(t + ' RETURNING id', p))[0].id,
};

const ID = dialect === 'pg' ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
const TS = 'DOUBLE PRECISION'; // epoch milliseconds
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS departments(id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, product TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS members(id ${ID}, name TEXT NOT NULL, email TEXT NOT NULL, dept_id TEXT, role TEXT NOT NULL DEFAULT 'product', code TEXT, capacity INTEGER NOT NULL DEFAULT 8, active INTEGER NOT NULL DEFAULT 1)`,
  `CREATE TABLE IF NOT EXISTS eps(id ${ID}, ref TEXT UNIQUE NOT NULL, first_name TEXT NOT NULL, last_name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, phone TEXT,
    university TEXT, field TEXT, year_of_study TEXT, interest TEXT NOT NULL, product TEXT NOT NULL, regions TEXT, start_date TEXT, duration TEXT, motivation TEXT,
    event_interest TEXT, join_interest TEXT, referral TEXT, member_name TEXT, understood TEXT, rating INTEGER,
    capture_mode TEXT NOT NULL DEFAULT 'online', am_id INTEGER, campaign TEXT, cv_text TEXT, skills TEXT, cv_at ${TS}, aiesec_account INTEGER NOT NULL DEFAULT 0,
    email_check TEXT NOT NULL DEFAULT 'unchecked', status TEXT NOT NULL DEFAULT 'pending_email', verify_token TEXT, verify_expires ${TS},
    dept_id TEXT, member_id INTEGER, ip_hash TEXT, consent INTEGER NOT NULL DEFAULT 0,
    created_at ${TS} NOT NULL, verified_at ${TS}, assigned_at ${TS}, updated_at ${TS} NOT NULL, reminded_at ${TS}, nudged_at ${TS})`,
  `CREATE TABLE IF NOT EXISTS events(id ${ID}, ep_id INTEGER NOT NULL, ts ${TS} NOT NULL, kind TEXT NOT NULL, detail TEXT)`,
  `CREATE TABLE IF NOT EXISTS outbox(id ${ID}, ts ${TS} NOT NULL, kind TEXT NOT NULL, to_addr TEXT NOT NULL, cc TEXT, subject TEXT NOT NULL, body TEXT NOT NULL, ep_id INTEGER, delivery TEXT NOT NULL DEFAULT 'queued')`,
  `CREATE TABLE IF NOT EXISTS opportunities(id ${ID}, title TEXT NOT NULL, product TEXT NOT NULL, country TEXT NOT NULL, city TEXT, region TEXT, duration_months DOUBLE PRECISION,
    start_date TEXT, deadline TEXT, skills TEXT, description TEXT, slots INTEGER NOT NULL DEFAULT 1, link TEXT, status TEXT NOT NULL DEFAULT 'open', created_at ${TS} NOT NULL, notified_at ${TS})`,
  `CREATE TABLE IF NOT EXISTS applications(id ${ID}, ep_id INTEGER NOT NULL, opp_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'proposed', score INTEGER, created_at ${TS} NOT NULL, updated_at ${TS} NOT NULL, UNIQUE(ep_id, opp_id))`,
  `CREATE TABLE IF NOT EXISTS automation_runs(id ${ID}, ts ${TS} NOT NULL, name TEXT NOT NULL, affected INTEGER NOT NULL DEFAULT 0, detail TEXT)`,
  // ---- TM Corner: the LC's own people, EB-declared activities, attendance, leadership reviews ----
  `CREATE TABLE IF NOT EXISTS lc_members(id ${ID}, name TEXT NOT NULL, email TEXT, phone TEXT, team TEXT, job_title TEXT, status TEXT NOT NULL DEFAULT 'active', joined_at TEXT, notes TEXT, onboarding TEXT NOT NULL DEFAULT '', created_at ${TS} NOT NULL, updated_at ${TS} NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS lc_activities(id ${ID}, title TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'team_building', description TEXT, starts_at ${TS} NOT NULL, ends_at ${TS} NOT NULL, location TEXT, mandatory INTEGER NOT NULL DEFAULT 0, declared_by TEXT, status TEXT NOT NULL DEFAULT 'planned', outcome TEXT, cal_event_id INTEGER, created_at ${TS} NOT NULL, updated_at ${TS} NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS lc_attendance(id ${ID}, activity_id INTEGER NOT NULL, member_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'invited', updated_at ${TS} NOT NULL, UNIQUE(activity_id, member_id))`,
  `CREATE TABLE IF NOT EXISTS lc_reviews(id ${ID}, member_id INTEGER NOT NULL, reviewed_at TEXT NOT NULL, reviewer TEXT, empowering INTEGER NOT NULL, solution INTEGER NOT NULL, world INTEGER NOT NULL, aware INTEGER NOT NULL, notes TEXT, created_at ${TS} NOT NULL)`,
  // ---- Calendar (two-way sync with Google Calendar) ----
  `CREATE TABLE IF NOT EXISTS calendar_events(id ${ID}, title TEXT NOT NULL, description TEXT, location TEXT, kind TEXT NOT NULL DEFAULT 'event', starts_at ${TS} NOT NULL, ends_at ${TS} NOT NULL, all_day INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'bardo', google_id TEXT, google_updated TEXT, readonly INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 1, deleted INTEGER NOT NULL DEFAULT 0, ref_type TEXT, ref_id INTEGER, created_at ${TS} NOT NULL, updated_at ${TS} NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS links(id ${ID}, title TEXT NOT NULL, url TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'other', notes TEXT, pinned INTEGER NOT NULL DEFAULT 0, created_at ${TS} NOT NULL, updated_at ${TS} NOT NULL)`,
  // ---- aiesec.org opportunities read from the public site (used for CV -> opportunities) ----
  `CREATE TABLE IF NOT EXISTS site_opps(id ${ID}, url TEXT NOT NULL UNIQUE, site_id TEXT, product TEXT, title TEXT, country TEXT, city TEXT, skills TEXT, description TEXT, duration_months DOUBLE PRECISION, start_date TEXT, deadline TEXT, status TEXT NOT NULL DEFAULT 'new', error TEXT, fetched_at ${TS}, created_at ${TS} NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS nms_surveys(id ${ID}, title TEXT NOT NULL, link TEXT NOT NULL, intro TEXT, closes_at ${TS}, remind_days INTEGER NOT NULL DEFAULT 3, max_reminders INTEGER NOT NULL DEFAULT 4, audience TEXT NOT NULL DEFAULT 'all', status TEXT NOT NULL DEFAULT 'open', created_at ${TS} NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS nms_members(id ${ID}, survey_id INTEGER NOT NULL, member_id INTEGER NOT NULL, token TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', done_at ${TS}, how TEXT, sent INTEGER NOT NULL DEFAULT 0, last_sent_at ${TS}, UNIQUE(survey_id, member_id))`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_nms_token ON nms_members(token)`,
  `CREATE TABLE IF NOT EXISTS opp_details(opp_id INTEGER PRIMARY KEY, data TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_cal_google ON calendar_events(google_id)`,
  `CREATE INDEX IF NOT EXISTS idx_cal_start ON calendar_events(starts_at)`,
  `CREATE INDEX IF NOT EXISTS idx_att_activity ON lc_attendance(activity_id)`,
  `CREATE INDEX IF NOT EXISTS idx_eps_status ON eps(status)`,
  `CREATE INDEX IF NOT EXISTS idx_eps_created ON eps(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_events_ep ON events(ep_id)`,
];

// Product codes were swapped by mistake in early versions: GTa is Global Talent and GTe is Global Teacher at AIESEC. Existing databases are corrected once.
async function fixProductCodes(fresh) {
  const flag = await db.get("SELECT v FROM settings WHERE k='codes_v2'"); if (flag) return;
  if (!fresh) {
    const sw = col => `${col}=CASE ${col} WHEN 'GTa' THEN 'GTe' WHEN 'GTe' THEN 'GTa' WHEN 'oGTa' THEN 'oGTe' WHEN 'oGTe' THEN 'oGTa' ELSE ${col} END`;
    for (const t of ['eps SET ' + sw('product'), 'eps SET ' + sw('dept_id'), 'opportunities SET ' + sw('product'), 'site_opps SET ' + sw('product'), 'members SET ' + sw('dept_id'), 'departments SET ' + sw('product')]) await db.run('UPDATE ' + t);
    // the department id is the primary key: swap it through a temporary name
    const d = await db.all("SELECT id,email FROM departments WHERE id IN ('oGTa','oGTe')");
    for (const r of d) await db.run('UPDATE departments SET id=? WHERE id=?', ['tmp_' + r.id, r.id]);
    for (const r of d) { const nid = r.id === 'oGTa' ? 'oGTe' : 'oGTa', mail = /^ogt[ae]@/i.test(r.email) ? r.email.replace(/^ogt[ae]/i, nid.toLowerCase()) : r.email; await db.run('UPDATE departments SET id=?, email=? WHERE id=?', [nid, mail, 'tmp_' + r.id]); }
    for (const k of await db.all("SELECT k,v FROM settings WHERE k LIKE 'assign:%'")) { const m = k.k.match(/^assign:(oGT[ae])$/); if (m) { await db.run('UPDATE settings SET k=? WHERE k=?', ['assign:tmp_' + m[1], k.k]); } }
    for (const k of await db.all("SELECT k FROM settings WHERE k LIKE 'assign:tmp_%'")) { const id = k.k.slice(11); await db.run('UPDATE settings SET k=? WHERE k=?', ['assign:' + (id === 'oGTa' ? 'oGTe' : 'oGTa'), k.k]); }
  }
  await db.run("INSERT INTO settings(k,v) VALUES('codes_v2','1')");
}
async function init() {
  for (const s of SCHEMA) await db.run(s);
  let fresh = false;
  if (!(await db.get('SELECT id FROM departments LIMIT 1'))) { fresh = true;
    const dom = process.env.MAIL_DOMAIN || 'aiesec-bardo.example';
    for (const [id, name, product] of [['oGV', 'Outgoing Global Volunteer', 'GV'], ['oGTe', 'Outgoing Global Teacher', 'GTe'], ['oGTa', 'Outgoing Global Talent (Professional)', 'GTa']])
      await db.run('INSERT INTO departments(id,name,email,product) VALUES(?,?,?,?)', [id, name, `${id.toLowerCase()}@${dom}`, product]);
    const mem = [['Alex Meier', 'oGV', 'product', 8], ['Lea Dubois', 'oGV', 'product', 8], ['Mina Aziz', 'oGTe', 'product', 8], ['Jonas Weiss', 'oGTe', 'product', 6],
      ['Sofia Marti', 'oGTa', 'product', 8], ['Ibrahim Sy', 'oGTa', 'product', 8], ['Yasmine Trabelsi', null, 'am', 0], ['Amine Ben Salah', null, 'am', 0]];
    for (const [n, d, r, c] of mem) {
      const code = r === 'am' ? n.split(' ')[0].toLowerCase() : null;
      await db.run('INSERT INTO members(name,email,dept_id,role,code,capacity) VALUES(?,?,?,?,?,?)', [n, `${n.toLowerCase().replace(/[^a-z]+/g, '.')}@${dom}`, d, r, code, c]);
    }
  }
  await fixProductCodes(fresh);
}
let ready; db.ready = () => ready || (ready = init());
module.exports = db;
