import { createServer, type IncomingMessage, type Server } from 'node:http';

// A stand-in for Vimeo on port 8797, for the API tests and the browser tests: OAuth, the few API
// calls we make, the upload with tus, and a player page.

const PORT = 8797;
const ORIGIN = `http://localhost:${PORT}`;

/** Two accounts: which one a sign-in ends in goes by the code, and each token opens only its own videos. */
const ACCOUNTS = [
  { code: 'good', token: 'vimeo-token', uri: '/users/1', name: 'WebFolks Video' },
  { code: 'good-too', token: 'vimeo-token-too', uri: '/users/2', name: 'Another Team' },
];

export type FakeVideo = { id: number; account: string; name: string; size: number; received: number; view: string; ready: boolean; words: string | null; stills: number[]; bytes: Buffer };

export class FakeVimeo {
  videos = new Map<number, FakeVideo>();
  deleted: string[] = [];
  revoked = 0;
  /** As an old free plan: everything is public. */
  onlyPublic = false;
  scope = 'public private upload edit delete';
  /** Uploads to refuse before one works. */
  failUploads = 0;
  private next = 1000;
  private server: Server | undefined;

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      void this.answer(req).then(({ status, headers = {}, body = '' }) => {
        res.writeHead(status, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': '*',
          'Access-Control-Allow-Headers': 'Content-Type, Tus-Resumable, Upload-Offset',
          'Access-Control-Expose-Headers': 'Upload-Offset',
          'Content-Type': typeof body === 'string' ? 'text/html' : 'application/json',
          ...headers,
        });
        res.end(typeof body === 'string' ? body : JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(PORT, resolve));
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  private async answer(req: IncomingMessage): Promise<{ status: number; headers?: Record<string, string>; body?: unknown }> {
    const url = new URL(req.url ?? '/', ORIGIN);
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    const json = () => JSON.parse(bytes.toString() || '{}');

    if (url.pathname === '/oauth/authorize') {
      const back = (extra: string) => `${url.searchParams.get('redirect_uri')}?${extra}&state=${encodeURIComponent(url.searchParams.get('state')!)}`;
      return { status: 200, body: `<h1>Fake Vimeo</h1><a href="${back('code=good')}">Allow</a> <a href="${back('error=access_denied')}">Cancel</a>` };
    }
    if (url.pathname === '/oauth/access_token') {
      const known = req.headers.authorization === `basic ${Buffer.from('test-vimeo-client:test-vimeo-secret').toString('base64')}`;
      const account = ACCOUNTS.find(({ code }) => code === json().code);
      if (!known || !account) return { status: 400, body: { error: 'invalid_grant' } };
      return { status: 200, body: { access_token: account.token, scope: this.scope, user: { uri: account.uri, name: account.name } } };
    }

    const upload = /^\/upload\/(\d+)$/.exec(url.pathname);
    if (upload) {
      const video = this.videos.get(Number(upload[1]));
      if (req.method === 'OPTIONS') return { status: 204 };
      if (!video) return { status: 404 };
      if (req.method === 'PATCH') {
        if (this.failUploads > 0) {
          this.failUploads--;
          return { status: 503 };
        }
        if (Number(req.headers['upload-offset']) !== video.received) return { status: 409 };
        video.bytes = Buffer.concat([video.bytes, bytes]);
        video.received += bytes.length;
      }
      return { status: req.method === 'PATCH' ? 204 : 200, headers: { 'Upload-Offset': String(video.received) } };
    }
    const player = /^\/player\/(\d+)$/.exec(url.pathname);
    if (player) return { status: 200, body: `<body style="margin:0;background:#111;color:#fff;font:16px sans-serif;display:grid;place-items:center;height:100vh">Fake player ${player[1]}</body>` };
    const track = /^\/track\/(\d+)$/.exec(url.pathname);
    if (track) return { status: 200, body: this.videos.get(Number(track[1]))?.words ?? '' };

    const caller = ACCOUNTS.find(({ token }) => req.headers.authorization === `bearer ${token}`);
    if (!caller) return { status: 401, body: { error: 'no token' } };
    if (url.pathname === '/tokens' && req.method === 'DELETE') {
      this.revoked++;
      return { status: 204 };
    }
    if (url.pathname === '/me/videos' && req.method === 'POST') {
      const input = json();
      const id = this.next++;
      const view = this.onlyPublic ? 'anybody' : input.privacy.view;
      this.videos.set(id, { id, account: caller.uri, name: input.name, size: Number(input.upload.size), received: 0, view, ready: false, words: null, stills: [], bytes: Buffer.alloc(0) });
      return { status: 201, body: { uri: `/videos/${id}`, privacy: { view }, upload: { upload_link: `${ORIGIN}/upload/${id}` } } };
    }
    const one = /^\/videos\/(\d+)(\/\w+)?$/.exec(url.pathname);
    const video = one && this.videos.get(Number(one[1]));
    if (!video || video.account !== caller.uri) return { status: 404, body: { error: 'gone' } };
    if (one[2] === '/texttracks') return { status: 200, body: { data: video.words ? [{ link: `${ORIGIN}/track/${video.id}`, active: true }] : [] } };
    if (one[2] === '/pictures') {
      video.stills.push(json().time);
      return { status: 201, body: { base_link: `https://i.vimeocdn.com/video/${video.id}-${video.stills.length}` } };
    }
    if (req.method === 'DELETE') {
      this.videos.delete(video.id);
      this.deleted.push(url.pathname);
      return { status: 204 };
    }
    return {
      status: 200,
      body: {
        player_embed_url: `${ORIGIN}/player/${video.id}?h=abc123`,
        upload: { status: video.received === video.size ? 'complete' : 'in_progress' },
        transcode: { status: video.ready ? 'complete' : 'in_progress' },
      },
    };
  }
}
