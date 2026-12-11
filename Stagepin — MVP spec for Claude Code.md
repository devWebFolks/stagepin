# Stagepin — MVP spec for Claude Code

Dec 9, 2026 · @Mike

## 1. Overview

Stagepin is an embeddable review widget: reviewers leave comments pinned to real HTML elements directly on a staging site, with no separate canvas or proxy URL. It works on Webflow and hand-coded sites through one `<script>` tag.

Keep the product name in a single `BRAND` constant and in env-driven domains so a rename touches one place.

**MVP goals**

- A developer signs in, creates a project, pastes one embed snippet, and shares a review link to the normal staging URL.
- A client opens the link, enters only a display name, and comments on any element.
- Each comment stores an element anchor, device context, and an optional screenshot.
- Comments have two states, open and resolved, and are listed in a side panel on the page.
- A pin follows its element across breakpoints and republishes, or is clearly marked as detached. A pin never silently lands on the wrong element.

**Not in MVP**

- Billing, plans, self-serve workspace invitations.
- Email notifications, @mentions, integrations (Slack, Jira, Webflow API).
- One-click screenshot capture (evaluated in milestone M3 behind a flag).
- Browser extension, annotations or drawing on screenshots, video.

The schema carries `workspace_id` and `project_id` from day one so accounts and billing can be added without migration of existing comments.

## 2. Roles and flows

| Role | Identity | Can do |
| --- | --- | --- |
| Member (developer, designer, PM) | Email sign-in in the dashboard | Manage projects and review links; comment, reply, resolve, reopen, delete any comment |
| Guest (client reviewer) | Review link + display name, optional email | Read all project comments; comment and reply; edit or delete own comments |
| Visitor | None | Sees nothing. The widget stays hidden without a session |

**Developer flow**

1. Sign in to the dashboard, create a project, add staging hostnames (for example `acme.webflow.io`).
2. Copy the embed snippet into site-wide head code and publish to staging.
3. Copy a review link for any page and send it to the client.
4. Open the staging site, click "Sign in" in the widget (popup to the dashboard), then triage comments on the page.

**Guest flow**

1. Open `https://staging.site/pricing?review=<token>`. The widget exchanges the token for a guest session and strips `review` from the URL with `history.replaceState`.
2. Browse normally. Switch the toggle to Comment, then click (desktop) or tap (mobile) an element.
3. On the first comment, enter a display name. Name and session persist in `localStorage` for that origin, so navigation between staging pages keeps the session.
4. Write the comment, optionally paste or upload a screenshot, submit. A numbered pin appears.

**Triage flow (member)**

1. Open the panel, filter Active or Resolved, click a comment.
2. The page scrolls to the element and highlights it. The comment card shows author, time, original viewport, browser, OS, and the screenshot.
3. Reply, resolve, or reopen.

## 3. Architecture and stack

Three deployables run on Cloudflare and share one D1 database. The widget and the dashboard never talk to the database for comment data; everything goes through the API, which is the only part bound to the database and the bucket.

| Part | Stack | Responsibility |
| --- | --- | --- |
| `apps/widget` | TypeScript, Preact, esbuild, single IIFE file `review.js`, Shadow DOM | Boot, sessions, comment mode, pins, panel, anchoring, context capture |
| `apps/api` | Cloudflare Worker, Hono, Zod, D1 and R2 bindings, Resend API | Auth, guest sessions, comments CRUD, magic-link sign-in, screenshot upload and download, host and CORS checks, daily cron |
| `apps/dashboard` | React, Vite, Cloudflare Pages | Sign-in, projects, embed snippet, review links, comment list, widget sign-in popup |
| Database and storage | Cloudflare D1 (SQLite), private R2 bucket `screenshots` | Data and files |
| `packages/shared` | TypeScript | Zod schemas and types for anchor, context, API payloads |

Everything must run on free tiers: Cloudflare Workers Free (Workers, Pages, D1, R2) and Resend Free. Do not add paid services or dependencies that require a paid plan.

**Repo layout** (pnpm workspaces)

```
apps/widget
apps/api
apps/dashboard
packages/shared
apps/api/migrations
fixtures/        # static test sites: plain HTML, Webflow export with a CMS list
e2e/             # Playwright
```

