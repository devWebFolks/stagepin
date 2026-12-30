// Part of review-record.js. Sends a recording straight to Vimeo with the tus protocol: after a
// lost connection the server is asked how much it has, and the rest follows.
import type { StartRecordingResponse } from '@stagepin/shared/schemas';
import type { WidgetApi } from './api';
import { errorMessage } from './util';

const LOST = 'Could not upload the video.';
const TRIES = 4;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

  constructor(
    private readonly api: WidgetApi,
    readonly blob: Blob,
    private readonly seconds: number,
    private readonly voice: boolean,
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
      voice: this.voice,
    });
    const { id, uploadUrl } = await this.place.catch((err) => {
      this.place = null; // a new try asks again
      throw err;
    });
    let offset = Math.round(this.sent * this.blob.size);
    for (let attempt = 1; ; attempt++) {
      try {
        if (attempt > 1 || offset > 0) offset = await this.ask('HEAD', uploadUrl, null, 0);
        while (offset < this.blob.size) offset = await this.ask('PATCH', uploadUrl, this.blob.slice(offset), offset);
        this.progress(this.blob.size);
        return id;
      } catch (err) {
        if (this.dropped || attempt === TRIES) throw err;
        await wait(1000 * 2 ** (attempt - 1));
      }
    }
  }

  private progress(bytes: number) {
    this.sent = Math.min(1, bytes / this.blob.size);
    this.onChange();
  }

  /** XMLHttpRequest, as fetch does not say how much it has sent. Resolves with the server's new offset. */
  private ask(method: string, url: string, body: Blob | null, offset: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const xhr = (this.request = new XMLHttpRequest());
      const fail = () => reject(new Error(`upload: ${xhr.status}`));
      xhr.open(method, url);
      xhr.setRequestHeader('Tus-Resumable', '1.0.0');
      if (body) {
        xhr.setRequestHeader('Upload-Offset', String(offset));
        xhr.setRequestHeader('Content-Type', 'application/offset+octet-stream');
        xhr.upload.onprogress = (e) => this.progress(offset + e.loaded);
      }
      xhr.onload = () => {
        if (xhr.status < 200 || xhr.status > 299) return fail();
        const now = xhr.getResponseHeader('Upload-Offset');
        // Hidden from scripts, it still says by its status that all of it has arrived.
        if (now === null && body) return resolve(offset + body.size);
        now === null || Number(now) < offset ? fail() : resolve(Number(now));
      };
      xhr.onerror = xhr.onabort = fail;
      xhr.send(body);
    });
  }
}
