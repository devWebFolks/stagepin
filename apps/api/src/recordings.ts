import { clock, type Moment, type Phrase, type VideoDTO } from '@stagepin/shared/recordings';
import type { ProjectCommentRow, StartRecordingResponse, VideoAccountDTO, VideoKind } from '@stagepin/shared/schemas';
import type { Author } from './comments';
import { decryptText, encryptText, isoIn, nowIso, passwordMatches, signJwt } from './crypto';
import { drive } from './drive';
import type { Env, Project } from './env';
import { ApiFailure } from './errors';
import { planOf } from './plans';
import { transcribe, transcriberEnabled } from './transcribe';
import { AccessLost, VideoRefusal, type VideoAccount, type VideoStore } from './video-store';
import { vimeo } from './vimeo';

// Recordings in comments: the workspace's account for videos, the way of a video from the browser to
// its comment, and what comes later, when the service has prepared the video and the words are known.

export const STORES: Record<VideoKind, VideoStore> = { drive, vimeo };

const PER_AUTHOR_HOUR = 20;
const PER_SITE_HOUR = 100;
const HOUR_MS = 60 * 60 * 1000;
/** The service is asked about one video at most this often, however many people look at it. */
const ASK_AGAIN_MS = 14_000;
/** Without words by then there will be none: nobody spoke, or the language is not known. */
const WORDS_WITHIN_MS = 40 * 60 * 1000;
/** Pictures of one video for the agents. */
const MAX_STILLS = 8;

// ---- the account ----

const STATE_TTL_S = 10 * 60;
type Asker = { kind: VideoKind; projectId: string; userId: string };

/**
 * When it ends and the signature, 54 characters. Who and where are signed but not sent along,
 * since the way back knows them: a whole JWT is over 255 characters, too long for some services.
 */
async function stateUntil(env: Env, exp: number, { kind, projectId, userId }: Asker): Promise<string> {
  const jwt = await signJwt({ kind: `${kind}_state`, pid: projectId, uid: userId, exp }, env.JWT_SECRET);
  return `${exp}.${jwt.split('.')[2]}`;
}

/** The service's consent screen, with a signed state that ties the answer to this person and site. */
export async function authorizeUrl(env: Env, who: Asker): Promise<string> {
  return STORES[who.kind].authorizeUrl(env, await stateUntil(env, Math.floor(Date.now() / 1000) + STATE_TTL_S, who));
}

export async function stateMatches(env: Env, state: string, who: Asker): Promise<boolean> {
  const exp = Number(state.split('.')[0]);
  if (!Number.isInteger(exp) || exp * 1000 <= Date.now()) return false;
  return passwordMatches(state, await stateUntil(env, exp, who));
}

type AccountRow = { kind: VideoKind; token_enc: string; account_uri: string; account_name: string; created_at: string };

async function accountRow(env: Env, workspaceId: string): Promise<AccountRow | null> {
  return env.DB.prepare('SELECT kind, token_enc, account_uri, account_name, created_at FROM video_accounts WHERE workspace_id = ?').bind(workspaceId).first<AccountRow>();
}

export async function loadVideoAccount(env: Env, workspaceId: string): Promise<VideoAccountDTO> {
  const row = await accountRow(env, workspaceId);
  return { available: drive.enabled(env), kind: row?.kind ?? null, account: row?.account_name ?? null, connectedAt: row?.created_at ?? null };
}

type OpenAccount = VideoAccount & { store: VideoStore; row: AccountRow };

async function openAccount(env: Env, workspaceId: string): Promise<OpenAccount | null> {
  const row = await accountRow(env, workspaceId);
  const token = await decryptText(row?.token_enc, env.JWT_SECRET);
  return row && token ? { token, uri: row.account_uri, name: row.account_name, store: STORES[row.kind], row } : null;
}

/** Someone took our access away in the account itself: it is not connected any more, and Record goes away. */
async function forgetIfLost(env: Env, workspaceId: string, account: OpenAccount, error: unknown): Promise<void> {
  if (!(error instanceof AccessLost)) return;
  // Unless it was connected again meanwhile.
  await env.DB.prepare('DELETE FROM video_accounts WHERE workspace_id = ? AND token_enc = ?').bind(workspaceId, account.row.token_enc).run();
}

