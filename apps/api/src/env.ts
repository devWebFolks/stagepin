export type Env = {
  DB: D1Database;
  ENVIRONMENT: string;
  /** M0 only: static dev token. Must stay unset in deployed environments. */
  DEV_TOKEN?: string;
  DEV_TOKEN_USER_ID?: string;
};

export type Principal = { kind: 'member'; userId: string };

export type Project = {
  id: string;
  workspaceId: string;
  name: string;
  publicKey: string;
  allowedHosts: string[];
};

export type AppVariables = {
  /** Origin echoed in CORS headers once its host has been verified. */
  corsOrigin?: string;
};

export type AppEnv = { Bindings: Env; Variables: AppVariables };
