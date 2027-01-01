# AGENTS.md — guide for AI coding agents

This is the single source of truth for any LLM agent (GitHub Copilot, Claude, etc.) working in this repo. Read it before changing code. `CLAUDE.md` and `.github/copilot-instructions.md` point here; path-specific rules live in `.github/instructions/`. **Keep this file current** — if you change an architectural fact, command, or invariant listed here, update it (and the matching doc in `docs/`) in the same change.

## What this project is

**safeshare** (repo `safe-file-share`) sends a secret (text ≤ 1 MB via relay, files ≤ 100 MB via WebRTC) from one browser tab to another, end-to-end encrypted with a cascade of post-quantum algorithms. Two roles: a **sender** (`/share/<roomId>`) and a **receiver** (`/receive/<roomId>?…#k=…`). A NestJS Socket.IO server brokers rooms, the public-key handshake and WebRTC signalling, and relays ciphertext when peer-to-peer fails. **The server must never be able to read or forge a transfer** — most design decisions follow from that.

## Repository map

```
backend/                     NestJS 11 + Socket.IO 4 signalling/relay server (in-memory, no DB)
  src/main.ts                HTTP bootstrap, CORS via constants/origins.ts, the only JSON body parser (CSP reports, 32 KB)
  src/app.controller.ts      GET /health (Fly http check)
  src/csp-report/            POST /csp-report: sanitizes CSP violation reports (no query/room ids/IPs), rate-limits per IP,
                             hourly digest by SMTP (SMTP_URL secret) to CSP_REPORT_EMAIL_TO, else logged
  src/common/client-ip.ts    resolveClientIp — shared by the gateway and HTTP endpoints
  src/analytics/             hourly anonymous usage totals to PostHog (server-side only; off without POSTHOG_PROJECT_TOKEN);
                             scripts/posthog-dashboard.mjs creates the PostHog charts (run by hand)
  src/gateway/gateway.ts     ALL socket events: rooms, join codes, key handshake relay, WebRTC signalling, relay
  src/gateway/abuse-control.service.ts   per-IP / per-event rate limits, room caps, client-IP resolution
  src/constants/             abuse.ts (limits), origins.ts (CLIENT_URL allow-list), cspReport.ts (report caps), analytics.ts (allowed totals), transportLimits.ts, time.ts
  src/enums/SocketEventTypes.ts          event names — MUST mirror client/src/enums/SocketEventTypes.ts
  fly.toml                   Fly.io deploy config (env: CLIENT_URL, CLIENT_IP_HEADER, CSP_REPORT_EMAIL_TO, POSTHOG_HOST; /health check)
client/                      Qwik + Qwik City (SSR) + Vite + Tailwind
  src/routes/share/index.tsx              GET /share → 302 to a fresh /share/<id> (no-store); link here, never to a baked-in id
  src/routes/share/[roomId]/index.tsx     sender page (room setup, key request, encrypt, send)
  src/routes/receive/[roomId]/index.tsx   receiver page (link parsing, keygen, verify, decrypt)
  src/routes/plugin@security-headers.ts   per-request CSP nonce + HSTS etc. for every SSR response
  src/global.css             design tokens (CSS variables) — tailwind.config.js maps onto them
  src/styles/room.css        styles shared by the share and receive pages
  src/components/layout/     header, footer, logo; src/constants/links.ts holds the public repo/docs URLs and CONTACT_EMAIL
  src/routes/privacy/, terms/ GDPR privacy policy and terms of use (src/components/legal/LegalPage.tsx) — keep in sync
                             with what the app processes and which providers it uses (Fly.io, Vercel, Cloudflare + its STUN, PostHog)
  src/utils/encryption/      encryptData / decryptData (KEM cascade), kemCombiner (HKDF), prepareKeyGens,
                             signatures (detached sign/verify for every signature scheme),
                             handlePrepareEncription (sender key request), receiverAuth (link secret + MAC),
                             cryptoLazy (lazy imports of every PQC lib), selfTest (pre-send KEM self-test)
  src/utils/transport/       payload.ts (wire format, multi-signature envelope, identity fingerprint, file-meta validation),
                             webrtc.ts (per-receiver peers), socketUrl.ts
  src/utils/securityHeaders.ts            CSP / header builder used by the plugin (report-uri + report-to → API /csp-report)
  src/utils/browserSupport.ts             feature check run first by both room pages (blocks on missing Web Crypto/WASM/storage;
                                          without WebRTC only the text relay works)
  src/utils/seo.ts           canonical URL (origin + path only) and Open Graph/Twitter tags, rendered by components/router-head
  src/constants/             transportLimits.ts (mirrors backend), time.ts (keyExchangeTimeoutMs)
  src/enums/                 encryptionTypes, encryptionDuration (encryption + authentication tiers),
                             encryptionFamilies (family/purpose/disabled metadata for the share page), SocketEventTypes
  vercel.json, public/_headers            static-asset headers only (see "Deployment")
docs/                        architecture docs — index in docs/README.md
.github/workflows/           ci.yml (PR/main checks), main_sfs-dev-api.yml (backend deploy to Fly)
LICENSE                      AGPL-3.0-only (both package.json files declare it)
SECURITY.md                  vulnerability reporting policy; client/public/.well-known/security.txt (RFC 9116) points to it
```

