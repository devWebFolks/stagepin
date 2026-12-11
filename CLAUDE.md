# Stagepin: rules for Claude

## Design

- **Dashboard UI uses shadcn/ui by default.** `apps/dashboard` is React + Tailwind v4 + shadcn/ui
  (style `base-nova`, Base UI primitives, lucide icons, config in `apps/dashboard/components.json`).
  Build every screen from the components in `apps/dashboard/src/components/ui`. Add a missing one with
  `pnpm dlx shadcn@latest add <name>` from `apps/dashboard`; do not hand-roll buttons, inputs, dialogs,
  tables, badges or menus, and do not add another UI kit. Colours, radii and fonts come from the theme
  tokens in `apps/dashboard/src/styles.css`, never from raw hex values in components.
- **Any design decision goes through the `ui-ux-pro-max` skill first** (layout, a new control, colours,
  motion, UX of a flow), for the dashboard and for the widget. Install it if the session does not have it.
- The widget (`apps/widget`) is Preact inside a shadow root with its own small stylesheet
  (`src/styles.ts`) and a 45 KB gzip budget. shadcn and Tailwind do not go into the widget; follow the
  same visual language by hand.

## Working agreements

- Reply to Mike in Ukrainian. Code, comments and UI copy are in English.
- GitHub account for this repo is devWebFolks. No service that needs a payment card.
- Supabase deploys (`pnpm deploy:api`, migrations) need Mike's explicit OK each time. When a change
  touches both, deploy the API before pushing the widget or dashboard that depends on it.
- Before pushing: `pnpm typecheck`, `pnpm test`, `pnpm e2e`.