/** Finishes the connection with the code the service has sent back. */
export async function connectAccount(env: Env, workspaceId: string, userId: string, kind: VideoKind, code: string): Promise<void> {
  const store = STORES[kind];
  let account;
  try {
    account = await store.exchange(env, code);
    // An account that cannot take a recording is found out here, not by a client after five minutes of talking.
    await store.check(env, account.token);
  } catch (error) {
    console.error(`[${kind}] connect failed`, error);
    throw new ApiFailure('validation', error instanceof VideoRefusal ? error.message : `${store.name} did not finish connecting. Try again.`);
  }
  await env.DB.prepare(
    `INSERT INTO video_accounts (workspace_id, kind, token_enc, account_uri, account_name, created_by) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (workspace_id) DO UPDATE
       SET kind = EXCLUDED.kind, token_enc = EXCLUDED.token_enc, account_uri = EXCLUDED.account_uri,
           account_name = EXCLUDED.account_name, created_by = EXCLUDED.created_by, created_at = iso_now()`,
  )
    .bind(workspaceId, kind, await encryptText(account.token, env.JWT_SECRET), account.uri, account.name, userId)
    .run();
}

export async function removeVideoAccount(env: Env, workspaceId: string): Promise<void> {
  const account = await openAccount(env, workspaceId);
  await env.DB.prepare('DELETE FROM video_accounts WHERE workspace_id = ?').bind(workspaceId).run();
  if (account) await account.store.revoke(env, account.token);
}

/** Recordings are part of Unlimited, by the plan of the site's owner. */
export async function requireRecordingPlan(env: Env, workspaceId: string): Promise<void> {
  if ((await planOf(env, workspaceId)) === 'free') throw new ApiFailure('validation', 'Screen recordings are part of the Unlimited plan');
}

export async function canRecord(env: Env, workspaceId: string): Promise<boolean> {
  const row = await env.DB.prepare(
    "SELECT a.kind FROM video_accounts a JOIN workspaces w ON w.id = a.workspace_id WHERE a.workspace_id = ? AND w.plan <> 'free'",
  )
    .bind(workspaceId)
    .first<{ kind: VideoKind }>();
  return row !== null && STORES[row.kind].enabled(env);
}

// ---- from the browser to the comment ----

const uploader = (author: Author): [string | null, string | null] => ('userId' in author ? [author.userId, null] : [null, author.guestId]);

export async function startRecording(
  env: Env,
  project: Project,
  author: Author,
  authorName: string,
  { size, seconds, voice, type }: { size: number; seconds: number; voice: boolean; type: string },
  origin: string,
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
    video = await account.store.create(env, account.token, { name: `${project.name}: ${authorName}, ${nowIso().slice(0, 10)}`.slice(0, 120), size, type, origin });
  } catch (error) {
    console.error('[recordings] could not start an upload', error);
    await forgetIfLost(env, project.workspaceId, account, error);
    throw new ApiFailure('validation', error instanceof VideoRefusal ? error.message : 'The video account did not take the recording. Try again in a minute.');
  }
  // The service writes the words down itself, or the browser sends us the sound for that, or there will be none.
  const sendVoice = voice && !account.store.captions && transcriberEnabled(env);
  const id = crypto.randomUUID();
  await env.DB.prepare(
    'INSERT INTO recordings (id, project_id, uploader_user_id, uploader_guest_id, account_uri, video_uri, seconds, voice) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, project.id, userId, guestId, account.uri, video.uri, seconds, sendVoice || (voice && !!account.store.captions))
    .run();
  return { id, uploadUrl: video.uploadUrl, via: account.store.via, sendVoice };
}

const OWN = 'id = ? AND project_id = ? AND (uploader_user_id = ? OR uploader_guest_id = ?) AND comment_id IS NULL AND video_uri IS NOT NULL';

/**
 * A comment may only have a recording its author made for this site, once. Returns the text for a
 * comment without a note: what was said, or what the comment is while the words are not known.
 */