**Embed snippet**

```html
<script defer src="https://cdn.<domain>/review.js" data-project="proj_abc123"></script>
```

**Working rules for Claude Code**

- TypeScript strict everywhere. No `any` in `packages/shared`.
- Build one milestone at a time (section 9). Stop after each and run its acceptance checks.
- Do not add features, UI states, or dependencies that this spec does not name. List ideas under "Proposed" in the PR description instead.
- Widget budget: under 45 KB gzip, zero global CSS, zero globals except `window.__stagepin`.
- All secrets through env. Provide `.env.example` for each app.

## 4. Data model

The database is SQLite on D1, with migrations run by Wrangler. Every table has `id` and `created_at`. Types named below are logical: uuid and timestamptz are stored as `text` (UUID string, ISO 8601 UTC), jsonb and arrays as JSON `text` validated with Zod. Only the API Worker holds the D1 and R2 bindings.

| Table | Fields | Notes |
| --- | --- | --- |
| `workspaces` | `name` | One per sign-up in MVP |
| `workspace_members` | `workspace_id`, `user_id`, `role` (`owner`, `member`) | `user_id` references `users` |
| `projects` | `workspace_id`, `name`, `public_key`, `allowed_hosts text[]`, `archived_at` | `public_key` is `proj_` + 16 random chars, unique |
| `review_links` | `project_id`, `token_hash`, `label`, `created_by`, `revoked_at` | Store SHA-256 of the token only |
| `guests` | `project_id`, `review_link_id`, `display_name`, `email` | One row per browser session; name may be null until first comment |
| `comments` | See below | Threads use `parent_id` |

**Member sign-in tables**

| Table | Fields | Notes |
| --- | --- | --- |
| `users` | `email` (unique, lower-cased) | Created on first verified sign-in together with a workspace and an owner membership |
| `login_tokens` | `email`, `token_hash`, `expires_at`, `used_at` | Magic-link tokens: SHA-256 hash only, 15 minutes, single use |
| `sessions` | `user_id`, `token_hash`, `expires_at` | Dashboard sessions: 30 days, deleted on sign-out |

**`comments` fields**

| Field | Type | Notes |
| --- | --- | --- |
| `project_id` | uuid | Indexed with `page_path` |
| `parent_id` | uuid, null | Null for a root comment; replies point to the root |
| `number` | int | Per-project sequence for root comments, shown on the pin |
| `page_url`, `page_path` | text | `page_path` is pathname without query or hash |
| `author_user_id`, `author_guest_id` | uuid, null | Exactly one is set (check constraint) |
| `author_name` | text | Snapshot of the display name |
| `body` | text | Plain text, 1 to 5000 chars |
| `status` | text | `open` or `resolved`; root comments only |
| `resolved_by`, `resolved_at` | uuid, timestamptz | Null while open |
| `anchor` | jsonb | Section 6.4. Root comments only |
| `context` | jsonb | Section 6.6 |
| `screenshot_path` | text, null | Object key in the R2 `screenshots` bucket |
| `deleted_at` | timestamptz, null | Soft delete |

## 5. API

Base path `/v1`, JSON, validated with Zod schemas from `packages/shared`. Every authenticated widget request carries `Authorization: Bearer <token>`, where the token is a project-scoped member JWT or a guest JWT signed by the API. Third-party cookies are not used.

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `POST /widget/boot` | None | Body `{projectKey}`. Returns `{enabled, projectName}` if `Origin` host is in `allowed_hosts` |
| `POST /guest/session` | None | Body `{projectKey, reviewToken}`. Returns guest JWT (30 days) and `guestId` |
| `PATCH /guest/me` | Guest | Set `displayName` (required, 1 to 60 chars) and optional `email` |
| `POST /widget/member-token` | Member | Called by the dashboard popup. Returns a project-scoped token (12 h) for the widget |
| `GET /comments?projectKey&path` | Any | Root comments with replies for one page. `path` omitted returns all pages with counts |
| `POST /comments` | Any | Create root comment or reply (`parentId`) |
| `PATCH /comments/:id` | Author or member | Edit `body`. Member only: `status` |
| `DELETE /comments/:id` | Author or member | Soft delete |
| `POST /uploads` | Any | Body is the image. The Worker stores it in R2 and returns screenshotPath. PNG, JPEG, WebP up to 5 MB |
| `GET /comments/:id/screenshot` | Any | Streams the image from R2 after the auth check. The widget loads it with fetch and shows it through an object URL |
| `GET/POST/PATCH /projects`, `/projects/:id/review-links` | Member | Dashboard CRUD. `POST review-links` returns the raw token once |

