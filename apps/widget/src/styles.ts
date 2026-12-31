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
  /* The gradient of the logo, for filled surfaces. Text, lines and outlines take its darker end. */
  --brand: linear-gradient(67.6deg, #1f5fe0, #438ff9 83%);
  --accent: #1f5fe0;
  --accent-soft: #e8f0fe;
  --accent-ink: #ffffff;
  --ink: #111827;
  --muted: #6b7280;
  --line: #e5e7eb;
  --surface: #ffffff;
  /* In work, and what needs a look. */
  --warn: #b45309;
  --warn-soft: #fef3c7;
  --danger: #b91c1c;
  --unread: #e5231b;
  --done: #15803d;
  /* The bar in Comment mode. Keep the 44 px in step with BAR_HEIGHT in util.ts. */
  --bar: calc(44px + env(safe-area-inset-bottom, 0px));
  /* Controls: small, as in Figma, and full-size for fingers. */
  --control: 28px;
  font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  color: var(--ink);
}
*, *::before, *::after { box-sizing: border-box; }
button { font: inherit; color: inherit; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
button:disabled { cursor: default; }
select { cursor: pointer; }
/* 16 px inputs stop iOS Safari from zooming the page on focus. */
@media (pointer: coarse) {
  textarea, input { font-size: 16px; }
  .pin { width: 36px; height: 36px; margin: -36px 0 0 0; line-height: 32px; font-size: 15px; }
  .pin.resolved::after { content: ''; position: absolute; inset: -10px; }
  :host { --control: 44px; }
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
  background: rgba(31, 95, 224, 0.06);
}
.outline.flash { animation: flash 1.2s ease-out forwards; }
@keyframes flash { 0%, 60% { opacity: 1; } 100% { opacity: 0; } }

.pins { position: fixed; inset: 0; pointer-events: none; isolation: isolate; }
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
  background: var(--brand);
  color: var(--accent-ink);
  font-size: 13px;
  font-weight: 600;
  line-height: 26px;
  text-align: center;
  padding: 0;
  pointer-events: auto;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
}

/* The page has slid over the spot: the pin leaves with it, and cannot be clicked or focused. */
.pin { transition: opacity 0.12s, visibility 0.12s; }
.pin.covered { opacity: 0; visibility: hidden; }

/* Where the comment being written will go: the same bubble, still empty. Placed with translate,
   not transform: scale would shrink the distance of a transform too, and the bubble would fly in. */
.pin.draft { pointer-events: none; transform-origin: 0 100%; animation: pin-drop 0.16s ease-out; }
@keyframes pin-drop { from { scale: 0.4; opacity: 0; } }

