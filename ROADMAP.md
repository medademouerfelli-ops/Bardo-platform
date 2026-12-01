# What to improve next

Items are ordered by how much they protect your real students and your data. "Seen" means I observed it in the running app or code. "Idea" is a suggestion I could not verify from here.

## Before you share the form widely
1. **Send real emails (seen).** Until `RESEND_API_KEY` and a verified domain are set, nothing reaches students. Test one full application and open the email on a phone.
2. **Replace the example team and department emails (seen).** Use **Teams → Import team** with "Pause all current members first", then set each department email. If a department has no active member, its applicants go to the department email, so that address must be real and read daily.
3. **One shared admin password (seen).** Everyone on the committee uses the same key, so you cannot tell who did what or remove one person's access. Move to individual logins with roles: Attraction Managers see only their own applicants, product members only their department, VPs see everything.
4. **Mail scanners can confirm emails for students (seen).** The confirmation link works on a plain click, so a scanner that opens links automatically can mark an email as confirmed before the student does. Change the link to open a page with a "Confirm my email" button.
5. **Personal data (seen, plus a legal check).** The app stores names, phones, CVs and motivations, and has a consent box, but no page to read the policy, no way to delete or anonymise one applicant, and no retention rule for CVs. Add a privacy page, a delete button, and delete CV text after a fixed period. Check your national data-protection rules (in Tunisia, the INPDP) with your committee.
6. **Backups (idea).** Check what restore window your Neon plan gives you, and export applicants to CSV regularly until you are sure.

## First month
7. **Targets and pacing on the dashboard (seen).** Your original template showed a goal ("78% achieved, 22 days left"). The current dashboard shows counts but no targets. Add a settings page for the term's goals (captured, matched, realized per product) and show progress against time.
8. **French and Arabic form (idea).** The form is English only. A French version, and maybe Arabic, would likely lower drop-off at university stands. Measure it: the dashboard already shows where applicants stop.
9. **Reach students where they answer (idea).** You collect phone numbers. A WhatsApp message for "your member will call you" and for reminders usually gets a faster reply than email. This needs a WhatsApp provider and consent wording.
10. **Test the dashboard on a phone (not verified).** The form is checked on a phone; I only reviewed the dashboard on a desktop width. Members will open it on their phones.
11. **Accessibility check (not verified).** Contrast, keyboard use and screen-reader labels have not been audited.
12. **Automatic checks on every push (idea).** Add a GitHub Action that runs `npm test` so a bad change is caught before Vercel deploys it. Right now 16 tests cover the server, none cover the screens.
13. **Know when it breaks (idea).** Add a free uptime check on `/api/public/config`, and read the Vercel **Logs** after each campaign.

## Matching
14. **It is keyword and skill based (seen).** It finds "Python" and "comptabilité" through a skill list, not meaning. It is a good shortlist, not a decision. Improve it with the outcome data you will collect: which proposals led to applications and realizations, then adjust the weights.
15. **Keep opportunities fresh (seen).** They are added by hand or by CSV. If the PFE book or AIESEC.org can export them, import on a schedule so the list does not go stale.

## Polish
16. **Icons and fonts still load from Google (seen).** The stylesheet is now local, but Material Symbols and the two fonts come from Google. Self-host them, or replace the icons with a small inline set, for faster loads and offline use.
17. **Per-member and per-campaign QR codes (idea).** The links exist (`?am=` and `?src=`); a page that prints one QR per member and per Instagram post would save time at stands.
18. **Free Vercel plan runs automations once a day (seen).** Owner nudges after 24 hours are fine; anything faster needs a paid plan or a different scheduler.

## How to rebuild the stylesheet
After changing class names in `public/*.html` or `public/*.js`:

    npm i -D tailwindcss
    node scripts/build-css.mjs

It rewrites `public/styles.css`, which is committed, so Vercel needs no build step.

## Done: TM Corner and Google Calendar
TM Corner (members, EB activities, attendance, leadership reviews) and a two-way Google Calendar sync. Still open: real-Google check, recurring-event editing, Google push notifications (webhooks) instead of polling, per-team calendars.

## Done in the latest round
- Guided vs online applicants in Attraction, no attraction manager or rating asked online.
- Add applicant and import CSV with CVs.
- Opportunity filters: backgrounds, languages, logistics.
- National Membership Survey tracking, automatic reminders, announcements, activity reminders.
- Google Calendar: calendar id from a link, tolerant key, connection test, repeating events, read-only iCal option.

## Ideas next
- Shared saved filter sets for the whole team (today they are saved in the browser).
- Read the NMS respondents automatically from the survey tool.
- Real-Google check of repeating events with a large calendar.
