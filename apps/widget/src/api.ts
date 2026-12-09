import type {
  ApiError,
  BootResponse,
  CreateCommentRequest,
  CreateCommentResponse,
  ErrorCode,
  ListCommentsResponse,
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

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/v1${path}`, {
        method,
        headers,
        body: body === undefined ? null : JSON.stringify(body),
        credentials: 'omit',
      });
    } catch {
      throw new WidgetApiError('network', 'Network error');
    }
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      if (isApiError(data)) throw new WidgetApiError(data.error.code, data.error.message);
      throw new WidgetApiError('network', `HTTP ${res.status}`);
    }
    return data as T;
  }

  boot(): Promise<BootResponse> {
    return this.request('POST', '/widget/boot', { projectKey: this.projectKey });
  }

  listComments(path: string): Promise<ListCommentsResponse> {
    const qs = new URLSearchParams({ projectKey: this.projectKey, path });
    return this.request('GET', `/comments?${qs.toString()}`);
  }

  createComment(input: Omit<CreateCommentRequest, 'projectKey'>): Promise<CreateCommentResponse> {
    return this.request('POST', '/comments', { ...input, projectKey: this.projectKey });
  }
}
