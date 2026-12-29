import vm from 'node:vm';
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
    it('redacts apiKey and sensitive header variants in getConfig()', () => {
      const variantSdk = new SDK({
        apiKey: 'super-secret-api-key',
        baseURL: 'https://api.example.com/',
        timeout: 5000,
        headers: {
          'X-Client': 'unit-test',
          'X-API-Key': 'secondary-secret',
          'X-ApiKey': 'compact-secret',
          'X-Api_Key': 'underscore-secret',
        },
        fetch: mockFetch,
      });

      const config = variantSdk.getConfig();
      expect(config.apiKey).toBe('[REDACTED]');
      expect(config.baseURL).toBe('https://api.example.com');
      expect(config.timeout).toBe(5000);
      expect(config.headers).toEqual({
        'X-Client': 'unit-test',
        'X-API-Key': '[REDACTED]',
        'X-ApiKey': '[REDACTED]',
        'X-Api_Key': '[REDACTED]',
      });
      expect(config.hasCustomFetch).toBe(true);
      const serialized = JSON.stringify(config);
      expect(serialized).not.toContain('super-secret-api-key');
      expect(serialized).not.toContain('secondary-secret');
      expect(serialized).not.toContain('compact-secret');
      expect(serialized).not.toContain('underscore-secret');
    });

    it('redacts baseURL secrets in getConfig() while preserving the real request URL', async () => {
      const mockUser: User = {
        id: 1,
        name: 'Path User',
        email: 'path@example.com',
      };
      mockFetch.mockResolvedValueOnce(createJsonResponse(mockUser));

      const pathSecretSdk = new SDK({
        apiKey: 'path-secret-xyz',
        baseURL: 'https://api.example.com/v1/path-secret-xyz',
        fetch: mockFetch,
      });

      const config = pathSecretSdk.getConfig();
      expect(config.baseURL).toBe('https://api.example.com/v1/[REDACTED]');
      expect(JSON.stringify(config)).not.toContain('path-secret-xyz');

      await pathSecretSdk.getUser(1);
      const [calledUrl] = mockFetch.mock.calls[0] ?? [];
      expect(calledUrl).toBe(
        'https://api.example.com/v1/path-secret-xyz/users/1'
      );
    });

    it('redacts whitespace-normalized sensitive header values in getConfig() and errors', async () => {
      const paddedFetch = vi
        .fn<FetchLike>()
        .mockRejectedValueOnce(new Error('Rejected credential trimmed-secret'));
      const paddedSdk = new SDK({
        apiKey: '  padded-api-key  ',
        headers: {
          'X-API-Key': '  trimmed-secret  ',
          'X-Trace': 'echo trimmed-secret and padded-api-key',
        },
        fetch: paddedFetch,
      });

      const config = paddedSdk.getConfig();
      expect(config.headers['X-API-Key']).toBe('[REDACTED]');
      expect(config.headers['X-Trace']).toBe('echo [REDACTED] and [REDACTED]');

      await expect(paddedSdk.getUser(1)).rejects.toSatisfy((error: unknown) => {
        expect(error).toBeInstanceOf(SDKError);
        const sdkError = error as SDKError;
        expect(sdkError.message).toBe('Rejected credential [REDACTED]');
        expect(sdkError.message).not.toContain('trimmed-secret');
        return true;
      });
    });

    it('redacts the bare credential token from Bearer Authorization headers in getConfig() and transport errors', async () => {
      const bearerFetch = vi
        .fn<FetchLike>()
        .mockRejectedValueOnce(
          new Error('Upstream rejected credential custom-bearer-jwt-42')
        );
      const bearerSdk = new SDK({
        apiKey: 'primary-api-key',
        baseURL: 'https://api.example.com/v1/custom-bearer-jwt-42',
        headers: {
          Authorization: 'Bearer custom-bearer-jwt-42',
          'X-Trace': 'token=custom-bearer-jwt-42 and custom-bearer-jwt-42',
        },
        fetch: bearerFetch,
      });

      const config = bearerSdk.getConfig();
      expect(config.headers['Authorization']).toBe('[REDACTED]');
      expect(config.baseURL).toBe('https://api.example.com/v1/[REDACTED]');
      expect(config.headers['X-Trace']).toBe('token=[REDACTED] and [REDACTED]');
      expect(JSON.stringify(config)).not.toContain('custom-bearer-jwt-42');

      await expect(bearerSdk.getUser(1)).rejects.toSatisfy((error: unknown) => {
        expect(error).toBeInstanceOf(SDKError);
        const sdkError = error as SDKError;
        expect(sdkError.code).toBe('NETWORK_ERROR');
        expect(sdkError.message).toBe(
          'Upstream rejected credential [REDACTED]'
        );
        expect(sdkError.message).not.toContain('custom-bearer-jwt-42');
        return true;
      });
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

    it('rejects baseURL containing userinfo, query parameters, or hash fragments without leaking raw values', () => {
      const invalidURLs = [
        'https://alice:topsecret@api.example.com',
        'https://alice@api.example.com',
        'https://api.example.com?api_key=leakedquery',
        'https://api.example.com#token=leakedhash',
      ];

      for (const badURL of invalidURLs) {
        let caught: unknown;
        try {
          new SDK({ apiKey: 'key', baseURL: badURL });
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(SDKError);
        const sdkError = caught as SDKError;
        expect(sdkError.code).toBe('INVALID_CONFIG');
        expect(sdkError.message).not.toContain('alice');
        expect(sdkError.message).not.toContain('topsecret');
        expect(sdkError.message).not.toContain('leakedquery');
        expect(sdkError.message).not.toContain('leakedhash');
      }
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

    it('redacts longer overlapping secrets before shorter substring secrets', async () => {
      const overlapFetch = vi
        .fn<FetchLike>()
        .mockRejectedValueOnce(
          new Error(
            'Upstream rejected token-prefix-long-secret and token-prefix'
          )
        );
      const overlapSdk = new SDK({
        apiKey: 'token-prefix',
        headers: {
          'X-ApiKey': 'token-prefix-long-secret',
        },
        fetch: overlapFetch,
      });

      await expect(overlapSdk.getUser(1)).rejects.toSatisfy(
        (error: unknown) => {
          expect(error).toBeInstanceOf(SDKError);
          const sdkError = error as SDKError;
          expect(sdkError.message).not.toContain('long-secret');
          expect(sdkError.message).not.toContain('token-prefix');
          expect(sdkError.message).toBe(
            'Upstream rejected [REDACTED] and [REDACTED]'
          );
          return true;
        }
      );
    });

    it('redacts extended sensitive query params in error messages', async () => {
      mockFetch.mockRejectedValueOnce(
        new Error(
          'Failed https://api.example.com/auth?refresh_token=ref1&id_token=id2&auth_token=auth3&client_secret=cs4&access-token=at5&password=pw6'
        )
      );

      await expect(sdk.getUser(1)).rejects.toSatisfy((error: unknown) => {
        expect(error).toBeInstanceOf(SDKError);
        const sdkError = error as SDKError;
        for (const leaked of ['ref1', 'id2', 'auth3', 'cs4', 'at5', 'pw6']) {
          expect(sdkError.message).not.toContain(leaked);
        }
        expect(sdkError.message).toContain('refresh_token=[REDACTED]');
        expect(sdkError.message).toContain('id_token=[REDACTED]');
        expect(sdkError.message).toContain('auth_token=[REDACTED]');
        expect(sdkError.message).toContain('client_secret=[REDACTED]');
        expect(sdkError.message).toContain('access-token=[REDACTED]');
        expect(sdkError.message).toContain('password=[REDACTED]');
        return true;
      });
    });

    it('converts invalid header construction errors into redacted INVALID_CONFIG without leaking timers', async () => {
      const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
      try {
        const badNameSdk = new SDK({
          apiKey: 'secret',
          headers: { 'Invalid Header Name': 'value' },
          fetch: mockFetch,
        });

        await expect(badNameSdk.getUser(1)).rejects.toMatchObject({
          code: 'INVALID_CONFIG',
        });

        const newlineSecretSdk = new SDK({
          apiKey: 'secret',
          headers: { 'X-API-Key': 'secret-part1\r\nsecret-part2' },
          fetch: mockFetch,
        });

        await expect(newlineSecretSdk.getUser(1)).rejects.toSatisfy(
          (error: unknown) => {
            expect(error).toBeInstanceOf(SDKError);
            const sdkError = error as SDKError;
            expect(sdkError.code).toBe('INVALID_CONFIG');
            expect(sdkError.message).not.toContain('secret-part1');
            expect(sdkError.message).not.toContain('secret-part2');
            return true;
          }
        );

        expect(setTimeoutSpy).not.toHaveBeenCalled();
      } finally {
        setTimeoutSpy.mockRestore();
      }
    });

    it('redacts transport-thrown SDKError messages and drops unredacted causes', async () => {
      const rawCause = new Error('raw super-secret-api-key');
      const transportError = new SDKError(
        'Proxy failed with super-secret-api-key',
        'TRANSPORT_ERR',
        502,
        { cause: rawCause }
      );
      mockFetch.mockRejectedValueOnce(transportError);

      await expect(sdk.getUser(1)).rejects.toSatisfy((error: unknown) => {
        expect(error).toBeInstanceOf(SDKError);
        expect(error).not.toBe(transportError);
        const sdkError = error as SDKError;
        expect(sdkError.code).toBe('TRANSPORT_ERR');
        expect(sdkError.statusCode).toBe(502);
        expect(sdkError.message).toBe('Proxy failed with [REDACTED]');
        expect(sdkError.message).not.toContain('super-secret-api-key');
        expect(sdkError.cause).toBeUndefined();
        return true;
      });
    });

    it('throws INVALID_RESPONSE when JSON parsing fails (including cross-realm SyntaxError)', async () => {
      mockFetch.mockResolvedValueOnce(
        new Response('not-json', { status: 200, statusText: 'OK' })
      );

      await expect(sdk.getUser(1)).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
        statusCode: 200,
      });

      const crossRealmSyntaxError = vm.runInNewContext(
        'new SyntaxError("Unexpected token")'
      ) as unknown;
      expect(crossRealmSyntaxError instanceof SyntaxError).toBe(false);

      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => {
          throw crossRealmSyntaxError;
        },
      } as unknown as Response);

      await expect(sdk.getUser(1)).rejects.toMatchObject({
        code: 'INVALID_RESPONSE',
        statusCode: 200,
      });
    });

    it('preserves TIMEOUT and NETWORK_ERROR when response.json() fails for non-syntax reasons', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        statusText: 'OK',
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => {
          throw new TypeError('Stream reset with super-secret-api-key');
        },
      } as unknown as Response);

      await expect(sdk.getUser(1)).rejects.toSatisfy((error: unknown) => {
        expect(error).toBeInstanceOf(SDKError);
        const sdkError = error as SDKError;
        expect(sdkError.code).toBe('NETWORK_ERROR');
        expect(sdkError.message).toBe('Stream reset with [REDACTED]');
        return true;
      });

      const bodyTimeoutSdk = new SDK({
        apiKey: 'secret',
        timeout: 20,
        fetch: async (_input, init) =>
          ({
            ok: true,
            status: 200,
            statusText: 'OK',
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () =>
              new Promise((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => {
                  const abortError = new Error('Body read aborted');
                  abortError.name = 'AbortError';
                  reject(abortError);
                });
              }),
          }) as unknown as Response,
      });

      await expect(bodyTimeoutSdk.getUser(1)).rejects.toMatchObject({
        code: 'TIMEOUT',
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

    it('assigns a new id on createUser even when the payload includes an id property', async () => {
      const offlineSdk = new SDK({
        apiKey: 'offline-key',
        fetch: createFakeTransport(),
      });

      const originalUser1 = await offlineSdk.getUser(1);
      const forgedPayload = {
        id: 1,
        name: 'Forged User',
        email: 'forged@example.com',
      } as Omit<User, 'id'>;

      const created = await offlineSdk.createUser(forgedPayload);
      expect(created.id).not.toBe(1);
      expect(await offlineSdk.getUser(1)).toEqual(originalUser1);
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
