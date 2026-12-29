interface ImportMetaEnv {
  readonly VITE_API_URL: string;
  readonly VITE_API_REGION?: string;
  readonly VITE_WIDGET_URL: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}

/** Version of the extension in EXTENSION_ZIP, from vite.config.ts. */
declare const __EXTENSION_VERSION__: string;