## Commands (verified)

Run from the package directory. Node 20+ (CI uses 20). Windows/PowerShell is the primary dev environment.

| Task | Client (`client/`) | Backend (`backend/`) |
| --- | --- | --- |
| Install | `npm ci` | `npm ci` |
| Dev server | `npm run dev` (Vite SSR, :5173 — **no CSP in dev**) | `npm run start:dev` (:3000) |
| Type-check | `npm run build.types` | `npm run build` |
| Unit tests | `npm test` (Vitest, `src/**/*.test.ts`) | `npx jest --runInBand` (`src/**/*.spec.ts`) |
| Browser E2E | `npm run test.e2e` (Playwright, `e2e/*.spec.ts`; builds the preview + starts the backend itself; reuses servers already on :3000/:4173) | — |
| Lint | `npx eslint "src/**/*.ts*"` (`npm run lint` swallows errors) | `npm run lint` (auto-fixes) |
| Prod-like build | `npm run build.client` then `npm run build.preview`, serve with `npx vite preview --port 4173` | `npm run build` then `node dist/main.js` |
| Dependency audit | `npm audit --omit=dev --audit-level=high` | same |

End-to-end check (what CI can't do): run the backend with `CLIENT_URL=http://localhost:4173` and the client preview on 4173 (`client/.env` has `PUBLIC_API_URL=http://localhost:3000`), open `/share/<id>` and the generated receive link in two tabs. The preview build runs the security-headers plugin, so it is the only local way to test the CSP. Details: [docs/development.md](docs/development.md).

## How a transfer works (short version)

1. Sender opens `/share/<roomId>`: emits `CreateRoom`, registers a join **code** (`CreateRoomCode`, 5-minute TTL, auto-rotated), builds a **signing identity** — one keypair per signature scheme in the chosen authentication tier (Dilithium always; Falcon, MAYO, superDilithium, SPHINCS+, superSPHINCS by tier), persisted with the tier per room in `sessionStorage` — and a 32-byte **link secret**. The fingerprint is a SHA-256 prefix over all signers' public keys.
2. Share link = `/receive/<roomId>?code=<code>&fp=<fingerprint>|fp-mode=numeric|alpha#k=<linkSecret>`. The `#k` fragment never reaches any server.
3. Receiver validates the link (fails closed), moves `code`/`#k` from the URL into `sessionStorage`, emits `JoinRoom { roomId, code }`. Invalid/expired code → `JoinRejected`.
4. Sender creates one WebRTC peer per receiver (offers addressed with `to`), then on Send: `RequestPublicRequestKey { encryptionTypes, nonce }`.
5. Receiver generates KEM keypairs, replies `SendPublicRequestKey { keys, mac }` where `mac = HMAC(linkSecret, roomId‖nonce‖keys)`. Sender ignores bundles whose MAC fails.
6. Sender cascade-encrypts with KEMs only (combined via HKDF), signs `{roomId, keysDigest, payload}` with **every** key in its identity, sends over the authenticated receiver's data channel (or the relay for text ≤ 1 MB).
7. Receiver checks the signer set against the pinned fingerprint, requires every signature to verify, checks room + its own keys digest, decrypts, drops its private keys.

Full detail: [docs/text-flow.md](docs/text-flow.md), [docs/file-flow.md](docs/file-flow.md), [docs/security-model.md](docs/security-model.md).

## Security invariants — do not break

These were established by a security audit; each has a test or was verified end-to-end. If a change must touch one, say so explicitly and update the tests and [docs/security-model.md](docs/security-model.md).

1. **Never trust a client-supplied `roomId` on the server.** Relay handlers resolve the caller's own room and role via `requireSenderRoom` / `requireReceiverRoom` and emit only there. Sender-only: `SendRoom`, `RequestPublicRequestKey`, `SendStarted`, `SendCompleted`, `SendAborted`, `WebRtcOffer`. Receiver-only: `SendPublicRequestKey`, `KeygenProgress`, `WebRtcAnswer`. (`gateway.spec.ts`)
2. **Join requires a valid code.** Unadmitted sockets never enter the socket.io room channel; early receivers are parked in `pendingJoins`. (`gateway.spec.ts`)
3. **Receiver keys must be MAC-authenticated** with the link's `#k` secret before the sender encrypts to them; the secret must stay in the URL fragment / `sessionStorage` and never be sent to the server. (`receiverAuth.test.ts`)
4. **Every transfer is signed; there is no unsigned mode.** Every key in the sender's identity signs, the fingerprint covers the whole signer set, and the receiver requires all signatures (and Dilithium among them). Receivers reject unsigned payloads (`downgrade`), stripped/swapped signers (`fingerprint-mismatch`), any bad signature (`signature-invalid`), payloads for another room (`wrong-room`) or another receiver's keys (`wrong-recipient`), and links without `fp`/`fp-mode`. (`payload.test.ts`)
5. **Received files are saved as `application/octet-stream`**, never with the sender's MIME type (blob URLs inherit the app origin → XSS). File metadata goes through `validateFileMeta` before any allocation; chunks must match `expectedChunkLength`. The file's name and type travel **inside** the cascade (`encodeFileHeader` / `decodeFilePlaintext`), never in the signed-but-unencrypted `file-meta`.
6. **CSP: scripts run only with the per-request nonce** (`'strict-dynamic'`). Never add `'unsafe-eval'`, inline event-handler attributes, or un-nonced `<script>`; inline scripts must use `useServerData('nonce')`. New network origins go in `utils/securityHeaders.ts` (`connect-src`). (`securityHeaders.test.ts`)
7. **Origins and client IPs:** backend accepts browser origins only from `CLIENT_URL` (HTTP CORS *and* WebSocket `allowRequest`); per-IP limits use `CLIENT_IP_HEADER` (`Fly-Client-IP` in prod) or the right-most `X-Forwarded-For` hop — never the left-most. (`abuse-control.service.spec.ts`)
8. **Never log secrets, raw room ids or client IPs** (room ids are join credentials; use `logId()` in the gateway; IPs are personal data and stay in memory for rate limits only). Never log plaintext, keys, codes or the link secret. CSP violation reports pass through `parseCspReports`, which drops query strings, room ids, foreign URL paths, script samples and IPs before anything is logged or mailed. (`abuse-control.service.spec.ts`, `csp-report.spec.ts`)
9. **Private keys never leave the receiver** and are discarded after a successful decrypt; each Send requests fresh keys.
10. **Analytics are server-side totals only.** `AnalyticsService` accepts fixed event names, and client-reported values only pick a whitelisted label (encryption tier, text/file, p2p/relay); never ids, IPs, sizes or client-supplied strings. No analytics code, cookies or PostHog origin in the client. New totals go in `constants/analytics.ts` **and** `/privacy`. (`analytics.spec.ts`)

## Conventions

- **Style:** Prettier — 4 spaces, single quotes, semicolons, trailing commas, width 140. Comment only what needs explaining (the *why*), not what the code says.
- **Shared contracts are duplicated by hand** and must change together: `SocketEventTypes` (client ↔ backend), `transportLimits` (client ↔ backend), socket payload shapes (gateway ↔ share/receive pages). Update `docs/room-lifecycle.md` when events change.
- **Backend:** imports use the `src/...` path alias (jest maps it via `moduleNameMapper`). Gateway handlers call `abuseControl.consume(...)` first, then resolve room/role. Event-name rate limits live in `constants/abuse.ts`.
- **Qwik client:** browser-only work goes in `useVisibleTask$`; non-serializable objects (sockets, keys, RTCPeerConnections, Files) go in stores via `noSerialize`; event handlers/closures passed across components are `$()`. Register socket listeners **before** emitting. Crypto libraries are only loaded through `utils/encryption/cryptoLazy.ts` (dynamic imports keep them out of SSR).
- **Styling:** "refined dark" theme with an emerald accent. Colours, radii and type sizes are CSS variables in `client/src/global.css`; Tailwind classes (`bg-bg-card`, `border-line`, `text-fg-secondary`, `text-accent-text`…) resolve to the same variables. Never hard-code colours, and keep muted/inactive text at WCAG AA contrast (use colour, not opacity). Fonts are self-hosted via `@fontsource-variable/*` (CSP `font-src 'self'`). Qwik's automatic font preloading is off (`disableFontPreload` in `vite.config.ts`, it preloaded every subset); `router-head.tsx` preloads only the Inter Latin file.
- **Head / SEO:** page titles and descriptions come from each route's `head` export; `router-head.tsx` adds canonical, Open Graph and Twitter tags via `utils/seo.ts`. Canonical and `og:url` must never include the query or fragment (the receive link carries the join code and `#k` there). Room pages stay `noindex`, and `public/robots.txt` disallows `/share` and `/receive/`. Never render a `/share/<id>` href in SSR HTML: crawlers that render JS follow it and open real rooms (this inflated `rooms_created`), and cached pages would give visitors the same id. Link to `/share` with `rel="nofollow"`, or navigate in an `onClick$`.
- **Wire format changes** (`packForWire`/`unpackFromWire`, `receiverAuth` MAC input, `CreateRoomCode`/`JoinRoom` payloads) break interoperability between deployed backend and client — ship backend and client together and call it out.
- **Tests:** add focused tests next to the code (`*.test.ts` client, `*.spec.ts` backend) for new behaviour; prefer real crypto (Dilithium runs fine under Vitest/Node).

## Deployment

- **Backend:** Fly.io app `sahe-file-share` (`https://sahe-file-share.fly.dev`), deployed by `.github/workflows/main_sfs-dev-api.yml` on pushes to `main` touching `backend/**`. Env in `backend/fly.toml`: `NODE_ENV=production`, `CLIENT_URL=https://safeshare.live`, `CLIENT_IP_HEADER=Fly-Client-IP`, `CSP_REPORT_EMAIL_TO=security@safeshare.live`; secrets `SMTP_URL` (and optional `SMTP_FROM`) enable the CSP digest email — without them, or with `CSP_REPORT_EMAIL_ENABLED=false`, the digest is only logged (free Cloudflare SMTP setup: `docs/development.md#csp-digest-email`). `POSTHOG_HOST` (EU) plus the secret `POSTHOG_PROJECT_TOKEN` enable the hourly usage totals; the PostHog project is shared with another app, so keep the `safeshare_` event prefix (`docs/development.md#usage-analytics`). Fly restarts the machine when `GET /health` fails. In production an unset `CLIENT_URL` rejects all browser origins. **Fly secrets override `fly.toml` `[env]`:** a stale `CLIENT_URL` secret once made production reject `https://safeshare.live` (socket.io answers `{"code":4,"message":"Forbidden"}`, which the browser reports as a missing `Access-Control-Allow-Origin`). The backend logs `Allowed browser origins: …` at startup; check `fly logs` / `fly secrets list` first.
- **Client:** production domain `https://safeshare.live`, server-rendered. The owner confirms deploys are automated via **Vercel** (git integration; its build settings live in the Vercel project, not in this repo). Responses still arrive through Cloudflare (`Server: cloudflare`, no `x-vercel-id`), and `client/package.json` also carries a Cloudflare Pages build (`adapters/cloudflare-pages`, `npm run deploy` → `wrangler pages deploy`; the Vercel Edge adapter was removed in commit `3d99b0d`). Consequences: don't rely on `vercel.json` / `public/_headers` for SSR responses — security headers for HTML come from `routes/plugin@security-headers.ts`; after adding static files outside the `public/` root (e.g. `.well-known/`), check they are served live. Ask the owner before changing build/deploy config.
- **CI:** `.github/workflows/ci.yml` runs audit, type-check, lint, tests and build for both packages, plus a Playwright `e2e` job (share → receive text transfer on the preview build, fails on CSP violations), on PRs and `main`. Actions are pinned to commit SHAs; Dependabot is disabled (no `.github/dependabot.yml`), so npm deps and action SHAs are bumped by hand.

## Gotchas (learned the hard way)

- **PowerShell → Python/Node pipes mangle non-ASCII** (em dashes, `…`, `→` become `?`). When scripting edits on Windows, write the script to a UTF-8 file and run it, or use the editor tools; then grep the diff for stray `?`.
- Files are stored LF in git and checked out CRLF on Windows; that's expected.
- `vite dev` has no CSP and different timing; reproduce security/hydration issues with the **preview build**.
- Vite inlines small assets as `data:` URIs, which the CSP blocks for fonts; `build.assetsInlineLimit` in `client/vite.config.ts` keeps font files external — don't relax `font-src` instead.
- The first signature verification in a tab loads the Dilithium WASM (slow). Receiver data-channel frames are processed through an ordered queue for this reason — don't bypass it.
- socket.io-client buffers emits while disconnected and replays them on reconnect; the sender disables Send while disconnected and both pages rebuild their room state on `socket.io.on('reconnect')`.
- `prepareKeyGens` WASM keygens can't be interrupted; the abort signal only stops the wait.
- `client/.vercel/output` is a stale local build artifact (June 2026, old Vercel adapter) — ignore it.
- `README copy.md` is an old requirements scratchpad, not documentation.
- `client/public/.well-known/security.txt` has an `Expires` date (RFC 9116, at most a year ahead) — renew it before it lapses, and keep its contacts in sync with `SECURITY.md` and `REPORT_VULNERABILITY_URL` in `constants/links.ts`.
- The project is AGPL-3.0: the footer's source-code link is how the live site offers its source to network users (AGPL §13) — don't remove it.

## Known gaps / backlog

Tracked in `TODOS.md`; the security-relevant ones are in [docs/security-model.md#known-gaps](docs/security-model.md#known-gaps). Highlights: anyone holding the full link can still act as the receiver (a short authentication string between the two screens is the planned fix); file size and timing are visible (no padding); `style-src` still allows `'unsafe-inline'`; WebRTC reveals peers' IPs (no relay-only mode); no TURN server, so file transfers fail where a direct connection is impossible (planned: Cloudflare Realtime TURN, see `docs/transport.md`).

Algorithm self-test: the sender round-trips each KEM before first use per tab. Failing ones are dropped only with the sender's confirmation and never below 3 KEMs over 2 hardness problems (`cascadeStrength` in `utils/encryption/selfTest.ts`, also enforced by the receiver; every tier must meet it on its own). Every signature must verify and must fail on a one-bit-altered message, on both sides (`signatureBehaves` / `verifierRejectsAlteredMessage`). Signers can't be dropped (the fingerprint pins the set), so a failing signer blocks the send.

Algorithm policy: signature schemes never go in the encryption cascade (they can't encrypt) — they belong in `authenticationDurationMappings`. Quantum-breakable algorithms (HPKE/P-256) stay in no tier and are marked `disabledReason` in `encryptionFamilies.ts`.

## Documentation map

- [docs/README.md](docs/README.md) — index of architecture docs
- [docs/security-model.md](docs/security-model.md) — threat model, every security control, residual risks
- [docs/development.md](docs/development.md) — setup, env vars, testing, local E2E, CI/deploy
- [docs/room-lifecycle.md](docs/room-lifecycle.md) — server state and every socket event
- [docs/text-flow.md](docs/text-flow.md), [docs/file-flow.md](docs/file-flow.md), [docs/transport.md](docs/transport.md), [docs/size-limits.md](docs/size-limits.md)
- [docs/encryption-cascade.md](docs/encryption-cascade.md), [docs/signing-and-fingerprint.md](docs/signing-and-fingerprint.md)
