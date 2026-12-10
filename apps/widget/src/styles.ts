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
  font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  color: var(--ink);
}
*, *::before, *::after { box-sizing: border-box; }
button { font: inherit; color: inherit; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
/* 16 px inputs stop iOS Safari from zooming the page on focus. */
@media (pointer: coarse) {
  textarea, input { font-size: 16px; }
  .pin { width: 36px; height: 36px; margin: -36px 0 0 0; line-height: 32px; font-size: 15px; }
  .seg button, .tb { min-height: 36px; }
}
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.capture {
  position: fixed;
  inset: 0;
  cursor: crosshair;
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

.toolbar, .launcher {
  position: fixed;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 999px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
}
.launcher { padding: 6px 14px; font-weight: 600; }
.seg { display: flex; background: #f3f4f6; border-radius: 999px; padding: 2px; }
.seg button, .tb {
  border: 0;
  background: transparent;
  border-radius: 999px;
  padding: 6px 12px;
}
.seg button[aria-pressed="true"] { background: var(--accent); color: var(--accent-ink); }
.tb .count {
  display: inline-block;
  min-width: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: #f3f4f6;
  font-weight: 600;
}

.composer {
  position: fixed;
  width: min(320px, calc(100vw - 16px));
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 10px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  padding: 10px;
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
.pin.resolved { background: var(--surface); color: var(--accent); border-color: var(--accent); }
.pin.selected { box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.35), 0 1px 4px rgba(0, 0, 0, 0.3); }

.panel {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  width: 360px;
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border-left: 1px solid var(--line);
  box-shadow: -8px 0 24px rgba(0, 0, 0, 0.12);
}
@media (max-width: 479px) {
  .panel { width: 100%; top: 25vh; border-left: 0; border-top: 1px solid var(--line); border-radius: 12px 12px 0 0; }
}
.panel header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px 0;
  border-bottom: 1px solid var(--line);
}
.tabs { display: flex; gap: 4px; }
.tabs button {
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  padding: 8px 10px;
  font-weight: 600;
  color: var(--muted);
}
.tabs button[aria-selected="true"] { color: var(--ink); border-bottom-color: var(--accent); }
.tabs .count, .tb .count {
  display: inline-block;
  min-width: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: #f3f4f6;
  font-weight: 600;
  text-align: center;
}
.scope { display: flex; gap: 4px; padding: 8px 12px; border-bottom: 1px solid var(--line); }
.scope button { border: 1px solid var(--line); background: var(--surface); border-radius: 999px; padding: 3px 10px; font-size: 12px; }
.scope button[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--surface); }
.panel ol { list-style: none; margin: 0; padding: 0; overflow-y: auto; flex: 1; }
.panel ol > li + li { border-top: 1px solid var(--line); }
.card { padding: 12px 16px; }
.card.selected { background: #f5f5ff; }
.card .select {
  display: block;
  width: 100%;
  text-align: left;
  border: 0;
  background: transparent;
  padding: 0;
}
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--muted); font-size: 12px; }
.num {
  display: inline-block;
  min-width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--accent-ink);
  text-align: center;
  line-height: 22px;
  font-weight: 600;
}
.num.resolved { background: var(--surface); color: var(--accent); box-shadow: inset 0 0 0 2px var(--accent); }
.author { color: var(--ink); font-weight: 600; }
.page { display: block; margin-top: 4px; font-size: 12px; color: var(--muted); }
.body { margin: 6px 0 0; white-space: pre-wrap; word-break: break-word; }
.badge {
  display: inline-block;
  margin-top: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  background: #fef3c7;
  color: var(--warn);
}
.meta .badge { margin-top: 0; }
.badge.neutral { background: #f3f4f6; color: var(--muted); }
.shot { display: block; margin-top: 8px; padding: 0; border: 1px solid var(--line); border-radius: 6px; background: #f9fafb; overflow: hidden; }
.shot img { display: block; max-width: 100%; max-height: 120px; }
.shot { cursor: zoom-in; }
.lightbox {
  position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
  padding: 56px 24px 24px; background: rgba(15, 23, 42, 0.86); cursor: zoom-out; z-index: 1000;
}
.lightbox img { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 6px; box-shadow: 0 12px 48px rgba(0, 0, 0, 0.5); background: #fff; cursor: default; }
/* Lift the whole panel above the toolbar while the lightbox is open. */
.panel:has(.lightbox) { z-index: 1; }
.lightbox-bar { position: absolute; top: 12px; right: 16px; display: flex; gap: 8px; cursor: default; }
.lightbox-bar .btn { text-decoration: none; color: inherit; }
@media (max-width: 479px) { .lightbox { padding: 56px 8px 8px; } }
.shot.placeholder { width: 120px; height: 72px; }
.actions { display: flex; align-items: center; gap: 12px; margin-top: 8px; }
.link { border: 0; background: none; padding: 0; color: var(--accent); font-size: 12px; }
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
.replies { list-style: none; margin: 10px 0 0; padding: 0 0 0 12px; border-left: 2px solid var(--line); }
.reply + .reply { margin-top: 8px; }
.reply .actions { margin-top: 2px; }
.reply-box { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.reply-box textarea, .reply-box input, .edit textarea {
  flex: 1 1 160px;
  font: inherit;
  color: inherit;
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 5px 8px;
  resize: vertical;
}
.reply-box input { flex-basis: 100%; }
.edit textarea { display: block; width: 100%; margin-top: 6px; min-height: 60px; }
.empty { padding: 24px 16px; color: var(--muted); }
`;
