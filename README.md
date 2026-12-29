# TypeScript SDK Starter

[![CI](https://github.com/SchoonLabs/typescript-sdk-starter/actions/workflows/ci.yml/badge.svg)](https://github.com/SchoonLabs/typescript-sdk-starter/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

A modern, runtime-portable TypeScript SDK starter template with strict type checking, dual ESM/CommonJS distribution, offline examples, and clean-room tarball consumer verification.

## Features

- **[tsdown](https://tsdown.dev/)** powered by Rolldown for fast, neutral-platform dual ESM + CJS bundling and per-format `.d.ts` / `.d.cts` declarations
- **[Vitest](https://vitest.dev/) + `@vitest/coverage-v8`** for fast offline unit testing and v8 coverage reporting
- **Strict TypeScript** (`strict`, `noUncheckedIndexedAccess`, `isolatedModules`, `verbatimModuleSyntax`) covering `src/`, `tests/`, and `examples/`
- **ESLint + Prettier** with `format:check` enforced across source, tests, examples, and scripts
- **Portable across runtimes** — verified for Node.js, modern browsers, and edge/Worker bundles with zero Node.js polyfills
- **Safe by default** — pluggable `fetch` transport, RFC 2606 example default URL, offline fake transport for examples, and redacted config/errors
- **Clean-room consumer tests** (`pnpm run test:consumers`) verifying a real `npm pack` tarball across ESM `import`, CJS `require`, TypeScript `NodeNext` (ESM & CJS), TypeScript `Bundler`, and Worker/browser bundling
- **Hardened CI & Opt-in Trusted Publishing** — read-only CI permissions across Node 22/24/26 and an opt-in OIDC release workflow with no long-lived `NPM_TOKEN`

## Supported Runtimes

| Environment               | Support                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| Node.js (consumers)       | `>= 22.0.0` (tested on Node 22, 24, and 26 LTS lines in CI)                                       |
| Node.js (local build/dev) | `^22.18.0 \|\| ^24.11.0 \|\| >=26.0.0` (required by `tsdown`); `.node-version` pins `22.22.3`     |
| Package manager           | Pinned via `packageManager` in `package.json` (Corepack / pnpm)                                   |
| Browsers & Edge / Workers | Any ES2022 environment with standard `fetch`, `Headers`, `Response`, `URL`, and `AbortController` |

## Rename Checklist (Using This Template)

When creating a new SDK from this template, complete these steps:

1. **Create your repository** via GitHub "Use this template" or a fresh clone.
2. **Update `package.json`**:
   - Set `name`, `version`, `description`, `author`, `keywords`, `repository`, `bugs`, and `homepage`.
3. **Update documentation & metadata**:
   - Replace `SchoonLabs/typescript-sdk-starter` and `typescript-sdk-starter` in `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, and `CHANGELOG.md`.
   - Update copyright holder/year in `LICENSE` if applicable.
4. **Replace starter code**:
   - Replace the example `SDK` client in `src/index.ts`, tests in `tests/index.test.ts`, and offline examples in `examples/`.
   - Update `scripts/test-consumers.mjs` assertions to exercise your SDK's public exports (package name is read dynamically from `package.json`).
5. **Configure release workflow (optional)**:
   - Configure [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) for your repository, create the `npm` GitHub Environment, and update `.github/workflows/release.yml`.
6. **Verify everything from scratch**:
   ```bash
   pnpm install --frozen-lockfile
   pnpm run format:check
   pnpm run lint
   pnpm run typecheck
   pnpm run test:coverage
   pnpm run build
   pnpm run test:examples
   pnpm run test:consumers
   npm pack --dry-run
   ```

## Quick Start

```bash
# Install dependencies (Corepack activates the pinned pnpm version automatically)
pnpm install --frozen-lockfile

# Run unit tests
pnpm test

# Run tests with v8 coverage
pnpm test:coverage

# Build ESM, CJS, and type declarations
pnpm build

# Run offline examples
pnpm run test:examples

# Pack a tarball and verify ESM, CJS, TS, and Worker/browser consumers
pnpm run test:consumers

# Type check, lint, and verify formatting
pnpm typecheck
pnpm lint
pnpm run format:check
```

## Installation

Once your derived package is published to npm:

```bash
# pnpm
pnpm add typescript-sdk-starter

# npm
npm install typescript-sdk-starter
```

## Usage

### Basic Usage (Offline Fake Transport or Custom `fetch`)

```typescript
import { SDK } from 'typescript-sdk-starter';

const sdk = new SDK({
  apiKey: 'your-api-key',
  baseURL: 'https://api.example.com', // optional (defaults to https://api.example.com)
  timeout: 5000, // optional, in milliseconds
  // fetch: customFetch, // optional: inject a fake or custom transport
});

const user = await sdk.getUser(1);
const users = await sdk.listUsers();
const created = await sdk.createUser({
  name: 'Jane Doe',
  email: 'jane@example.com',
});
await sdk.updateUser(created.id, { name: 'Jane Smith' });
await sdk.deleteUser(created.id);
```

### Safe Redacted Config and Error Handling

`sdk.getConfig()` always redacts `apiKey` and sensitive headers (`Authorization`, `X-API-Key`, tokens, cookies, etc.). `SDKError` messages also redact configured secrets, `Bearer`/`Basic` tokens, and sensitive query parameters.

```typescript
import { SDK, SDKError } from 'typescript-sdk-starter';

const sdk = new SDK({
  apiKey: 'secret-key',
  baseURL: 'https://api.example.com',
});

console.log(sdk.getConfig());
// { apiKey: '[REDACTED]', baseURL: 'https://api.example.com', timeout: 5000, headers: {}, hasCustomFetch: false }

try {
  await sdk.getUser(999);
} catch (error) {
  if (error instanceof SDKError) {
    console.error(error.toJSON());
  }
}
```

### ESM and CommonJS

```javascript
// ESM
import { SDK, SDKError } from 'typescript-sdk-starter';

// CommonJS
const { SDK, SDKError } = require('typescript-sdk-starter');
```

### Running Offline Examples

Both included examples use an in-memory fake transport (`examples/fake-transport.ts`) and make zero live network requests:

```bash
# Run both examples
pnpm run test:examples

# Or run individually
pnpm exec tsx examples/basic.ts
pnpm exec tsx examples/advanced.ts
```

## API Overview

- **`SDK`**: Example API client with `getConfig()`, `getUser(id)`, `listUsers()`, `createUser(user)`, `updateUser(id, user)`, and `deleteUser(id)`.
- **`SDKError`**: Typed error class with `code: SDKErrorCode`, optional `statusCode`, and safe `toJSON()`.
- **Exported Types**: `SDKConfig`, `RedactedSDKConfig`, `FetchLike`, `SDKErrorCode`, `APIResponse<T>`, `User`.

## Project Structure

```text
typescript-sdk-starter/
├── .github/workflows/
│   ├── ci.yml                # Multi-Node verification CI (read-only permissions)
│   └── release.yml           # Opt-in npm Trusted Publishing workflow (OIDC)
├── src/
│   └── index.ts              # Public SDK entry point
├── tests/
│   └── index.test.ts         # Offline unit tests
├── examples/
│   ├── fake-transport.ts     # In-memory offline fetch transport
│   ├── basic.ts              # Basic offline usage example
│   └── advanced.ts           # Redacted config, CRUD, and error handling example
├── scripts/
│   └── test-consumers.mjs    # Clean-room tarball consumer verification
├── dist/                     # Generated ESM, CJS, .d.ts, and .d.cts output
├── CHANGELOG.md
├── CONTRIBUTING.md
├── SECURITY.md
├── tsdown.config.ts
├── tsconfig.json
├── eslint.config.js
└── vitest.config.ts
```

## Scripts

- `pnpm build` — Build ESM (`dist/index.js`), CJS (`dist/index.cjs`), and per-format declarations (`dist/index.d.ts`, `dist/index.d.cts`) and verify outputs
- `pnpm dev` — Rebuild on change with `tsdown --watch`
- `pnpm test` — Run unit tests once
- `pnpm test:watch` — Run unit tests in watch mode
- `pnpm test:coverage` — Run unit tests with v8 coverage report
- `pnpm run test:examples` — Execute offline examples via `tsx`
- `pnpm run test:consumers` — Pack a tarball and test it in a clean temporary consumer outside the repo
- `pnpm typecheck` — Run `tsc --noEmit` across `src/`, `tests/`, and `examples/`
- `pnpm lint` / `pnpm lint:fix` — Run ESLint
- `pnpm format` / `pnpm run format:check` — Format or check formatting with Prettier
- `pnpm clean` — Remove `dist/`

## Publishing Derived Packages

This template is **not** auto-published. For packages derived from this template, prefer [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) via GitHub Actions OIDC (see `.github/workflows/release.yml`) instead of long-lived `NPM_TOKEN` secrets.

Before publishing a derived package:

1. Run the full verification sequence and inspect `npm pack --dry-run`.
2. Update `package.json` version and `CHANGELOG.md`.
3. Configure Trusted Publishing on npmjs.com for your repository, `release.yml`, and `npm` environment, then dispatch the `Release` workflow.

## Security

See [SECURITY.md](SECURITY.md) for vulnerability reporting instructions.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and guidelines.

## License

MIT © [SchoonLabs](https://github.com/SchoonLabs)