export async function requireOwnRecording(env: Env, projectId: string, author: Author, id: string): Promise<string> {
  const row = await env.DB.prepare(`SELECT seconds, transcript FROM recordings WHERE ${OWN}`)
    .bind(id, projectId, ...uploader(author))
    .first<{ seconds: number; transcript: string | null }>();
  if (!row) throw new ApiFailure('validation', 'Unknown recording');
  return row.transcript ? textOf(JSON.parse(row.transcript) as Phrase[]) : `Screen recording, ${clock(row.seconds)}`;
}

/** What was said, as the text of a comment. */
const textOf = (phrases: Phrase[]) => phrases.map((p) => p.text).join(' ').slice(0, 5000);

export async function attachRecording(env: Env, id: string, commentId: string, autoText: string | null, moments: Moment[]): Promise<VideoDTO | null> {
  const row = await env.DB.prepare(
    `UPDATE recordings SET comment_id = ?, auto_text = ?, moments = ? WHERE id = ? AND comment_id IS NULL RETURNING ${VIDEO_FIELDS} AS video`,
  )
    .bind(commentId, autoText, JSON.stringify(moments), id)
    .first<{ video: string }>();
  if (!row) return null;
  const video = videoDto(row.video, autoText ?? '');
  // The words came after the text was chosen, a moment ago.
  if (video?.transcript && autoText !== null && autoText !== textOf(video.transcript)) await useWords(env, id);
  return video;
}

/** Puts what was said into the comment, over our own placeholder only: what someone has written meanwhile stays. */
async function useWords(env: Env, id: string): Promise<void> {
  const row = await env.DB.prepare('SELECT comment_id, auto_text, transcript FROM recordings WHERE id = ? AND comment_id IS NOT NULL AND auto_text IS NOT NULL AND transcript IS NOT NULL')
    .bind(id)
    .first<{ comment_id: string; auto_text: string; transcript: string }>();
  if (!row) return;
  const text = textOf(JSON.parse(row.transcript) as Phrase[]);
  await env.DB.batch([
    env.DB.prepare('UPDATE comments SET body = ? WHERE id = ? AND body = ?').bind(text, row.comment_id, row.auto_text),
    env.DB.prepare('UPDATE recordings SET auto_text = ? WHERE id = ?').bind(text, id),
  ]);
}

/** Five minutes of voice take about 1 MB, twice that where the browser does not follow our wish. */
export const VOICE_MAX_BYTES = 4 * 1024 * 1024;

/** The sound of a recording, to be written down while the video is still on its way. Taken once; not kept. */
export async function hearVoice(env: Env, projectId: string, author: Author, id: string, type: string, sound: ArrayBuffer): Promise<void> {
  if (type !== 'audio/webm' && type !== 'audio/mp4') throw new ApiFailure('validation', 'Unknown kind of sound');
  if (sound.byteLength === 0 || sound.byteLength > VOICE_MAX_BYTES) throw new ApiFailure('validation', 'The sound is empty or too large');
  const row = transcriberEnabled(env)
    ? await env.DB.prepare(
        `UPDATE recordings SET heard_at = ? WHERE id = ? AND project_id = ? AND (uploader_user_id = ? OR uploader_guest_id = ?)
            AND voice AND heard_at IS NULL AND video_uri IS NOT NULL RETURNING id`,
      )
        .bind(nowIso(), id, projectId, ...uploader(author))
        .first<{ id: string }>()
    : null;
  if (!row) throw new ApiFailure('validation', 'Unknown recording');
  const work = writeDown(env, id, type, sound);
  if (env.waitUntil) env.waitUntil(work);
  else void work;
}

