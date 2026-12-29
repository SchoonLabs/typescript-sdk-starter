const DEFAULT_BASE_URL = 'https://api.example.com';
const DEFAULT_TIMEOUT_MS = 5000;
const REDACTED_VALUE = '[REDACTED]';

const SENSITIVE_HEADER_NAMES = new Set([
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'cookie',
  'set-cookie',
]);

/**
 * Standard SDK error codes.
 */
export type SDKErrorCode =
  | 'INVALID_CONFIG'
  | 'MISSING_FETCH'
  | 'API_ERROR'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'NETWORK_ERROR'
  | 'INVALID_RESPONSE'
  | 'UNKNOWN_ERROR'
  | (string & {});

/**
 * Minimal fetch-compatible transport function supported across Node.js,
 * browsers, and edge/Worker runtimes.
 */
export type FetchLike = (
  input: string | URL,
  init?: RequestInit
) => Promise<Response>;

/**
 * Custom error class for SDK errors.
 */
export class SDKError extends Error {
  public readonly code: SDKErrorCode;
  public readonly statusCode?: number;

  constructor(
    message: string,
    code: SDKErrorCode,
    statusCode?: number,
    options?: ErrorOptions
  ) {
    super(message, options);
    this.name = 'SDKError';
    this.code = code;
    this.statusCode = statusCode;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /**
   * Returns a safe, JSON-serializable representation of the error.
   */
  public toJSON(): {
    name: string;
    code: SDKErrorCode;
    message: string;
    statusCode?: number;
  } {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      ...(this.statusCode !== undefined ? { statusCode: this.statusCode } : {}),
    };
  }
}

/**
 * Configuration options for the SDK.
 */
export interface SDKConfig {
  /** API key for authentication */
  apiKey: string;
  /** Base URL for API requests (defaults to https://api.example.com) */
  baseURL?: string;
  /** Request timeout in milliseconds (defaults to 5000) */
  timeout?: number;
  /** Custom headers to include in all requests */
  headers?: Record<string, string>;
  /** Optional custom fetch implementation (useful for offline testing or custom transports) */
  fetch?: FetchLike;
}

/**
 * Redacted, safe-to-log snapshot of SDK configuration.
 */
export interface RedactedSDKConfig {
  apiKey: typeof REDACTED_VALUE;
  baseURL: string;
  timeout: number;
  headers: Record<string, string>;
  hasCustomFetch: boolean;
}

/**
 * Generic API response structure.
 */
export interface APIResponse<T> {
  data: T;
  status: number;
  headers: Record<string, string>;
}

/**
 * Example user type from a typical REST API.
 */
export interface User {
  id: number;
  name: string;
  email: string;
  username?: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isSensitiveHeader(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  return (
    SENSITIVE_HEADER_NAMES.has(normalized) ||
    normalized.includes('token') ||
    normalized.includes('secret') ||
    normalized.includes('apikey') ||
    normalized.includes('api-key') ||
    normalized.includes('api_key') ||
    normalized.includes('password')
  );
}

function redactText(text: string, secrets: readonly string[]): string {
  let sanitized = text;
  const orderedSecrets = [...secrets]
    .filter((secret) => secret.length > 0)
    .sort((a, b) => b.length - a.length);

  for (const secret of orderedSecrets) {
    sanitized = sanitized.replace(
      new RegExp(escapeRegExp(secret), 'g'),
      REDACTED_VALUE
    );
  }

  sanitized = sanitized.replace(
    /\b(Bearer|Basic)\s+[^\s,;]+/gi,
    `$1 ${REDACTED_VALUE}`
  );
  sanitized = sanitized.replace(
    /(^|[?&\s])((?:api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|auth[_-]?token|client[_-]?secret|token|secret|password|key)=)[^&\s,;]+/gi,
    `$1$2${REDACTED_VALUE}`
  );

  return sanitized;
}

function normalizeBaseURL(baseURL: string): string {
  const trimmed = baseURL.trim();
  if (trimmed.length === 0) {
    throw new SDKError('Base URL must be a non-empty string', 'INVALID_CONFIG');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SDKError('Base URL must be a valid URL', 'INVALID_CONFIG');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SDKError(
      'Base URL must use http or https protocol',
      'INVALID_CONFIG'
    );
  }

  if (parsed.username !== '' || parsed.password !== '') {
    throw new SDKError(
      'Base URL must not include embedded credentials',
      'INVALID_CONFIG'
    );
  }

  if (parsed.search !== '' || parsed.hash !== '') {
    throw new SDKError(
      'Base URL must not include query parameters or hash fragments',
      'INVALID_CONFIG'
    );
  }

  return trimmed.replace(/\/+$/, '');
}

/**
 * Main SDK class with portable, runtime-agnostic patterns for API integration.
 */
export class SDK {
  private readonly apiKey: string;
  private readonly baseURL: string;
  private readonly timeout: number;
  private readonly headers: Record<string, string>;
  private readonly customFetch?: FetchLike;

  constructor(config: SDKConfig) {
    if (
      typeof config.apiKey !== 'string' ||
      config.apiKey.trim().length === 0
    ) {
      throw new SDKError(
        'API key must be a non-empty string',
        'INVALID_CONFIG'
      );
    }

    const timeout = config.timeout ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeout) || timeout <= 0) {
      throw new SDKError(
        'Timeout must be a positive finite number',
        'INVALID_CONFIG'
      );
    }

