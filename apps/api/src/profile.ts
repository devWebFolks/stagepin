import type { Env } from './env';

/** Path (under the API base) of a user's avatar, or null without one. The version busts caches. */
export function avatarPath(userId: string | null, updatedAt: string | null): string | null {
  if (!userId || !updatedAt) return null;
  return `/v1/avatars/${encodeURIComponent(userId)}?v=${encodeURIComponent(updatedAt)}`;
}

/** The name a member is shown under: the profile name, else the part of the email before @. */
export function memberName(email: string, displayName: string | null): string {
  return displayName ?? email.split('@')[0] ?? email;
}

export type Profile = { id: string; email: string; displayName: string | null; avatarUrl: string | null };

export async function loadProfile(env: Env, userId: string): Promise<Profile | null> {
  const row = await env.DB.prepare('SELECT id, email, display_name, avatar_updated_at FROM users WHERE id = ?')
    .bind(userId)
    .first<{ id: string; email: string; display_name: string | null; avatar_updated_at: string | null }>();
  if (!row) return null;
  return { id: row.id, email: row.email, displayName: row.display_name, avatarUrl: avatarPath(row.id, row.avatar_updated_at) };
}

/** Splits a `data:image/...;base64,...` URL into its type and bytes. */
export function decodeDataUrl(dataUrl: string): { contentType: string; bytes: Uint8Array } | null {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return null;
  const binary = atob(match[2]!);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { contentType: match[1]!, bytes };
}
