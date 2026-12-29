# Renee site (Cloudflare Worker)

One Worker serves the whole repo as a site and adds `/api` for sign-in, accounts and the news admin.
Config: `../wrangler.toml`. Static files: everything in the repo except what `.assetsignore` lists.

| Path | What |
| --- | --- |
| `/` | Project list |
| `/auth/` | Sign-in page; sends you to LF `/renee-auth/`, which posts a fresh LF token back |
| `/news-intelligence-engine/admin/` | News admin: clock synced to the server, schedules, latest data, rerun, editing our timers |
| `/admin/` | Accounts: list, add, role, enable/disable, force sign-out, approve or reject requests, audit log |

## Sign-in (Core AI 06-auth.md, 獨立子站／跨網域 App 的登入信任)

- Google sign-in always happens in LF (Firebase popup). LF posts its fresh ID token to `/api/auth/lf`.
- `lf-token.mjs` checks the signature against Google's keys, issuer and audience (`linfamily-31cb6`), age (≤5 min),
  verified email, the Origin header (`https://linfamily.pages.dev`) and single use. LF roles are not passed on.
- Our own list decides who may enter. Unknown people become a request. Session: random token kept in the
  browser (`localStorage`), only its SHA-256 stored on the server, 14 days, revocable at once.
- Roles: `member` sees the news admin; `admin` also reruns, edits timers and manages members;
  `superuser` (from `SUPERUSER_EMAILS`) also manages admins.

## Timers and runs

- `news-intelligence-engine/schedules.json` holds the defaults (ChatGPT report times, Taipei). Admins edit the live
  copy in the admin page; it is stored in the Durable Object and the cron uses it.
- Cron every 5 minutes: when a collect time (report time minus the lead, default 15 min) has come within the last
  10 minutes and was not started yet, it dispatches `.github/workflows/news-intelligence-publish.yml` for that profile.
  That workflow runs the collector and commits `news-intelligence-engine/data/<profile>/brief.json`, which GPT reads.
- The runner is GitHub Actions for now (public repo). To move to Cloud Run see
  `../news-intelligence-engine/docs/CLOUD-RUN-PLAN.md`; only `dispatch()` in `app.mjs` changes.

## Owner setup (once, in the Cloudflare dashboard)

1. Workers & Pages → Create → Import a repository → `DX04L/Renee`. Keep the name `renee`, so the address is
   `https://renee.darren710404.workers.dev` (LF links to it). Build command: none. Deploy command: default.
   Optional: Build watch paths, exclude `news-intelligence-engine/data/*` so data commits do not redeploy.
2. Worker → Settings → Variables and Secrets:
   - `SUPERUSER_EMAILS` (Text): your Google account email(s), comma-separated.
   - `GITHUB_TOKEN` (Secret): a GitHub fine-grained token for `DX04L/Renee` only, with Actions: Read and write.
     Without it the site works but timers and rerun do not start anything.
3. Open the LF tile 「新聞排程」 (owner-only at first). Add Renee or others in `/admin/`, or approve their request.

## Live

Production: https://renee.darren710404.workers.dev (Workers Builds, connected 2026-12-29).

## Tests

`node --test worker/app.test.mjs` (Node 22, no network). Local run: `npx wrangler dev`.
