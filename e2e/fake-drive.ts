import { createServer, type IncomingMessage, type Server } from 'node:http';

// A stand-in for Google on port 8796, for the API tests and the browser tests: OAuth, the few
// Drive calls we make, the resumable upload with its CORS rules, a player page, and Groq.

const PORT = 8796;
const ORIGIN = `http://localhost:${PORT}`;
const SCOPE = 'https://www.googleapis.com/auth/drive.file';

/** Two accounts: which one a sign-in ends in goes by the code, and each sees only its own files. */
const ACCOUNTS = [
  { code: 'good', refresh: 'refresh-1', id: '111', email: 'videos@webfolks.test' },
  { code: 'good-too', refresh: 'refresh-2', id: '222', email: 'studio@another.test' },
];

export type FakeFile = {
  id: string;
  account: string;
  name: string;
  mimeType: string;
  parents: string[];
  marks: Record<string, string>;
  size: number;
  bytes: Buffer;
  shared: boolean;
  /** Drive has looked at the video. */
  ready: boolean;
  /** The page that may send the file. */
  origin: string;
};
type Reply = { status: number; headers?: Record<string, string>; body?: unknown };

export class FakeDrive {
  files = new Map<string, FakeFile>();
  deleted: string[] = [];
  revoked: string[] = [];
  scope = SCOPE;
  /** As a company whose admin forbids sharing with people outside. */
  noSharing = false;
  full = false;
  /** Uploads to break off before one works. */
  failUploads = 0;
  /** What Whisper hears. */
  segments: { start: number; end: number; text: string; no_speech_prob: number }[] = [];
  sounds: { type: string; size: number }[] = [];
  /** Files on their way, by upload session. */
  private sessions = new Map<string, FakeFile>();
  private access = new Map<string, string>();
  private next = 1;
  private server: Server | undefined;

