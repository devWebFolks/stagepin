import { clock, type Moment, type Phrase, type VideoDTO } from '@stagepin/shared/recordings';
import type { ProjectCommentRow, StartRecordingResponse, VideoAccountDTO } from '@stagepin/shared/schemas';
import type { Author } from './comments';
import { decryptText, encryptText, isoIn, nowIso } from './crypto';
import type { Env, Project } from './env';
import { ApiFailure } from './errors';
import { planOf } from './plans';
import { captions, createVideo, deleteVideo, phrasesOf, revokeVimeo, still, videoState, vimeoEnabled, VimeoRefusal, type VimeoAccount } from './vimeo';

// Recordings in comments: the workspace's video account, the way of a video from the browser to
// its comment, and what comes later, when Vimeo has prepared the video and written down the words.

const PER_AUTHOR_HOUR = 20;
const PER_SITE_HOUR = 100;
const HOUR_MS = 60 * 60 * 1000;
/** Vimeo is asked about one video at most this often, however many people look at it. */
const ASK_AGAIN_MS = 14_000;
/** Without words by then there will be none: nobody spoke, or the language is not known. */
const WORDS_WITHIN_MS = 40 * 60 * 1000;
/** Pictures of one video for the agents. */
const MAX_STILLS = 8;

// ---- the account ----

type AccountRow = { token_enc: string; account_uri: string; account_name: string; created_at: string };

async function accountRow(env: Env, workspaceId: string): Promise<AccountRow | null> {
  return env.DB.prepare('SELECT token_enc, account_uri, account_name, created_at FROM video_accounts WHERE workspace_id = ?').bind(workspaceId).first<AccountRow>();
}

export async function loadVideoAccount(env: Env, workspaceId: string): Promise<VideoAccountDTO> {
  const row = await accountRow(env, workspaceId);
  return { available: vimeoEnabled(env), connected: row !== null, account: row?.account_name ?? null, connectedAt: row?.created_at ?? null };
}

async function openAccount(env: Env, workspaceId: string): Promise<VimeoAccount | null> {
  const row = await accountRow(env, workspaceId);
  const token = await decryptText(row?.token_enc, env.JWT_SECRET);
  return row && token ? { token, uri: row.account_uri, name: row.account_name } : null;
}

