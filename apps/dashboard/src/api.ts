import { BRAND } from '@stagepin/shared/brand';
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

// The dashboard and the API are on different sites, so the session is a bearer token
// kept in localStorage instead of a cookie.
const SESSION_KEY = `${BRAND.slug}:dashboard-session`;

export function getSession(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

export function setSession(token: string | null) {
  if (token) localStorage.setItem(SESSION_KEY, token);
  else localStorage.removeItem(SESSION_KEY);
}

let writes = 0;
/** Moves on when a change is sent and again when it is answered. */
export const writeCount = () => writes;

/** Calls the API with the session token. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (method === 'GET') return call<T>(method, path, body);
  writes++;
  try {
    return await call<T>(method, path, body);
  } finally {
    writes++;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const session = getSession();
  if (session) headers.Authorization = `Bearer ${session}`;
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1${path}`, {
      method,
      headers,
      body: body === undefined ? null : JSON.stringify(body),
    });
  } catch {
    throw new RequestError('network', 'Could not reach the server. Check your connection and try again.', 0);
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ApiError | null)?.error;
    throw new RequestError(err?.code ?? 'internal', err?.message ?? `HTTP ${res.status}`, res.status);
  }
  return data as T;
}

/** Fetches a binary resource (a screenshot) with the session token. */
export async function apiBlob(path: string): Promise<Blob> {
  const session = getSession();
  let res: Response;
  try {
    res = await fetch(`${API_URL}/v1${path}`, { headers: session ? { Authorization: `Bearer ${session}` } : {} });
  } catch {
    throw new RequestError('network', 'Could not reach the server. Check your connection and try again.', 0);
  }
  if (!res.ok) throw new RequestError('internal', `HTTP ${res.status}`, res.status);
  return res.blob();
}
