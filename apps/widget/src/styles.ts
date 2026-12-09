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
button { font: inherit; color: inherit; cursor: pointer; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.capture {
  position: fixed;
  inset: 0;
  cursor: crosshair;
  background: transparent;
  touch-action: auto;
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
  width: 26px;
  height: 26px;
  margin: -13px 0 0 -13px;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background: var(--accent);
  color: var(--accent-ink);
  font-size: 12px;
  font-weight: 600;
  line-height: 22px;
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
  .panel { width: 100%; top: 30vh; border-left: 0; border-top: 1px solid var(--line); border-radius: 12px 12px 0 0; }
}
.panel header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--line);
  font-weight: 600;
}
.panel ol { list-style: none; margin: 0; padding: 0; overflow-y: auto; flex: 1; }
.panel li + li { border-top: 1px solid var(--line); }
.card {
  display: block;
  width: 100%;
  text-align: left;
  border: 0;
  background: transparent;
  padding: 12px 16px;
}
.card:hover { background: #f9fafb; }
.card .meta { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 12px; }
.card .num {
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
.card .author { color: var(--ink); font-weight: 600; }
.card .body { margin-top: 6px; white-space: pre-wrap; word-break: break-word; }
.badge {
  display: inline-block;
  margin-top: 6px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  background: #fef3c7;
  color: var(--warn);
}
.empty { padding: 24px 16px; color: var(--muted); }
`;
