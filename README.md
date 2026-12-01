# Lavender: website, booking, classroom and whiteboard

Lavender is an online tutoring website for K-12 children. This folder is one project that you deploy to Vercel. It contains:

| Part | Address | What it does |
|---|---|---|
| Landing page | `/` | Introduces Lavender: subjects, regions, benefits, three steps, FAQ |
| Booking | `/book` | Parents pick a 30-minute time (shown in their own time zone) and book |
| Accounts | `/signup`, `/login`, `/forgot-password`, `/reset-password` | Parent and tutor accounts |
| Dashboard | `/dashboard` | Overview: next lesson, lessons, reports, profile progress. A pop-up reminds people about missing profile details ("Remind me later" hides it until the browser is closed) |
| Profile | `/profile` | Name, WhatsApp, time zone; parents add children; tutors add subjects, grades and a short bio |
| Classroom | `/classroom?...` | Private video room (Daily.co) with the whiteboard beside it |
| Whiteboard | `/board` | Drawing board for lessons. Files stay on the tutor's device |
| Lesson reports | `/report-write`, `/report` | After every lesson (demo lessons too), the tutor writes quick notes, AI drafts a report on strengths and areas to work on, the tutor checks it and sends it to the parent's account |

## Try it on your computer first (no setup needed)

You need [Node.js](https://nodejs.org) version 20 or newer.

```powershell
npm install
```

```powershell
npm run dev:fake
```

Then open http://localhost:3000. In this **local test mode**, Google Calendar, accounts, video and the AI writer are all fake and kept in memory. Nothing is sent anywhere. You can book lessons, sign up, log in and use the board. Password reset links are printed in the terminal window instead of emailed. To try lesson reports, sign up as a tutor (tutors are approved at once in local mode): a sample lesson with "Zara" is waiting for a report.

To run the automated tests:

```powershell
npm test
```

## The values you must enter

Enter these in Vercel under **Project → Settings → Environment Variables**. For local use with real services, you can put them in a file named `.env`, copied from `.env.example`. Never share or commit that file.

| Name | Required? | Where to find it |
|---|---|---|
| `SITE_URL` | Yes | Your site address with `https://` and no slash at the end, e.g. `https://lavender.vercel.app` |
| `APP_SECRET` | Yes | A long random secret (at least 32 characters). Create one with the command in "Make APP_SECRET" below |
| `WHATSAPP_NUMBER` | Yes | Tutor WhatsApp number, digits only with country code: `2348175666957` |
| `GOOGLE_CLIENT_ID` | Yes | Google Cloud, step 4 below |
| `GOOGLE_CLIENT_SECRET` | Yes | Google Cloud, step 4 below |
| `GOOGLE_REFRESH_TOKEN` | Yes | From the script in step 5 below |
| `GOOGLE_CALENDAR_ID` | Yes | Google Calendar settings, step 6 below (or `primary`) |
| `SUPABASE_URL` | Yes (for accounts) | Supabase, step A below |
| `SUPABASE_PUBLISHABLE_KEY` | Yes (for accounts) | Supabase, step A below |
| `SUPABASE_SECRET_KEY` | Yes (for accounts) | Supabase, step A below. **Keep this one very private** |
| `CRON_SECRET` | Yes (for Supabase free plan) | A long random secret, made the same way as `APP_SECRET`. Turns on the daily keep-alive job |
| `GROQ_API_KEY` | Optional | Groq console, see "Groq" below. Without it, tutors write reports by hand |
| `GROQ_MODEL` | Optional | Leave empty to use `openai/gpt-oss-120b` (Groq retired the Llama 3 models in August 2026) |
| `DAILY_API_KEY` | Optional | Daily.co dashboard. Without it, bookings get a Google Meet link instead of the classroom |
| `VIDEO_PROVIDER` | Recommended | Which video lessons use: `livekit`, `daily` or `meet` (Google Meet links). Other keys can stay in place |
| `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | For LiveKit video | LiveKit Cloud project settings, see "LiveKit" below |
| `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` | Optional | Upstash console. Without them, rate limits are kept in memory |
| `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET` | Optional | Cloudflare dashboard. Set both or neither |

### Make APP_SECRET

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Copy the long line it prints into `APP_SECRET`.

## Google Calendar (booking times and lesson events)

The website reads the tutor's calendar so busy times are hidden, and it adds an event for each booking. It only asks Google for one permission: **calendar.events**.

1. **Create a project.** Go to https://console.cloud.google.com, sign in with the Google account that owns the tutor's calendar, click the project menu at the top, then **New project**. Name it "Lavender" and click **Create**. Make sure the new project is selected.
2. **Turn on the Calendar API.** In the search bar type "Google Calendar API", open it and click **Enable**.
3. **Set up the OAuth consent screen.** Go to **APIs & Services → OAuth consent screen** (it may be called **Google Auth Platform**). Click **Get started**.
   - App name: `Lavender`. User support email: your email.
   - Audience: **External**.
   - Contact email: your email. Agree and click **Create**.
   - Open **Data access** (or **Scopes**), click **Add or remove scopes**, search for `calendar.events`, tick `.../auth/calendar.events`, and save.
   - Open **Audience** and click **Publish app**, then confirm. **This matters:** while the app is in "Testing", Google stops the refresh token working after 7 days. You do not need Google's verification for your own use. You will just see a warning screen in step 5.
4. **Create the client ID.** Go to **Clients** (or **Credentials → Create credentials → OAuth client ID**). Application type: **Desktop app**. Name: `Lavender server`. Click **Create**. Copy the **Client ID** into `GOOGLE_CLIENT_ID` and the **Client secret** into `GOOGLE_CLIENT_SECRET`.
5. **Get the refresh token** on your own computer. In this folder, run:

   ```powershell
   npm run get-token
   ```

   Paste the client ID and secret when asked. The script prints a web address. Open it, sign in with the tutor's Google account and click **Allow**. If you see "Google hasn't verified this app", click **Advanced → Go to Lavender (unsafe)**. It is your own app. The terminal then prints the refresh token. Copy it into `GOOGLE_REFRESH_TOKEN`. (The script uses PKCE and a random state value, and talks only to Google.)
6. **Calendar ID.** Open Google Calendar → the three dots next to the calendar → **Settings and sharing** → **Integrate calendar** → **Calendar ID**. For the main calendar you can simply use `primary`.

## Supabase (log in, sign up, forgot password)

A. Go to https://supabase.com, create a free account and a **New project** (choose a strong database password and a region near your families). When it is ready, open **Project Settings → API Keys** (or **API**):
   - **Project URL** → `SUPABASE_URL`
   - **Publishable key** (older projects: `anon` key) → `SUPABASE_PUBLISHABLE_KEY`
   - **Secret key** (older projects: `service_role` key) → `SUPABASE_SECRET_KEY`

B. **Create the tables.** Open **SQL Editor → New query**, paste everything from `supabase/schema.sql`, and click **Run**.

C. **Web addresses.** Open **Authentication → URL Configuration**.
   - Site URL: your `SITE_URL`.
   - Redirect URLs: add `https://YOUR-SITE/login` and `https://YOUR-SITE/reset-password`.

D. **Emails.** Supabase's built-in email only sends a few emails per hour and, on new projects, only to your own team. Before launch, open **Authentication → Emails → SMTP Settings** and connect an email service (for example Resend or Brevo, both with free plans). You can also edit the wording of the "Confirm signup" and "Reset password" emails there.

E. **Keeping the project awake.** On the free plan, Supabase pauses a project after 7 days without activity, and log in, sign up and reports stop working until you press "Restore" in Supabase. To prevent this, the site has a daily job: Vercel Cron calls `/api/keepalive` once a day (06:17 UTC, set in `vercel.json`) and it makes one tiny database read. To switch it on, add `CRON_SECRET` in Vercel (any long random value, at least 16 characters) and redeploy. Vercel sends this secret with each call, and everyone else is refused. You can check it ran in Vercel under **Project → Settings → Cron Jobs** (or the function logs).

F. **Approving tutors.** New tutors start as **pending**. To approve one, open **Table Editor → profiles**, find the tutor, change `tutor_status` to `approved`, and save. Approved tutors see the lessons and join the classroom as the room owner.

## Groq (AI lesson report drafts), optional

1. Sign up at https://console.groq.com (there is a free plan with rate limits).
2. Open **API Keys → Create API Key**, name it "Lavender", and copy it into `GROQ_API_KEY`.
3. Optional but recommended: in **Settings → Data Controls**, turn on Zero Data Retention if it is offered for your account.

**How lesson reports work**

1. After a lesson starts, the tutor sees **Write report** next to it on their dashboard (lessons from the last 14 days are listed).
2. The tutor fills a short form: what was covered, ticks for strengths and areas to work on, engagement, and any notes.
3. Groq writes a draft. **The child's name is never sent to Groq**; the AI writes a placeholder and the server puts the name back. Only the grade, subject and the tutor's notes are sent.
4. The tutor reads and edits the draft, then presses **Send to parent**. Nothing reaches a parent without the tutor checking it. If the AI is down, the tutor can press **I'll write it myself**.
5. If the parent was logged in when they booked, the report appears in their account straight away. If not, the tutor gets a private invite link (with a **Share on WhatsApp** button). The parent opens it, creates a free account or logs in, and the report is saved to their account. The link works once and lasts 60 days; the tutor can make a new one.

If you set up Supabase before lesson reports or profiles were added, run `supabase/schema.sql` again. It is safe to run more than once: it only adds what is missing (the `reports` table and the new profile columns).

**What counts as a complete profile**

- Parents: full name, WhatsApp number, time zone, and at least one child.
- Tutors: full name, WhatsApp number, time zone, subjects, grades, and a short bio.

To change this list, edit `lib/profile.js`.

## LiveKit (video inside the classroom), recommended

LiveKit Cloud has a free plan ("Build") with no credit card: about 5,000 participant-minutes a month (roughly 80 thirty-minute demo lessons with tutor and child). When the free minutes run out, new calls stop working until the next month; you are never charged unless you choose a paid plan.

1. Sign up at https://cloud.livekit.io and create a project (name it "Lavender").
2. Open **Settings → Keys** (or **API Keys**) and create a key. Copy:
   - the **WebSocket URL**, which looks like `wss://lavender-xxxx.livekit.cloud`, into `LIVEKIT_URL`
   - the **API Key** into `LIVEKIT_API_KEY`
   - the **API Secret** into `LIVEKIT_API_SECRET` (keep this private)
3. In Vercel set `VIDEO_PROVIDER` to `livekit` and redeploy.

Each booking then gets a private classroom link. Tutors join as "Tutor" (they can share their screen); everyone else joins as "Student". Room names are random codes and no names or emails are sent to LiveKit. Usage is shown in the LiveKit dashboard.

## Daily.co (video inside the classroom), optional

1. Sign up at https://dashboard.daily.co (the free plan includes 10,000 participant-minutes each month).
2. Open **Developers** and copy the **API key** into `DAILY_API_KEY`.

Each booking then gets a private classroom link. Its room closes one hour after the lesson ends. Without this key, bookings get a Google Meet link instead, and the tutor shares the `/board` tab in Meet.

## Upstash Redis (rate limits), optional

At https://console.upstash.com create a **Redis** database, open it, and copy the **REST URL** and **REST token** from the "REST API" section. Without these, limits are kept in the memory of each server copy, which is weaker on Vercel.

## Cloudflare Turnstile (bot check), optional

In the Cloudflare dashboard open **Turnstile → Add widget**. Add your domain, pick **Managed**, and copy the **Site key** and **Secret key** into `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET`.

## Deploy to Vercel

1. Put this folder in a GitHub repository (the `.gitignore` already leaves out `node_modules`, `.env` and build files).
2. At https://vercel.com click **Add New → Project** and import the repository. Framework preset: **Other**. The build settings come from `vercel.json`, so leave them as they are.
3. Add all the environment variables from the table above, then click **Deploy**.
4. Set `SITE_URL` to the final address (for example your own domain) and redeploy. Do the same in Supabase step C.

## Before launch: your checklist

- [ ] Set the real tutor hours in `config/hours.js` (time zone Africa/Lagos).
- [ ] Replace `public/img/logo.svg` (and `public/img/favicon.svg`) with the final logo, keeping the same names.
- [ ] Set all the environment variables in Vercel, including a fresh `APP_SECRET` and `CRON_SECRET`.
- [ ] After deploying, check in Vercel (Settings → Cron Jobs) that the keep-alive job appears, and run it once with "Run".
- [ ] Publish the Google OAuth app (step 3) so the refresh token does not expire after 7 days.
- [ ] Connect an email service in Supabase (step D) so confirmation and reset emails arrive.
- [ ] Test one real booking: book a time, check the event and link in Google Calendar, open the classroom link, and press "Confirm on WhatsApp".
- [ ] Test sign up, the confirmation email, log in, and forgot password with a real email address.
- [ ] Approve one tutor account and check that the lessons show on the tutor's dashboard.
- [ ] Add a Groq API key, write one real lesson report, and read it as a parent.
- [ ] Mention lesson reports (and that an AI helps draft them from the tutor's notes) in your privacy notice for parents.

## Known limits

- **The whiteboard does not sync between users.** Each person sees only their own board. The tutor shows the board to the child by sharing the tab, with "Share screen" in the classroom or "Present now → A tab" in Google Meet.
- Board pages are lost when the tab is closed or reloaded. Use "Save page as image" to keep a page.
- Times are shown in the visitor's time zone. Weekly hours are set in one file, with no admin screen.
- Bookings are stored only as Google Calendar events. Cancelling or moving a lesson is done in Google Calendar and on WhatsApp.
- One tutor calendar. Approved tutors all see every upcoming lesson.
- Accounts: children never get logins. Parents add them as profiles.
- The classroom video uses Daily's ready-made screen. Daily's free plan has a monthly minute limit.
- Very large PDFs: only the first 150 pages are added. Each file can be up to 60 MB.
- Lesson reports are written from the tutor's notes only. The AI does not watch or hear the lesson. Groq's free plan has rate limits; if it is busy, the tutor can try again or write the report by hand. A sent report cannot be edited.
- Parents who booked without an account need the invite link from the tutor to see a report.

## Security checklist

| Item | How it is done |
|---|---|
| Secrets only on the server | Read from environment variables in `lib/`. Nothing secret in `public/` (checked by a test) |
| No `.env` in the project | Only `.env.example` with empty values (checked by a test) |
| Content-Security-Policy | `vercel.json`: `script-src 'self'` (plus Cloudflare Turnstile), no inline scripts, no eval, `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'` |
| Other headers | HSTS, X-Content-Type-Options, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy, COOP, CORP |
| Origin check | Every POST and DELETE checks the `Origin` header against `SITE_URL` |
| JSON only, size limit | Only `application/json` accepted. Bodies over 8 KB refused |
| Allow-list validation | `lib/validate.js`. Unknown fields refused. Grades, subjects and roles from fixed lists |
| Rate limits per IP | Upstash Redis if set, memory otherwise |
| Bot checks | Honeypot field, signed minimum fill time, optional Turnstile |
| No error details to visitors | Google, Supabase and Daily errors go to the server log only |
| No `innerHTML` | Visitor text is set with `textContent` (checked by a test) |
| Meet links | Accepted only if they start with `https://meet.google.com/` |
| Smallest Google permission | `calendar.events` only |
| noindex | `/board`, `/api`, `/classroom`, `/dashboard`, `/reset-password`, `/report`, `/report-write` |
| Sessions | HttpOnly, Secure, SameSite=Lax cookies. The browser never sees a token |
| Database | Row Level Security on, with no public access. Only the server's secret key can read or write |
| Classroom links | Signed (HMAC) and time-limited. The video token is made fresh for each join |
| Files on the board | Read in the browser only, never uploaded |
| AI reports | Child's name never sent to the AI. AI output is checked, trimmed and shown as plain text. A tutor reviews every report. Parents only see their own reports. Invite codes are stored only as a hash, work once and expire |

## Dependencies

There are **no runtime dependencies**. The server uses only Node's built-in features and calls Google, Supabase, Daily, Groq, Upstash and Cloudflare with plain `fetch`. The development dependencies are copied into `public/vendor` at build time:

| Package | Why |
|---|---|
| `pdfjs-dist` 6.5.438 (pinned) | Shows PDF pages on the whiteboard. Bundled, not loaded from a CDN. Has the fix for CVE-2024-4367; `npm audit` reports 0 issues |
| `@fontsource-variable/fredoka`, `@fontsource-variable/nunito`, `@fontsource/cormorant-garamond` | The brand fonts, served from our own site so no visitor data goes to Google Fonts |
| `livekit-client` 2.26.1 (pinned, Apache-2.0) | The classroom video call. Bundled into `public/vendor`, not loaded from a CDN; `npm audit` reports 0 issues |

## Project map

```
api/router.js   The one Vercel function: sends each /api address to its route (Hobby plan allows 12 functions)
routes/         Server routes (one file per /api address)
lib/            Server logic: booking, slots, time zones, Google, accounts, Daily, security
config/hours.js Tutor weekly hours
public/         Pages, styles and browser scripts
scripts/        Local server, vendor copy, Google token script
supabase/       Database tables
tests/          Automated tests (npm test)
```
