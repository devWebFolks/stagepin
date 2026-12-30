import type { Phrase } from '@stagepin/shared/recordings';
import type { UploadWay } from '@stagepin/shared/schemas';
import type { Env } from './env';

// What recordings.ts needs from a service that keeps the videos: drive.ts and vimeo.ts.

/** What to tell people when the service says no for a reason they can do something about. */
export class VideoRefusal extends Error {}

/** The service no longer lets us into the account: someone took our access away there. */
export class AccessLost extends Error {}

/** `uri` says which account it is, `name` what to show for it. */
export type VideoAccount = { token: string; uri: string; name: string };
export type NewFile = { name: string; size: number; type: string; /** The page that will send the file. */ origin: string };
export type NewVideo = { uri: string; uploadUrl: string };
export type VideoState = { state: 'processing' | 'ready' | 'failed'; player: string | null };

export interface VideoStore {
  name: string;
  /** How the browser sends the file to `uploadUrl`. */
  via: UploadWay;
  /** The server has the keys of our app there. */
  enabled(env: Env): boolean;
  /** The service's own screen where people allow it. */
  authorizeUrl(env: Env, state: string): string;
  /** Swaps the one-time code for lasting access. */
  exchange(env: Env, code: string): Promise<VideoAccount>;
  /** Tries what a recording needs, before clients find out. Leaves no video behind. */
  check(env: Env, token: string): Promise<void>;
  /** A place for one video. The browser sends the file straight to `uploadUrl`, which gives no other access to the account. */
  create(env: Env, token: string, file: NewFile): Promise<NewVideo>;
  /** Only asked about a video whose comment is posted, so all of it has arrived. */
  state(env: Env, token: string, uri: string, createdAt: string): Promise<VideoState>;
  remove(env: Env, token: string, uri: string): Promise<void>;
  /** Our app forgets the account. The videos stay. */
  revoke(env: Env, token: string): Promise<void>;
  /** What was said, where the service writes it down itself. Otherwise see transcribe.ts. */
  captions?(env: Env, token: string, uri: string): Promise<Phrase[]>;
  /** A link to a picture of the video at `at` seconds. */
  still?(env: Env, token: string, uri: string, at: number): Promise<string | null>;
}
