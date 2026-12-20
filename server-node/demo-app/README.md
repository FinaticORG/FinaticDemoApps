# Finatic Server SDK Node Demo

Node.js demo for `@finatic/server-node`.

## Setup

```bash
corepack yarn install
cp env.example .env
```

Set your API key in `.env`.

`@finatic/server-node` comes from npm (`^1.4.1`); `yarn.lock` pins the exact version.

## Staging Override

Use staging by setting:

```bash
FINATIC_API_URL=https://api-staging.finatic.dev
```

## Run

```bash
corepack yarn dev
```

Webhook receiver (needs `FINATIC_WEBHOOK_SECRET`; listens on 127.0.0.1:4000 unless
`FINATIC_WEBHOOK_HOST` / `FINATIC_WEBHOOK_PORT` are set):

```bash
corepack yarn webhooks:dev
```

Finatic signs the raw body only and redelivers failed events unchanged, so a
receiver must not reject events by age. Treat delivery as at-least-once and
skip event ids you have already processed.

## Related Testing App

For integrated testing flows, see `../../../testing/FinaticTester`.
