// All widget styles live inside the shadow root. Nothing touches the host page.
export const STYLES = `
:host {
  all: initial;
  position: fixed;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  z-index: 2147483647;
  --accent: #4f46e5;
  --accent-ink: #ffffff;
  --ink: #111827;
  --muted: #6b7280;
  --line: #e5e7eb;
  --surface: #ffffff;
  --warn: #b45309;
  /* The bar in Comment mode. It floats 16 px above the edge. Keep the 72 px in step with BAR_HEIGHT in util.ts. */
  --bar: calc(72px + env(safe-area-inset-bottom, 0px));
  font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  color: var(--ink);
}
*, *::before, *::after { box-sizing: border-box; }
button { font: inherit; color: inherit; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
/* 16 px inputs stop iOS Safari from zooming the page on focus. */
@media (pointer: coarse) {
  textarea, input { font-size: 16px; }
  .pin { width: 36px; height: 36px; margin: -36px 0 0 0; line-height: 32px; font-size: 15px; }
  .mode-switch, .version-select, .bar-btn { min-height: 44px; }
  .bar-btn { min-width: 44px; }
  .account-btn { width: 44px; height: 44px; }
  .menu.up button, .menu.up a { min-height: 44px; }
}
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.capture {
  position: fixed;
  inset: 0;
  /* Like Figma: a comment bubble whose bottom-left tip is the spot that gets the pin. */
  cursor: url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'><path d='M3 25V14A11 11 0 0 1 14 3a11 11 0 0 1 11 11 11 11 0 0 1-11 11z' fill='%23fff' stroke='%23111' stroke-width='2' stroke-linejoin='round'/><path d='M14 9.5v9M9.5 14h9' stroke='%23111' stroke-width='2' stroke-linecap='round'/></svg>") 3 25, crosshair;
  background: transparent;
  /* Taps select; pans and pinch-zoom still move the page underneath. */
  touch-action: pan-x pan-y pinch-zoom;
  -webkit-tap-highlight-color: transparent;
}
.outline {
  position: fixed;
  pointer-events: none;
  border: 2px solid var(--accent);
  border-radius: 2px;
  background: rgba(79, 70, 229, 0.06);
}
.outline.flash { animation: flash 1.2s ease-out forwards; }
@keyframes flash { 0%, 60% { opacity: 1; } 100% { opacity: 0; } }

.pins { position: fixed; inset: 0; pointer-events: none; }
.pin {
  position: fixed;
  top: 0;
  left: 0;
  /* A comment bubble: round, with a sharp bottom-left corner that sits on the commented spot. */
  width: 30px;
  height: 30px;
  margin: -30px 0 0 0;
  border: 2px solid var(--surface);
  border-radius: 50% 50% 50% 0;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 600;
  line-height: 26px;
  text-align: center;
  padding: 0;
  pointer-events: auto;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
}

.toolbar {
  position: fixed;
  /* Centred without a transform, which would trap the account menu's click catcher. */
  bottom: calc(16px + env(safe-area-inset-bottom, 0px)); left: 0; right: 0; margin: 0 auto;
  width: max-content; max-width: calc(100vw - 16px);
  display: flex; align-items: center; justify-content: center; gap: 4px;
  padding: 4px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 25px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
  transition: right 0.32s cubic-bezier(0.2, 0.9, 0.25, 1);
}
/* In Comment mode the pill grows into a floating toolbar, see morph.ts. */
.toolbar.bar { gap: 8px; padding: 4px 8px; border-radius: 16px; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18); }
.side { display: flex; align-items: center; gap: 4px; flex: 0 1 auto; min-width: 0; }
/* A thin line between the switch and the tools on either side of it. */
.side.start::after, .side.end::before { content: ''; flex: none; width: 1px; height: 24px; margin: 0 4px; background: var(--line); }
/* Out of the flow, next to the switch, while the toolbar shrinks back to the pill. */
.side.leaving { position: absolute; top: 4px; width: max-content; opacity: 0; pointer-events: none; }
.side.start.leaving { right: calc(50% + var(--half-switch) + 4px); }
.side.end.leaving { left: calc(50% + var(--half-switch) + 4px); }
.bar-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; flex: none;
  min-width: 40px; min-height: 40px; padding: 0 12px;
  border: 0; border-radius: 10px; background: transparent; font-weight: 500; white-space: nowrap;
}
.bar-btn:hover, .version-select:hover, .viewers:hover { background-color: #f3f4f6; }
.bar-btn[aria-expanded="true"] { background: var(--accent); color: var(--accent-ink); }
.bar-btn .count {
  min-width: 20px; height: 20px; padding: 0 6px; border-radius: 999px;
  background: #dc2626; color: #fff; font-size: 12px; font-weight: 600; line-height: 20px; text-align: center;
}
.viewers { display: inline-flex; align-items: center; flex: none; min-height: 40px; padding: 0 4px; border: 0; border-radius: 8px; background: transparent; }
.viewers > span + span { margin-left: -6px; }
.viewer { position: relative; display: inline-flex; flex: none; }
.viewer .avatar { width: 32px; height: 32px; font-size: 13px; border: 2px solid var(--surface); }
.viewer.online::after {
  content: ''; position: absolute; right: 0; bottom: 0; width: 10px; height: 10px; border-radius: 50%;
  background: #16a34a; border: 2px solid var(--surface);
}
.viewers .more {
  display: inline-flex; align-items: center; justify-content: center; min-width: 32px; height: 32px; padding: 0 6px;
  border: 2px solid var(--surface); border-radius: 999px; background: #e5e7eb; font-size: 12px; font-weight: 600;
}
.account { position: relative; flex: none; }
.account-btn {
  display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; padding: 0;
  border: 0; border-radius: 50%; background: #f3f4f6;
}
.account-btn .avatar { width: 32px; height: 32px; font-size: 13px; }
.menu-catch { position: fixed; inset: 0; cursor: default; }
.menu.up { top: auto; bottom: calc(100% + 12px); min-width: 200px; }
.menu-who { display: flex; flex-direction: column; padding: 6px 10px 8px; margin-bottom: 4px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
.menu-who .muted { font-size: 12px; }
.narrow-only { display: none !important; }
/* Narrower: icons carry the bar. On a phone the rest moves into Share and the account menu. */
@media (max-width: 1099px) { .bar-btn .label { display: none; } }
@media (max-width: 1359px) { .panel ~ .toolbar .bar-btn .label { display: none; } }
/* With room for both, the sidebar has the whole height and the toolbar the rest of the width. */
@media (min-width: 1100px) {
  .panel { bottom: 0 !important; }
  .panel ~ .toolbar, .panel ~ .old-version { right: 340px; }
}
@media (max-width: 767px) {
  .wide-only { display: none !important; }
  .narrow-only { display: block !important; }
  .toolbar.bar { gap: 4px; padding: 4px; }
  .side.start::after, .side.end::before { display: none; }
  .bar .mode-label { display: none; }
  .bar-btn { padding: 0 8px; }
}

/* One control: a switch that turns Comment mode on and off. */
.mode-switch {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 40px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  padding: 4px 12px;
  font-weight: 500;
  white-space: nowrap;
}
.mode-switch[aria-checked="false"] .mode-label:first-child,
.mode-switch[aria-checked="true"] .mode-label:last-child { color: var(--accent); }
/* Open comments on this page, on the pill's corner. */
.mode-count {
  position: absolute; top: -8px; right: 0;
  min-width: 22px; height: 22px; padding: 0 5px; border: 2px solid var(--surface); border-radius: 999px;
  background: #dc2626; color: #fff; font-size: 11px; font-weight: 700; line-height: 18px; text-align: center;
  /* After the toolbar has shrunk back. */
  animation: count-in 0.16s ease-out 0.2s backwards;
}
@keyframes count-in { from { transform: scale(0.5); opacity: 0; } }
.track {
  position: relative; flex: none; width: 44px; height: 26px; border-radius: 999px;
  background: #d1d5db; transition: background-color 0.18s ease-out;
}
.thumb {
  position: absolute; top: 2px; left: 2px; width: 22px; height: 22px; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3); transition: transform 0.18s ease-out;
}
.mode-switch[aria-checked="true"] .track { background: var(--accent); }
.mode-switch[aria-checked="true"] .thumb { transform: translateX(18px); }

/* Members pick a version; earlier ones open read only. */
.version-select {
  flex: 0 1 auto; min-width: 72px; min-height: 40px; max-width: 160px; padding: 0 28px 0 12px;
  border: 0; border-radius: 10px; background: transparent; color: var(--ink);
  font: inherit; font-weight: 500; text-overflow: ellipsis;
  appearance: none; -webkit-appearance: none; cursor: pointer;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23666' stroke-width='1.6' stroke-linecap='round'%3E%3Cpath d='M4.5 6.5L8 10l3.5-3.5'/%3E%3C/svg%3E");
  background-repeat: no-repeat; background-position: right 10px center; background-size: 12px;
}
/* Which pages the list covers, beside the status tabs. */
.pages {
  min-height: 28px; padding: 0 2px; border: 0; border-radius: 6px; background: transparent;
  color: var(--ink); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer;
}
.pages:hover { background: #f3f4f6; }
/* First run: next to the cursor once it moves, above the switch until then and on touch. */
.hint {
  position: fixed; bottom: 84px; left: 50%; transform: translateX(-50%);
  padding: 8px 12px; border-radius: 8px; background: var(--ink); color: var(--surface);
  font-size: 13px; font-weight: 500; white-space: nowrap; pointer-events: none;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
}
.hint.following { top: 0; left: 0; bottom: auto; }
.old-version {
  position: fixed; bottom: calc(var(--bar) + 12px); left: 0; right: 0; margin: 0 auto; width: max-content;
  display: flex; align-items: center; gap: 12px; max-width: calc(100vw - 32px);
  padding: 6px 6px 6px 16px; border-radius: 999px;
  background: #fef3c7; color: #78350f; border: 1px solid #fcd34d;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12); white-space: nowrap;
}
.old-version .btn { min-height: 32px; border-radius: 999px; }

.panel { animation: panel-in 0.2s ease-out; }
@keyframes panel-in { from { transform: translateX(24px); opacity: 0; } }
@media (prefers-reduced-motion: reduce) {
  .panel, .mode-count, .modal { animation: none; }
  .toolbar, .track, .thumb { transition: none; }
}

.composer {
  position: fixed;
  width: min(320px, calc(100vw - 16px));
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  padding: 10px;
  /* Above the sidebar and the bar. */
  z-index: 2;
}
.composer textarea {
  display: block;
  width: 100%;
  min-height: 72px;
  resize: vertical;
  font: inherit;
  color: inherit;
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 8px;
}
.field { display: block; margin-bottom: 8px; font-size: 12px; color: var(--muted); }
.field input {
  display: block;
  width: 100%;
  margin-top: 4px;
  font: inherit;
  font-size: 14px;
  color: var(--ink);
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 6px 8px;
}
.field-hint { margin: -4px 0 8px; font-size: 11px; color: var(--muted); }
.as-line { display: flex; align-items: baseline; gap: 6px; margin-bottom: 6px; font-size: 12px; color: var(--muted); }
.as-line strong { color: var(--ink); font-weight: 600; }
.row { display: flex; justify-content: flex-end; gap: 6px; margin-top: 8px; }
.btn {
  border: 1px solid var(--line);
  background: var(--surface);
  border-radius: 6px;
  padding: 6px 12px;
}
.btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
.btn:disabled { opacity: 0.5; cursor: default; }
.error { color: #b91c1c; font-size: 12px; margin-top: 6px; }

.composer.dragging { outline: 2px dashed var(--accent); outline-offset: -4px; }
.check { display: flex; align-items: center; gap: 6px; margin-top: 8px; font-size: 12px; color: var(--muted); cursor: pointer; }
.check input { margin: 0; accent-color: var(--accent); }
.attach-preview { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.attach-preview img { max-width: 120px; max-height: 80px; border: 1px solid var(--line); border-radius: 4px; }
.spacer { flex: 1; }
.row { align-items: center; }
.visually-hidden {
  position: absolute !important;
  width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}
.pin.resolved { background: var(--surface) !important; color: var(--accent); border-color: var(--accent); }
.pin.selected { box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.35), 0 1px 4px rgba(0, 0, 0, 0.3); }

.avatar {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 24px; height: 24px; border-radius: 50%;
  color: #fff; font-size: 12px; font-weight: 600; line-height: 1;
}
img.avatar { object-fit: cover; background: var(--line); }
.pin-avatar { display: block; width: 100%; height: 100%; object-fit: cover; border-radius: inherit; }
/* Team sign-in on ?stagepin=signin: one button, no toolbar frame around it. */
.signin-cta {
  position: fixed;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.signin-button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 8px 16px;
  border: 0;
  border-radius: 999px;
  background: var(--accent);
  color: var(--accent-ink);
  font-weight: 600;
  white-space: nowrap;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
  cursor: pointer;
}
.signin-button:hover { filter: brightness(1.08); }
.signin-button .avatar { margin-left: -8px; width: 28px; height: 28px; }
.signin-cta .error { margin: 0; padding: 2px 8px; border-radius: 6px; background: var(--surface); }
.author { color: var(--ink); font-weight: 600; }
.time { color: var(--muted); }
.tool {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: var(--ink); padding: 0;
}
.tool svg { fill: currentColor; }
.tool svg[fill="none"] { fill: none; }
.tool:hover { background: rgba(17, 24, 39, 0.08); }
.tool.on { color: var(--accent); }
.tool:disabled { opacity: 0.5; cursor: default; }

/* ---- Sidebar: a compact list of comments ---- */
.panel {
  position: fixed;
  top: 0;
  right: 0;
  bottom: var(--bar);
  width: 340px;
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border-left: 1px solid var(--line);
  box-shadow: -8px 0 24px rgba(0, 0, 0, 0.12);
  font-size: 13px;
}
@media (max-width: 479px) {
  .panel { width: 100%; top: 25vh; border-left: 0; border-top: 1px solid var(--line); border-radius: 12px 12px 0 0; }
}
.panel header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 8px 8px 0;
  border-bottom: 1px solid var(--line);
}
.tabs { display: flex; gap: 2px; margin-right: auto; }
.tabs button {
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  padding: 8px;
  font-weight: 600;
  color: var(--muted);
}
.tabs button[aria-selected="true"] { color: var(--ink); border-bottom-color: var(--accent); }
.tabs .count {
  display: inline-block;
  min-width: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: #f3f4f6;
  font-weight: 600;
  text-align: center;
}
.panel ol { list-style: none; margin: 0; padding: 8px; overflow-y: auto; flex: 1; }
.card { position: relative; border-radius: 8px; }
.card:hover { background: #f9fafb; }
.card.selected { background: #e8edff; }
.card .select {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  width: 100%;
  text-align: left;
  border: 0;
  border-radius: 8px;
  background: transparent;
  padding: 12px;
  line-height: 1.45;
}
.card .select > span { max-width: 100%; }
.who { display: flex; align-items: center; gap: 8px; width: 100%; padding-right: 28px; }
.who .author { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.who .time { flex: none; font-size: 12px; }
.excerpt {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--ink);
  font-size: 14px;
}
.foot { display: flex; align-items: center; gap: 10px; color: var(--muted); font-size: 12px; }
.meta { display: flex; gap: 10px; min-width: 0; }
.meta > span { flex: none; }
.meta .where { flex: 0 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.thumb-shot { flex: none; width: 64px; height: 40px; border: 1px solid var(--line); border-radius: 6px; background: #f3f4f6; overflow: hidden; }
.thumb-shot img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top; }
.replies-link { color: var(--accent); font-weight: 500; }
/* "Resolved by Dana · 2h ago": a quiet line with a check, under the comment text. */
.resolved-by { display: flex; align-items: center; gap: 4px; margin-top: 6px; color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.resolved-by::before { content: '✓'; color: var(--accent); font-weight: 600; }
/* "In review by Alex · 2h ago" on an open comment that waits for a check. */
.in-review { display: flex; align-items: center; gap: 5px; margin-top: 6px; color: var(--accent); font-size: 12px; font-weight: 500; min-width: 0; }
.in-review svg { flex: none; }
.in-review span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Resolve sits in the card's top right corner, shown for the hovered or selected card. */
.card .resolve { position: absolute; top: 10px; right: 10px; opacity: 0; }
.card:hover .resolve, .card.selected .resolve, .card .resolve:focus-visible, .card .resolve.on { opacity: 1; }
@media (pointer: coarse) { .card .resolve { opacity: 1; } }

.badge {
  display: inline-block;
  margin-top: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  background: #fef3c7;
  color: var(--warn);
}

/* ---- Thread: the comment popover next to its pin ---- */
.thread {
  position: fixed;
  display: flex;
  flex-direction: column;
  max-height: min(560px, calc(100vh - 16px));
  background: var(--surface);
  border-radius: 14px;
  box-shadow: 0 0 0 1px rgba(17, 24, 39, 0.06), 0 12px 32px rgba(0, 0, 0, 0.22);
  font-size: 13px;
  line-height: 1.5;
  /* Above the sidebar and the toolbar. */
  z-index: 2;
}
.thread:focus { outline: none; }
.thread > header {
  display: flex; align-items: center; justify-content: space-between; flex: none;
  padding: 8px 8px 8px 16px; border-bottom: 1px solid var(--line);
}
.thread .title { font-weight: 600; }
.thread-tools { position: relative; display: flex; gap: 2px; }
.menu {
  position: absolute; top: 32px; right: 0; z-index: 2; min-width: 140px; padding: 4px;
  background: var(--surface); border-radius: 8px;
  box-shadow: 0 0 0 1px rgba(17, 24, 39, 0.08), 0 8px 24px rgba(0, 0, 0, 0.18);
}
.menu button, .menu a { display: block; width: 100%; text-align: left; border: 0; background: transparent; border-radius: 5px; padding: 6px 10px; }
.menu a { color: inherit; text-decoration: none; }
.menu button:hover, .menu a:hover { background: #f3f4f6; }
.menu .danger { color: #b91c1c; }
.thread-body { overflow-y: auto; padding: 14px 16px 4px; }
.msgs { list-style: none; margin: 0; padding: 0; }
.msg { display: flex; gap: 10px; align-items: flex-start; }
.msg + .msg { margin-top: 14px; }
.msg-main { flex: 1; min-width: 0; }
.msg-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; min-height: 24px; line-height: 24px; }
.body { margin: 4px 0 0; white-space: pre-wrap; word-break: break-word; }
.shot { display: block; margin-top: 8px; padding: 0; border: 1px solid var(--line); border-radius: 6px; background: #f9fafb; overflow: hidden; cursor: zoom-in; }
.shot img { display: block; max-width: 100%; max-height: 140px; }
.shot.placeholder { width: 120px; height: 72px; }
.lightbox {
  position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
  padding: 56px 24px 24px; background: rgba(15, 23, 42, 0.86); cursor: zoom-out; z-index: 1000;
}
.lightbox img { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 6px; box-shadow: 0 12px 48px rgba(0, 0, 0, 0.5); background: #fff; cursor: default; }
/* Lift the thread above the sidebar and toolbar while the lightbox is open. */
.thread:has(.lightbox) { z-index: 3; }
.lightbox-bar { position: absolute; top: 12px; right: 16px; display: flex; gap: 8px; cursor: default; }
.lightbox-bar .btn { text-decoration: none; color: inherit; }
@media (max-width: 479px) { .lightbox { padding: 56px 8px 8px; } }
.actions { display: flex; align-items: center; gap: 12px; margin-top: 4px; }
.link { border: 0; background: none; padding: 0; color: var(--muted); font-size: 12px; }
.link:hover { color: var(--accent); }
.btn.small { padding: 3px 10px; font-size: 12px; }
.btn.icon { padding: 2px 10px; border: 0; font-size: 18px; }
.muted { color: var(--muted); }
.small { font-size: 12px; }
.details { margin-top: 8px; font-size: 12px; color: var(--muted); }
.details summary { cursor: pointer; }
.details dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 12px; margin: 6px 0 0; }
.details dl > div { display: contents; }
.details dt { color: var(--muted); }
.details dd { margin: 0; color: var(--ink); }
.reply-box { display: flex; gap: 10px; align-items: flex-end; flex: none; padding: 12px 16px 14px; }
.reply-box > .avatar { margin-bottom: 6px; }
.reply-fields { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.reply-fields input, .edit textarea {
  font: inherit; color: inherit; border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; width: 100%;
}
.reply-pill {
  display: flex; align-items: flex-end; gap: 6px; padding: 4px 4px 4px 12px;
  background: #f3f4f6; border: 1px solid transparent; border-radius: 18px;
}
.reply-pill:focus-within { border-color: var(--accent); background: var(--surface); }
.reply-pill textarea {
  flex: 1; min-width: 0; border: 0; background: transparent; resize: none; outline: none;
  font: inherit; color: inherit; padding: 4px 0; max-height: 120px; field-sizing: content;
}
.send {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 28px; height: 28px; border: 0; border-radius: 50%; background: var(--accent); color: var(--accent-ink); padding: 0;
}
.send:disabled { background: #d1d5db; cursor: default; }
.edit textarea { display: block; margin-top: 6px; min-height: 60px; resize: vertical; }
.thread > .error, .thread > .note { padding: 0 16px 12px; margin: 0; font-size: 12px; }
.note { color: var(--muted); }
/* On a phone the thread is a sheet over the bottom of the screen. */
@media (max-width: 479px) {
  .thread {
    left: 0 !important; right: 0; top: auto !important; bottom: 0; width: 100% !important;
    max-height: 80vh; border-radius: 14px 14px 0 0;
  }
}
/* ---- Dialogs opened from the bar ---- */
.scrim {
  position: fixed; inset: 0; z-index: 4; display: flex; align-items: center; justify-content: center; padding: 16px;
  background: rgba(15, 23, 42, 0.55);
}
.modal {
  display: flex; flex-direction: column; width: min(480px, 100%); max-height: 100%;
  background: var(--surface); border-radius: 12px; box-shadow: 0 16px 48px rgba(0, 0, 0, 0.3);
  animation: modal-in 0.2s ease-out;
}
@keyframes modal-in { from { transform: translateY(12px); opacity: 0; } }
.modal:focus { outline: none; }
.modal > header {
  display: flex; align-items: center; justify-content: space-between; flex: none;
  padding: 12px 12px 12px 24px; border-bottom: 1px solid var(--line);
}
.modal h2 { margin: 0; font-size: 16px; font-weight: 600; }
.modal h3 { margin: 20px 0 8px; font-size: 14px; font-weight: 600; }
.modal-body { overflow-y: auto; padding: 20px 24px 24px; }
.modal p { margin: 0 0 16px; line-height: 1.5; }
.modal .field { margin-bottom: 12px; font-size: 13px; color: var(--ink); font-weight: 500; }
.modal .field input { min-height: 44px; padding: 8px 12px; border-radius: 8px; font-weight: 400; }
.modal .btn { min-height: 44px; padding: 8px 16px; border-radius: 8px; font-weight: 500; white-space: nowrap; }
.modal-actions { display: flex; gap: 8px; margin-top: 20px; }
.copy-row { display: flex; gap: 8px; margin-top: 4px; }
.copy-row input { flex: 1; min-width: 0; margin-top: 0 !important; text-overflow: ellipsis; }
.modal p.muted { margin: 0; font-size: 13px; }
.people { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; margin: 0; padding: 0; list-style: none; }
.people li { display: flex; align-items: center; gap: 10px; min-width: 0; }
.person { display: flex; flex-direction: column; min-width: 0; line-height: 1.35; }
.person .author { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.person .time { font-size: 12px; }
.empty { padding: 24px 16px; color: var(--muted); }
`;
