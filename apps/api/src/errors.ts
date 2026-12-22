import type { ErrorCode } from '@stagepin/shared/schemas';

const STATUS: Record<ErrorCode, number> = {
  host_not_allowed: 403,
  link_revoked: 401,
  unauthorized: 401,
  forbidden: 403,
  validation: 400,
  rate_limited: 429,
  quota_exceeded: 503,
  team_email: 409,
  email_code: 409,
};

export class ApiFailure extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.status = STATUS[code];
  }
}

export function errorBody(code: ErrorCode, message: string) {
  return { error: { code, message } };
}
