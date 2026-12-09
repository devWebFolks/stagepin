# Stagepin

Embeddable review widget: comments pinned to real HTML elements on a staging site.
The full MVP spec is in `Stagepin — MVP spec for Claude Code.md`. Work proceeds milestone by milestone (spec section 9).

## Status: M0 — proof of concept

- `packages/shared` — anchor capture (`buildSelector`, `captureAnchor`), resolution (`resolveAnchor`, steps 1–2 of §6.5), Zod schemas, `BRAND`.
- `apps/api` — Cloudflare Worker (Hono, D1): full schema migration, dev seed, `POST /v1/widget/boot`, `GET/POST /v1/comments`, Origin host check and per-origin CORS. Auth is a static dev token (replaced by member/guest JWTs in M1).
- `apps/widget` — `review.js` (Preact, closed Shadow DOM, ~12 KB gzip): toolbar, Browse/Comment mode, hover outline, composer, numbered pins, minimal list panel with hidden/detached badges.
- `fixtures/plain` — hand-coded test page; `e2e/` — Playwright acceptance.

## Run locally

```bash
pnpm install
cp apps/api/.env.example apps/api/.dev.vars
cp apps/widget/.env.example apps/widget/.env
pnpm --filter @stagepin/api db:reset
pnpm dev:api          # API on :8787
pnpm --filter @stagepin/widget build
pnpm dev:fixtures     # http://localhost:5174/plain/
```

## Checks

```bash
pnpm typecheck
pnpm test   # unit tests (shared)
pnpm e2e    # Playwright; starts a fresh local D1, the API and the fixture server
```
