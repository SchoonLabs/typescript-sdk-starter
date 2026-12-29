# Contributing to TypeScript SDK Starter

Thank you for your interest in contributing! This guide covers local setup, code quality checks, and release hygiene for this template repository.

## Prerequisites

- **Node.js**: `>= 22.0.0` consumer floor; `^22.18.0 || ^24.11.0 || >=26.0.0` for local builds with `tsdown`. `.node-version` pins `22.22.3` for `fnm`, `mise`, or `asdf`; if you use `nvm` (which reads `.nvmrc`, not `.node-version`), run `nvm install "$(cat .node-version)"`.
- **pnpm**: Pinned via `packageManager` in `package.json`. On Node.js 22–24, run `corepack enable` so Corepack automatically activates the exact version. Node.js 25+ no longer bundles Corepack—either install userland Corepack first (`npm install -g corepack && corepack enable`) or install the pinned `pnpm` version directly (e.g. `npm install -g pnpm@10.34.10`).

## Initial Setup

1. Clone the repository:

   ```bash
   git clone https://github.com/SchoonLabs/typescript-sdk-starter.git
   cd typescript-sdk-starter
   ```

2. Install dependencies with the frozen lockfile:

   ```bash
   pnpm install --frozen-lockfile
   ```

3. Run the verification suite:

   ```bash
   pnpm run format:check
   pnpm run lint
   pnpm run typecheck
   pnpm run test:coverage
   pnpm run build
   pnpm run test:examples
   pnpm run test:consumers
   npm pack --dry-run
   ```

## Development Workflow

### Testing

- All unit tests and examples must stay **100% offline**. Inject a fake `fetch` transport rather than hitting live third-party endpoints.
- Keep secrets out of tests, examples, config snapshots, and error messages.

```bash
pnpm test              # Run unit tests once
pnpm test:watch        # Watch mode
pnpm test:coverage     # Run tests with v8 coverage
pnpm run test:examples # Run offline examples via tsx
pnpm run test:consumers # Verify packed tarball in a clean consumer outside the repo
```

### Building & Distribution

The build uses `tsdown` (`tsdown.config.ts`) targeting ES2022 with `platform: 'neutral'`, emitting:

- `dist/index.js` + `dist/index.d.ts` (ESM)
- `dist/index.cjs` + `dist/index.d.cts` (CommonJS)

`postbuild` verifies all four outputs exist and are non-empty. Source maps are disabled for published dist artifacts so tarballs remain lean and free of local paths.

```bash
pnpm clean
pnpm build
pnpm dev # Watch mode
```

### Code Quality

TypeScript strict mode is enabled with `noUncheckedIndexedAccess`, `isolatedModules`, and `verbatimModuleSyntax`. Both TypeScript and ESLint cover `src/`, `tests/`, and `examples/`.

```bash
pnpm typecheck
pnpm lint
pnpm lint:fix
pnpm run format:check
pnpm format
```

## Release Hygiene

- Do **not** publish the template repository itself to npm.
- For derived packages, use the opt-in OIDC workflow in `.github/workflows/release.yml` with [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) rather than long-lived `NPM_TOKEN` secrets.
- Always inspect `npm pack --dry-run` and run `pnpm run test:consumers` before releasing.
- Document user-facing changes in [CHANGELOG.md](CHANGELOG.md).

## Need Help?

- Review the [README](README.md)
- Check existing [issues](https://github.com/SchoonLabs/typescript-sdk-starter/issues)
- For security issues, follow [SECURITY.md](SECURITY.md)

## License

By contributing, you agree that your contributions will be licensed under the MIT License.
