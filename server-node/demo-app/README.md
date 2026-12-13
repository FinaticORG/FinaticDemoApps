# Finatic Server SDK Node Demo

Node.js demo for `@finatic/server-node`.

## Setup

```bash
npm install
cp env.example .env
```

Set your API key in `.env`.

### Reproduce the local SDK Yarn snapshot

`yarn.lock` binds the actual SDK files, not just its version. Its input is a
source archive of the CI-pinned Node SDK commit
`6e6ee1357018e5a3a7042eda73f6c5b8a5c57403`, plus the JavaScript and declarations
from that commit's `npm ci && npm run build`. Keep `.git` and `node_modules`
outside the snapshot: Yarn's directory `file:` dependency copies those too.
Do not use an unbuilt SDK, a published tarball, or a mutable SDK checkout to
refresh this entry.

From the DemoApps repository root, with the SDK repository cloned separately:

```bash
SDK_SOURCE=/absolute/path/to/FinaticServerSDK-Node
SDK_REF=6e6ee1357018e5a3a7042eda73f6c5b8a5c57403
SDK_INPUT="$(cd .. && pwd)/SDKs/Server/FinaticServerSDK-Node"
# SDK_INPUT must be a new, disposable directory.
mkdir -p "$(dirname "$SDK_INPUT")"
mkdir "$SDK_INPUT"
git -C "$SDK_SOURCE" archive "$SDK_REF" | tar -x -C "$SDK_INPUT"
(cd "$SDK_INPUT" && npm ci && npm run build)
# Preserve build dependencies outside the file: snapshot.
mv "$SDK_INPUT/node_modules" "$SDK_INPUT.build-node_modules"
cd server-node/demo-app
corepack yarn@4.9.4 install --immutable
corepack yarn@4.9.4 build
test -s dist/index.js
corepack yarn@4.9.4 clean
test ! -e dist
```

The pinned built source snapshot resolves to `hash=76569b` with Yarn 4.9.4.
Only deliberately updating the pinned SDK input should require regenerating
its lock entry; ordinary validation must retain `--immutable`.

## Staging Override

Use staging by setting:

```bash
FINATIC_API_URL=https://api-staging.finatic.dev
```

## Run

```bash
npm run dev
```

API mode:

```bash
npm run api:dev
```

## Related Testing App

For integrated testing flows, see `../../../testing/FinaticTester`.
