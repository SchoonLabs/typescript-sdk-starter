# Security Policy

## Supported Versions

Security updates are provided for the latest minor release on the `main` branch.

| Version | Supported |
| ------- | --------- |
| `main`  | Yes       |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for suspected security vulnerabilities.

Instead, report vulnerabilities privately using [GitHub Security Advisories](https://github.com/SchoonLabs/typescript-sdk-starter/security/advisories/new).

When reporting an issue, please include:

- A clear description of the vulnerability and potential impact
- Steps to reproduce or a minimal proof of concept
- Affected versions and runtime environments (Node.js, browser, Worker, etc.)

We aim to acknowledge reports within 3 business days and coordinate a fix and disclosure timeline with you.

## Security Hygiene for Derivative SDKs

- Never send API keys to third-party demo endpoints or commit real credentials in `examples/` or `tests/`.
- Keep `getConfig()` and thrown errors redacted so secrets, bearer tokens, and sensitive headers cannot leak into logs.
- Keep CI workflows read-only (`permissions: { contents: read }`) and use OIDC [npm Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) rather than long-lived `NPM_TOKEN` secrets.
