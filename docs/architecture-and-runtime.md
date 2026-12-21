# demoapps Architecture and Runtime

## Repository Role

`demoapps` contains runnable examples that demonstrate expected integration patterns across client and server SDKs.

## Structure

- `client/` - browser/client-side examples
- `server-node/` - Node server examples
- `server-python/` - Python server examples

## Runtime Flow (High Level)

1. A server-side demo obtains/uses credentials and session context.
2. Client-side demo flows open Connect and grant financial accounts via v1 portal links.
3. Demo requests execute broker-domain read/operation methods.
4. Output verifies expected response structure and integration behavior.

## Operational Boundaries

- This repository is for integration examples, not production service ownership.
- Core business/runtime authority remains in API/background/database repositories.

## Tests and coverage gates

CI (`.github/workflows/ci.yml`) enforces a coverage floor per demo; each floor sits just under the measured value and should only go up.

| Demo | Command | Floor |
|---|---|---|
| `client/demo-app` | `npm run test:coverage` (vitest v8; `src/`, App.tsx untested) | stmts 42, branches 34, funcs 51, lines 43 (`vitest.config.ts`) |
| `server-python/demo-app` | `uv run --locked --extra dev pytest --cov` | 88% total incl. branches (`[tool.coverage.report] fail_under`) |
| `server-node/demo-app` | `yarn test:coverage` (vitest v8, `webhook-signature.ts`) | stmts/lines/funcs 90, branches 80 (`vitest.config.ts`) |

The Node webhook tests run the sender-generated vectors in `server-node/demo-app/tests/webhook-signature.vectors.json`, a byte-exact copy of `FinaticORG/.github` `sdk-conformance/webhook-signature.json`; re-copy it when the source changes. Both webhook verifiers accept the comma-separated `sha256=<a>,sha256=<b>` header Finatic sends while a webhook secret is being rotated.
