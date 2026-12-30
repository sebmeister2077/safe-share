# Safe File Share

A web app for sending sensitive information (text and files) to another person over the internet, **end-to-end encrypted with multiple layered post-quantum cryptographic (PQC) algorithms**.

The goal is resistance against *"harvest now, decrypt later"* attacks: an adversary recording today's traffic in the hope that a future quantum computer (running Shor's algorithm) will break classical RSA/ECC encryption. By layering several independent PQC algorithms, the data stays protected even if one algorithm (or its implementation) is later broken.

> Status: **working beta.** Text and file transfer work end-to-end (peer-to-peer WebRTC with an encrypted relay fallback) and were hardened by a security audit. Not independently audited. See [Current status](#current-status).
>
> **AI agents / new contributors:** start with [AGENTS.md](AGENTS.md) (commands, architecture, security invariants) and [docs/](docs/README.md).

---

## Table of contents
- [Why this exists (threat model)](#why-this-exists-threat-model)
- [How it works](#how-it-works)
- [Cryptographic design](#cryptographic-design)
- [Algorithms](#algorithms)
- [Flow diagram](#flow-diagram)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Current status](#current-status)
- [Roadmap](#roadmap)
- [Security considerations](#security-considerations)
- [Reporting vulnerabilities](#reporting-vulnerabilities)
- [License](#license)

---

## Why this exists (threat model)

| Concern | Approach |
| --- | --- |
| **Harvest-now-decrypt-later** | Encrypt with post-quantum algorithms so recorded traffic stays secret against future quantum attacks. |
| **A single PQC algorithm/implementation is broken** | Cascade *multiple, independent* algorithms (and avoid relying on a single library maintainer). Breaking the data requires breaking **every** layer. |
| **A PQC library misbehaves** | Pre-send self-test: each KEM is round-tripped with throwaway keys before its first use. A failing one is left out only if the sender confirms and at least 3 algorithms over 2 different hardness problems remain (the receiver checks this too and shows what was used). Every signature must verify and must reject an altered message, on both ends. |
| **The server is compromised or malicious** | The server only brokers the connection (signaling + optional relay) and never holds private keys or plaintext. It also cannot substitute keys or forge transfers: the receiver's public keys are MAC-authenticated with a secret in the link's `#fragment`, and every transfer is signed by each of the sender's signature schemes (Dilithium, Falcon, MAYO, optionally SPHINCS+) and pinned to the sender's fingerprint. See [docs/security-model.md](docs/security-model.md). |
| **Eavesdropper on the wire** | Payload is encrypted client-side before it leaves the browser (end-to-end). |

**Out of scope / assumptions:** the integrity of the user's own device and browser.

**Sharing the link:** a trusted channel is best, but the link can also travel over an untrusted one (email, a chat app, a message relayed by someone else) if the sender is then confirmed over a separate trusted channel, such as a phone or video call or in person:

- **Numeric / Alphanumeric mode** — pick it on the share page. The link then carries no fingerprint; the sender reads the 20-digit or 16-character code aloud and the receiver types it in. Transfers signed by any other key are rejected automatically.
- **URL mode** — the fingerprint is inside the link. Compare it on both screens over the trusted channel (the sender's and receiver's pages both show it, in any of the three formats); a mismatch means the link was tampered with.

Either way, a swapped or impersonated sender is caught. What an untrusted channel still leaks is the link itself: whoever reads it can open it and try to act as the receiver while its join code is valid (5 minutes). The sender sees a warning when more than two people are in the room. See [docs/security-model.md](docs/security-model.md#known-gaps).

---

## How it works

There are two roles: a **Sender** (shares the secret) and a **Receiver** (collects it). A short-lived **room** connects them.

1. **Sender** opens a share page, which creates a room on the signaling server and produces a room link carrying a 5-minute join code, the sender's signing-key fingerprint and (in the `#fragment`) a secret that authenticates the receiver.
2. **Sender** delivers the link to the **Receiver** out of band (chat, in person, etc.). For in-person handoff, the sender can also display the link as a QR code so the receiver's phone camera opens it directly — see [signing-and-fingerprint.md](docs/signing-and-fingerprint.md#qr-handoff).
3. **Receiver** opens the link and joins the room.
4. The two clients perform a **key exchange**: the receiver generates key pairs for the KEM algorithms and sends only its **public** keys to the sender (private keys never leave the receiver).
5. **Sender** encrypts the payload through the selected cascade of algorithms and transmits the ciphertext.
6. **Receiver** decrypts the cascade in reverse and displays / downloads the result.

Transport is **hybrid**:
- **Preferred:** a peer-to-peer **WebRTC** data channel, so the sensitive ciphertext never touches the server.
- **Fallback:** if a direct P2P connection cannot be established (e.g. restrictive NAT/firewall), the ciphertext is relayed through the WebSocket server. Because the data is end-to-end encrypted, the relay still cannot read it.

The WebSocket (Socket.IO) server is always used for **signaling**: room lifecycle, access codes, the public-key handshake, and exchanging WebRTC SDP/ICE candidates.

---

## Cryptographic design

A key distinction the design enforces: **confidentiality** (KEM + symmetric cipher) and **authenticity** (signatures) are different jobs.

- **Confidentiality — layered KEMs + AEAD + HKDF combiner.** Each selected Key Encapsulation Mechanism (Kyber, ML-KEM, NTRU, NTRU Prime, FrodoKEM, HQC, McEliece) produces a shared secret with the receiver. Rather than keying each `AES-GCM` layer from its own secret in isolation, all KEM shared secrets are fed into an HKDF-based **KEM combiner** that derives a distinct per-layer key bound to *every* shared secret plus a transcript over the full algorithm list and every KEM ciphertext. An attacker must break **all** KEMs before they can peel even a single layer, and tampering with the algorithm list or any KEM ciphertext changes the derived keys (downgrade resistance).
- **Authenticity — multi-algorithm signatures.** Signature schemes cannot encrypt, so they are not cascade layers. Instead every transfer is signed by each scheme in the sender's per-room signing identity (Dilithium always; Falcon, MAYO, superDilithium, SPHINCS+, superSPHINCS by tier), bound to the room and the receiver's keys. The fingerprint in the link (or a code read out of band) covers every signer's public key, and the receiver requires **all** signatures to verify — so forging a transfer means breaking every signature family in use, and dropping a signer changes the fingerprint. Signing is mandatory.
- **User-selectable strength, chosen separately.** The share page has an *encryption strength* (Fast → High) and an *authentication strength* (Fast → Ultra High). Each lists every algorithm grouped by family, with its tier and cost, so unused ones show as disabled.
- **No quantum-breakable algorithm on its own.** HPKE (P-256 ECDH) is disabled because Shor's algorithm breaks it; Ed25519 only appears inside the superDilithium / superSPHINCS hybrids.

---

## Algorithms

| Algorithm | Family | Role | Standardization | Approx. cost |
| --- | --- | --- | --- | --- |
| **CRYSTALS-Kyber** (Kyber1024) | Lattice | KEM (confidentiality) | Round-3 submission that became ML-KEM | keygen ~20ms, enc/dec fast |
| **ML-KEM** (ML-KEM-1024) | Lattice (module-LWE) | KEM (confidentiality) | NIST **ML-KEM** (FIPS 203) | keygen + encap <1ms |
| **NTRU Prime** (sntrup1277) | Lattice | KEM (confidentiality) | NIST round-3 alternate; used by OpenSSH | keygen ~200ms, enc/dec ~20ms |
| **NTRU** (NTRU-HPS-4096-1229) | Lattice | KEM (confidentiality) | NIST round-3 finalist | keygen ~40ms, enc/dec ~1ms |
| **FrodoKEM** (FrodoKEM-976-AES) | Lattice (plain LWE) | KEM (confidentiality) | ISO standardization | keygen + encap ~25ms |
| **HQC** (HQC-256) | Code-based | KEM (confidentiality) | NIST selected backup KEM (2025) | keygen ~50ms, encap ~90ms |
| **Classic McEliece** | Code-based | KEM (confidentiality) | NIST candidate | keygen 4–19s (very slow), enc/dec ~200ms |
| ~~**HPKE**~~ (P-256 + HKDF + AES-GCM) | Classical | KEM + AEAD — **disabled** (quantum-breakable) | RFC 9180 | very fast |
| **CRYSTALS-Dilithium** | Lattice | Signature (authenticity, always on) | NIST **ML-DSA** (FIPS 204) | keygen ~3s (once per room), sign ~6ms |
| **Falcon** | Lattice | Signature (authenticity) | NIST selected (FN-DSA) | keygen/sign ~100ms |
| **MAYO** (MAYO-5) | Multivariate | Signature (authenticity) | NIST additional-signatures round | keygen ~14ms, sign ~19ms |
| **superDilithium** | Lattice + Ed25519 hybrid | Signature (authenticity) | — | keygen ~250ms, sign ~5ms |
| **SPHINCS+** | Hash-based | Signature (authenticity) | NIST **SLH-DSA** (FIPS 205) | keygen ~0.5s, sign ~5–14s (very slow) |
| **superSPHINCS** | Hash-based + Ed25519 hybrid | Signature (authenticity) | — | keygen ~0.5s, sign ~5–14s (very slow) |

> Tiers are cumulative and chosen separately. **Encryption:** Fast = Kyber, ML-KEM, NTRU, NTRU Prime, FrodoKEM; Medium adds HQC; High adds Classic McEliece. **Authentication:** Fast = Dilithium, Falcon, MAYO; Medium adds superDilithium; High adds SPHINCS+; Ultra High adds superSPHINCS. The roadmap consolidates toward the standardized **ML-KEM / ML-DSA** primitives while preserving the multi-family goal.

---

## Flow diagram

```mermaid
sequenceDiagram
    participant Sender
    participant Server as Signaling Server
    participant Receiver

    Sender->>Server: WebSocket connect + CreateRoom
    Sender-->>Receiver: Share room link (out of band)
    Receiver->>Server: WebSocket connect + JoinRoom (+ code, rejected if invalid/expired)
    Server-->>Sender: UserConnected
    Note over Sender,Receiver: Both in the room

    Sender->>Server: RequestPublicRequestKey (algorithms)
    Server->>Receiver: RequestPublicRequestKey
    Receiver->>Receiver: Generate KEM key pairs (keep private keys)
    Receiver->>Server: SendPublicRequestKey (public keys + MAC keyed by the link's #fragment secret)
    Server->>Sender: SendPublicRequestKey (sender drops bundles whose MAC fails)

    Note over Sender,Receiver: Establish transport
    Sender->>Server: WebRTC offer / ICE
    Server->>Receiver: WebRTC offer / ICE
    Receiver->>Server: WebRTC answer / ICE
    Server->>Sender: WebRTC answer / ICE

    Sender->>Sender: Cascade-encrypt payload + sign
    alt WebRTC connected
        Sender-->>Receiver: Ciphertext over P2P data channel (never touches server)
    else Fallback
        Sender->>Server: SendRoom (ciphertext relayed, still E2E encrypted)
        Server->>Receiver: SendRoom
    end
    Receiver->>Receiver: Verify signature + cascade-decrypt
```

---

## Tech stack

- **Client:** [Qwik](https://qwik.dev/) + Qwik City (SSR), Vite, Tailwind CSS, `socket.io-client`. PQC libraries: `crystals-kyber-js`, `@hpke/core`, `ntru`, `mceliece`, `@oqs/liboqs-js` (HQC, FrodoKEM, NTRU-HPS, ML-KEM, MAYO), `dilithium-crystals`, `superdilithium`, `falcon-crypto`, `sphincs`, `supersphincs`. Tests: Vitest. Firebase auth is planned but not yet a dependency.
- **Server:** [NestJS](https://nestjs.com/) 11 with `@nestjs/websockets` + `@nestjs/platform-socket.io` (Socket.IO 4). Acts as the signaling/relay broker; rooms are kept in memory.

---

## Project structure

```
AGENTS.md  Guide for AI agents (also read by CLAUDE.md / .github/copilot-instructions.md)
backend/   NestJS signaling server
  src/
    gateway/gateway.ts                 Socket.IO gateway (rooms, join codes, key handshake, WebRTC signalling, relay)
    gateway/abuse-control.service.ts   rate limits, room caps, client-IP resolution
    constants/                         abuse limits, origin allow-list, transport limits
    enums/SocketEventTypes.ts          WebSocket event names (mirrors the client)
client/    Qwik web client
  src/
    routes/share/[roomId]/             Sender page
    routes/receive/[roomId]/           Receiver page
    routes/plugin@security-headers.ts  Per-request CSP nonce + security headers
    utils/encryption/                  cascade encrypt/decrypt, KEM combiner, keygen, receiver auth
    utils/transport/                   wire format + signing, WebRTC peers
    enums/                             encryptionTypes, encryptionDuration, SocketEventTypes
docs/      Architecture, security model, development guide
```

---

## Getting started

Prerequisites: Node.js (LTS) and npm.

Full guide (env vars, preview/E2E testing, CI, deployment): [docs/development.md](docs/development.md).

### 1. Server

```powershell
cd backend
npm install
npm run start:dev   # listens on http://localhost:3000 (or $env:PORT)
```

### 2. Client

```powershell
cd client
npm install
npm run dev         # Vite dev server
```

### Environment variables

Client (`client/.env`):

```
PUBLIC_API_URL=http://localhost:3000          # signaling server URL
```

Server (`backend/.env`):

```
PORT=3000
CLIENT_URL=http://localhost:5173             # allowed browser origin(s), comma-separated; required in production
TRUST_PROXY=false                            # set true behind a single reverse proxy to use the right-most X-Forwarded-For entry for per-IP caps
CLIENT_IP_HEADER=                            # header carrying the real client IP set by the edge proxy (e.g. Fly-Client-IP); takes precedence
SMTP_URL=                                    # secret; e.g. smtps://user:pass@smtp.example.com:465 — enables the hourly CSP-violation digest email
SMTP_FROM=                                   # optional digest sender address (defaults to CSP_REPORT_EMAIL_TO)
CSP_REPORT_EMAIL_TO=security@safeshare.live  # digest recipient
CSP_REPORT_EMAIL_ENABLED=                    # set to false to stop digest emails (reports are still logged)
POSTHOG_PROJECT_TOKEN=                       # phc_… project token; enables hourly anonymous usage totals (unset = no analytics)
POSTHOG_HOST=https://eu.i.posthog.com        # PostHog region; https://us.i.posthog.com for US projects
```

---

## Current status

**Implemented**
- Room lifecycle over Socket.IO with abuse control (rate limits, per-IP caps, TTLs) and automatic rejoin after reconnects.
- Join codes enforced on join, 5-minute expiry with automatic link rotation (one-time-code mode supported server-side).
- Authenticated public-key handshake (receiver keys MAC'd with the link's `#fragment` secret).
- Cascading `encryptMultipleTimes` / `dencryptMultipleData` with an HKDF KEM combiner; three encryption tiers and four authentication tiers, picked separately.
- Mandatory multi-algorithm signing (Dilithium always, plus Falcon/MAYO/superDilithium/SPHINCS+/superSPHINCS by tier) bound to room + receiver keys; one fingerprint over all signing keys in the link or read out of band (numeric/alphanumeric, QR handoff).
- Signature schemes removed from the encryption cascade (they signed with throwaway keys and added nothing there); HPKE (P-256) disabled as quantum-breakable.
- Transport: per-receiver WebRTC data channels (text + files up to 100 MB) with an encrypted WebSocket relay fallback for text (≤ 1 MB).
- Security headers: per-request nonce CSP with violation reporting (hourly digest email), HSTS, origin allow-list; CI with audits, unit tests, a Playwright browser test and pinned actions.

**Known limitations**
- Anyone holding the full link can act as the receiver while the code is valid (short authentication string planned).
- File size and timing are visible to the server (file name and type are encrypted).
- WebRTC reveals peers' IP addresses; no TURN server yet (hard NATs fall back to the relay, text only — see [docs/transport.md](docs/transport.md#planned-turn-relay)).
- No persistence (rooms are in-memory); both people must be online at once.

---

## Roadmap

**Phase 1 — MVP (relay transport)** — ✅ done.

**Phase 2 — Correct & consolidate crypto** — partly done: HKDF KEM combiner ✅, single outer signature ✅, slow schemes behind "Ultra High" ✅, pre-send self-test ✅. Open: remove/replace the signature "layers" in the cascade, consolidate toward ML-KEM / ML-DSA, move heavy crypto into a Web Worker.

**Phase 3 — WebRTC hybrid transport** — ✅ done (per-receiver data channels, relay fallback, file chunking + reassembly).

**Phase 4 — Hardening** — ✅ done (join codes, origin allow-list, receiver authentication, mandatory signing, CSP/HSTS, timeouts/aborts, file limits). Next: short authentication string between sender and receiver.

**Phase 5 — Accounts (deferred)**
Firebase authentication, payments, saved user settings, anonymous-user toggle.

---

## Security considerations

- **NAT traversal:** pure peer-to-peer fails behind symmetric NATs. A public **STUN** server enables most direct connections; a **TURN** server (e.g. coturn) would be needed for the hardest cases, otherwise the encrypted relay fallback is used.
- **KEM combiner:** implemented — multiple KEM secrets are combined with an HKDF-based combiner (transcript-bound, domain-separated per layer) rather than XOR/naive chaining. See [`client/src/utils/encryption/kemCombiner.ts`](client/src/utils/encryption/kemCombiner.ts).
- **Large files:** the WebSocket relay buffers data in memory; large transfers should prefer the WebRTC path, with the relay capped to small payloads.
- **Security headers / CSP:** every server-rendered page gets a Content-Security-Policy with a per-request script nonce plus `'strict-dynamic'`, HSTS, and anti-framing headers from [`client/src/routes/plugin@security-headers.ts`](client/src/routes/plugin@security-headers.ts). Injected inline scripts and event handlers are blocked. Static-host header files (`client/vercel.json`, `client/public/_headers`) only cover static assets and don't apply to SSR responses. The plugin is skipped in `vite dev`.
- **Mandatory signing:** every transfer is signed by every scheme in the sender's signing identity and receive links must carry the sender's fingerprint (or an out-of-band code mode); there is no unsigned mode.
- **This project has not been independently audited.** Do not rely on it for high-stakes secrets yet.

## Reporting vulnerabilities

Please report security issues privately, never in a public issue. See [SECURITY.md](SECURITY.md) for how, what's in scope and the safe-harbour terms.

## License

Copyright (C) 2026 sebmeister2077.

Licensed under the [GNU Affero General Public License v3.0 only](LICENSE) (`AGPL-3.0-only`). If you run a modified version as a network service, the AGPL requires you to offer its users the corresponding source code.

