// Part of review-record.js. Sends a recording straight to the team's video account: after a lost
// connection the service is asked how much it has, and the rest follows.
import type { StartRecordingResponse, UploadWay } from '@stagepin/shared/schemas';
import type { WidgetApi } from './api';
import { errorMessage } from './util';

const LOST = 'Could not upload the video.';
const TRIES = 4;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Way = {
  headers: (offset: number, size: number, sends: boolean) => Record<string, string>;
  /** The method to ask how much has arrived, and to send the rest. */
  ask: string;
  send: string;
  /** How much has arrived. Null when the answer does not say. */
  arrived: (xhr: XMLHttpRequest, size: number) => number | null;
};

const WAYS: Record<UploadWay, Way> = {
  // Google Drive. 308 means "not all of it yet"; without a range in sight, nothing or an unknown
  // part has arrived, and Google skips what it is sent twice.
  put: {
    headers: (offset, size, sends) => ({ 'Content-Range': `bytes ${sends ? `${offset}-${size - 1}` : '*'}/${size}` }),
    ask: 'PUT',
    send: 'PUT',
    arrived: (xhr, size) => {
      if (xhr.status !== 308) return size;
      const last = /-(\d+)$/.exec(xhr.getResponseHeader('Range') ?? '')?.[1];
      return last ? Number(last) + 1 : 0;
    },
  },
  // Vimeo.
  tus: {
    headers: (offset, _size, sends) => ({
      'Tus-Resumable': '1.0.0',
      ...(sends ? { 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' } : {}),
    }),
    ask: 'HEAD',
    send: 'PATCH',
    arrived: (xhr) => {
      const now = xhr.getResponseHeader('Upload-Offset');
      return now === null ? null : Number(now);
    },
  },
};

export class Upload {
  /** 0..1 */
  sent = 0;
  /** Why the last try has failed. */
  failed: string | null = null;
  /** The recording's id once the whole file is there. Rejects when the last try has failed. */
  done: Promise<string>;
  private place: Promise<StartRecordingResponse> | null = null;
  private request: XMLHttpRequest | null = null;
  private dropped = false;
  private voiceSent = false;

  constructor(
    private readonly api: WidgetApi,
    readonly blob: Blob,
    private readonly seconds: number,
    private readonly voice: Blob | null,
    private readonly onChange: () => void,
  ) {
    this.done = this.run();
  }

  retry() {
    this.failed = null;
    this.done = this.run();
    this.onChange();
  }

  /** The recording is not wanted: what has been sent is deleted. */
  discard() {
    this.dropped = true;
    this.request?.abort();
    this.place?.then(({ id }) => this.api.ask('DELETE', `/recordings/${id}`)).catch(() => undefined); // the API clears what is left behind
  }

  private run(): Promise<string> {
    const done = this.send();
    done.catch((err) => {
      if (this.dropped) return;
      // The API says what is wrong; a lost connection does not.
      this.failed = err instanceof Error && err.message.startsWith('upload:') ? LOST : errorMessage(err, LOST);
      this.onChange();
    });
    return done;
  }

  private async send(): Promise<string> {
    this.place ??= this.api.ask<StartRecordingResponse>('POST', '/recordings', {
      projectKey: this.api.projectKey,
      size: this.blob.size,
      seconds: this.seconds,
      voice: this.voice !== null,
      type: this.blob.type === 'video/mp4' ? 'video/mp4' : 'video/webm',
    });
    const { id, uploadUrl, via, sendVoice } = await this.place.catch((err) => {
      this.place = null; // a new try asks again
      throw err;
    });
    if (sendVoice) this.sendVoice(id);
    const way = WAYS[via];
    let offset = Math.round(this.sent * this.blob.size);
    for (let attempt = 1; ; attempt++) {
      try {
        if (attempt > 1 || offset > 0) {
          offset = await this.ask(way, uploadUrl, null, 0);
          this.progress(offset);
        }
        while (offset < this.blob.size) offset = await this.ask(way, uploadUrl, this.blob.slice(offset), offset);
        this.sent = 1;
        this.onChange();
        return id;
      } catch (err) {
        // The place itself is gone: "Retry" gets a new one.
        if (/40[34]|410/.test(String(err))) {
          this.place = null;
          this.sent = 0;
          this.voiceSent = false;
          throw err;
        }
        if (this.dropped || attempt === TRIES) throw err;
        await wait(1000 * 2 ** (attempt - 1));
      }
    }
  }

  /** Only for the transcript, so the recording does not wait for it. */
  private sendVoice(id: string) {
    const { voice } = this;
    if (!voice || this.voiceSent) return;
    this.voiceSent = true;
    const send = () => this.api.ask('POST', `/recordings/${id}/voice`, voice);
    send()
      .catch(() => wait(3000).then(send))
      .catch((err) => console.warn('[stagepin] no transcript', err));
  }

  /** All of it has left the browser a moment before the service says that it has arrived. */
  private progress(bytes: number) {
    this.sent = Math.min(0.99, bytes / this.blob.size);
    this.onChange();
  }

  /** XMLHttpRequest, as fetch does not say how much it has sent. Resolves with how much has arrived. */
  private ask(way: Way, url: string, body: Blob | null, offset: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const xhr = (this.request = new XMLHttpRequest());
      const fail = () => reject(new Error(`upload: ${xhr.status}`));
      xhr.open(body ? way.send : way.ask, url);
      for (const [name, value] of Object.entries(way.headers(offset, this.blob.size, body !== null))) xhr.setRequestHeader(name, value);
      if (body) xhr.upload.onprogress = (e) => this.progress(offset + e.loaded);
      xhr.onload = () => {
        if ((xhr.status < 200 || xhr.status > 299) && xhr.status !== 308) return fail();
        const now = way.arrived(xhr, this.blob.size);
        // Hidden from scripts, it still says by its status that all of it has arrived.
        if (now === null && body) return resolve(offset + body.size);
        if (now === null || (body && now <= offset)) return fail();
        resolve(now);
      };
      xhr.onerror = xhr.onabort = fail;
      xhr.send(body);
    });
  }
}
