import { BRAND } from '@stagepin/shared/brand';
import { imageLoader, type ImageLinksResponse } from '@stagepin/shared/image-links';
import { inRegion } from '@stagepin/shared/region';
import type { ApiError, ErrorCode } from '@stagepin/shared/schemas';
import { forgetKept } from '@/lib/kept';
import { forgetPictures, keepPicture, keptPicture } from '@/lib/pictures';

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
  images.clear(); // they belong to whoever was signed in
  forgetPictures();
  forgetKept();
  if (token) localStorage.setItem(SESSION_KEY, token);
  else localStorage.removeItem(SESSION_KEY);
}

const endpoint = (path: string) => inRegion(`${API_URL}/v1${path}`, import.meta.env.VITE_API_REGION);

// Codes and passwords answer 401 when they are wrong, which says nothing about the session.
const SIGN_IN = /^\/auth\/(code|password|verify|logout)$/;

let sessionLost: () => void = () => {};
/** Called when the API no longer knows the session: it has expired, or was ended elsewhere. */
export function onSessionLost(listener: () => void) {
  sessionLost = listener;
}

function checkSession(status: number, path: string, session: string | null) {
  // An answer to a request from before a new sign-in is about the old session.
  if (status !== 401 || !session || session !== getSession() || SIGN_IN.test(path)) return;
  setSession(null);
  sessionLost();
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
    res = await fetch(endpoint(path), {
      method,
      headers,
      body: body === undefined ? null : JSON.stringify(body),
    });
  } catch {
    throw new RequestError('network', 'Could not reach the server. Check your connection and try again.', 0);
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    checkSession(res.status, path, session);
    const err = (data as ApiError | null)?.error;
    throw new RequestError(err?.code ?? 'internal', err?.message ?? `HTTP ${res.status}`, res.status);
  }
  return data as T;
}

/**
 * Loads what a page shows, on opening it. What it showed before may be on screen by then, so an
 * answer that overlapped a change made here is asked for again: it may be older than the change.
 */
export async function load<T>(path: string): Promise<T> {
  for (;;) {
    const before = writes;
    const answer = await api<T>('GET', path);
    if (writes === before) return answer;
  }
}

/** Images already fetched, the least recently used first. */
const images = new Map<string, Promise<Blob>>();
const MAX_IMAGES = 60;

/**
 * Loads an image the signed-in person may see. The image behind an address never changes, so the
 * list, the board and the open comment share one request for it.
 */
export function apiBlob(path: string): Promise<Blob> {
  const image = images.get(path) ?? findBlob(path);
  images.delete(path);
  images.set(path, image);
  image.catch(() => images.get(path) === image && images.delete(path)); // the next one tries again
  const [oldest] = images.keys();
  if (images.size > MAX_IMAGES && oldest) images.delete(oldest);
  return image;
}

// Not through api(): it changes nothing, so it must not count as a write.
const picture = imageLoader((paths) => call<ImageLinksResponse>('POST', '/projects/image-links', { paths }));

async function findBlob(path: string): Promise<Blob> {
  const kept = await keptPicture(path);
  if (kept) return kept;
  const session = getSession();
  const blob = (await picture(path)) ?? (await fetchBlob(path));
  // An answer that comes after signing out is not for the next person.
  if (session === getSession()) keepPicture(path, blob);
  return blob;
}

/** A file of a comment. Not kept: it may be large, and it is opened now and then. */
export async function apiFile(path: string): Promise<Blob> {
  return (await picture(path)) ?? fetchBlob(path);
}

/** Through the API, for when there is no link to the picture. */
async function fetchBlob(path: string): Promise<Blob> {
  const session = getSession();
  let res: Response;
  try {
    res = await fetch(endpoint(path), { headers: session ? { Authorization: `Bearer ${session}` } : {} });
  } catch {
    throw new RequestError('network', 'Could not reach the server. Check your connection and try again.', 0);
  }
  checkSession(res.status, path, session);
  if (!res.ok) throw new RequestError('internal', `HTTP ${res.status}`, res.status);
  return res.blob();
}
