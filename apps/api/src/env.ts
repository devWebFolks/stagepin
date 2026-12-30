import type { SiteOrigins } from '@stagepin/shared/schemas';
import type { Db } from './db';
import type { SiteStore } from './storage';

export type Env = {
  DB: Db;
  /** Set by the Node dev/test runtime: in-memory screenshots instead of Supabase Storage. */
  STORE?: SiteStore;
  /** Supabase Storage (private bucket). Images are served only through the authenticated API route. */
  SUPABASE_URL?: string;
  SUPABASE_SECRET_KEY?: string;
  SUPABASE_BUCKET?: string;
  ENVIRONMENT: string;
  /** Public URL of this API, used in magic links. */
  API_URL: string;
  /** Dashboard origin, e.g. http://localhost:5173. The only origin allowed for dashboard routes. */
  DASHBOARD_URL: string;
  /**
   * Where uploaded sites open, with a star for the site's own name: https://*.preview.example.com.
   * apps/sites answers there. Without it, uploading a site is off.
   */
  SITES_URL?: string;
  /** Who gets the requests for Unlimited, and with them the links that approve. Without it nobody can ask. */
  PLAN_EMAIL?: string;
  /** HS256 secret for widget JWTs. */
  JWT_SECRET: string;
  /** Resend. Without a key in development, magic links are written to the log instead. */
  RESEND_API_KEY?: string;
  EMAIL_FROM: string;
  /** Mentions and invites emailed in a day, when the mail plan allows other than the default (see limits.ts). */
  NOTICES_PER_DAY?: number;
  /**
   * Shared test login (email + password) for the team while sign-in mail only reaches one
   * address. Both must be set, otherwise POST /auth/password is off.
   */
  TEST_LOGIN_EMAIL?: string;
  /** Kept only in Supabase secrets, never in the repo. */
  TEST_LOGIN_PASSWORD?: string;
  /** Google OAuth client ("Continue with Google"). Both must be set, otherwise it is off. */
  GOOGLE_CLIENT_ID?: string;
  /** Kept only in Supabase secrets, never in the repo. */
  GOOGLE_CLIENT_SECRET?: string;
  /** Test-only overrides of Google's endpoints (a fake Google in the API tests). */
  GOOGLE_AUTH_URL?: string;
  GOOGLE_TOKEN_URL?: string;
  /** The product's Slack app ("Connect Slack"). Both must be set, otherwise people paste a webhook. */
  SLACK_CLIENT_ID?: string;
  /** Kept only in Supabase secrets, never in the repo. */
  SLACK_CLIENT_SECRET?: string;
  /** Test-only overrides of Slack's endpoints (a fake Slack in the tests). */
  SLACK_AUTH_URL?: string;
  SLACK_TOKEN_URL?: string;
  SLACK_HOOKS_ORIGIN?: string;
  /** The product's Vimeo app ("Connect Vimeo"). Both must be set, otherwise nobody can record. */
  VIMEO_CLIENT_ID?: string;
  /** Kept only in Supabase secrets, never in the repo. */
  VIMEO_CLIENT_SECRET?: string;
  /** Test-only: a fake Vimeo. */
  VIMEO_API_URL?: string;
  /** Shared secret the database cron sends to run the daily retention job. */
  CRON_SECRET?: string;
  /** Keeps background work (Slack alerts) alive after the response is sent, where the runtime allows it. */
  waitUntil?: (promise: Promise<unknown>) => void;
};

export type WidgetPrincipal =
  | { kind: 'member'; userId: string; projectId: string }
  | {
      kind: 'guest';
      guestId: string;
      projectId: string;
      reviewLinkId: string;
      /** The client profile (by email) this browser session belongs to; null until an email is given. */
      clientId: string | null;
      /** They have shown that the email is theirs, so the client's other sessions are theirs too. */
      verified: boolean;
    };

export type SessionUser = { userId: string; email: string; workspaceId: string; sessionId: string };

export type Project = {
  id: string;
  workspaceId: string;
  name: string;
  publicKey: string;
  allowedHosts: string[];
  origins: SiteOrigins;
  autoScreenshot: boolean;
};

export type AppVariables = {
  /** Origin echoed in CORS headers once it has been verified. */
  corsOrigin?: string;
  corsCredentials?: boolean;
};

export type AppEnv = { Bindings: Env; Variables: AppVariables };
