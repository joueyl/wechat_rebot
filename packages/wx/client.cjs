const operations = require('./generated/operations.json');
const { openWxSocket } = require('./transport/socket.cjs');
const { readWxEvents } = require('./transport/sse.cjs');

class WxApiError extends Error {
  constructor(operation, status, code) {
    super(`wx ${operation} failed (HTTP ${status}${code ? `, ${code}` : ''}).`);
    this.name = 'WxApiError';
    this.operation = operation;
    this.status = status;
    this.code = code;
  }
}

function addQuery(params, key, value) {
  if (value == null) return;
  if (Array.isArray(value)) {
    for (const item of value) params.append(key, String(item));
  } else if (typeof value === 'object') {
    // Upstream uses form/explode for query objects (e.g. eventQuery).
    for (const [name, item] of Object.entries(value))
      addQuery(params, name, item);
  } else {
    params.append(key, String(value));
  }
}

function buildUrl(baseUrl, route, { path, query }) {
  const pathname = route.path.replace(/\{([^}]+)\}/g, (_, key) => {
    const value = path?.[key];
    if (
      value == null ||
      !String(value) ||
      ['.', '..'].includes(String(value))
    ) {
      throw new TypeError(`Missing or invalid wx path parameter: ${key}.`);
    }
    return encodeURIComponent(String(value));
  });
  const url = new URL(pathname, baseUrl);
  for (const [key, value] of Object.entries(query ?? {})) {
    addQuery(url.searchParams, key, value);
  }
  return url;
}

async function apiError(id, response) {
  let code;
  if (response.headers.get('content-type')?.includes('application/json')) {
    const json = await response.json().catch(() => undefined);
    const value = json?.error?.code ?? json?.code;
    if (typeof value === 'string' && /^[a-z0-9_]{1,100}$/.test(value))
      code = value;
  } else {
    await response.body?.cancel();
  }
  return new WxApiError(id, response.status, code);
}

class WxClient {
  #baseUrl;
  #token;
  #getToken;
  #api;

  constructor({ port = 6174, token, getToken } = {}) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new TypeError('wx port must be an integer from 1 to 65535.');
    }
    this.#baseUrl = `http://127.0.0.1:${port}`;
    this.#token = token;
    this.#getToken = getToken;
    this.#api = Object.freeze(
      Object.fromEntries(
        Object.entries(operations).map(([group, routes]) => [
          group,
          Object.freeze(
            Object.fromEntries(
              Object.entries(routes).map(([id, route]) => [
                id,
                (options) => this.#request(id, route, options),
              ]),
            ),
          ),
        ]),
      ),
    );
  }

  get api() {
    return this.#api;
  }

  async isOnline() {
    try {
      await this.api.system.health({ timeoutMs: 2000 });
      return true;
    } catch {
      return false;
    }
  }

  listAccounts() {
    return this.api.accounts.listAccounts();
  }

  async #request(id, route, options = {}) {
    const mode =
      route.mode === 'json-or-sse'
        ? options.stream === true
          ? 'sse'
          : 'json'
        : route.mode;
    const url = buildUrl(this.#baseUrl, route, options);
    const headers = new Headers();
    for (const [name, required] of Object.entries(route.headers ?? {})) {
      const value = options.headers?.[name];
      if (required && !value?.trim()) {
        throw new TypeError(`Missing required wx request header: ${name}.`);
      }
      if (value != null) headers.set(name, value);
    }
    if (route.authenticated) {
      const token = this.#token ?? (await this.#getToken?.());
      if (!token) throw new Error('WX_API_TOKEN is not configured.');
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (mode === 'json') headers.set('Accept', 'application/json');
    else if (mode === 'sse') headers.set('Accept', 'text/event-stream');
    else if (route.accept) headers.set('Accept', route.accept);
    if (mode === 'sse' && options.lastEventId != null) {
      headers.set('Last-Event-ID', options.lastEventId);
    }

    const timeoutMs = options.timeoutMs ?? 10000;
    if (
      !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > 2147483647
    ) {
      throw new TypeError('wx timeoutMs must be a positive 32-bit integer.');
    }
    if (mode === 'websocket') {
      return openWxSocket(
        url,
        headers,
        timeoutMs,
        options.signal,
        id,
        WxApiError,
      );
    }

    let body;
    if (route.bodyRequired && options.body === undefined) {
      throw new TypeError(`Missing wx request body: ${id}.`);
    }
    if (route.body === 'multipart/form-data' && options.body !== undefined) {
      if (!(options.body instanceof FormData))
        throw new TypeError('wx upload requires FormData.');
      body = options.body;
    } else if (
      route.body === 'application/json' &&
      options.body !== undefined
    ) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(options.body);
    }

    const deadline = new AbortController();
    const timer = setTimeout(
      () => deadline.abort(new Error(`wx ${id} timed out.`)),
      timeoutMs,
    );
    timer.unref();
    const signal = options.signal
      ? AbortSignal.any([options.signal, deadline.signal])
      : deadline.signal;

    try {
      const response = await fetch(url, {
        method: route.method,
        headers,
        body,
        signal,
        redirect: 'error',
      });
      if (!response.ok) throw await apiError(id, response);
      if (mode === 'sse') return readWxEvents(response);
      if (mode === 'raw') return response;
      if (mode === 'json') {
        return await response.json().catch((error) => {
          if (error instanceof SyntaxError)
            throw new Error(`Invalid JSON response from wx ${id}.`);
          throw error;
        });
      }
      await response.body?.cancel();
    } finally {
      // Leave streams open after the handshake; the caller can abort explicitly.
      clearTimeout(timer);
    }
  }
}

module.exports = { WxApiError, WxClient };
