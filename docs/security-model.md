# Security model

What safeshare protects, against whom, how each protection works, where it is enforced, and what is still open. Read this before touching the gateway, the crypto/transport utilities, or the share/receive pages. The rules agents must not break are summarised in [AGENTS.md](../AGENTS.md#security-invariants--do-not-break).

## Assets and adversaries

**Assets:** the plaintext (text or file), the receiver's KEM private keys, the sender's signing keys (one per signature scheme in its authentication tier), the share link's secrets (join code, `#k` link secret).

| Adversary | Can | Must not be able to |
| --- | --- | --- |
| **Malicious or compromised signalling server** (or anyone controlling it) | See room ids, join codes, IPs, timing, public keys, relay ciphertext; drop, delay, replay or inject socket messages | Read plaintext; get the sender to encrypt to keys it controls; forge or replay a transfer the receiver accepts |
| **Network observer** | See TLS/DTLS traffic metadata | Read anything (all payloads are cascade-encrypted end-to-end) |
| **Someone who learns the room id** (logs, path-only link, shoulder-surfing) | Try to join | Join without a valid code; receive or inject anything |
| **Member of another room** | Send arbitrary socket events | Affect any room other than its own |
| **Someone holding the full share link** | Act as a receiver while the code is valid | (Not fully prevented — see [Known gaps](#known-gaps)) |
| **Script injection (XSS)** in the app origin | — | Run: blocked by the nonce CSP |
| **Malicious sender** | Send arbitrary signed data | Run code in the receiver's origin via a crafted file; exhaust receiver memory via bogus metadata |

**Out of scope:** a compromised sender/receiver device or browser; a trusted-channel failure when the user sends the full link to the wrong person.

## The share link

```
https://safeshare.live/receive/<roomId>?code=<joinCode>&fp=<fingerprint>#k=<linkSecret>
                                                      └─ or fp-mode=numeric|alpha (code read out of band)
```

| Part | Sent to servers? | Purpose |
| --- | --- | --- |
| `roomId` (path) | web host (page load) and signalling server | Names the room. Not a secret on its own; logged only as a truncated SHA-256 (`logId`). |
| `code` | web host (page load) and signalling server (`JoinRoom`) | Admission to the room. 16 random bytes, valid 5 minutes (sender rotates automatically, with the link). |
| `fp` / `fp-mode` | web host (page load) only | Pins the sender's signing identity — a 16-byte SHA-256 prefix over every signer's public key (or a numeric/alphanumeric truncation read out of band). Required — links without it are refused. |
| `#k` | **never** (URL fragment) | 32 random bytes; keys the HMAC that authenticates the receiver's public keys to the sender. |

The receiver moves `code` and `#k` out of the address bar into `sessionStorage` right after reading them (reloads still work), so they don't linger in history, sync or screenshots.

## Controls

| # | Control | Defends against | Enforced in | Test |
| --- | --- | --- | --- | --- |
| 1 | **Room/role-scoped relays** — handlers use `requireSenderRoom` / `requireReceiverRoom` and emit only into the caller's own room; WebRTC offers/ICE from the sender are addressed (`to`) to a receiver of that room, receiver messages go to the sender tagged with `from` | Cross-room injection, receivers impersonating the sender | `backend/src/gateway/gateway.ts` | `gateway.spec.ts` |
| 2 | **Join codes** — `JoinRoom` requires a registered, unexpired code; sockets arriving before the sender are parked outside the channel (`pendingJoins`) and admitted or rejected when the code is registered; `JoinRejected` tells the receiver the link expired | Room-id-only joins, eavesdropping on room traffic | `gateway.ts` (`onJoinRoom`, `onCreateCode`, `admitPendingJoins`) | `gateway.spec.ts` |
| 3 | **Receiver key authentication** — sender sends a fresh `nonce`; receiver returns `{ keys, mac }` with `mac = HMAC-SHA256(#k, label‖roomId‖nonce‖keys)`; sender ignores bundles that fail, encrypts only to the first authenticated one and sends over that receiver's own data channel | Server or room-id holder substituting public keys (stealing the secret) | `client/src/utils/encryption/receiverAuth.ts`, `handlePrepareEncription.ts` | `receiverAuth.test.ts` |
| 4 | **Mandatory multi-algorithm signatures with context binding** — every envelope is signed over `{ v, roomId, keysDigest, payload }` by each scheme in the sender's authentication tier (Dilithium always; plus Falcon, MAYO, superDilithium, SPHINCS+, superSPHINCS by tier); the fingerprint covers the whole signer set; receiver checks fingerprint, **every** signature, room and that `keysDigest` matches the keys it handed out | Forged transfers (the server knows the receiver's public keys), a break of any single signature family, stripping a signer to downgrade, replay into another room or onto another receiver | `client/src/utils/transport/payload.ts`, `client/src/utils/encryption/signatures.ts` | `payload.test.ts` |
| 5 | **Fail-closed links** — damaged `fp`, unknown `fp-mode`, missing `fp`/`fp-mode`, missing `code` or `#k` stop the receive page before it connects; in code mode, files are refused until the code is entered | Silent downgrade to unauthenticated transfers | `client/src/routes/receive/[roomId]/index.tsx` | browser-verified |
| 6 | **Safe file receive** — `validateFileMeta` (size ≤ 2× `FILE_MAX_BYTES`, chunk count consistent, digest format), exact chunk lengths, ordered frame queue, SHA-256 digest check, file name/type encrypted inside the cascade and the name sanitized after decryption (`decodeFilePlaintext`), Blob type always `application/octet-stream` | Code execution via HTML/SVG blob in the app origin, memory exhaustion, chunk smuggling, file-name leakage to the server | `payload.ts`, receive page | `payload.test.ts` |
| 7 | **Nonce CSP + security headers** for every SSR response: `script-src 'nonce-…' 'strict-dynamic' 'wasm-unsafe-eval'` (fallbacks ignored by modern browsers), `object-src 'none'`, `base-uri 'none'`, `frame-ancestors 'none'`, `connect-src` = self + API origin, HSTS (2 years, includeSubDomains), nosniff, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, COOP, Permissions-Policy. Violations are reported (`report-to` / `report-uri`) to the API's `POST /csp-report`, which keeps only directive, blocked origin/keyword, page and script path (query strings and room ids removed), browser family and disposition, rate-limits per IP (in memory, one window) and emails an hourly digest to `security@safeshare.live` | XSS (injected inline scripts, event handlers, `data:` scripts), clickjacking, link leakage via Referer, protocol downgrade; unnoticed CSP breakage or injection attempts in production | `client/src/routes/plugin@security-headers.ts`, `client/src/utils/securityHeaders.ts`, `backend/src/csp-report/` | `securityHeaders.test.ts`, `csp-report.spec.ts`, Playwright `e2e/transfer.spec.ts` (no violations during a transfer) + injection test in browser |
| 8 | **Origin allow-list** — `CLIENT_URL` for HTTP CORS and WebSocket upgrades (`allowRequest`); unset in production ⇒ deny | Other sites driving the API from a visitor's browser | `backend/src/constants/origins.ts`, `gateway.ts`, `main.ts` | curl-verified |
| 9 | **Abuse control** — per-IP connection/room caps, per-event token buckets, room TTLs; client IP from `CLIENT_IP_HEADER` (`Fly-Client-IP`) or right-most `X-Forwarded-For`. IPs are held in memory only and never logged (personal data, see `/privacy`) | DoS, cap evasion via spoofed headers, all users sharing the proxy's IP | `backend/src/gateway/abuse-control.service.ts`, `constants/abuse.ts` | `abuse-control.service.spec.ts` |
| 10 | **Key hygiene** — receiver private keys are per-Send and dropped after decrypt; signing keys and link secret live only in the sender tab's `sessionStorage` | Key reuse/exposure window | share/receive pages | — |
| 11 | **Supply chain** — production deps audit-clean; CI fails on high-severity advisories; GitHub Actions pinned to SHAs; dependencies updated by hand (Dependabot disabled) | Vulnerable/compromised dependencies | `.github/workflows/*.yml` | CI |
| 12 | **Algorithm self-test with a minimum** — the sender round-trips each KEM with throwaway keys before its first use in the tab. Failing ones are dropped only with the sender's confirmation and never below 3 KEMs over 2 hardness problems; the receiver enforces the same minimum and shows which algorithms were used. Every signature is checked to verify and to fail on a one-bit-altered message, on the sender before sending and on the receiver before accepting | A misbehaving or broken PQC library: undecryptable transfers, weak/constant secrets, missing implicit rejection, a verifier that accepts anything (fail-open); a silent downgrade when algorithm code fails to load | `client/src/utils/encryption/selfTest.ts`, `signatures.ts`, `payload.ts`, share/receive pages | `selfTest.test.ts`, `payload.test.ts`, browser-verified (blocked chunk downloads) |
| 13 | **Totals-only analytics** — the backend adds up fixed event names and labels (encryption tier, text/file, p2p/relay) in memory and sends hourly totals to PostHog under one constant id. The service's API takes no socket, room or IP, and client-reported values only select a fixed label (anything else becomes `unknown`). The sender's page tells the server text/file and p2p/relay for each send, which the server could not otherwise see for peer-to-peer sends. No analytics code runs in the browser. Off unless `POSTHOG_PROJECT_TOKEN` is set | Usage statistics turning into tracking, or carrying room ids, IPs or content to a third party | `backend/src/analytics/`, `backend/src/constants/analytics.ts` | `analytics.spec.ts`, `gateway.spec.ts` |

## Lifetimes

| Item | Lifetime |
| --- | --- |
| Join code | 5 min from issue (`ROOM_CODE_TTL_MS`); sender rotates code + link on expiry; already-admitted receivers stay |
| Room | Until the sender leaves, 30 min idle, or 6 h max (`constants/abuse.ts`) |
| Link secret `#k` | Per sender tab and room (`sessionStorage`) |
| Sender signing keys | Per sender tab and room (`sessionStorage`, with the chosen authentication tier) — reload keeps the fingerprint valid; changing the tier changes it |
| Receiver KEM keys | One Send; dropped after decrypt |
| Client IP (server) | In memory while the socket is connected (rate limits); never written to logs |
| Client IP (CSP reports) | In memory until the next hourly digest (rate limit only); never logged or mailed |

## What holds despite the gaps

The gaps below are real, but none of them lets anyone read or alter a transfer unnoticed. Three properties hold regardless:

1. **Recorded traffic stays sealed (harvest-now-decrypt-later).** Everything the server or the network can store (relay ciphertext, the WebRTC stream, public keys) is encrypted with the post-quantum KEM cascade to one-time receiver keys that are deleted after decrypting. The link carries no decryption key: the join code only admits, and `#k` only authenticates (HMAC). Someone who later obtains both the recording *and* the old link still has nothing to decrypt it with short of breaking every KEM in the cascade. A recording does reveal metadata: size, timing and IP addresses (gaps 2 and 4).
2. **No silent man-in-the-middle by the server or the network.** Keys the server substitutes fail the `#k` MAC and are dropped, so the sender never encrypts to them; a forged, altered, signer-stripped or redirected payload fails the fingerprint/signature/room/recipient checks and the receiver rejects it on screen ("possible MITM"). This assumes the link reaches the receiver unaltered — whoever can *rewrite* the link in the chat can point the receiver at a room of their own; reading the fingerprint out of band (`fp-mode=numeric|alpha`) closes that. Malicious code served by a compromised web host is out of scope.
3. **An intercepted link shows up in the room — and expires.** A link read from an exposed channel admits new receivers only while its code is valid (5 minutes) and the sender's tab is open; later it is useless. Anyone who uses it in time is a visible participant: both pages show the live participant count, and the sender must dismiss a warning before sending when 3+ people are in the room. Limit: an eavesdropper who joins *before* the intended receiver looks like the one expected receiver — that is gap 1, which the planned authentication string fixes.

## Known gaps

Ordered by impact. None has a fix in progress; track in `TODOS.md`.

1. **Full-link holders can act as the receiver.** The link is a bearer credential while the code is valid. Mitigations today: 5-minute code expiry, a dismiss-to-continue warning when 3+ people are in the room, and a payload bound to one receiver's keys. Planned fix: a short authentication string derived from the authenticated key bundle, compared out of band before sending.
2. **WebRTC exposes IP addresses** to the other peer and the public STUN server (Cloudflare, which already fronts the site; was Google until 2026-12). Both room pages and `/privacy` disclose this. A "relay only" option was considered and deferred by the owner.
3. **`style-src 'unsafe-inline'`** remains (Qwik injects scoped styles inline). Lower risk than scripts but allows CSS-based exfiltration tricks if markup injection existed.
4. **File size and timing are visible.** File name and type are encrypted, but the signed `file-meta` (ciphertext size, chunk count) is protected only by DTLS, which a signalling-level MITM can strip and whose key exchange is classical. No size padding.
5. **Client hosting setup is split** — Vercel deploys it (per the owner) while responses come through Cloudflare and the repo also keeps a Cloudflare Pages build (see [AGENTS.md#deployment](../AGENTS.md#deployment)); host-level header files may not apply. SSR security headers come from the app, so this only affects static assets.
6. **No TURN server.** Where a direct WebRTC connection is impossible, text falls back to the relay but files cannot be sent. See [transport.md](transport.md#planned-turn-relay).
7. **Not independently audited.**

Quantum-breakable algorithms are disabled rather than used on their own: HPKE (P-256 ECDH) is in no encryption tier, and Ed25519 only appears inside the superDilithium/superSPHINCS hybrids, whose post-quantum half still holds.

## Audit history

- **2026-11 internal audit** (AI-assisted). Fixed: unauthenticated receiver keys (control 3), unenforced join codes (2), cross-room event injection (1), fail-open unsigned/malformed links (4, 5), unbound signatures (4), wildcard CORS / WebSocket origin (8), unpinned GitHub Actions (11), missing security headers / inline-script CSP (7), raw room ids in logs, vulnerable dependencies incl. a critical `proxy-addr` advisory (11), spoofable/shared client IP for rate limits (9), sender-controlled MIME in downloads (6), unbounded file metadata (6), WebRTC channel hijack by later joiners (1, 3), unsigned mode (4).
- **2026-11 follow-up.** Signature schemes were removed from the encryption cascade, where they signed with throwaway keys and added nothing, and now form the sender's multi-algorithm signing identity (4). HPKE (P-256 ECDH, quantum-breakable) was disabled.
- **2026-12.** File name and MIME type moved inside the cascade (6). Pre-send KEM self-test and per-signature verifier checks added (12). Production CORS outage traced to a stale Fly secret `CLIENT_URL` overriding `fly.toml`; the backend now logs its effective origin allow-list at startup (8).
- **2026-12 privacy review.** Client IPs removed from backend logs (9); STUN moved from Google to Cloudflare; `/privacy` (GDPR notice) and `/terms` pages added and linked from the footer and both room pages. No consent banner is needed: no cookies, no analytics, and `sessionStorage` is strictly necessary.
- **2026-12 usage totals.** Server-side hourly totals to PostHog added (13) and disclosed in `/privacy`. Still no consent banner: nothing is stored on or read from the visitor's device for it, and no personal data is sent.
