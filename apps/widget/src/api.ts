import type {
  ApiError,
  CreateReplyResponse,
  ListPagesResponse,
  UpdateCommentResponse,
  UploadResponse,
  BootResponse,
  CreateCommentRequest,
  CreateCommentResponse,
  ErrorCode,
  GuestMeResponse,
  GuestSessionResponse,
  ListCommentsResponse,
  ViewersResponse,
  WidgetVersionsResponse,
} from '@stagepin/shared/schemas';

export class WidgetApiError extends Error {
  constructor(
    readonly code: ErrorCode | 'network',
    message: string,
  ) {
    super(message);
  }
}

function isApiError(value: unknown): value is ApiError {
  return typeof value === 'object' && value !== null && 'error' in value;
}

export class WidgetApi {
  constructor(
    private readonly baseUrl: string,
    readonly projectKey: string,
    private token: string | null = null,
  ) {}

  /** Version the lists read; null is the current one. */
  private version: number | null = null;

  setToken(token: string | null) {
    this.token = token;
  }

  setVersion(version: number | null) {
    this.version = version;
  }

  versions(): Promise<WidgetVersionsResponse> {
    return this.request('GET', this.withKey('/versions'));
  }

  /** Members only: starts the next round and returns the new list. */
  createVersion(name: string): Promise<WidgetVersionsResponse> {
    return this.change('POST', this.withKey('/versions'), name ? { name } : {});
  }

  /** Reports this person as here, and returns who else is or was. */
  viewers(): Promise<ViewersResponse> {
    return this.request('POST', this.withKey('/viewers'));
  }

  private listQuery(extra: Record<string, string> = {}): string {
    const qs = new URLSearchParams({ projectKey: this.projectKey, ...extra });
    if (this.version !== null) qs.set('version', String(this.version));
    return qs.toString();
  }

  private async send(method: string, path: string, body: BodyInit | null, contentType?: string): Promise<Response> {
    const headers: Record<string, string> = {};
    if (contentType) headers['Content-Type'] = contentType;
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/v1${path}`, { method, headers, body, credentials: 'omit' });
    } catch {
      throw new WidgetApiError('network', 'Network error');
    }
    if (!res.ok) {
      const data: unknown = await res.json().catch(() => null);
      if (isApiError(data)) throw new WidgetApiError(data.error.code, data.error.message);
      throw new WidgetApiError('network', `HTTP ${res.status}`);
    }
    return res;
  }

  /** Moves on when a change is sent and again when it is answered. */
  writes = 0;

  /** A request that changes what the lists show. */
  private async change<T>(method: string, path: string, body?: unknown): Promise<T> {
    this.writes++;
    try {
      return await this.request<T>(method, path, body);
    } finally {
      this.writes++;
    }
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await this.send(
      method,
      path,
      body === undefined ? null : JSON.stringify(body),
      body === undefined ? undefined : 'application/json',
    );
    return (await res.json()) as T;
  }

  boot(): Promise<BootResponse> {
    // Only origin and path: the query may hold a review token, and the API needs neither it nor the hash.
    const pageUrl = location.origin + location.pathname;
    return this.request('POST', '/widget/boot', { projectKey: this.projectKey, pageUrl });
  }

  guestSession(reviewToken: string): Promise<GuestSessionResponse> {
    return this.request('POST', '/guest/session', { projectKey: this.projectKey, reviewToken });
  }

  /** Review token for shareable comment links; null when the API cannot give one. */
  async shareToken(): Promise<string | null> {
    const res = await this.request<{ reviewToken: string | null }>('POST', this.withKey('/share-token'));
    return res.reviewToken;
  }

  updateGuest(displayName: string, email: string): Promise<GuestMeResponse> {
    return this.change('PATCH', '/guest/me', { projectKey: this.projectKey, displayName, email });
  }

  listComments(path: string): Promise<ListCommentsResponse> {
    return this.request('GET', `/comments?${this.listQuery({ path })}`);
  }

  listAll(): Promise<ListPagesResponse> {
    return this.request('GET', `/comments?${this.listQuery()}`);
  }

  createComment(input: Omit<CreateCommentRequest, 'projectKey' | 'parentId'>): Promise<CreateCommentResponse> {
    return this.change('POST', '/comments', { ...input, projectKey: this.projectKey });
  }

  reply(input: Omit<CreateCommentRequest, 'projectKey' | 'anchor'> & { parentId: string }): Promise<CreateReplyResponse> {
    return this.change('POST', '/comments', { ...input, projectKey: this.projectKey });
  }

  private withKey(path: string): string {
    return `${path}?${new URLSearchParams({ projectKey: this.projectKey }).toString()}`;
  }

  updateComment(id: string, patch: { body?: string; status?: 'open' | 'resolved'; inReview?: boolean; screenshotPath?: string }): Promise<UpdateCommentResponse> {
    return this.change('PATCH', this.withKey(`/comments/${encodeURIComponent(id)}`), patch);
  }

  deleteComment(id: string): Promise<{ ok: true }> {
    return this.change('DELETE', this.withKey(`/comments/${encodeURIComponent(id)}`));
  }

  async upload(image: Blob): Promise<UploadResponse> {
    const res = await this.send('POST', this.withKey('/uploads'), image, image.type);
    return (await res.json()) as UploadResponse;
  }

  /** Loads a screenshot with the bearer token; the caller makes an object URL from it. */
  async screenshot(commentId: string): Promise<Blob> {
    const res = await this.send('GET', this.withKey(`/comments/${encodeURIComponent(commentId)}/screenshot`), null);
    return res.blob();
  }
}