**Member sign-in (dashboard)**

| Method and path | Purpose |
| --- | --- |
| `POST /auth/magic-link` | Body `{email}`. Creates a login token and sends the link with Resend. Always returns 200, whether or not the email is known |
| `GET /auth/verify?token` | Checks hash, expiry and single use. Creates the user and workspace on first sign-in, creates a session, sets the cookie, redirects to the dashboard |
| `POST /auth/logout` | Deletes the session and clears the cookie |
| `GET /auth/me` | Returns the signed-in user and workspace |

The dashboard session is an opaque 32-byte token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie set by the API; only its hash is stored. The dashboard calls the API with credentials, and CORS allows the dashboard origin only for these and the member routes. Guest and member widget JWTs are HS256, signed with a Worker secret. Magic-link requests are limited to 5 per email and 20 per IP per hour.

When D1 rejects a query because the free daily quota is used up, the API returns 503 with code `quota_exceeded` and the widget shows "Comments are temporarily unavailable".

**Rules**

- Widget routes reject requests whose `Origin` host is not in the project's `allowed_hosts`, and set CORS headers for that origin only.
- Guest tokens carry `project_id`, `guest_id`, `review_link_id`. Each request checks that the review link is not revoked.
- Every read and write checks project membership or guest scope. A token for project A never reads project B.
- Rate limit per token: 30 comment writes per minute, 10 uploads per minute.
- Errors use `{error: {code, message}}` with stable codes: `host_not_allowed`, `link_revoked`, `unauthorized`, `forbidden`, `validation`, `rate_limited`.

## 6. Widget

### 6.1 Boot

1. Read `data-project` from the script tag. Call `/widget/boot`. If `enabled` is false, exit silently.
2. If the URL has `?review=<token>`, exchange it for a guest session, store the JWT in `localStorage`, remove the parameter from the URL.
3. If there is no stored session, render nothing and exit. Expose `window.__stagepin.signIn()` and honour `?stagepin=signin` so a member can open the sign-in popup.
4. With a session, mount one host element on `<body>` with a closed Shadow DOM at maximum z-index. Fetch comments for the current path.
5. Re-run path detection on `popstate` and patched `pushState` for single-page sites.

### 6.2 UI

| Element | Behaviour |
| --- | --- |
| Toolbar | Fixed, bottom centre. Browse / Comment toggle, open-comment count, panel button. Collapsible to a small launcher |
| Comment mode, desktop | Hovered element gets an outline overlay. Cursor is a crosshair. Click selects and opens the composer; the site's own click is prevented. `Esc` exits |
| Comment mode, mobile | Tap selects. Page scroll still works. No hover outline |
| Composer | Popover next to the click point. Text area, screenshot attach (paste, drag, file picker), Submit, Cancel. Asks for display name first if the guest has none |
| Pins | Numbered circles positioned from the anchor. Open pins are filled, resolved pins are hidden unless the Resolved filter is active. Clicking a pin opens its thread |
| Panel | Right side overlay, 360 px on desktop, full-width sheet on mobile. It overlays the page and never changes page layout. Tabs: Active, Resolved. Toggle: this page / all pages |
| Comment card | Number, author, relative time, body, viewport badge (for example `390 × 844`), screenshot thumbnail, replies, reply box. Members see Resolve / Reopen and a details block with full context |
| Detached comment | Card shows a "location not found" badge and its screenshot. No pin is drawn |

Clicking a card on another page navigates to `page_url#stagepin-<number>`; after boot the widget scrolls to that pin.

