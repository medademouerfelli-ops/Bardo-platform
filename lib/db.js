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
  `CREATE INDEX IF NOT EXISTS idx_eps_status ON eps(status)`,
  `CREATE INDEX IF NOT EXISTS idx_eps_created ON eps(created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_events_ep ON events(ep_id)`,
];

async function init() {
  for (const s of SCHEMA) await db.run(s);
  if (!(await db.get('SELECT id FROM departments LIMIT 1'))) {
    const dom = process.env.MAIL_DOMAIN || 'aiesec-bardo.example';
    for (const [id, name, product] of [['oGV', 'Outgoing Global Volunteer', 'GV'], ['oGTa', 'Outgoing Global Teacher', 'GTa'], ['oGTe', 'Outgoing Global Talent (Professional)', 'GTe']])
      await db.run('INSERT INTO departments(id,name,email,product) VALUES(?,?,?,?)', [id, name, `${id.toLowerCase()}@${dom}`, product]);
    const mem = [['Alex Meier', 'oGV', 'product', 8], ['Lea Dubois', 'oGV', 'product', 8], ['Mina Aziz', 'oGTa', 'product', 8], ['Jonas Weiss', 'oGTa', 'product', 6],
      ['Sofia Marti', 'oGTe', 'product', 8], ['Ibrahim Sy', 'oGTe', 'product', 8], ['Yasmine Trabelsi', null, 'am', 0], ['Amine Ben Salah', null, 'am', 0]];
    for (const [n, d, r, c] of mem) {
      const code = r === 'am' ? n.split(' ')[0].toLowerCase() : null;
      await db.run('INSERT INTO members(name,email,dept_id,role,code,capacity) VALUES(?,?,?,?,?,?)', [n, `${n.toLowerCase().replace(/[^a-z]+/g, '.')}@${dom}`, d, r, code, c]);
    }
  }
}
let ready; db.ready = () => ready || (ready = init());
module.exports = db;
