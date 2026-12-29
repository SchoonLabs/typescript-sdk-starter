import { SDK, SDKError } from '../src/index.js';
import { createFakeTransport } from './fake-transport.js';

/**
 * Advanced offline SDK usage example showing redacted config, CRUD operations,
 * and structured error handling.
 *
 * Run with: pnpm exec tsx examples/advanced.ts
 */
async function main(): Promise<void> {
  console.log('Advanced SDK Example (offline)\n');

  const sdk = new SDK({
    apiKey: 'example-secret-key-do-not-log',
    baseURL: 'https://api.example.com',
    timeout: 10000,
    headers: {
      'X-Client-Name': 'sdk-example',
      'X-API-Key': 'secondary-secret-value',
    },
    fetch: createFakeTransport(),
  });

  // Display redacted configuration (secrets are never exposed)
  console.log('Redacted configuration:');
  const config = sdk.getConfig();
  console.log('- API key:', config.apiKey);
  console.log('- Base URL:', config.baseURL);
  console.log('- Timeout:', config.timeout, 'ms');
  console.log('- Custom headers:', config.headers);
  console.log('- Custom transport:', config.hasCustomFetch);
  console.log();

  // Example 1: Fetch a user
  console.log('Example 1: Fetching a user...');
  const user = await sdk.getUser(1);
  console.log('Success:', user);
  console.log();

  // Example 2: Update user
  console.log('Example 2: Updating a user...');
  const updatedUser = await sdk.updateUser(1, {
    name: 'Ada Byron',
    email: 'ada.byron@example.com',
  });
  console.log('User updated:', updatedUser);
  console.log();

  // Example 3: Graceful 404 error handling
  console.log('Example 3: Error handling (missing user ID)...');
  try {
    await sdk.getUser(99999);
  } catch (error) {
    handleError(error);
  }
  console.log();

  // Example 4: Delete operation (204 No Content)
  console.log('Example 4: Deleting a user...');
  await sdk.deleteUser(2);
  console.log('User deleted successfully');
  console.log();

  // Example 5: Parallel batch reads
  console.log('Example 5: Parallel batch operations...');
  const remainingUsers = await Promise.all([1, 3].map((id) => sdk.getUser(id)));
  console.log(`Fetched ${remainingUsers.length} users in parallel:`);
  for (const entry of remainingUsers) {
    console.log(`  - ${entry.name} (${entry.email})`);
  }
  console.log();

  console.log('Advanced examples completed offline.');
}

function handleError(error: unknown): void {
  if (error instanceof SDKError) {
    console.log(`Handled SDKError [${error.code}]: ${error.message}`);
    if (error.statusCode !== undefined) {
      console.log(`  HTTP Status: ${error.statusCode}`);
    }
  } else if (error instanceof Error) {
    console.error('Unexpected error:', error.message);
    process.exitCode = 1;
  } else {
    console.error('Unknown error:', error);
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error('Example failed:', error);
  process.exit(1);
});