Elements inside the widget's own shadow root are never selectable. `html` and `body` are not selectable.

### 6.3 Pin positioning

A pin is drawn at the resolved element's bounding box plus the stored offset percentages. Recalculate on scroll and resize with `requestAnimationFrame`, and on DOM changes through one `ResizeObserver` on `document.documentElement` plus a throttled `MutationObserver`. If the element is hidden (`display: none`, zero size) at the current breakpoint, show the comment in the panel with a "hidden at this viewport" badge and no pin.

### 6.4 Anchor capture

Stored in `comments.anchor`:

```ts
type Anchor = {
  reviewId?: string        // value of the nearest data-review-id on the element or an ancestor
  selector: string         // shortest unique CSS path; prefer #id, then stable classes, then :nth-of-type
  tag: string
  text: string             // normalised innerText, first 120 chars
  attrs: { id?: string; href?: string; src?: string; alt?: string; name?: string; ariaLabel?: string }
  section?: { selector: string; heading?: string }   // nearest section, header, footer, main, or element with id
  listItem?: { selector: string; index: number; text: string }  // nearest .w-dyn-item, li, or [role=listitem]
  offset: { x: number; y: number }       // click position inside the element, 0..1
  fallback: { pageX: number; pageY: number; docWidth: number; docHeight: number }
}
```

Selector rules: skip Webflow-generated ids and classes that match `/^w-node-|^w-[a-z0-9]{8,}$/`, skip classes with state suffixes (`w--current`, `w--open`, `is-active`), and never use inline-style or `data-w-id` attributes.

### 6.5 Anchor resolution

Run in order and stop at the first confident match.

1. `reviewId` present and exactly one element carries it: match.
2. `selector` returns exactly one element, its tag equals `tag`, and text similarity is at least 0.6 (or both texts are empty): match.
3. Candidate search: all elements with the same `tag` inside the resolved `section` (whole document if the section is not found). Score each candidate: text similarity 0.5, attribute equality 0.2, same `listItem` text or index 0.2, same class set overlap 0.1.
4. Accept the top candidate only if its score is at least 0.7 and it leads the runner-up by at least 0.15.
5. Otherwise the comment is detached.

Text similarity is a normalised Levenshtein ratio on lower-cased, whitespace-collapsed text. Resolution is pure and lives in `packages/shared` with unit tests; it takes a `Document` and an `Anchor` and returns `{status: 'matched' | 'hidden' | 'detached', element?, method}`.

### 6.6 Context capture

Stored in `comments.context`:

```ts
type Context = {
  viewport: { w: number; h: number }      // CSS pixels
  screen: { w: number; h: number }
  dpr: number
  scroll: { x: number; y: number }
  userAgent: string
  browser?: { name: string; version: string }
  os?: { name: string; version?: string }
  deviceType: 'desktop' | 'tablet' | 'mobile'
  touch: boolean
  language: string
  breakpoint: 'desktop' | 'tablet' | 'mobile-landscape' | 'mobile-portrait'   // 992, 768, 480 px thresholds
}
```

Use `navigator.userAgentData` when available, otherwise parse `userAgent` with a small in-house parser covering Chrome, Safari, Firefox, Edge on Windows, macOS, iOS, Android.

### 6.7 Screenshots

MVP supports paste from clipboard, drag and drop, and file picker in the composer. The widget uploads the image to the API and sends `screenshotPath` with the comment. Images are downscaled client-side to a maximum of 2560 px on the long edge before upload.

## 7. Dashboard

| Screen | Contents and actions |
| --- | --- |
| Sign in | Email magic link sent with Resend. First sign-in creates a workspace and an owner membership |
| Projects | List with name, hosts, open-comment count. Create, rename, archive |
| Project: Setup | Allowed hosts editor, embed snippet with copy button, install check that calls the staging URL's widget boot status |
| Project: Review links | Create link with a label and a target page URL, copy, revoke. Shows guests who joined through each link |
| Project: Comments | Table of root comments across pages: number, page, author, status, viewport, date. Row opens the page at `#stagepin-<number>` |
| Widget sign-in | Popup route `/widget-auth?project=<key>&origin=<origin>`. Verifies the origin against `allowed_hosts`, requests a member token, sends it with `postMessage` to that exact origin, closes |

