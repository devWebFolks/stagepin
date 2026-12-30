# bitmorepop

Called Stagepin until 30 December 2026. The repository, the packages, the `STAGEPIN_*` settings, the address and the `stagepin` in links keep the first name.

Embeddable review widget: comments pinned to real HTML elements on a staging site.
The full MVP spec is in `Stagepin — MVP spec for Claude Code.md`. Work proceeds milestone by milestone (spec section 9).

## Status: M3 — Hardening (MVP milestones complete)

- `packages/shared` — anchor capture and resolution, Zod schemas for every route, `BRAND`.
- `apps/sites` — shows sites uploaded as a .zip, each on a host of its own. A Vercel project of its own with the root directory `apps/sites` and a wildcard domain. Off until the API has `STAGEPIN_SITES_URL`, and then on for the Unlimited plan. Requests for that plan go to `STAGEPIN_PLAN_EMAIL`, which approves them by a link.
- `apps/api` — Cloudflare Worker (Hono, D1):
  - widget: `boot`, guest sessions from review links, `PATCH /guest/me`, comments; Origin host check and per-origin CORS;
  - member sign-in: magic link (Resend; logged to the console locally), `HttpOnly` session cookie, `/auth/me`, logout, rate limits;
  - dashboard: projects, staging hosts, install check, review links, revoke, member widget token;
  - the one link of a site (`/open-link`): the dashboard sends a signed-in member on with a one-time code, everyone else as a guest.
  - Widget tokens are HS256 JWTs: members 12 h, guests 30 days; every guest request checks the link is not revoked.
- M2 adds: replies, resolve/reopen (members and clients), edit (author), delete (author or member), device context, screenshot upload to a private R2 bucket served only through `GET /comments/:id/screenshot`, cross-page navigation (`page_url#stagepin-<n>`), the dashboard Comments table and the daily retention cron.
- M3 adds: candidate-search fallback in anchor resolution, detached and hidden states, `fixtures/webflow-cms` (switches `?order=`, `?remove=work`, `?redesign=1` stand in for a CMS republish), `fixtures/spa` with single-page navigation, focus traps in the panel and composer, mobile tap polish, a budget check for globals and host CSS, and the one-click screenshot spike (`docs/spike-one-click-screenshot.md`, flag `STAGEPIN_SCREENSHOT_SPIKE=1`).
- `apps/widget` — `review.js` (Preact, closed Shadow DOM, ~19 KB gzip): renders nothing and calls no API without a session or one of our links; `?review=` → guest session; name prompt on the first comment; `?stagepin=signin` or `__stagepin.signIn()` → dashboard popup for members.
- `apps/dashboard` — React + Vite: sign-in, projects, setup (hosts, snippet, install check), review links, `/widget-auth` popup.
- `apps/extension` — Chrome extension (Manifest V3): runs the same widget on a site without the head script, for the team. Holds its own copy of the widget, built with `__EXTENSION__` on; takes the list of sites from the signed-in dashboard; asks Chrome for access to one site at a time. Load `apps/extension/dist` at `chrome://extensions` with Developer mode on; the dashboard also serves it as `bitmorepop-extension.zip`.
- `fixtures/plain`, `e2e/` (Playwright), `apps/api/test` (black-box authorization tests).

## Hosting

- Files (dashboard, `review.js`, extension zip): Vercel, project settings in `vercel.json`, built by `scripts/build-site.mjs` on every push to `main`. The address https://stagepin.olexlebid.de is set there and in `pages.yml`; the API must have the same one in its `STAGEPIN_DASHBOARD_URL` secret. `STAGEPIN_API_URL` is an environment variable of the Vercel project.
- Old address, https://devwebfolks.github.io/stagepin: `.github/workflows/pages.yml` keeps serving `review.js` to the sites that load it from there and sends every page to the new address.
- API and database: Supabase, the Deploy API workflow (Actions > Deploy API > Run workflow) or `pnpm deploy:api`.

## Run locally

```bash
pnpm install
cp apps/api/.env.example apps/api/.dev.vars       # set JWT_SECRET
cp apps/widget/.env.example apps/widget/.env
cp apps/dashboard/.env.example apps/dashboard/.env
pnpm --filter @stagepin/api db:reset
pnpm dev:api                                      # API on :8787
pnpm --filter @stagepin/dashboard dev             # dashboard on :5173
pnpm --filter @stagepin/widget build && pnpm dev:fixtures   # http://localhost:5174/plain/
```

Sign in at http://localhost:5173 as `dev@stagepin.local` (the seeded owner of the fixture project). Without `RESEND_API_KEY` the magic link is printed in the API log.

## Checks

```bash
pnpm typecheck
pnpm test   # shared unit tests + API authorization tests (starts its own API on :8788)
pnpm e2e    # Playwright: fresh D1, API, dashboard and fixture server
```
