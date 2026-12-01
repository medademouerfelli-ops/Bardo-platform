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
3. On confirmation the student is routed by the opportunity type chosen: Professional → **oGTa**, Teaching → **oGTe**, Volunteering → **oGV**, then to the member of that product with the most free capacity. The member (department in copy) and the student are emailed.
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

## Import your real data
See `templates/README.md`. In the dashboard: **Teams → Import team** (tick "Pause all current members first" to replace the example team) and **Opportunities → Import**. Templates: `templates/team-template.csv`, `templates/opportunities-template.csv`.

Next improvements: see `ROADMAP.md`.

## Automations (daily at 07:00 UTC, `vercel.json`)
Expire unconfirmed links after 48 h · remind applicants who have not confirmed after 24 h · nudge owners who have not made contact after 24 h · alert departments when a new opportunity has matching unplaced applicants · Monday KPI digest. Run any of them by hand from **Automations**.

## Known limits
- Styling is a local file (`public/styles.css`, rebuilt with `node scripts/build-css.mjs`). Google Fonts and the Material Symbols icon font are still loaded from Google.
- The CV match is keyword and skill based, not a language model. It is a shortlist tool; a person decides.

## TM Corner and Google Calendar

**TM Corner** (sidebar) has five tabs: Overview, Members (roster, onboarding checklist, status, CSV import), LC building (activities declared by the Executive Board, with invitations, optional email, attendance and outcome), Leadership (reviews on the four leadership qualities, 1 to 5) and Calendar.

Declaring an activity adds it to the calendar. Marking it done with attendance feeds each member's participation rate. Bardo flags members who are at risk, under 50% participation (3+ records), unfinished onboarding after 30 days, or without a review after 60 days.

### Connecting the LC Google Calendar
**Quickest, read-only:** in Google Calendar open the LC calendar → Settings and sharing → Integrate calendar → copy the **Secret address in iCal format** → add it in Vercel as `GOOGLE_ICAL_URL` and redeploy. Bardo shows the calendar, including repeating meetings. Events made in Bardo stay in Bardo.

**Two-way:** follow the steps below. `GOOGLE_CALENDAR_ID` can be the address, a Google Calendar link, or the code after `cid=`. `GOOGLE_SERVICE_ACCOUNT_JSON` can be the file as is, in quotes, or base64. In TM Corner → Calendar press **Test connection**: it checks the key, the calendar, the sharing and writing, and says what to fix. Repeating Google events now appear once per occurrence.

### Connecting Google Calendar (two-way)
1. Google Cloud Console: create a project, enable **Google Calendar API**.
2. Create a **service account**, then add a **JSON key**. Download it.
3. In Google Calendar, open the LC calendar → Settings and sharing → Share with specific people → add the `client_email` from the JSON with **Make changes to events**.
4. Copy the **Calendar ID** (same page).
5. Vercel → Settings → Environment Variables: `GOOGLE_SERVICE_ACCOUNT_JSON` (whole file), `GOOGLE_CALENDAR_ID`, optional `TZ_NAME` (default `Africa/Tunis`). Redeploy.

Rules: changes made in Bardo are sent first, then Google's changes come back. If both changed, the later change wins. Recurring Google events are read-only in Bardo. Activity events are edited in LC building (a change made in Google is copied to the activity). Sync runs on Sync now, when the Calendar tab opens (if the last sync is over 2 minutes old), after each change, and daily at 07:00 UTC. A failed push stays pending and is retried.

## Surveys and notices (TM Corner → Surveys & notices)
- **National Membership Survey:** paste the survey link, choose who gets it and the closing date. Members get the NMS message with a personal link. Bardo records who finished (members confirm with the link in the email, you tick them, or you paste the respondents) and **reminds everyone who has not** every few days, up to a maximum, with a last call before it closes. Bardo never sees the answers.
- **Announcements:** email all members, one team, or members at risk.
- **Activity reminders:** invited members get an email 3 days before a mandatory activity and the day before any activity. Declaring an activity can email them at once.
- Reminders run in the daily job (Automations). **Remind now** sends one immediately. Without `RESEND_API_KEY` emails stay in the Email outbox.

## Opportunities from an aiesec.org link
Matching → "I have an opportunity" → paste a link like `https://aiesec.org/opportunity/global-teacher/1332209` → **Read and find CVs**. Bardo reads the page (structured data first, then the visible text), saves it as an opportunity (product comes from the link: global-teacher = GTe, global-talent = GTa, global-volunteer = GV), and ranks the CVs.
- If the page does not state the duration or start date, Bardo assumes 3 months (1.5 for GV) and 30 days from now, and says so. If the title, product or country is unclear, a form opens to complete them.
- If aiesec.org blocks the server or needs a login, Bardo asks you to paste the page text instead, and works from that.
- Only `https://aiesec.org` opportunity links are read.
- **CV to opportunities:** Bardo ranks the opportunities saved in it. aiesec.org has no public search Bardo can call, so the CV result shows the CV's keywords and a button to open aiesec.org search. Paste any listing you like into "I have an opportunity" to see how well the CV fits.

## Matching filters
Each opportunity keeps the **studies wanted, languages and logistics** (accommodation, meals, airport pickup, stipend, visa support, insurance, certificate, remote). Bardo reads them from the aiesec.org page or the description; check them with **Details** on the Opportunities list. In Matching → CV → opportunities the **Filter** panel keeps only what you need (product, destination, duration, start dates, studies, language, must-include items, deadline) and you can save a filter set. An opportunity that says “no” to something you require is always hidden. One that says nothing is kept unless you choose to hide it. A matching background raises the score a little, a clear mismatch lowers it.

## Who manages new applicants
Teams → each department card → **New applicants go to**: the least busy member (automatic, default), nobody yet (you assign them in the Pipeline), or always one named member. If that person is paused, Bardo falls back to balancing. Pipeline → filter "No manager yet" lists applicants waiting.

## Links
Sidebar → Links: shared bookmarks with categories, pinned links, search and copy.
