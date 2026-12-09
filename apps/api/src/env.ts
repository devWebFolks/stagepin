export type Env = {
  DB: D1Database;
  /** Private bucket; images are served only through the authenticated API route. */
  SCREENSHOTS: R2Bucket;
  ENVIRONMENT: string;
  /** Public URL of this API, used in magic links. */
  API_URL: string;
  /** Dashboard origin, e.g. http://localhost:5173. The only origin allowed for dashboard routes. */
  DASHBOARD_URL: string;
  /** HS256 secret for widget JWTs. */
  JWT_SECRET: string;
  /** Resend. Without a key in development, magic links are written to the log instead. */
  RESEND_API_KEY?: string;
  EMAIL_FROM: string;
};

export type WidgetPrincipal =
  | { kind: 'member'; userId: string; projectId: string }
  | { kind: 'guest'; guestId: string; projectId: string; reviewLinkId: string };

export type SessionUser = { userId: string; email: string; workspaceId: string; sessionId: string };

export type Project = {
  id: string;
  workspaceId: string;
  name: string;
  publicKey: string;
  allowedHosts: string[];
};

export type AppVariables = {
  /** Origin echoed in CORS headers once it has been verified. */
  corsOrigin?: string;
  corsCredentials?: boolean;
};

export type AppEnv = { Bindings: Env; Variables: AppVariables };
