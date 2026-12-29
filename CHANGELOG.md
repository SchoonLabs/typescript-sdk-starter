# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Explicit dual-package ESM (`dist/index.js`, `dist/index.d.ts`) and CJS (`dist/index.cjs`, `dist/index.d.cts`) export map.
- Clean-room consumer verification (`pnpm run test:consumers`) testing `npm pack` tarballs across ESM `import`, CJS `require`, TypeScript `NodeNext` (ESM & CJS), TypeScript `Bundler`, and Worker/browser bundling with zero Node polyfills.
- Offline fake transport for examples (`examples/fake-transport.ts`) and `pnpm run test:examples`.
- Secret redaction in `SDK.getConfig()` and `SDKError` messages.
- `@vitest/coverage-v8` for v8 coverage reporting, `pnpm run format:check`, `SECURITY.md`, and an opt-in OIDC npm Trusted Publishing workflow (`.github/workflows/release.yml`).

### Changed

- Migrated bundler from `tsup` to `tsdown` (`platform: 'neutral'`, `sourcemap: false`).
- Updated minimum supported Node.js floor to `>=22.0.0` (tested on Node 22, 24, and 26 in CI) and pinned `pnpm` via `packageManager`.
- Enabled `noUncheckedIndexedAccess`, `isolatedModules`, and `verbatimModuleSyntax`, and included `examples/` in both TypeScript and ESLint checks.
- Replaced the default public example base URL (`jsonplaceholder.typicode.com`) with the RFC 2606 example domain (`https://api.example.com`) and added pluggable `config.fetch`.
- Hardened CI with explicit read-only permissions (`contents: read`).

## [0.0.1] - 2025-01-01

### Added

- Initial TypeScript SDK starter template with dual ESM/CJS output, Vitest, ESLint, Prettier, and GitHub Actions CI.
