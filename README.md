# AIESEC Bardo

One site from the first form to the realized exchange.

**Attraction form → verified email → product routing → CV/opportunity matching → decision dashboard**

| Page | URL | Who |
|---|---|---|
| Attraction form (online, from an Instagram post) | `/apply?src=instagram` | students |
| Attraction form (at a university, guided by a member) | `/apply?am=amine` (one link per Attraction Manager, see **Attraction** in the dashboard) | member + student |
| Dashboard | `/` | committee (admin key) |

## How it flows
1. The student fills the form (same questions as the Tally form). Guided forms also capture the member and the 1–5 rating of the explanation. A CV can be pasted or uploaded (PDF/DOCX are read in the browser).
2. Email is validated (syntax, disposable domains, domain lookup), the student is saved as **Awaiting email** and gets a 48 h confirmation link.
3. On confirmation the student is routed by the opportunity type chosen: Professional → **oGTe**, Teaching → **oGTa**, Volunteering → **oGV**, then to the member of that product with the most free capacity. The member (department in copy) and the student are emailed.
4. **Matching** (dashboard → Matching): give an opportunity, get the ranked CVs; give a CV, get the ranked opportunities. Scores use skills found in the CV, field, product, region, duration and start date, and each result shows why.
5. The committee moves each applicant through Contacted → Applied → Interview → Matched → Approved → Realized. The dashboard shows where applicants are lost, which products lack opportunities, and how each Attraction Manager and channel performs.

## Run locally (no install)
Needs Node 22.5+. Data is a local SQLite file.

    node server.js          # http://localhost:3000   (admin key: aiesec)
    node seed.js            # optional demo data
    npm test

## Deploy on Vercel
1. Push this folder to GitHub, import it in Vercel.
2. **Storage → Neon (Postgres)** → connect it to the project. This adds `DATABASE_URL`. Tables are created automatically.
3. Add environment variables:

| Variable | Required | What it does |
|---|---|---|
| `ADMIN_KEY` | yes | Dashboard password. There is no default in production; the dashboard stays locked until you set it. |
| `CRON_SECRET` | yes | Any long random string. Vercel sends it with the daily automation run. |
| `BASE_URL` | recommended | Your public address, used in email links. |
| `RESEND_API_KEY`, `MAIL_FROM` | to send real emails | From resend.com. Without it, emails are only recorded in the Email outbox page. Verify your domain in Resend before using your own `MAIL_FROM`. |
| `MAIL_DOMAIN` | optional | Domain for the example team emails created on first boot. |
| `DIGEST_TO` | optional | Receives the Monday KPI digest. |
| `WEBHOOK_URL` | optional | Slack, Make, Zapier or n8n incoming webhook for events. |

4. **Before sharing the form**, open **Teams** and replace the example team with your real members and department emails (the first boot creates example people with `.example` addresses that cannot receive mail). Check each Attraction Manager's link.

## Automations (daily at 07:00 UTC, `vercel.json`)
Expire unconfirmed links after 48 h · remind applicants who have not confirmed after 24 h · nudge owners who have not made contact after 24 h · alert departments when a new opportunity has matching unplaced applicants · Monday KPI digest. Run any of them by hand from **Automations**.

## Known limits
- Pages load Tailwind, Google Fonts and Material Symbols from CDNs. It works, but for best speed on phones, pre-build the CSS with the Tailwind CLI.
- The CV match is keyword and skill based, not a language model. It is a shortlist tool; a person decides.
