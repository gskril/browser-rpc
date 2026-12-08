# browser-rpc

Local RPC proxy that intercepts Ethereum transactions from dev tools (Foundry, Hardhat, viem scripts) and routes them to a browser wallet for signing, so no private keys live in `.env` files.

Bun monorepo: `packages/server` (the published `browser-rpc` CLI, Hono), `packages/web` (React + wagmi UI, private), `packages/scripts` (test scripts, private).

## Commands

```bash
bun install
bun run build:web     # build UI and copy it into packages/server/web-dist (server needs this)
bun run dev:server -- --rpc https://mainnet.base.org --from 0xYourWalletAddress
bun run packages/scripts/src/transfer.ts   # end-to-end test against localhost:8545
bun run build         # what CI runs (build:web + build:server)
bun run format        # prettier; run after significant changes
```

## How it works

- One port (default 8545) serves the RPC endpoint (`POST /`) and the web UI (`GET /*`).
- Intercepted methods (see `packages/server/src/rpc/methods.ts`) are parked in an in-memory store; the HTTP request stays open until the UI calls `/api/complete/{id}`. Everything else passes through to `--rpc`.
- The wallet sends the transaction through the proxy itself (`http('/')`), not directly upstream.
- `--from` is returned for `eth_accounts`/`eth_requestAccounts`. Hardhat requires it, and it must match the browser wallet (the UI warns on mismatch).
- The UI derives the chain from the proxy's `eth_chainId` at startup; there are no hardcoded chains. It blocks execution on chain mismatch.
- The server never handles private keys. Keep it that way.

## Conventions

- UI style: sharp edges (no border-radius), monospace for addresses/data, light/dark via `prefers-color-scheme`, theme variables in `packages/web/src/index.css`.
- Only `packages/server` is published. Releases go out via a GitHub release, which triggers `.github/workflows/publish.yml`. `web-dist` is gitignored but shipped in the npm tarball.