    this.apiKey = config.apiKey;
    this.baseURL = normalizeBaseURL(config.baseURL ?? DEFAULT_BASE_URL);
    this.timeout = timeout;
    this.headers = { ...(config.headers ?? {}) };
    this.customFetch = config.fetch;
  }

  private getSecretsForRedaction(): string[] {
    const secrets = new Set<string>();
    const addSecret = (raw: string): void => {
      if (raw.length > 0) {
        secrets.add(raw);
      }
      const normalized = raw.trim();
      if (normalized.length > 0) {
        secrets.add(normalized);
      }
    };

    addSecret(this.apiKey);
    for (const [key, value] of Object.entries(this.headers)) {
      if (isSensitiveHeader(key)) {
        addSecret(value);
        const normalizedKey = key.trim().toLowerCase();
        if (
          normalizedKey === 'authorization' ||
          normalizedKey === 'proxy-authorization'
        ) {
          const bearerMatch = /^Bearer\s+(.+)$/i.exec(value.trim());
          if (bearerMatch?.[1]) {
            addSecret(bearerMatch[1]);
          }
        }
      }
    }
    return Array.from(secrets);
  }

  private redact(text: string): string {
    return redactText(text, this.getSecretsForRedaction());
  }

  /**
   * Internal HTTP client wrapper.
   */
  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<APIResponse<T>> {
    const fetchImpl = this.customFetch ?? globalThis.fetch;
    if (typeof fetchImpl !== 'function') {
      throw new SDKError(
        'No fetch implementation available; provide config.fetch in this runtime',
        'MISSING_FETCH'
      );
    }

    const normalizedEndpoint = endpoint.startsWith('/')
      ? endpoint
      : `/${endpoint}`;
    const url = `${this.baseURL}${normalizedEndpoint}`;

    let requestHeaders: Headers;
    try {
      requestHeaders = new Headers({
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      });

      for (const [key, value] of Object.entries(this.headers)) {
        requestHeaders.set(key, value);
      }

      if (options.headers) {
        const overrideHeaders = new Headers(options.headers);
        overrideHeaders.forEach((value, key) => {
          requestHeaders.set(key, value);
        });
      }
    } catch {
      throw new SDKError(
        'Invalid request headers configuration',
        'INVALID_CONFIG'
      );
    }

    if (options.signal?.aborted) {
      throw new SDKError('Request was aborted', 'ABORTED');
    }

    const controller = new AbortController();
    let timedOut = false;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let abortListenerAttached = false;

    const onExternalAbort = (): void => {
      controller.abort();
    };

    try {
      if (options.signal) {
        options.signal.addEventListener('abort', onExternalAbort, {
          once: true,
        });
        abortListenerAttached = true;
      }

      timeoutId = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, this.timeout);

      const response = await fetchImpl(url, {
        ...options,
        headers: requestHeaders,
        signal: controller.signal,
      });

      if (!response.ok) {
        const safeStatusText = this.redact(response.statusText || 'Error');
        throw new SDKError(
          `API request failed: ${safeStatusText}`,
          'API_ERROR',
          response.status
        );
      }

      const headers: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        headers[key] = value;
      });

      if (
        response.status === 204 ||
        response.headers.get('content-length') === '0'
      ) {
        return {
          data: undefined as T,
          status: response.status,
          headers,
        };
      }

      let data: T;
      try {
        data = (await response.json()) as T;
      } catch (parseError) {
        if (
          parseError instanceof SyntaxError ||
          (typeof parseError === 'object' &&
            parseError !== null &&
            (parseError as { name?: unknown }).name === 'SyntaxError')
        ) {
          throw new SDKError(
            'Failed to parse JSON response',
            'INVALID_RESPONSE',
            response.status
          );
        }
        throw parseError;
      }

      return {
        data,
        status: response.status,
        headers,
      };
    } catch (error) {
      if (error instanceof SDKError) {
        throw new SDKError(
          this.redact(error.message),
          error.code,
          error.statusCode
        );
      }

      if (timedOut) {
        throw new SDKError(
          `Request timeout after ${this.timeout}ms`,
          'TIMEOUT'
        );
      }

      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new SDKError('Request was aborted', 'ABORTED');
        }
        throw new SDKError(this.redact(error.message), 'NETWORK_ERROR');
      }

      throw new SDKError('Unknown error occurred', 'UNKNOWN_ERROR');
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
      if (abortListenerAttached && options.signal) {
        options.signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  /**
   * Get a redacted, safe-to-log copy of the current SDK configuration.
   */
  public getConfig(): Readonly<RedactedSDKConfig> {
    const redactedHeaders: Record<string, string> = {};
    for (const [key, value] of Object.entries(this.headers)) {
      redactedHeaders[key] = isSensitiveHeader(key)
        ? REDACTED_VALUE
        : this.redact(value);
    }

    return {
      apiKey: REDACTED_VALUE,
      baseURL: this.redact(this.baseURL),
      timeout: this.timeout,
      headers: redactedHeaders,
      hasCustomFetch: this.customFetch !== undefined,
    };
  }

  /**
   * Fetch a user by ID.
   */
  public async getUser(id: number): Promise<User> {
    const response = await this.request<User>(`/users/${id}`);
    return response.data;
  }

  /**
   * Fetch all users.
   */
  public async listUsers(): Promise<User[]> {
    const response = await this.request<User[]>('/users');
    return response.data;
  }

  /**
   * Create a new user.
   */
  public async createUser(user: Omit<User, 'id'>): Promise<User> {
    const response = await this.request<User>('/users', {
      method: 'POST',
      body: JSON.stringify(user),
    });
    return response.data;
  }

  /**
   * Update an existing user.
   */
  public async updateUser(id: number, user: Partial<User>): Promise<User> {
    const response = await this.request<User>(`/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(user),
    });
    return response.data;
  }

  /**
   * Delete a user.
   */
  public async deleteUser(id: number): Promise<void> {
    await this.request<void>(`/users/${id}`, {
      method: 'DELETE',
    });
  }
}
