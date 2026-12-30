import { imageLoader, type ImageLinksResponse } from '@stagepin/shared/image-links';
import { inRegion } from '@stagepin/shared/region';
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
  MemberTokenResponse,
  ListCommentsResponse,
  MarkReadInput,
  PeopleResponse,
  ViewersResponse,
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

  setToken(token: string | null) {
    this.token = token;
  }

  /** Reports this person as here, and returns who else is or was. */
  /** Who can be mentioned with @. */
  people(): Promise<PeopleResponse> {
    return this.request('GET', this.withKey('/people'));
  }

  viewers(): Promise<ViewersResponse> {
    return this.request('POST', this.withKey('/viewers'));
  }

  private listQuery(extra: Record<string, string> = {}): string {
    return new URLSearchParams({ projectKey: this.projectKey, ...extra }).toString();
  }

  private async send(method: string, path: string, body: BodyInit | null, contentType?: string): Promise<Response> {
    const headers: Record<string, string> = {};
    if (contentType) headers['Content-Type'] = contentType;
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    let res: Response;
    try {
      res = await fetch(inRegion(`${this.baseUrl}/v1${path}`, __API_REGION__), { method, headers, body, credentials: 'omit' });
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
    return this.request('POST', '/widget/boot', { projectKey: this.projectKey, pageUrl, ...(__EXTENSION__ ? { extension: true } : {}) });
  }

  guestSession(reviewToken: string): Promise<GuestSessionResponse> {
    return this.request('POST', '/guest/session', { projectKey: this.projectKey, reviewToken });
  }

  /** Swaps the code the site's link brought for the member's session. */
  siteCode(code: string): Promise<MemberTokenResponse> {
    return this.request('POST', '/widget/site-code', { projectKey: this.projectKey, code });
  }

  /** Review token for shareable comment links; null when the API cannot give one. */
  async shareToken(): Promise<string | null> {
    const res = await this.request<{ reviewToken: string | null }>('POST', this.withKey('/share-token'));
    return res.reviewToken;
  }

  /** `code` is from the email the API sends when someone already comments under this address. */
  updateGuest(displayName: string, email: string, code?: string): Promise<GuestMeResponse> {
    return this.change('PATCH', '/guest/me', { projectKey: this.projectKey, displayName, email, ...(code ? { code } : {}) });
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

  /** For the team's part of the Share dialog, which is a bundle of its own. */
  ask = <T>(method: string, path: string, body?: unknown): Promise<T> =>
    body instanceof Blob ? this.send(method, this.withKey(path), body, body.type).then((res) => res.json()) : this.request(method, this.withKey(path), body);

  private withKey(path: string): string {
    return `${path}?${new URLSearchParams({ projectKey: this.projectKey }).toString()}`;
  }

  updateComment(id: string, patch: { body?: string; status?: 'open' | 'resolved'; inReview?: boolean; screenshotPath?: string }): Promise<UpdateCommentResponse> {
    return this.change('PATCH', this.withKey(`/comments/${encodeURIComponent(id)}`), patch);
  }

  /** One thread up to its message from `until`, or everything on the site. */
  markRead(input: MarkReadInput): Promise<{ ok: true }> {
    return this.change('POST', this.withKey('/comments/read'), input);
  }

  deleteComment(id: string): Promise<{ ok: true }> {
    return this.change('DELETE', this.withKey(`/comments/${encodeURIComponent(id)}`));
  }

  /** Hands the uploaded screenshot to the site card. */
  sitePreview(screenshotPath: string, width: number): Promise<{ ok: true }> {
    return this.request('POST', this.withKey('/site-preview'), { screenshotPath, width });
  }

  /** A picture, or with its `extension` any other file. */
  async upload(file: Blob, extension?: string): Promise<UploadResponse> {
    const path = this.withKey('/uploads') + (extension ? `&ext=${encodeURIComponent(extension)}` : '');
    const res = await this.send('POST', path, file, file.type || 'application/octet-stream');
    return (await res.json()) as UploadResponse;
  }

  private picture = imageLoader((paths) => this.request<ImageLinksResponse>('POST', this.withKey('/image-links'), { paths }));

  /** Loads one of a comment's attachments; the caller makes an object URL from it. */
  async image(commentId: string, path: string): Promise<Blob> {
    const route = `/comments/${encodeURIComponent(commentId)}/${path}`;
    return (await this.picture(route)) ?? (await this.send('GET', this.withKey(route), null)).blob();
  }
}