export async function saveVideoAccount(env: Env, workspaceId: string, userId: string, account: VimeoAccount): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO video_accounts (workspace_id, kind, token_enc, account_uri, account_name, created_by) VALUES (?, 'vimeo', ?, ?, ?, ?)
     ON CONFLICT (workspace_id) DO UPDATE
       SET token_enc = EXCLUDED.token_enc, account_uri = EXCLUDED.account_uri, account_name = EXCLUDED.account_name,
           created_by = EXCLUDED.created_by, created_at = iso_now()`,
  )
    .bind(workspaceId, await encryptText(account.token, env.JWT_SECRET), account.uri, account.name, userId)
    .run();
}

export async function removeVideoAccount(env: Env, workspaceId: string): Promise<void> {
  const account = await openAccount(env, workspaceId);
  await env.DB.prepare('DELETE FROM video_accounts WHERE workspace_id = ?').bind(workspaceId).run();
  if (account) await revokeVimeo(env, account.token);
}

/** Recordings are part of Unlimited, by the plan of the site's owner. */
export async function requireRecordingPlan(env: Env, workspaceId: string): Promise<void> {
  if ((await planOf(env, workspaceId)) === 'free') throw new ApiFailure('validation', 'Screen recordings are part of the Unlimited plan');
}

export async function canRecord(env: Env, workspaceId: string): Promise<boolean> {
  if (!vimeoEnabled(env)) return false;
  const row = await env.DB.prepare(
    "SELECT 1 AS yes FROM video_accounts a JOIN workspaces w ON w.id = a.workspace_id WHERE a.workspace_id = ? AND w.plan <> 'free'",
  )
    .bind(workspaceId)
    .first<{ yes: number }>();
  return row !== null;
}

// ---- from the browser to the comment ----

const uploader = (author: Author): [string | null, string | null] => ('userId' in author ? [author.userId, null] : [null, author.guestId]);

export async function startRecording(
  env: Env,
  project: Project,
  author: Author,
  authorName: string,
  { size, seconds, voice }: { size: number; seconds: number; voice: boolean },
): Promise<StartRecordingResponse> {
  const [userId, guestId] = uploader(author);
  const recent = await env.DB.prepare(
    `SELECT COUNT(*)::int AS site, (COUNT(*) FILTER (WHERE uploader_user_id = ?2 OR uploader_guest_id = ?3))::int AS own
       FROM recordings WHERE project_id = ?1 AND created_at > ?4`,
  )
    .bind(project.id, userId, guestId, isoIn(-HOUR_MS))
    .first<{ site: number; own: number }>();
  if (recent && (recent.own >= PER_AUTHOR_HOUR || recent.site >= PER_SITE_HOUR)) {
    throw new ApiFailure('rate_limited', 'Too many recordings. Try again in an hour.');
  }
  const account = (await canRecord(env, project.workspaceId)) ? await openAccount(env, project.workspaceId) : null;
  if (!account) throw new ApiFailure('validation', 'Recording is turned off for this site');
  let video;
  try {
    video = await createVideo(env, account.token, `${project.name}: ${authorName}, ${nowIso().slice(0, 10)}`.slice(0, 120), size);
  } catch (error) {
    console.error('[recordings] could not start an upload', error);
    throw new ApiFailure('validation', error instanceof VimeoRefusal ? error.message : 'The video account did not take the recording. Try again in a minute.');
  }
  const id = crypto.randomUUID();
  await env.DB.prepare(
    'INSERT INTO recordings (id, project_id, uploader_user_id, uploader_guest_id, account_uri, video_uri, seconds, voice) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, project.id, userId, guestId, account.uri, video.uri, seconds, voice)
    .run();
  return { id, uploadUrl: video.uploadUrl };
}

const OWN = 'id = ? AND project_id = ? AND (uploader_user_id = ? OR uploader_guest_id = ?) AND comment_id IS NULL AND video_uri IS NOT NULL';

/** A comment may only have a recording its author made for this site, once. Returns how long it is. */
export async function requireOwnRecording(env: Env, projectId: string, author: Author, id: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT seconds FROM recordings WHERE ${OWN}`)
    .bind(id, projectId, ...uploader(author))
    .first<{ seconds: number }>();
  if (!row) throw new ApiFailure('validation', 'Unknown recording');
  return row.seconds;
}

/** The text of a comment until the words are known, and for good when there are none. */
export const placeholder = (seconds: number) => `Screen recording, ${clock(seconds)}`;

export async function attachRecording(env: Env, id: string, commentId: string, autoText: string | null, moments: Moment[]): Promise<VideoDTO | null> {
  const row = await env.DB.prepare(
    `UPDATE recordings SET comment_id = ?, auto_text = ?, moments = ? WHERE id = ? AND comment_id IS NULL RETURNING ${VIDEO_FIELDS} AS video`,
  )
    .bind(commentId, autoText, JSON.stringify(moments), id)
    .first<{ video: string }>();
  return row && videoDto(row.video, autoText ?? '');
}

/** Before it is posted. The row stays for a day, so that the limit per hour still counts it. */
export async function discardRecording(env: Env, projectId: string, author: Author, id: string): Promise<void> {
  const row = await env.DB.prepare(`SELECT id FROM recordings WHERE ${OWN}`)
    .bind(id, projectId, ...uploader(author))
    .first<{ id: string }>();
  if (row) await dropVideos(env, [row.id], false);
}

// ---- reading ----

const VIDEO_FIELDS = `json_build_object('player', player_url, 'seconds', seconds, 'state', state, 'voice', voice,
  'transcript', transcript::json, 'autoText', auto_text, 'createdAt', created_at)::text`;

/** For the columns of a comment. */
export const VIDEO_COLUMN = `(SELECT ${VIDEO_FIELDS} FROM recordings WHERE recordings.comment_id = comments.id) AS video`;

type StoredPhrase = Phrase & { still?: string };
type VideoJson = Pick<VideoDTO, 'player' | 'seconds' | 'state'> & { voice: boolean; transcript: StoredPhrase[] | null; autoText: string | null; createdAt: string };

const waitsForWords = (v: Pick<VideoJson, 'state' | 'voice' | 'transcript' | 'createdAt'>) =>
  v.state !== 'failed' && v.voice && v.transcript === null && Date.parse(v.createdAt) > Date.now() - WORDS_WITHIN_MS;

