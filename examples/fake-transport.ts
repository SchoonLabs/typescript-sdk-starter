import type { FetchLike, User } from '../src/index.js';

const INITIAL_USERS: readonly User[] = [
  {
    id: 1,
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    username: 'adalovelace',
  },
  {
    id: 2,
    name: 'Grace Hopper',
    email: 'grace@example.com',
    username: 'ghopper',
  },
  {
    id: 3,
    name: 'Alan Turing',
    email: 'alan@example.com',
    username: 'aturing',
  },
];

function jsonResponse(
  body: unknown,
  status = 200,
  statusText = 'OK'
): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'content-type': 'application/json' },
  });
}

/**
 * Creates a deterministic, 100% offline in-memory fetch transport for examples
 * so sample scripts never send API keys or requests over the network.
 */
export function createFakeTransport(
  seedUsers: readonly User[] = INITIAL_USERS
): FetchLike {
  const users = new Map<number, User>(
    seedUsers.map((user) => [user.id, { ...user }])
  );
  let nextId = Math.max(0, ...users.keys()) + 1;

  return async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input.toString());
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);

    if (!headers.get('authorization')?.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Unauthorized' }, 401, 'Unauthorized');
    }

    if (url.pathname === '/users') {
      if (method === 'GET') {
        return jsonResponse(Array.from(users.values()));
      }

      if (method === 'POST') {
        const payload = JSON.parse(String(init?.body ?? '{}')) as Omit<
          User,
          'id'
        >;
        const created: User = { ...payload, id: nextId++ };
        users.set(created.id, created);
        return jsonResponse(created, 201, 'Created');
      }
    }

    const userMatch = /^\/users\/(\d+)$/.exec(url.pathname);
    if (userMatch) {
      const idParam = userMatch[1];
      const id = idParam !== undefined ? Number(idParam) : Number.NaN;
      const existing = users.get(id);

      if (!existing) {
        return jsonResponse({ error: 'User not found' }, 404, 'Not Found');
      }

      if (method === 'GET') {
        return jsonResponse(existing);
      }

      if (method === 'PATCH') {
        const updates = JSON.parse(String(init?.body ?? '{}')) as Partial<User>;
        const updated: User = { ...existing, ...updates, id: existing.id };
        users.set(id, updated);
        return jsonResponse(updated);
      }

      if (method === 'DELETE') {
        users.delete(id);
        return new Response(null, { status: 204, statusText: 'No Content' });
      }
    }

    return jsonResponse({ error: 'Not Found' }, 404, 'Not Found');
  };
}
