type ApiPath = `/${string}`;

interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  json?: object;
  headers?: HeadersInit;
  signal?: AbortSignal;
  timeoutMs?: number;
}

const requestTimeout = 5000;

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(`HTTP ${status}`);
    this.name = 'HttpError';
  }
}

async function request(path: ApiPath, options: ApiRequestOptions = {}) {
  const { method = 'GET', json, signal } = options;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? requestTimeout);
  const headers = new Headers(options.headers);
  if (json !== undefined) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers,
    body: json === undefined ? undefined : JSON.stringify(json),
  });
  if (!response.ok) {
    const error: unknown = response.headers
      .get('content-type')
      ?.includes('application/json')
      ? await response.json().catch(() => undefined)
      : undefined;
    const code =
      error &&
      typeof error === 'object' &&
      'code' in error &&
      typeof error.code === 'string'
        ? error.code
        : undefined;
    throw new HttpError(response.status, code);
  }
  return response;
}

export async function requestJson<T>(
  path: ApiPath,
  decode: (data: unknown) => T,
  options?: ApiRequestOptions,
): Promise<T> {
  const response = await request(path, options);
  return decode(await response.json());
}

export async function requestVoid(
  path: ApiPath,
  options?: ApiRequestOptions,
): Promise<void> {
  await request(path, options);
}

export async function requestBlob(
  path: ApiPath,
  contentType: string,
  options?: ApiRequestOptions,
) {
  const response = await request(path, options);
  if (
    response.headers.get('content-type')?.split(';')[0].trim() !== contentType
  ) {
    await response.body?.cancel();
    throw new Error('Unexpected binary response content type.');
  }
  return response.blob();
}
