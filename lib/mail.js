'use strict';
// Every email goes to the outbox table. If RESEND_API_KEY is set it is also sent for real (https://resend.com).
const fs = require('fs'), path = require('path');
const db = require('./db');
async function deliver({ kind, to, cc, subject, body, ep_id }) {
  const id = await db.insert('INSERT INTO outbox(ts,kind,to_addr,cc,subject,body,ep_id,delivery) VALUES(?,?,?,?,?,?,?,?)', [Date.now(), kind, to, cc || null, subject, body, ep_id || null, 'queued']);
  let delivery = 'queued';
  if (process.env.RESEND_API_KEY) {
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
      const r = await fetch('https://api.resend.com/emails', { method: 'POST', signal: ctl.signal, headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: process.env.MAIL_FROM || 'AIESEC Bardo <onboarding@resend.dev>', to: [to], cc: cc ? [cc] : undefined, subject, text: body }) });
      clearTimeout(t); delivery = r.ok ? 'sent' : 'failed: ' + r.status + ' ' + (await r.text()).slice(0, 120);
    } catch (e) { delivery = 'failed: ' + e.message; }
    await db.run('UPDATE outbox SET delivery=? WHERE id=?', [delivery, id]);
  } else if (!process.env.VERCEL) {
    try { const dir = path.join(__dirname, '..', 'data', 'outbox'); fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${id}-${kind}.eml`), `To: ${to}\n${cc ? 'Cc: ' + cc + '\n' : ''}Subject: ${subject}\n\n${body}\n`); } catch {}
  }
  return id;
}
async function webhook(event, payload) { // optional: Make / Zapier / n8n / Slack-compatible incoming webhook
  if (!process.env.WEBHOOK_URL) return;
  try { await fetch(process.env.WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(4000), body: JSON.stringify({ event, text: `[Bardo] ${event}: ${payload.summary || ''}`, ...payload }) }); } catch {}
}
module.exports = { deliver, webhook };