async function writeDown(env: Env, id: string, type: 'audio/webm' | 'audio/mp4', sound: ArrayBuffer): Promise<void> {
  try {
    const phrases = await transcribe(env, sound, type).catch(async (error) => {
      console.error('[recordings] no transcript, once more', error);
      await new Promise((r) => setTimeout(r, 2000));
      return transcribe(env, sound, type);
    });
    if (phrases.length === 0) throw new Error('nobody speaks in it');
    await env.DB.prepare('UPDATE recordings SET transcript = ? WHERE id = ?').bind(JSON.stringify(phrases), id).run();
    await useWords(env, id);
  } catch (error) {
    console.error('[recordings] no transcript', error);
    // Nobody waits for words that will not come.
    await env.DB.prepare('UPDATE recordings SET voice = FALSE WHERE id = ?').bind(id).run().catch((err) => console.error('[recordings]', err));
  }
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

// ---- what the service adds later ----

type PendingRow = { id: string; comment_id: string; video_uri: string; account_uri: string; state: VideoDTO['state']; voice: boolean; transcript: string | null; created_at: string };

/**
 * Asks the service about the videos of a site that are not finished. Called when someone looks at such a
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
     RETURNING id, comment_id, video_uri, account_uri, state, voice, transcript, created_at`,
  )
    .bind(nowIso(), projectId, isoIn(-WORDS_WITHIN_MS), isoIn(-ASK_AGAIN_MS))
    .all<PendingRow>();
  if (results.length === 0) return;
  const site = await env.DB.prepare('SELECT workspace_id FROM projects WHERE id = ?').bind(projectId).first<{ workspace_id: string }>();
  const account = site && (await openAccount(env, site.workspace_id));
  for (const row of results) {
    // Another account cannot see the videos of the one before it.
    if (account?.uri !== row.account_uri) continue;
    await refreshOne(env, account, row).catch(async (error) => {
      console.error('[recordings] refresh failed', error);
      await forgetIfLost(env, site!.workspace_id, account, error);
    });
  }
}

async function refreshOne(env: Env, { store, token }: OpenAccount, row: PendingRow): Promise<void> {
  if (row.state === 'processing') {
    const { state, player } = await store.state(env, token, row.video_uri, row.created_at);
    if (state !== 'processing') await env.DB.prepare('UPDATE recordings SET state = ?, player_url = ? WHERE id = ?').bind(state, player, row.id).run();
    if (state !== 'ready') return;
  }
  if (!row.voice || row.transcript !== null || !store.captions) return;
  const phrases: StoredPhrase[] = await store.captions(env, token, row.video_uri);
  if (phrases.length === 0) return;
  await env.DB.prepare('UPDATE recordings SET transcript = ? WHERE id = ?').bind(JSON.stringify(phrases), row.id).run();
  await useWords(env, row.id);
  if (store.still) await addStills(env, store.still, token, row, phrases);
}

/** A few pictures spread over the video, for the agents, who cannot watch it. The rest works without them. */
async function addStills(env: Env, still: NonNullable<VideoStore['still']>, token: string, row: PendingRow, phrases: StoredPhrase[]): Promise<void> {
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

/** Deletes videos in the account, then what is kept here about them. Without `rows` that part stays for the limits. */
export async function dropVideos(env: Env, ids: string[], rows = true): Promise<void> {
  if (ids.length === 0) return;
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.video_uri, r.account_uri, p.workspace_id FROM recordings r JOIN projects p ON p.id = r.project_id
      WHERE r.id IN (SELECT jsonb_array_elements_text(?::text::jsonb))`,
  )
    .bind(JSON.stringify(ids))
    .all<{ id: string; video_uri: string | null; account_uri: string; workspace_id: string }>();
  const accounts = new Map<string, Promise<OpenAccount | null>>();
  for (const r of results) {
    if (!accounts.has(r.workspace_id)) accounts.set(r.workspace_id, openAccount(env, r.workspace_id));
    const account = await accounts.get(r.workspace_id);
    // Disconnected, or another account by now: the video stays with its owner, out of our reach.
    if (r.video_uri && account?.uri === r.account_uri) {
      await account.store.remove(env, account.token, r.video_uri).catch(async (error) => {
        await forgetIfLost(env, r.workspace_id, account, error);
        if (!(error instanceof AccessLost)) throw error;
      });
    }
    await env.DB.prepare(rows ? 'DELETE FROM recordings WHERE id = ?' : 'UPDATE recordings SET video_uri = NULL WHERE id = ?').bind(r.id).run();
  }
}

/** Daily job: recordings nobody posted, and those whose comment is gone while the service did not answer. */
export async function dropUnusedVideos(env: Env, before: string): Promise<void> {
  const { results } = await env.DB.prepare('SELECT id FROM recordings WHERE comment_id IS NULL AND created_at < ? ORDER BY created_at LIMIT 50')
    .bind(before)
    .all<{ id: string }>();
  for (const { id } of results) await dropVideos(env, [id]).catch((error) => console.error('[recordings] left for the next run', error));
}
