import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import * as esbuild from 'esbuild';

const require = createRequire(import.meta.url);
const repoRoot = process.cwd();
const pkgPath = path.join(repoRoot, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const pkgName = pkg.name;
const tscEntry = require.resolve('typescript/bin/tsc');

function resolveNpmCliPath() {
  const execDir = path.dirname(process.execPath);
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(execDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
          path.resolve(
            execDir,
            '..',
            'lib',
            'node_modules',
            'npm',
            'bin',
            'npm-cli.js'
          ),
        ]
      : [
          path.resolve(
            execDir,
            '..',
            'lib',
            'node_modules',
            'npm',
            'bin',
            'npm-cli.js'
          ),
          path.join(execDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
        ];

  return candidates.find((candidate) => fs.existsSync(candidate));
}

const npmCliPath = resolveNpmCliPath();

function run(command, args, cwd, options = {}) {
  return execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });
}

function runNpm(args, cwd) {
  if (npmCliPath) {
    return run(process.execPath, [npmCliPath, ...args], cwd);
  }
  if (process.platform === 'win32') {
    return run('npm.cmd', args, cwd, { shell: true });
  }
  return run('npm', args, cwd);
}

function runTsc(args, cwd) {
  return run(process.execPath, [tscEntry, ...args], cwd);
}

function assertDistExists() {
  const required = [
    'dist/index.js',
    'dist/index.cjs',
    'dist/index.d.ts',
    'dist/index.d.cts',
  ];
  for (const relPath of required) {
    const absPath = path.join(repoRoot, relPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(
        `Missing build artifact "${relPath}". Run "pnpm run build" before "pnpm run test:consumers".`
      );
    }
  }
}

async function verifyWorkerBrowserBundle(consumerDir) {
  const entryPath = path.join(consumerDir, 'worker-entry.js');
  fs.writeFileSync(
    entryPath,
    `import { SDK, SDKError } from ${JSON.stringify(pkgName)};

export async function runCheck() {
  const sdk = new SDK({
    apiKey: 'worker-secret-key',
    baseURL: 'https://api.example.com',
    fetch: async (url) => {
      if (String(url).endsWith('/users/1')) {
        return new Response(
          JSON.stringify({ id: 1, name: 'Worker User', email: 'worker@example.com' }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(null, {
        status: 401,
        statusText: 'Denied worker-secret-key',
      });
    },
  });

  const cfg = sdk.getConfig();
  if (cfg.apiKey !== '[REDACTED]') {
    throw new Error('Expected redacted API key in worker config');
  }

  const user = await sdk.getUser(1);
  if (user.name !== 'Worker User') {
    throw new Error('Unexpected user payload in worker bundle');
  }

  try {
    await sdk.getUser(999);
    throw new Error('Expected SDKError for 401');
  } catch (err) {
    if (!(err instanceof SDKError)) {
      throw new Error('Expected SDKError instance in worker bundle');
    }
    if (err.message.includes('worker-secret-key')) {
      throw new Error('Secret leaked into SDKError message in worker bundle');
    }
  }

  return user.name;
}
`
  );

  // 1. ESM browser/worker bundle (verifies zero Node built-ins/polyfills)
  const esmResult = await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    conditions: ['worker', 'browser', 'import'],
    target: 'es2022',
    metafile: true,
  });

  assert.equal(esmResult.errors.length, 0, 'esbuild ESM bundle had errors');
  assert.equal(esmResult.warnings.length, 0, 'esbuild ESM bundle had warnings');
  const esmCode = esmResult.outputFiles[0]?.text ?? '';
  assert.ok(esmCode.length > 0, 'esbuild ESM bundle output was empty');
  assert.ok(
    !esmCode.includes('node:'),
    'Worker/browser bundle must not reference node: built-ins'
  );
  assert.ok(
    !/\brequire\s*\(/.test(esmCode),
    'Worker/browser bundle must not call require()'
  );

  // 2. Execute IIFE bundle inside a Web-API-only VM sandbox (no process/Buffer/require)
  const iifeResult = await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'SDKWorkerTest',
    platform: 'browser',
    conditions: ['worker', 'browser', 'import'],
    target: 'es2022',
  });

  const iifeCode = iifeResult.outputFiles[0]?.text ?? '';
  const sandbox = {
    Headers,
    Response,
    AbortController,
    URL,
    setTimeout,
    clearTimeout,
    console,
  };
  const context = vm.createContext(sandbox);
  vm.runInContext(iifeCode, context);
  const result = await vm.runInContext('SDKWorkerTest.runCheck()', context);
  assert.equal(result, 'Worker User');
}

