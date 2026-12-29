import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SDK, SDKError, type FetchLike, type User } from '../src/index.js';
import { createFakeTransport } from '../examples/fake-transport.js';

function createJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText: status >= 400 ? 'Error' : 'OK',
    headers: { 'content-type': 'application/json' },
  });
}

describe('SDK', () => {
  let mockFetch: ReturnType<typeof vi.fn<FetchLike>>;
  let sdk: SDK;

  beforeEach(() => {
    mockFetch = vi.fn<FetchLike>();
    sdk = new SDK({
      apiKey: 'super-secret-api-key',
      baseURL: 'https://api.example.com/',
      timeout: 5000,
      headers: {
        'X-Client': 'unit-test',
        'X-API-Key': 'secondary-secret',
      },
      fetch: mockFetch,
    });
  });

  describe('configuration and redaction', () => {
    it('redacts apiKey and sensitive headers in getConfig()', () => {
      const config = sdk.getConfig();
      expect(config.apiKey).toBe('[REDACTED]');
      expect(config.baseURL).toBe('https://api.example.com');
      expect(config.timeout).toBe(5000);
      expect(config.headers).toEqual({
        'X-Client': 'unit-test',
        'X-API-Key': '[REDACTED]',
      });
      expect(config.hasCustomFetch).toBe(true);
      expect(JSON.stringify(config)).not.toContain('super-secret-api-key');
      expect(JSON.stringify(config)).not.toContain('secondary-secret');
    });

    it('uses safe RFC 2606 example defaults when optional fields are omitted', () => {
      const defaultSdk = new SDK({ apiKey: 'key-123' });
      const config = defaultSdk.getConfig();
      expect(config.apiKey).toBe('[REDACTED]');
      expect(config.baseURL).toBe('https://api.example.com');
      expect(config.timeout).toBe(5000);
      expect(config.hasCustomFetch).toBe(false);
    });

    it('rejects invalid configuration values', () => {
      expect(() => new SDK({ apiKey: '   ' })).toThrow(SDKError);
      expect(() => new SDK({ apiKey: 'k', baseURL: '   ' })).toThrow(SDKError);
      expect(() => new SDK({ apiKey: 'k', baseURL: 'not-a-url' })).toThrow(
        SDKError
      );
      expect(
        () => new SDK({ apiKey: 'k', baseURL: 'ftp://api.example.com' })
      ).toThrow(SDKError);
      expect(() => new SDK({ apiKey: 'k', timeout: 0 })).toThrow(SDKError);
      expect(() => new SDK({ apiKey: 'k', timeout: Number.NaN })).toThrow(
        SDKError
      );
    });
  });

  describe('CRUD methods', () => {
    it('fetches a user and sends authorization header', async () => {
      const mockUser: User = {
        id: 1,
        name: 'John',
        email: 'john@example.com',
      };
      mockFetch.mockResolvedValueOnce(createJsonResponse(mockUser));

      const user = await sdk.getUser(1);
      expect(user).toEqual(mockUser);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = mockFetch.mock.calls[0] ?? [];
      expect(calledUrl).toBe('https://api.example.com/users/1');
      const headers = new Headers(calledInit?.headers);
      expect(headers.get('authorization')).toBe('Bearer super-secret-api-key');
      expect(headers.get('x-client')).toBe('unit-test');
    });

    it('lists all users', async () => {
      const mockUsers: User[] = [
        { id: 1, name: 'John', email: 'john@example.com' },
        { id: 2, name: 'Jane', email: 'jane@example.com' },
      ];
      mockFetch.mockResolvedValueOnce(createJsonResponse(mockUsers));

      const users = await sdk.listUsers();
      expect(users).toEqual(mockUsers);
      expect(users).toHaveLength(2);
    });

    it('creates a new user', async () => {
      const payload = { name: 'Jane', email: 'jane@example.com' };
      const created: User = { id: 3, ...payload };
      mockFetch.mockResolvedValueOnce(createJsonResponse(created, 201));

      const user = await sdk.createUser(payload);
      expect(user).toEqual(created);
      const [calledUrl, calledInit] = mockFetch.mock.calls[0] ?? [];
      expect(calledUrl).toBe('https://api.example.com/users');
      expect(calledInit?.method).toBe('POST');
      expect(calledInit?.body).toBe(JSON.stringify(payload));
    });

    it('updates an existing user', async () => {
      const updates = { name: 'Updated Name' };
      const updated: User = {
        id: 1,
        name: 'Updated Name',
        email: 'john@example.com',
      };
      mockFetch.mockResolvedValueOnce(createJsonResponse(updated));

      const user = await sdk.updateUser(1, updates);
      expect(user).toEqual(updated);
      const [calledUrl, calledInit] = mockFetch.mock.calls[0] ?? [];
      expect(calledUrl).toBe('https://api.example.com/users/1');
      expect(calledInit?.method).toBe('PATCH');
      expect(calledInit?.body).toBe(JSON.stringify(updates));
    });

    it('deletes a user with 204 No Content', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response(null, { status: 204, statusText: 'No Content' })
      );

      await expect(sdk.deleteUser(1)).resolves.toBeUndefined();
      const [calledUrl, calledInit] = mockFetch.mock.calls[0] ?? [];
      expect(calledUrl).toBe('https://api.example.com/users/1');
      expect(calledInit?.method).toBe('DELETE');
    });
  });

  describe('error handling and secret redaction', () => {
    it('throws SDKError on API error and redacts secrets in statusText', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response(null, {
          status: 401,
          statusText: 'Invalid token super-secret-api-key',
        })
      );

      await expect(sdk.getUser(999)).rejects.toSatisfy((error: unknown) => {
        expect(error).toBeInstanceOf(SDKError);
        const sdkError = error as SDKError;
        expect(sdkError.code).toBe('API_ERROR');
        expect(sdkError.statusCode).toBe(401);
        expect(sdkError.message).not.toContain('super-secret-api-key');
        expect(sdkError.message).toContain('[REDACTED]');
        return true;
      });
    });

    it('redacts secrets, Bearer tokens, and query keys from network errors', async () => {
      mockFetch.mockRejectedValueOnce(
        new Error(
          'Failed request with Bearer raw-token-999 and api_key=leak123 using super-secret-api-key'
        )
      );

      await expect(sdk.getUser(1)).rejects.toSatisfy((error: unknown) => {
        expect(error).toBeInstanceOf(SDKError);
        const sdkError = error as SDKError;
        expect(sdkError.code).toBe('NETWORK_ERROR');
        expect(sdkError.message).not.toContain('raw-token-999');
        expect(sdkError.message).not.toContain('leak123');
        expect(sdkError.message).not.toContain('super-secret-api-key');
        expect(sdkError.message).toContain('Bearer [REDACTED]');
        expect(sdkError.message).toContain('api_key=[REDACTED]');
        return true;
      });
    });

    it('throws INVALID_RESPONSE when JSON parsing fails', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response('not-json', { status: 200, statusText: 'OK' })
      );

      await expect(sdk.getUser(1)).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
        statusCode: 200,
      });
    });

    it('throws TIMEOUT when request exceeds configured timeout', async () => {
      const fastTimeoutSdk = new SDK({
        apiKey: 'secret',
        timeout: 20,
        fetch: (_input, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const abortError = new Error('The operation was aborted');
              abortError.name = 'AbortError';
              reject(abortError);
            });
          }),
      });

      await expect(fastTimeoutSdk.getUser(1)).rejects.toMatchObject({
        code: 'TIMEOUT',
      });
    });

    it('throws UNKNOWN_ERROR when a non-Error value is thrown', async () => {
      mockFetch.mockRejectedValueOnce('unexpected-string');

      await expect(sdk.getUser(1)).rejects.toMatchObject({
        code: 'UNKNOWN_ERROR',
      });
    });

    it('throws MISSING_FETCH when no fetch implementation exists', async () => {
      const originalFetch = globalThis.fetch;
      vi.stubGlobal('fetch', undefined);
      try {
        const noFetchSdk = new SDK({ apiKey: 'secret' });
        await expect(noFetchSdk.getUser(1)).rejects.toMatchObject({
          code: 'MISSING_FETCH',
        });
      } finally {
        vi.stubGlobal('fetch', originalFetch);
      }
    });
  });

  describe('offline fake transport', () => {
    it('supports full CRUD lifecycle offline', async () => {
      const offlineSdk = new SDK({
        apiKey: 'offline-key',
        fetch: createFakeTransport(),
      });

      const initial = await offlineSdk.listUsers();
      expect(initial.length).toBeGreaterThanOrEqual(3);

      const created = await offlineSdk.createUser({
        name: 'Linus',
        email: 'linus@example.com',
      });
      expect(created.id).toBeGreaterThan(0);

      const updated = await offlineSdk.updateUser(created.id, {
        username: 'linus',
      });
      expect(updated.username).toBe('linus');

      await offlineSdk.deleteUser(created.id);
      await expect(offlineSdk.getUser(created.id)).rejects.toMatchObject({
        code: 'API_ERROR',
        statusCode: 404,
      });
    });
  });
});

describe('SDKError', () => {
  it('creates an error with code, message, and JSON serialization', () => {
    const error = new SDKError('Test error', 'TEST_CODE', 404);
    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(SDKError);
    expect(error.name).toBe('SDKError');
    expect(error.message).toBe('Test error');
    expect(error.code).toBe('TEST_CODE');
    expect(error.statusCode).toBe(404);
    expect(error.toJSON()).toEqual({
      name: 'SDKError',
      code: 'TEST_CODE',
      message: 'Test error',
      statusCode: 404,
    });
  });

  it('omits statusCode from toJSON when undefined', () => {
    const error = new SDKError('Network failed', 'NETWORK_ERROR');
    expect(error.statusCode).toBeUndefined();
    expect(error.toJSON()).toEqual({
      name: 'SDKError',
      code: 'NETWORK_ERROR',
      message: 'Network failed',
    });
  });
});
