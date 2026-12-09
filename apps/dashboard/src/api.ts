import type { ApiError, ErrorCode } from '@stagepin/shared/schemas';

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8787';
export const WIDGET_URL = import.meta.env.VITE_WIDGET_URL ?? 'http://localhost:5174/review.js';

export class RequestError extends Error {
  constructor(
    readonly code: ErrorCode | 'network' | 'internal',
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Calls the API with the session cookie. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1${path}`, {
      method,
      credentials: 'include',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? null : JSON.stringify(body),
    });
  } catch {
    throw new RequestError('network', 'Could not reach the server', 0);
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiError | null)?.error;
    throw new RequestError(err?.code ?? 'internal', err?.message ?? `HTTP ${res.status}`, res.status);
  }
  return data as T;
}
