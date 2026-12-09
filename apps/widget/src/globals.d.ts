// Values injected by esbuild `define` at build time.
declare const __API_URL__: string;
declare const __DEV_TOKEN__: string;
declare const __SHADOW_MODE__: 'open' | 'closed';

interface StagepinGlobal {
  version: string;
}

interface Window {
  __stagepin?: StagepinGlobal;
}