Use plain, functional UI: system font stack, one accent colour, no marketing pages.

## 8. Security and non-functional requirements

- `public_key` is an identifier, not a secret. Access always depends on a valid member or guest token.
- Review tokens are 32 random bytes, base64url, stored hashed, shown once. Revoking a link invalidates every guest session created from it.
- Comment bodies and names render as text nodes only. No `innerHTML` with user content anywhere in the widget or dashboard.
- `postMessage` always uses an explicit target origin and the receiver checks `event.origin`.
- Screenshots live in a private R2 bucket and are served only through the authenticated API route.
- The widget must not break the host page: all errors are caught at the boot boundary, no unhandled rejections, no listeners left attached in Browse mode except scroll and resize.
- Performance: `review.js` loads with `defer`, makes one boot request for visitors without a session, and adds no layout shift.
- Browser support: last two versions of Chrome, Safari (macOS and iOS), Firefox, Edge.
- Accessibility: toolbar, composer and panel are keyboard operable with visible focus; panel and composer trap focus while open; controls have accessible names.
- Tests: unit tests for selector generation, anchor resolution, and context parsing; API tests for every authorization rule in section 5; Playwright e2e against `fixtures/`.

**Staging only.** The widget runs solely on hosts listed in `allowed_hosts`, which the dashboard labels "Staging hosts". Entries are exact hostnames with no wildcards. On any other host, including the production domain, `review.js` exits after the boot check and renders nothing.

**Retention.** A daily Worker cron hard-deletes resolved root comments, their replies and their screenshots 365 days after `resolved_at`. Open comments are kept until resolved.

## 9. Milestones and acceptance

Build in this order. Each milestone is one PR and ends with its acceptance checks passing as automated tests where possible.

| Milestone | Scope | Acceptance |
| --- | --- | --- |
| M0 Proof of concept | Monorepo, migrations, API with a seeded project and a static dev token, widget with Comment mode, anchor capture, pins, minimal list panel | On `fixtures/plain`, click a button, save a comment, reload: the pin is on the same button. Resize to 390 px: the pin stays on the button |
| M1 Access | Dashboard sign-in, projects, allowed hosts, embed snippet, review links, guest sessions, name prompt, member popup sign-in | A fresh browser with a review link comments after entering only a name. Without a session the widget renders nothing. A revoked link returns `link_revoked`. A request from a host outside `allowed_hosts` is rejected |
| M2 Review loop | Full panel, Active / Resolved, replies, resolve and reopen, edit and delete, context capture and display, screenshot upload, cross-page navigation, dashboard comments table | A guest comments on mobile viewport with a pasted screenshot; a member opens the same URL on desktop, clicks the card, lands on the element, sees `390 × 844` and the screenshot, resolves it. A guest cannot resolve |
| M3 Hardening | Candidate-search fallback, detached and hidden states, Webflow CMS list fixture, SPA navigation, mobile tap polish, accessibility pass, bundle budget, one-click screenshot spike behind a flag | In `fixtures/webflow-cms`, a comment on the third card's "Learn more" survives reordering to position five. After the section is deleted, the comment shows as detached with its screenshot and no pin. Two identical buttons with no distinguishing context resolve as detached, not as a guess |

The one-click screenshot spike in M3 produces a short written result: which approach was tried (DOM rendering to canvas, or `getDisplayMedia` tab capture), fidelity on both fixtures, bundle cost, and a recommendation.

## 10. Decisions

| Topic | Decision |
| --- | --- |
| Name | Stagepin |
| Comment visibility | Figma-style: every open comment and its pin is visible to all reviewers until it is resolved, then it moves to the Resolved archive |
| Workspace invitations | None. One owner per workspace |
| Retention | Resolved comments and screenshots are kept for one year |
| Hosts | Staging hosts only |
| Cost | Free tiers only |

Widget visibility: the widget is shown only to people who opened a review link or signed in as a member. Other visitors of the staging URL see nothing.

Stack: Cloudflare only (Workers, Pages, D1, R2), plus Resend for magic-link sign-in email.