export function videoDto(json: string | null | undefined, body: string): VideoDTO | null {
  if (!json) return null;
  const v = JSON.parse(json) as VideoJson;
  return {
    player: v.state === 'ready' ? v.player : null,
    seconds: v.seconds,
    state: v.state,
    transcript: v.transcript?.map(({ at, text }) => ({ at, text })) ?? null,
    transcribing: waitsForWords(v),
    hasNote: body !== v.autoText,
  };
}

/** The video or its words are still being made. */
export const isPending = (video: VideoDTO | null | undefined) => !!video && (video.state === 'processing' || video.transcribing);

/** The same from a row of the dashboard's list, which knows less. */
export const mayBePending = (row: Pick<ProjectCommentRow, 'videoSeconds' | 'createdAt'>) =>
  !!row.videoSeconds && Date.parse(row.createdAt) > Date.now() - WORDS_WITHIN_MS;

// ---- what Vimeo adds later ----

type PendingRow = { id: string; comment_id: string; video_uri: string; account_uri: string; state: VideoDTO['state']; voice: boolean; transcript: string | null; auto_text: string | null; created_at: string };

/**
 * Asks Vimeo about the videos of a site that are not finished. Called when someone looks at such a
 * comment, so nothing has to run on a timer; the claim in the UPDATE keeps many readers to one question.
 */
export function refreshInBackground(env: Env, projectId: string): void {
  const work = refreshRecordings(env, projectId).catch((error) => console.error('[recordings] refresh failed', error));
  env.waitUntil?.(work);
}

/** The same, for whoever waits for the result. */
export async function refreshRecordings(env: Env, projectId: string): Promise<void> {
  const { results } = await env.DB.prepare(
    `UPDATE recordings SET checked_at = ?1 WHERE id IN (
       SELECT id FROM recordings WHERE project_id = ?2 AND comment_id IS NOT NULL AND video_uri IS NOT NULL
          AND (state = 'processing' OR (state = 'ready' AND voice AND transcript IS NULL AND created_at > ?3))
          AND (checked_at IS NULL OR checked_at < ?4)
        ORDER BY checked_at NULLS FIRST LIMIT 5)
     RETURNING id, comment_id, video_uri, account_uri, state, voice, transcript, auto_text, created_at`,
  )
    .bind(nowIso(), projectId, isoIn(-WORDS_WITHIN_MS), isoIn(-ASK_AGAIN_MS))
    .all<PendingRow>();
  if (results.length === 0) return;
  const site = await env.DB.prepare('SELECT workspace_id FROM projects WHERE id = ?').bind(projectId).first<{ workspace_id: string }>();
  const account = site && (await openAccount(env, site.workspace_id));
  for (const row of results) {
    // Another account cannot see the videos of the one before it.
    if (account?.uri !== row.account_uri) continue;
    await refreshOne(env, account.token, row).catch((error) => console.error('[recordings] refresh failed', error));
  }
}

async function refreshOne(env: Env, token: string, row: PendingRow): Promise<void> {
  if (row.state === 'processing') {
    const { state, player } = await videoState(env, token, row.video_uri);
    if (state !== 'processing') await env.DB.prepare('UPDATE recordings SET state = ?, player_url = ? WHERE id = ?').bind(state, player, row.id).run();
    if (state !== 'ready') return;
  }
  if (!row.voice || row.transcript !== null) return;
  const vtt = await captions(env, token, row.video_uri);
  const phrases: StoredPhrase[] = vtt ? phrasesOf(vtt) : [];
  if (phrases.length === 0) return;
  const text = phrases.map((p) => p.text).join(' ').slice(0, 5000);
  await env.DB.batch([
    // Only over our own placeholder: what someone has written meanwhile stays.
    env.DB.prepare('UPDATE comments SET body = ? WHERE id = ? AND body = ?').bind(text, row.comment_id, row.auto_text),
    env.DB.prepare('UPDATE recordings SET transcript = ?, auto_text = CASE WHEN auto_text IS NULL THEN NULL ELSE ? END WHERE id = ?').bind(JSON.stringify(phrases), text, row.id),
  ]);
  await addStills(env, token, row, phrases);
}

