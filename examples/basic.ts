import { SDK } from '../src/index.js';
import { createFakeTransport } from './fake-transport.js';

/**
 * Basic offline SDK usage example.
 *
 * Run with: pnpm exec tsx examples/basic.ts
 */
async function main(): Promise<void> {
  // Initialize the SDK with an offline fake transport so no live API calls occur
  const sdk = new SDK({
    apiKey: 'example-offline-key',
    baseURL: 'https://api.example.com',
    fetch: createFakeTransport(),
  });

  console.log('Basic SDK Example (offline)\n');

  // Fetch a single user
  console.log('Fetching user #1...');
  const user = await sdk.getUser(1);
  console.log('User:', user);
  console.log();

  // List multiple users
  console.log('Fetching all users...');
  const users = await sdk.listUsers();
  console.log(`Found ${users.length} users`);
  console.log('First 3 users:', users.slice(0, 3));
  console.log();

  // Create a new user
  console.log('Creating a new user...');
  const newUser = await sdk.createUser({
    name: 'Jane Doe',
    email: 'jane@example.com',
    username: 'janedoe',
  });
  console.log('Created user:', newUser);
  console.log();

  console.log('All basic operations completed offline.');
}

main().catch((error: unknown) => {
  console.error('Example failed:', error);
  process.exit(1);
});