async function main() {
  assertDistExists();

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sdk-consumer-test-'));
  try {
    // 1. Pack the real tarball
    const packOutput = runNpm(
      ['pack', '--pack-destination', tempRoot, '--json'],
      repoRoot
    );
    const packInfo = JSON.parse(packOutput);
    const tarballName = packInfo[0]?.filename;
    assert.ok(tarballName, 'npm pack did not report a tarball filename');
    const tarballPath = path.join(tempRoot, tarballName);

    // 2. Inspect packed files
    const packedFiles = (packInfo[0]?.files ?? []).map((f) => f.path);
    for (const expected of [
      'package.json',
      'LICENSE',
      'README.md',
      'dist/index.js',
      'dist/index.cjs',
      'dist/index.d.ts',
      'dist/index.d.cts',
    ]) {
      assert.ok(
        packedFiles.includes(expected),
        `Packed tarball missing expected file: ${expected}`
      );
    }
    for (const file of packedFiles) {
      assert.ok(
        !file.endsWith('.map'),
        `Packed tarball should not include source map: ${file}`
      );
      assert.ok(
        !file.startsWith('src/') &&
          !file.startsWith('tests/') &&
          !file.startsWith('examples/'),
        `Packed tarball included development file: ${file}`
      );
    }

    // 3. Install packed tarball into a clean consumer outside the repo
    const consumerDir = path.join(tempRoot, 'consumer');
    fs.mkdirSync(consumerDir, { recursive: true });
    fs.writeFileSync(
      path.join(consumerDir, 'package.json'),
      JSON.stringify(
        {
          name: 'clean-room-consumer',
          private: true,
          type: 'module',
        },
        null,
        2
      )
    );

    runNpm(
      ['install', '--no-audit', '--no-fund', '--ignore-scripts', tarballPath],
      consumerDir
    );

    // 4. Verify Node ESM import
    const esmScript = path.join(consumerDir, 'verify-esm.mjs');
    fs.writeFileSync(
      esmScript,
      `import assert from 'node:assert/strict';
import { SDK, SDKError } from ${JSON.stringify(pkgName)};

const sdk = new SDK({
  apiKey: 'esm-secret-key',
  fetch: async () =>
    new Response(JSON.stringify({ id: 1, name: 'ESM User', email: 'esm@example.com' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
});

assert.equal(sdk.getConfig().apiKey, '[REDACTED]');
const user = await sdk.getUser(1);
assert.equal(user.name, 'ESM User');
assert.equal(new SDKError('oops', 'API_ERROR', 500).code, 'API_ERROR');
`
    );
    run(process.execPath, [esmScript], consumerDir);
    console.log('✓ ESM import consumer check passed');

    // 5. Verify Node CJS require
    const cjsScript = path.join(consumerDir, 'verify-cjs.cjs');
    fs.writeFileSync(
      cjsScript,
      `const assert = require('node:assert/strict');
const { SDK, SDKError } = require(${JSON.stringify(pkgName)});

(async () => {
  const sdk = new SDK({
    apiKey: 'cjs-secret-key',
    fetch: async () =>
      new Response(JSON.stringify({ id: 2, name: 'CJS User', email: 'cjs@example.com' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });

  assert.equal(sdk.getConfig().apiKey, '[REDACTED]');
  const user = await sdk.getUser(2);
  assert.equal(user.name, 'CJS User');
  assert.equal(new SDKError('oops', 'API_ERROR', 500).code, 'API_ERROR');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
`
    );
    run(process.execPath, [cjsScript], consumerDir);
    console.log('✓ CJS require consumer check passed');

    const tsCheckSource = `import {
  SDK,
  SDKError,
  type APIResponse,
  type FetchLike,
  type RedactedSDKConfig,
  type SDKConfig,
  type SDKErrorCode,
  type User,
} from ${JSON.stringify(pkgName)};

const fakeFetch: FetchLike = async () =>
  new Response(JSON.stringify({ id: 1, name: 'Typed', email: 'typed@example.com' }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const config: SDKConfig = {
  apiKey: 'typed-key',
  fetch: fakeFetch,
};

const sdk = new SDK(config);
const redacted: Readonly<RedactedSDKConfig> = sdk.getConfig();
const errCode: SDKErrorCode = new SDKError('fail', 'API_ERROR', 500).code;
const userPromise: Promise<User> = sdk.getUser(1);
const responseCheck: APIResponse<User> = {
  data: { id: 1, name: 'Typed', email: 'typed@example.com' },
  status: 200,
  headers: {},
};

void redacted;
void errCode;
void userPromise;
void responseCheck;
`;

    // 6. Verify TypeScript NodeNext (ESM consumer)
    const nodeNextEsmDir = path.join(consumerDir, 'ts-nodenext-esm');
    fs.mkdirSync(nodeNextEsmDir, { recursive: true });
    fs.writeFileSync(
      path.join(nodeNextEsmDir, 'package.json'),
      JSON.stringify({ type: 'module' })
    );
    fs.writeFileSync(
      path.join(nodeNextEsmDir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          lib: ['ES2022', 'DOM'],
          types: [],
          strict: true,
          noUncheckedIndexedAccess: true,
          noEmit: true,
          skipLibCheck: false,
        },
        include: ['index.ts'],
      })
    );
    fs.writeFileSync(path.join(nodeNextEsmDir, 'index.ts'), tsCheckSource);
    runTsc(['-p', path.join(nodeNextEsmDir, 'tsconfig.json')], consumerDir);
    console.log('✓ TypeScript NodeNext (ESM) consumer check passed');

    // 7. Verify TypeScript NodeNext (CJS consumer)
    const nodeNextCjsDir = path.join(consumerDir, 'ts-nodenext-cjs');
    fs.mkdirSync(nodeNextCjsDir, { recursive: true });
    fs.writeFileSync(
      path.join(nodeNextCjsDir, 'package.json'),
      JSON.stringify({ type: 'commonjs' })
    );
    fs.writeFileSync(
      path.join(nodeNextCjsDir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          lib: ['ES2022', 'DOM'],
          types: [],
          strict: true,
          noUncheckedIndexedAccess: true,
          noEmit: true,
          skipLibCheck: false,
        },
        include: ['index.ts'],
      })
    );
    fs.writeFileSync(path.join(nodeNextCjsDir, 'index.ts'), tsCheckSource);
    runTsc(['-p', path.join(nodeNextCjsDir, 'tsconfig.json')], consumerDir);
    console.log('✓ TypeScript NodeNext (CJS) consumer check passed');

    // 8. Verify TypeScript Bundler resolution
    const bundlerDir = path.join(consumerDir, 'ts-bundler');
    fs.mkdirSync(bundlerDir, { recursive: true });
    fs.writeFileSync(
      path.join(bundlerDir, 'tsconfig.json'),
      JSON.stringify({
        compilerOptions: {
          target: 'ES2022',
          module: 'ESNext',
          moduleResolution: 'Bundler',
          lib: ['ES2022', 'DOM'],
          types: [],
          strict: true,
          noUncheckedIndexedAccess: true,
          noEmit: true,
          skipLibCheck: false,
        },
        include: ['index.ts'],
      })
    );
    fs.writeFileSync(path.join(bundlerDir, 'index.ts'), tsCheckSource);
    runTsc(['-p', path.join(bundlerDir, 'tsconfig.json')], consumerDir);
    console.log('✓ TypeScript Bundler consumer check passed');

    // 9. Verify Worker/browser bundling + Web-API-only execution
    await verifyWorkerBrowserBundle(consumerDir);
    console.log(
      '✓ Worker/browser bundling and zero-polyfill runtime check passed'
    );

    console.log(`\nAll consumer checks passed for ${pkgName}@${pkg.version}.`);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error('Consumer verification failed:', error);
  process.exit(1);
});