.toolbar {
  position: fixed;
  /* Centred without a transform, which would trap the account menu's click catcher. */
  bottom: calc(12px + env(safe-area-inset-bottom, 0px)); left: 0; right: 0; margin: 0 auto;
  width: max-content; max-width: 100vw;
  display: flex; align-items: center; justify-content: center;
  background: var(--surface);
  /* The logo: a bubble with a sharp bottom-left corner. */
  border-radius: 17px 17px 17px 2.5px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.2);
  font-size: 12px;
}
/* The gradient is a layer of its own, so that it can fade while the bar opens. */
.toolbar::before {
  content: ''; position: absolute; inset: 0; z-index: -1; border-radius: inherit;
  background: var(--brand); transition: opacity 0.26s ease-out;
}
.toolbar.bar::before { opacity: 0; }
/* Outside Comment mode: the logo, which opens into a button under the pointer. */
.launch {
  position: relative; display: grid; grid-template-columns: 14px 0fr; align-items: center;
  height: 34px; padding: 0 10px; border: 0; border-radius: inherit; background: transparent;
  color: var(--accent-ink); font-weight: 600; letter-spacing: -0.02em; white-space: nowrap;
  transition: grid-template-columns 0.26s cubic-bezier(0.32, 0.72, 0, 1), padding 0.26s cubic-bezier(0.32, 0.72, 0, 1);
}
/* A larger target than the logo itself, for fingers. */
.launch::after { content: ''; position: absolute; inset: -5px; }
.launch svg { display: block; }
.launch span { min-width: 0; overflow: hidden; opacity: 0; transition: opacity 0.18s ease-out; }
.launch span::before { content: ''; display: inline-block; width: 8px; }
.launch:focus-visible { grid-template-columns: 14px 1fr; padding: 0 14px 0 12px; }
.launch:focus-visible span { opacity: 1; }
@media (hover: hover) {
  .toolbar:not(.rest) .launch:hover { grid-template-columns: 14px 1fr; padding: 0 14px 0 12px; }
  .toolbar:not(.rest) .launch:hover span { opacity: 1; }
}
/* In Comment mode the pill opens into a bar along the edge, see morph.ts. */
.toolbar.bar {
  bottom: 0; width: 100%; height: var(--bar);
  display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  padding: 0 8px env(safe-area-inset-bottom, 0px);
  border-radius: 0; box-shadow: 0 -1px 0 var(--line);
}
.side { display: flex; align-items: center; gap: 4px; min-width: 0; }
.side.start { justify-self: start; }
.side.end { justify-self: end; }
/* Out of the flow, at the edges, while the bar closes into the pill. */
.side.leaving { position: absolute; top: 0; bottom: 0; width: max-content; opacity: 0; pointer-events: none; }
.side.start.leaving { left: 8px; }
.side.end.leaving { right: 8px; }
.bar-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: none;
  min-width: var(--control); min-height: var(--control); padding: 0 8px;
  border: 0; border-radius: 6px; background: transparent; font-weight: 500; white-space: nowrap;
}
.bar-btn:hover, .viewers:hover { background-color: #f3f4f6; }
.bar-btn[aria-expanded="true"], .bar-btn[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); }
.viewers { display: inline-flex; align-items: center; flex: none; min-height: var(--control); padding: 0 4px; border: 0; border-radius: 6px; background: transparent; }
/* Not lined up by the text: a picture has none, and would sit higher than a letter. */
.viewers > span { display: flex; }
.viewers > span + span { margin-left: -6px; }
.viewer { position: relative; display: inline-flex; flex: none; }
.viewer .avatar { width: 26px; height: 26px; font-size: 11px; border: 2px solid var(--surface); }
.viewer.online::after {
  content: ''; position: absolute; right: 0; bottom: 0; width: 8px; height: 8px; border-radius: 50%;
  background: #16a34a; border: 1.5px solid var(--surface);
}
.viewers .more {
  display: inline-flex; align-items: center; justify-content: center; min-width: 26px; height: 26px; padding: 0 5px;
  border: 2px solid var(--surface); border-radius: 999px; background: #e5e7eb; font-size: 11px; font-weight: 600;
}
.account { position: relative; flex: none; }
.account-btn {
  display: inline-flex; align-items: center; justify-content: center; width: var(--control); height: var(--control); padding: 0;
  border: 0; border-radius: 50%; background: transparent;
}
.account-btn:hover { background: #f3f4f6; }
.account-btn .avatar { width: 24px; height: 24px; font-size: 11px; }
.menu-catch { position: fixed; inset: 0; cursor: default; }
.menu.up { top: auto; bottom: calc(100% + 10px); min-width: 200px; }
.menu-who { display: flex; flex-direction: column; padding: 6px 10px 8px; margin-bottom: 4px; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
/* Narrower: icons carry the bar. On a phone the people move into Share. */
@media (max-width: 767px) {
  .wide-only { display: none !important; }
  .bar-btn .label, .bar .mode-label { display: none; }
}

/* Responsive view: the page in a frame, over the page itself. The sidebar and the bar lie over it. */
.stage { position: fixed; top: 0; right: 0; display: flex; flex-direction: column; background: #e5e7eb; transition: left 0.3s cubic-bezier(0.32, 0.72, 0, 1); }
.stage-bar {
  position: relative; display: flex; align-items: center; justify-content: center; gap: 4px; flex: none;
  height: 41px; padding: 0 44px; background: var(--surface); border-bottom: 1px solid var(--line); font-size: 12px;
}
.stage-bar .tool[aria-pressed="true"] { background: var(--accent-soft); color: var(--accent); }
.stage-line { width: 1px; height: 16px; margin: 0 6px; background: var(--line); }
.stage-width { display: flex; align-items: center; gap: 4px; margin-right: 6px; color: var(--muted); }
.stage-width input, .stage-bar select {
  height: 28px; margin: 0; padding: 0 6px; border: 1px solid var(--line); border-radius: 6px;
  background: var(--surface); color: var(--ink); font-family: inherit; font-size: 12px;
}
.stage-width input { width: 48px; text-align: center; font-variant-numeric: tabular-nums; }
.stage-close { position: absolute; right: 8px; }
.stage-note { margin: 0; padding: 8px 12px; background: #fef3c7; color: #92400e; font-size: 12px; text-align: center; }
.stage-view { flex: 1; min-height: 0; display: flex; overflow-x: auto; overflow-y: hidden; }
.stage-frame { position: relative; flex: none; height: 100%; margin: 0 auto; box-shadow: 0 0 0 1px rgba(17, 24, 39, 0.12); background: var(--surface); }
.stage-frame iframe { display: block; width: 100%; height: 100%; border: 0; }
.stage-frame.dragging iframe { pointer-events: none; }
.stage-cover {
  position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px;
  margin: 0; padding: 24px; background: var(--surface); color: var(--muted); font-size: 13px; text-align: center;
}
.stage-cover p { max-width: 340px; margin: 0; overflow-wrap: anywhere; }
.stage-cover code { color: var(--ink); }
.stage-handle { position: absolute; top: 0; bottom: 0; left: 100%; width: 16px; cursor: ew-resize; touch-action: none; }
.stage-handle::after { content: ''; position: absolute; top: calc(50% - 20px); left: 5px; width: 5px; height: 40px; border-radius: 3px; background: #9ca3af; }
.stage-handle:hover::after, .stage-frame.dragging .stage-handle::after { background: var(--brand); }

/* The same button in Comment mode: a switch back to the page. */
.mode-switch {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: var(--control);
  border: 0;
  border-radius: 999px;
  background: transparent;
  padding: 0 10px;
  font-weight: 500;
  white-space: nowrap;
}
.mode-switch .mode-label:last-child { color: var(--accent); }
.track {
  position: relative; flex: none; width: 32px; height: 18px; border-radius: 999px;
  background: var(--brand);
}
.thumb {
  position: absolute; top: 2px; right: 2px; width: 14px; height: 14px; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
}

/* First run: next to the cursor once it moves, above the switch until then and on touch. */
.hint {
  position: fixed; bottom: calc(var(--bar) + 12px); left: 50%; transform: translateX(-50%);
  padding: 8px 12px; border-radius: 8px; background: var(--ink); color: var(--surface);
  font-size: 13px; font-weight: 500; white-space: nowrap; pointer-events: none;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
}
.hint.following { top: 0; left: 0; bottom: auto; }
/* In step with the page moving over, see motion.ts. */
.panel { animation: panel-in 0.36s cubic-bezier(0.32, 0.72, 0, 1); }
.panel.leaving { animation: panel-out 0.26s cubic-bezier(0.32, 0.72, 0, 1) forwards; }
@keyframes panel-in { from { transform: translateX(-100%); } }
@keyframes panel-out { to { transform: translateX(-100%); } }
@media (max-width: 479px) {
  .panel { animation-name: sheet-in; }
  .panel.leaving { animation-name: sheet-out; }
}
@keyframes sheet-in { from { transform: translateY(100%); } }
@keyframes sheet-out { to { transform: translateY(100%); } }
@media (prefers-reduced-motion: reduce) {
  .panel, .panel.leaving, .modal, .pin.draft, .peek { animation: none; }
  .toolbar::before, .launch, .launch span, .stage, .pin { transition: none; }
}

.composer {
  position: fixed;
  width: min(320px, calc(100vw - 16px));
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 14px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
  padding: 8px;
  /* Above the sidebar and the bar. */
  z-index: 2;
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
.as-line { display: flex; align-items: center; gap: 6px; margin-bottom: 4px; padding-left: 6px; font-size: 12px; color: var(--muted); }
.as-line .as { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.as-line strong { color: var(--ink); font-weight: 600; }
.as-line .tool { margin-left: auto; flex: none; }
.profile-fields { padding: 0 6px; }
.row { display: flex; justify-content: flex-end; gap: 6px; margin-top: 8px; }
.btn {
  border: 1px solid var(--line);
  background: var(--surface);
  border-radius: 6px;
  padding: 6px 12px;
}
.btn.primary { background: var(--brand) border-box; border-color: transparent; color: var(--accent-ink); }
.btn.danger { background: var(--danger); border-color: var(--danger); color: #fff; }
.btn:disabled { opacity: 0.5; cursor: default; }
.error { color: var(--danger); font-size: 12px; margin-top: 6px; }

.composer.dragging, .thread.dragging { outline: 2px dashed var(--accent); outline-offset: -4px; }
.picked { display: flex; gap: 8px; margin: 6px 0 8px; padding: 0; list-style: none; }
.picked li { position: relative; flex: 0 1 48px; min-width: 0; height: 48px; }
.picked img { display: block; width: 100%; height: 100%; object-fit: cover; border: 1px solid var(--line); border-radius: 6px; background: #f3f4f6; }
.picked .remove {
  position: absolute; top: -6px; right: -6px; display: flex; align-items: center; justify-content: center;
  width: 20px; height: 20px; padding: 0; border: 2px solid var(--surface); border-radius: 50%;
  background: var(--ink); color: var(--surface); cursor: pointer;
}
/* A larger target than the badge itself, for fingers. */
.picked .remove::after { content: ''; position: absolute; inset: -6px; }
.picked-files .remove::after { content: ''; position: absolute; inset: calc((16px - var(--control)) / 2); }
.picked-files, .files { display: flex; flex-direction: column; gap: 6px; margin: 6px 0 8px; padding: 0; list-style: none; }
.files { margin: 8px 0 0; }
.file {
  position: relative; display: flex; align-items: center; gap: 8px; width: 100%; min-height: max(36px, var(--control)); padding: 4px 10px 4px 6px;
  border: 1px solid var(--line); border-radius: 8px; background: var(--surface); color: var(--ink); font: inherit; font-size: 12px; text-align: left;
}
button.file { cursor: pointer; }
button.file:hover { border-color: var(--accent); }
button.file[aria-busy="true"] { opacity: 0.6; }
.file-kind {
  flex: none; min-width: 34px; padding: 3px 4px; border-radius: 4px; background: var(--accent-soft); color: var(--accent);
  font-size: 10px; font-weight: 600; line-height: 14px; text-align: center; text-transform: uppercase;
}
.file-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.file-size { flex: none; color: var(--muted); font-variant-numeric: tabular-nums; }
.file .remove { position: relative; display: inline-flex; flex: none; padding: 4px; border: 0; border-radius: 4px; background: transparent; color: var(--muted); }
.file .remove:hover { color: var(--ink); }
.count { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.row { align-items: center; }
.visually-hidden {
  position: absolute !important;
  width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0;
}
/* Finished: a smaller green bubble with a check, out of the way of what is still open. */
.pin.resolved { width: 24px; height: 24px; margin-top: -24px; background: var(--done) !important; color: var(--done); line-height: 0; }
.pin.work { border-color: #f59e0b; }
.work-mark {
  position: absolute; right: -7px; bottom: -4px; display: flex; align-items: center; justify-content: center;
  width: 16px; height: 16px; border: 1.5px solid var(--surface); border-radius: 50%; background: #f59e0b; color: #000;
}
/* The red dot of something unread, on the corner of a pin, a picture or a button. */
.new-dot { position: absolute; top: -2px; right: -2px; width: 10px; height: 10px; border: 2px solid var(--surface); border-radius: 50%; background: var(--unread); }
.pin .new-dot { top: -6px; right: -6px; width: 13px; height: 13px; }
.face { position: relative; display: flex; }
.bar-btn .new-dot { top: -3px; right: -4px; width: 9px; height: 9px; border-width: 1.5px; }
.launch .new-dot { top: -4px; right: -4px; width: 13px; height: 13px; }
.pin.selected { box-shadow: 0 0 0 3px rgba(31, 95, 224, 0.35), 0 1px 4px rgba(0, 0, 0, 0.3); }

.avatar {
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  width: 24px; height: 24px; border-radius: 50%;
  color: #fff; font-size: 12px; font-weight: 600; line-height: 1;
}
img.avatar { object-fit: cover; background: var(--line); }
/* The comment under the pointer. It grows out of its pin's corner and covers the pin. */
.pin:has(.peek) { z-index: 1; color: transparent; background: transparent !important; border-color: transparent; box-shadow: none; }
.peek {
  position: absolute; bottom: -2px; left: -2px;
  display: flex; flex-direction: column; align-items: flex-start; gap: 4px;
  padding: 12px; border-radius: 14px; background: var(--surface); color: var(--ink);
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.12), 0 8px 24px rgba(0, 0, 0, 0.18);
  font-size: 13px; font-weight: 400; line-height: 18px; text-align: left;
  transform-origin: 0 100%; animation: peek-in 0.14s ease-out;
}
.peek.down { bottom: auto; top: -2px; transform-origin: 0 0; }
.peek > span { max-width: 100%; }
.peek .faces { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; width: 100%; margin-bottom: 2px; }
.pills { display: flex; gap: 4px; margin-left: auto; }
.pill { display: inline-flex; align-items: center; gap: 4px; height: 20px; padding: 0 7px; border-radius: 999px; font-size: 11px; font-weight: 600; line-height: 1; white-space: nowrap; }
.pill.unread { background: #fee9e8; color: var(--danger); }
.pill.unread::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--unread); }
.pill.work { background: var(--warn-soft); color: var(--warn); }
.pill.done { background: #dcfce7; color: var(--done); }
.peek .more, .peek .time { color: var(--muted); }
.peek .excerpt { -webkit-line-clamp: 6; line-clamp: 6; }
.peek .extras { margin-top: 0; color: var(--muted); }
@keyframes peek-in { from { scale: 0.6; opacity: 0; } }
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
  background: var(--brand);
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
.screen-mark { display: inline-flex; flex: none; align-items: baseline; gap: 3px; color: var(--muted); }
.screen-mark svg { align-self: center; }
.tool {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: var(--ink); padding: 0;
}
.tool svg { fill: currentColor; }
.tool svg[fill="none"] { fill: none; }
.tool:hover { background: rgba(17, 24, 39, 0.08); }
.tool.on { color: var(--accent); }
.tool.work { color: var(--warn); }
.tool.done { color: var(--done); }
.tool:disabled { opacity: 0.5; cursor: default; }

/* ---- Sidebar: a compact list of comments ---- */
.panel {
  position: fixed;
  top: 0;
  left: 0;
  bottom: var(--bar);
  width: 240px; /* PANEL_WIDTH in app.tsx */
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border-right: 1px solid var(--line);
  font-size: 13px;
}
/* Narrower than this the page does not move over, see DOCK_BREAKPOINT in app.tsx. */
@media (max-width: 1023px) { .panel { box-shadow: 8px 0 24px rgba(0, 0, 0, 0.12); } }
@media (max-width: 479px) {
  .panel { width: 100%; top: 25vh; border-right: 0; border-top: 1px solid var(--line); border-radius: 12px 12px 0 0; }
}
.panel:focus { outline: none; }
/* Two rows as in Figma: the title with the way out, then search with the filters. */
.panel header .head-row { display: flex; align-items: center; gap: 4px; padding: 6px 8px; border-bottom: 1px solid var(--line); }
.panel header .title { gap: 6px; padding-left: 16px; }
.panel header .title .tool { margin-left: auto; }
.panel h2 { margin: 0; color: #1a1a1a; font-size: 11px; font-weight: 600; line-height: 16px; }
.search { position: relative; display: flex; align-items: center; flex: 1; min-width: 0; margin-right: 4px; color: var(--muted); }
.search > svg { position: absolute; left: 8px; pointer-events: none; }
.search input {
  width: 100%; height: 28px; margin: 0; padding: 0 28px 0 28px; border: 1px solid transparent; border-radius: 6px;
  background: #f3f4f6; color: var(--ink); font-family: inherit; font-size: 11px; appearance: none; -webkit-appearance: none;
}
.search input::placeholder { color: var(--muted); opacity: 1; }
.search input::-webkit-search-cancel-button, .search input::-webkit-search-decoration { display: none; }
.search input:focus { outline: none; border-color: var(--accent); background: var(--surface); }
.search .clear { position: absolute; right: 2px; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; background: transparent; color: var(--muted); }
.search .clear:hover { color: var(--ink); }
.filter { position: relative; flex: none; }
.filter .tool.on { background: var(--accent-soft); color: var(--accent); }
.menu.filters { top: calc(100% + 4px); width: 216px; }
.menu .pick { display: flex; align-items: center; gap: 8px; }
.menu .pick svg { flex: none; color: var(--accent); }
.menu-line { height: 1px; margin: 4px 0; background: var(--line); }
.tabs { display: flex; gap: 2px; padding: 6px 8px; border-bottom: 1px solid var(--line); }
.tabs button {
  display: inline-flex; align-items: center; gap: 4px; height: 24px; padding: 0 7px; border: 0; border-radius: 6px;
  background: transparent; color: var(--muted); font-size: 11px; font-weight: 500; white-space: nowrap;
}
.tabs button:hover { background: #f3f4f6; }
.tabs .count { color: inherit; font-size: inherit; font-weight: 600; }
.tabs [aria-pressed="true"] { background: var(--accent-soft) !important; color: var(--accent); }
/* The dot on the Comments button may be about other pages: this says so, and leads there. */
.elsewhere {
  display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 16px; border: 0; border-bottom: 1px solid var(--line);
  background: transparent; font-size: 11px; font-weight: 500; text-align: left;
}
.elsewhere:hover { background: #f9fafb; }
.elsewhere .new-dot { position: static; width: 6px; height: 6px; border: 0; }
@media (pointer: coarse) {
  .tabs button { height: 44px; padding: 0 12px; font-size: 13px; }
  .elsewhere { min-height: 44px; font-size: 13px; }
  .search input { height: 44px; font-size: 16px; }
  .panel header .tool { width: 44px; height: 44px; }
  .panel h2 { font-size: 13px; }
  .search .clear { width: 40px; height: 44px; right: 0; }
  .menu.filters { width: 240px; }
  .menu.filters button { min-height: 44px; }
}
.panel ol { list-style: none; margin: 0; padding: 0 4px; overflow-y: auto; flex: 1; }
/* A card in the list is Figma's: sizes, spacing and colours are measured from its comments sidebar; --muted is darker than there, for contrast. */
.card { --ink: #1a1a1a; --muted: #6b6b6b; position: relative; border-radius: 8px; }
.card:hover { background: #f9fafb; }
.card.selected { background: var(--accent-soft); }
.card .select {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  width: 100%;
  text-align: left;
  border: 0;
  border-radius: 8px;
  background: transparent;
  padding: 12px 12px 16px;
  color: var(--ink);
  font-size: 11px;
  line-height: 16px;
}
.card .select > span { max-width: 100%; }
.card .select:has(.extras) { padding-bottom: 12px; }
.card .face { margin-bottom: 4px; }
.card.unread .author, .card.unread .excerpt { font-weight: 700; }
.card.done .avatar { filter: grayscale(1); opacity: 0.7; }
.card.done .author, .card.done .excerpt { color: var(--muted); }
.who { display: flex; gap: 4px; }
.who .author { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.who .time { flex: none; }
.excerpt {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
  word-break: break-word;
  white-space: pre-line;
  color: var(--ink);
}
.meta { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--muted); }
.extras { display: flex; gap: 10px; margin-top: 4px; color: var(--accent); }
.extras .new { color: var(--unread); font-weight: 600; }
/* "Resolved by Dana · 2h ago": a quiet line with a check, under the comment text. */
.resolved-by { display: flex; align-items: center; gap: 4px; margin-top: 6px; color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.resolved-by::before { content: '✓'; color: var(--done); font-weight: 600; }
/* "In work by Alex · 2h ago" on an open comment that someone is on. */
.in-work { display: flex; align-items: center; gap: 5px; margin-top: 6px; color: var(--warn); font-size: 12px; font-weight: 500; min-width: 0; }
.in-work svg { flex: none; }
.in-work span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* The status sits in the card's top right corner. Pointing at an unresolved card puts Resolve there instead. */
.card .state { position: absolute; top: 16px; right: 10px; display: flex; color: var(--done); }
.card .state.work { color: var(--warn); }
.card .resolve { position: absolute; top: 10px; right: 4px; opacity: 0; }
.card:hover .resolve, .card.selected .resolve, .card .resolve:focus-visible { opacity: 1; }
.card:hover .state.work, .card.selected .state.work { opacity: 0; }
.card:has(.resolve:focus-visible) .state.work { opacity: 0; }
/* Fingers do not hover: both show, side by side. */
@media (pointer: coarse) {
  .card .select { font-size: 13px; line-height: 18px; }
  .card .resolve { opacity: 1; }
  .card .state.work { right: 40px; opacity: 1 !important; }
}

.badge {
  display: inline-block;
  margin-top: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  background: var(--warn-soft);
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
.menu .danger { color: var(--danger); }
.thread-body { overflow-y: auto; padding: 14px 16px 4px; }
.msgs { list-style: none; margin: 0; padding: 0; }
.msg { display: flex; gap: 10px; align-items: flex-start; }
.msg + .msg { margin-top: 14px; }
.msg-main { flex: 1; min-width: 0; }
.msg-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; min-height: 24px; line-height: 24px; }
.body { margin: 4px 0 0; white-space: pre-wrap; word-break: break-word; }
.shot { display: block; margin-top: 8px; padding: 0; border: 1px solid var(--line); border-radius: 6px; background: #f9fafb; overflow: hidden; cursor: zoom-in; }
.shot img { display: block; max-width: 100%; max-height: 140px; }
.shots.many { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 8px; }
.shots.many .shot { width: auto; height: 60px; margin: 0; }
.shots.many .shot img { width: 100%; height: 100%; object-fit: cover; object-position: top; }
.shot.placeholder { width: 120px; height: 72px; }
.lightbox {
  position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
  padding: 56px 24px 24px; background: rgba(15, 23, 42, 0.86); cursor: zoom-out; z-index: 1000;
}
.lightbox img { max-width: 100%; max-height: 100%; object-fit: contain; border-radius: 6px; box-shadow: 0 12px 48px rgba(0, 0, 0, 0.5); background: #fff; cursor: default; }
/* Lift the thread above the sidebar and toolbar while the lightbox is open. */
.thread:has(.lightbox) { z-index: 3; }
.lightbox-bar { position: absolute; top: 12px; right: 16px; display: flex; gap: 8px; cursor: default; }
.lightbox-count, .lightbox-note { color: #fff; font-size: 13px; align-self: center; font-variant-numeric: tabular-nums; }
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
.reply-box { display: flex; gap: 8px; align-items: flex-start; flex: none; padding: 10px 12px 12px; }
.reply-box > .avatar { margin-top: 6px; }
.reply-fields { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.reply-fields input, .edit textarea {
  font: inherit; color: inherit; border: 1px solid var(--line); border-radius: 8px; padding: 6px 10px; width: 100%;
}
/* The field of a comment or a reply: the text, and a row of tools under it. */
.write-wrap { position: relative; }
.write {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; column-gap: 6px;
  padding: 3px 3px 0 12px; background: #f3f4f6; border: 1px solid transparent; border-radius: 14px; overflow: hidden;
}
.write:focus-within { border-color: var(--accent); background: var(--surface); }
.write textarea {
  grid-column: 1 / -1; display: block; width: 100%; max-height: 160px; overflow-y: auto; resize: none;
  border: 0; outline: none; background: transparent; font: inherit; color: inherit; line-height: 20px; padding: 6px 12px 8px 0;
}
.composer .write { font-size: 13px; }
.write .picked, .write .picked-files { grid-column: 1 / -1; padding-right: 12px; }
.write-tools { display: flex; align-items: center; gap: 2px; margin-left: -8px; }
.write-tools, .write .send { position: relative; margin-top: 4px; margin-bottom: 3px; }
/* The line above the tools, across the whole field. */
.write-tools::before { content: ''; position: absolute; top: -4px; left: -4px; width: 100vw; border-top: 1px solid var(--line); }
.write-tools .tool { width: var(--control); height: var(--control); color: #4b5563; }
.write-tools .tool.on { color: var(--accent); background: var(--accent-soft); }
.write-tools .count { margin-left: 4px; }
.send {
  display: inline-flex; align-items: center; justify-content: center; flex: none; align-self: end;
  width: 28px; height: 28px; border: 0; border-radius: 50%; background: var(--brand); color: var(--accent-ink); padding: 0;
}
.send:disabled { background: #d1d5db; cursor: default; }
.send[aria-busy="true"] { background: var(--brand); }
.spinner {
  width: 14px; height: 14px; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin { to { transform: rotate(360deg); } }
@media (pointer: coarse) { .send { width: 36px; height: 36px; } .write textarea { line-height: 24px; } }
/* Emoji and people, over the field. */
.pop {
  position: absolute; left: 0; right: 0; bottom: calc(100% + 6px); z-index: 3; overflow-y: auto; overscroll-behavior: contain; padding: 4px;
  background: var(--surface); border-radius: 10px;
  box-shadow: 0 0 0 1px rgba(17, 24, 39, 0.08), 0 8px 24px rgba(0, 0, 0, 0.18);
}
.pop.down { bottom: auto; top: calc(100% + 6px); }
.pop p { margin: 0; padding: 6px; font-size: 12px; }
.emoji-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(max(32px, var(--control)), 1fr)); }
.emoji-grid button { height: max(32px, var(--control)); padding: 0; border: 0; border-radius: 6px; background: transparent; font-size: 18px; line-height: 1; }
.emoji-grid button:hover { background: #f3f4f6; }
.pop ul { margin: 0; padding: 0; list-style: none; }
.pop li { display: flex; align-items: center; gap: 8px; min-height: max(36px, var(--control)); padding: 4px 6px; border-radius: 6px; font-size: 13px; cursor: pointer; }
.pop li:hover { background: #f3f4f6; }
.pop li[aria-selected="true"] { background: var(--accent-soft); }
.pop .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pop li .muted { font-size: 12px; }
.mention { color: var(--accent); font-weight: 500; }
.mention.you { padding: 0 3px; border-radius: 4px; background: var(--accent-soft); }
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
.modal:has(.join) { width: min(400px, 100%); }
.modal .brand { display: block; height: 28px; font-weight: 600; }
.modal-body h2 { margin-bottom: 4px; font-size: 18px; }
.join .btn { flex: 1; }
.modal .join .muted { margin-top: 16px; }
.modal p strong { font-weight: 600; overflow-wrap: anywhere; }
.modal p.team-line { margin: 16px 0 0; padding-top: 8px; border-top: 1px solid var(--line); font-size: 14px; }
.team-line .link { min-height: 44px; padding: 0 4px; color: var(--accent); font-size: inherit; font-weight: 500; text-decoration: underline; text-underline-offset: 3px; }
/* Room for a link and a few people, so that little moves when they arrive. */
.share { min-height: 180px; }
.modal p.muted { margin: 0; font-size: 13px; }
.empty { padding: 24px 16px; color: var(--muted); overflow-wrap: anywhere; }
.empty p { margin: 0 0 12px; }
.empty .btn { color: var(--ink); }
`;
