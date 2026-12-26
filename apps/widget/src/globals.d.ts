// Values injected by esbuild `define` at build time.
declare const __API_URL__: string;
declare const __API_REGION__: string;
declare const __DASHBOARD_URL__: string;
declare const __SHADOW_MODE__: 'open' | 'closed';
declare const __SCREENSHOT_SPIKE__: boolean;
/** True in the copy of the widget that ships inside the Chrome extension (apps/extension). */
declare const __EXTENSION__: boolean;
/** The one extension API the widget calls. Only there when __EXTENSION__ is true. */
declare const chrome: { runtime: { sendMessage(message: { type: 'load'; file: string }): Promise<unknown> } };

interface StagepinGlobal {
  version: string;
  /** Opens the dashboard sign-in popup for members. */
  signIn: () => void;
}

interface Window {
  __stagepin?: StagepinGlobal;
  /** Set by the extension's content script before it loads the widget. */
  __stagepinProject?: string;
  /** Chrome's Navigation API; not in every browser. */
  navigation?: EventTarget;
}