  /** What people see in their Drive as recordings. */
  get videos(): FakeFile[] {
    return [...this.files.values()].filter((f) => f.mimeType.startsWith('video/'));
  }
  get folders(): FakeFile[] {
    return [...this.files.values()].filter((f) => f.mimeType.endsWith('.folder'));
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => {
      void this.answer(req).then(({ status, headers = {}, body = '' }) => {
        res.writeHead(status, { 'Content-Type': typeof body === 'string' ? 'text/html' : 'application/json', ...headers });
        res.end(typeof body === 'string' ? body : JSON.stringify(body));
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(PORT, resolve));
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }

  private tokens(refresh: string): Reply {
    const token = `access-${this.next++}`;
    this.access.set(token, refresh);
    return { status: 200, body: { access_token: token, expires_in: 3599, scope: this.scope, refresh_token: refresh } };
  }

  private async answer(req: IncomingMessage): Promise<Reply> {
    const url = new URL(req.url ?? '/', ORIGIN);
    const path = url.pathname;
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const bytes = Buffer.concat(chunks);
    const json = () => JSON.parse(bytes.toString() || '{}');
    const error = (status: number, reason: string): Reply => ({ status, body: { error: { code: status, message: reason, errors: [{ reason }] } } });

    if (path === '/o/oauth2/v2/auth') {
      const back = (extra: string) => `${url.searchParams.get('redirect_uri')}?${extra}&state=${encodeURIComponent(url.searchParams.get('state')!)}`;
      return { status: 200, body: `<h1>Fake Google</h1><a href="${back('code=good')}">Allow</a> <a href="${back('error=access_denied')}">Cancel</a>` };
    }
    if (path === '/token') {
      const form = new URLSearchParams(bytes.toString());
      if (form.get('client_id') !== 'test-client.apps.googleusercontent.com' || form.get('client_secret') !== 'test-google-secret') return { status: 401, body: { error: 'invalid_client' } };
      const account = ACCOUNTS.find(({ code, refresh }) => code === form.get('code') || refresh === form.get('refresh_token'));
      if (!account || (form.has('refresh_token') && this.revoked.includes(account.refresh))) return { status: 400, body: { error: 'invalid_grant' } };
      if (form.has('code')) this.revoked = this.revoked.filter((r) => r !== account.refresh);
      return this.tokens(account.refresh);
    }
    if (path === '/revoke') {
      this.takeBack(new URLSearchParams(bytes.toString()).get('token')!);
      return { status: 200, body: {} };
    }
    if (path === '/groq/audio/transcriptions') {
      const type = /name="file"[^]*?Content-Type: ([\w/]+)/i.exec(bytes.toString('latin1'))?.[1] ?? '';
      if (req.headers.authorization !== 'Bearer test-groq-key' || !bytes.includes('whisper-large-v3')) return { status: 401, body: {} };
      this.sounds.push({ type, size: bytes.length });
      return { status: 200, body: { text: this.segments.map((s) => s.text).join(''), language: 'english', segments: this.segments } };
    }
    const player = /^\/file\/d\/(\w+)\/preview$/.exec(path);
    if (player) return { status: 200, body: `<body style="margin:0;background:#111;color:#fff;font:16px sans-serif;display:grid;place-items:center;height:100vh">Fake player ${player[1]}</body>` };
    if (path === '/session') return this.receive(req, this.sessions.get(url.searchParams.get('upload_id')!), bytes);

    const refresh = this.access.get((req.headers.authorization ?? '').replace('Bearer ', ''));
    const account = ACCOUNTS.find((a) => a.refresh === refresh);
    if (!account) return error(401, 'authError');
    if (path === '/drive/v3/about') return { status: 200, body: { user: { emailAddress: account.email, permissionId: account.id } } };
    if (path === '/drive/v3/files/generateIds') return { status: 200, body: { ids: [`file${this.next++}`] } };
    if (path === '/drive/v3/files' && req.method === 'GET') {
      const mark = /key='(\w+)' and value='(\w+)'/.exec(url.searchParams.get('q')!)!;
      return { status: 200, body: { files: this.folders.filter((f) => f.account === account.id && f.marks[mark[1]!] === mark[2]).map(({ id }) => ({ id })) } };
    }
    if (path === '/drive/v3/files' || path === '/upload/drive/v3/files') {
      const input = json();
      const file: FakeFile = {
        id: input.id ?? `file${this.next++}`,
        account: account.id,
        name: input.name,
        mimeType: input.mimeType ?? 'application/octet-stream',
        parents: input.parents ?? [],
        marks: input.appProperties ?? {},
        size: Number(req.headers['x-upload-content-length'] ?? 0),
        bytes: Buffer.alloc(0),
        shared: false,
        ready: false,
        origin: req.headers.origin ?? '',
      };
      if (path === '/drive/v3/files') {
        this.files.set(file.id, file);
        return { status: 200, body: { id: file.id } };
      }
      if (this.full) return error(403, 'storageQuotaExceeded');
      this.sessions.set(file.id, file);
      return { status: 200, headers: { Location: `${ORIGIN}/session?upload_id=${file.id}` } };
    }
    const one = /^\/drive\/v3\/files\/(\w+)(\/permissions)?$/.exec(path);
    const file = one && this.files.get(one[1]!);
    if (!file || file.account !== account.id) return error(404, 'notFound');
    if (one[2]) {
      if (this.noSharing) return error(403, 'publishOutNotPermitted');
      file.shared = json().type === 'anyone' && json().role === 'reader';
      return { status: 200, body: { id: 'anyoneWithLink' } };
    }
    if (req.method === 'DELETE') {
      this.files.delete(file.id);
      this.deleted.push(file.id);
      return { status: 204 };
    }
    return {
      status: 200,
      body: { trashed: false, permissionIds: [file.account, ...(file.shared ? ['anyoneWithLink'] : [])], ...(file.ready ? { videoMediaMetadata: { width: 1280 } } : {}) },
    };
  }

  /** The person removes our app in their Google account. */
  takeBack(refresh: string) {
    this.revoked.push(refresh);
    for (const [token, of] of this.access) if (of === refresh) this.access.delete(token);
  }

  /** The upload itself. As with Google, the browser gets an answer only on the page that was named, and does not see the Range header. */
  private receive(req: IncomingMessage, file: FakeFile | undefined, bytes: Buffer): Reply {
    if (!file) return { status: 404 };
    const headers: Record<string, string> = req.headers.origin === file.origin ? { 'Access-Control-Allow-Origin': file.origin, 'Access-Control-Allow-Methods': 'PUT', 'Access-Control-Allow-Headers': 'content-range,content-type' } : {};
    if (req.method === 'OPTIONS') return { status: 200, headers };
    const [, from, to, size] = /^bytes (?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(req.headers['content-range'] ?? '') ?? [];
    if (Number(size) !== file.size) return { status: 400, headers };
    if (from !== undefined) {
      if (Number(from) > file.bytes.length || Number(to) - Number(from) + 1 !== bytes.length) return { status: 400, headers };
      // Broken off half way: that half stays.
      const kept = this.failUploads > 0 ? bytes.subarray(0, bytes.length >> 1) : bytes;
      file.bytes = Buffer.concat([file.bytes.subarray(0, Number(from)), kept]);
      if (this.failUploads > 0) {
        this.failUploads--;
        return { status: 503, headers };
      }
    }
    if (file.bytes.length < file.size) return { status: 308, headers: { ...headers, ...(file.bytes.length ? { Range: `bytes=0-${file.bytes.length - 1}` } : {}) } };
    this.files.set(file.id, file);
    return { status: 200, headers, body: { id: file.id } };
  }
}
