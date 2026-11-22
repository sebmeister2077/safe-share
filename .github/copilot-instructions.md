# Copilot instructions — safe-file-share

Read [AGENTS.md](../AGENTS.md) at the repo root before making changes; it is the canonical guide (repo map, verified commands, how a transfer works, security invariants, deployment facts, gotchas). Architecture docs are indexed in [docs/README.md](../docs/README.md). Path-specific rules are in `.github/instructions/`.

Essentials (details in AGENTS.md):

- Monorepo: `backend/` (NestJS + Socket.IO signalling/relay, in-memory) and `client/` (Qwik City SSR). No root package.json — run commands inside each package.
- Tests: client `npm test` (Vitest), backend `npx jest --runInBand`. Type-check: client `npm run build.types`, backend `npm run build`. Lint client with `npx eslint "src/**/*.ts*"` (the npm script ignores failures).
- The server must never be able to read or forge a transfer. Don't weaken: room/role checks in `backend/src/gateway/gateway.ts`, join-code enforcement, the receiver-key MAC (`client/src/utils/encryption/receiverAuth.ts`), mandatory multi-algorithm signatures (every signer must verify; fingerprint covers all signing keys) with room/keys binding (`client/src/utils/transport/payload.ts`), octet-stream file downloads, the nonce CSP (`client/src/routes/plugin@security-headers.ts`), the `CLIENT_URL` origin allow-list and `CLIENT_IP_HEADER` IP resolution.
- `SocketEventTypes` and `transportLimits` are duplicated in client and backend — change both together, and ship wire-format changes in backend and client together.
- Never log secrets, plaintext, join codes, the `#k` link secret or raw room ids.
- When you change an architectural fact, command or invariant, update AGENTS.md and the relevant `docs/` file in the same change.
