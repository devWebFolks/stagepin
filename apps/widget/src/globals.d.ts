// Values injected by esbuild `define` at build time.
declare const __API_URL__: string;
declare const __API_REGION__: string;
declare const __DASHBOARD_URL__: string;
declare const __SHADOW_MODE__: 'open' | 'closed';
declare const __SCREENSHOT_SPIKE__: boolean;

interface StagepinGlobal {
  version: string;
  /** Opens the dashboard sign-in popup for members. */
  signIn: () => void;
}

interface Window {
  __stagepin?: StagepinGlobal;
}