/** A few pictures spread over the video, for the agents, who cannot watch it. The rest works without them. */
async function addStills(env: Env, token: string, row: PendingRow, phrases: StoredPhrase[]): Promise<void> {
  const step = Math.max(1, phrases.length / MAX_STILLS);
  for (let i = 0; Math.floor(i) < phrases.length; i += step) {
    const phrase = phrases[Math.floor(i)]!;
    const link = await still(env, token, row.video_uri, phrase.at + 1).catch(() => null);
    if (!link) break;
    phrase.still = link;
  }
  await env.DB.prepare('UPDATE recordings SET transcript = ? WHERE id = ?').bind(JSON.stringify(phrases), row.id).run();
}

export type VideoNotes = { player: string | null; phrases: (Phrase & { still?: string; page: string; pointed: Moment[] })[]; moments: Moment[] };

/** For the agents: each phrase with the page it was said on and what was pointed at meanwhile, by comment. */
export async function videoNotes(env: Env, projectId: string, commentIds: string[]): Promise<Map<string, VideoNotes>> {
  const { results } = await env.DB.prepare(
    `SELECT comment_id, player_url, transcript, moments FROM recordings
      WHERE project_id = ? AND comment_id IN (SELECT jsonb_array_elements_text(?::text::jsonb))`,
  )
    .bind(projectId, JSON.stringify(commentIds))
    .all<{ comment_id: string; player_url: string | null; transcript: string | null; moments: string | null }>();
  return new Map(
    results.map((r) => {
      const moments = JSON.parse(r.moments ?? '[]') as Moment[];
      const phrases = JSON.parse(r.transcript ?? '[]') as StoredPhrase[];
      return [r.comment_id, { player: r.player_url, moments, phrases: phrases.map((p, i) => ({ ...p, ...during(moments, p.at, phrases[i + 1]?.at ?? Infinity) })) }];
    }),
  );
}

/** People point a moment before they say it. */
const AHEAD = 1.5;

function during(moments: Moment[], from: number, to: number): { page: string; pointed: Moment[] } {
  const page = moments.filter((m) => m.kind === 'page' && m.at <= from + 0.5).at(-1)?.path ?? moments[0]?.path ?? '';
  const pointed = moments.filter((m) => m.kind !== 'page' && m.at >= from - AHEAD && m.at < to);
  return { page, pointed: pointed.filter((m, i) => pointed.findIndex((o) => o.selector === m.selector) === i).slice(0, 5) };
}

// ---- deleting ----

/** Deletes videos in Vimeo, then what is kept here about them. Without `rows` that part stays for the limits. */
export async function dropVideos(env: Env, ids: string[], rows = true): Promise<void> {
  if (ids.length === 0) return;
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.video_uri, r.account_uri, p.workspace_id FROM recordings r JOIN projects p ON p.id = r.project_id
      WHERE r.id IN (SELECT jsonb_array_elements_text(?::text::jsonb))`,
  )
    .bind(JSON.stringify(ids))
    .all<{ id: string; video_uri: string | null; account_uri: string; workspace_id: string }>();
  const accounts = new Map<string, Promise<VimeoAccount | null>>();
  for (const r of results) {
    if (!accounts.has(r.workspace_id)) accounts.set(r.workspace_id, openAccount(env, r.workspace_id));
    const account = await accounts.get(r.workspace_id);
    // Disconnected, or another account by now: the video stays with its owner, out of our reach.
    if (r.video_uri && account?.uri === r.account_uri) await deleteVideo(env, account.token, r.video_uri);
    await env.DB.prepare(rows ? 'DELETE FROM recordings WHERE id = ?' : 'UPDATE recordings SET video_uri = NULL WHERE id = ?').bind(r.id).run();
  }
}

/** Daily job: recordings nobody posted, and those whose comment is gone while Vimeo did not answer. */
export async function dropUnusedVideos(env: Env, before: string): Promise<void> {
  const { results } = await env.DB.prepare('SELECT id FROM recordings WHERE comment_id IS NULL AND created_at < ? ORDER BY created_at LIMIT 50')
    .bind(before)
    .all<{ id: string }>();
  for (const { id } of results) await dropVideos(env, [id]).catch((error) => console.error('[recordings] left for the next run', error));
}
