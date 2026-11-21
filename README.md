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

---

## Why this exists (threat model)

| Concern | Approach |
| --- | --- |
| **Harvest-now-decrypt-later** | Encrypt with post-quantum algorithms so recorded traffic stays secret against future quantum attacks. |
| **A single PQC algorithm/implementation is broken** | Cascade *multiple, independent* algorithms (and avoid relying on a single library maintainer). Breaking the data requires breaking **every** layer. |
| **A PQC library misbehaves** | Not mitigated yet: a misbehaving library surfaces as a decrypt failure. A pre-send self-test that drops failing algorithms is on the [roadmap](#roadmap). |
| **The server is compromised or malicious** | The server only brokers the connection (signaling + optional relay) and never holds private keys or plaintext. It also cannot substitute keys or forge transfers: the receiver's public keys are MAC-authenticated with a secret in the link's `#fragment`, and every transfer is Dilithium-signed and pinned to the sender's fingerprint. See [docs/security-model.md](docs/security-model.md). |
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

- **Confidentiality — layered KEMs + AEAD + HKDF combiner.** Each selected Key Encapsulation Mechanism (Kyber/ML-KEM, NTRU, McEliece, HQC, FrodoKEM) produces a shared secret with the receiver. Rather than keying each `AES-GCM` layer from its own secret in isolation, all KEM shared secrets are fed into an HKDF-based **KEM combiner** that derives a distinct per-layer key bound to *every* shared secret plus a transcript over the full algorithm list and every KEM ciphertext. An attacker must break **all** KEMs before they can peel even a single layer, and tampering with the algorithm list or any KEM ciphertext changes the derived keys (downgrade resistance). HPKE (RFC 9180) stays self-contained — it already derives its key via HKDF internally.
- **Authenticity — one signature.** Every transfer is signed with the sender's per-room CRYSTALS-Dilithium key, bound to the room and the receiver's keys, and verified against the fingerprint in the link (or a code read out of band). Signing is mandatory. *Cascading multiple signatures adds no confidentiality* — only one is needed for authenticity.
- **User-selectable strength.** The user picks an "encryption duration" tier (Fast → Ultra High). Higher tiers add slower but independent algorithms.

> Note: the cascade still contains signature schemes (SPHINCS+, superSPHINCS, Falcon, superDilithium, MAYO) as "layers". They sign with throwaway keys and provide neither confidentiality nor sender authenticity; confidentiality comes from the KEM/HPKE layers and authenticity from the outer Dilithium signature. See [docs/security-model.md#known-gaps](docs/security-model.md#known-gaps).

---

## Algorithms

| Algorithm | Family | Role | Standardization | Approx. cost |
| --- | --- | --- | --- | --- |
| **CRYSTALS-Kyber** (Kyber1024) | Lattice | KEM (confidentiality) | NIST **ML-KEM** (FIPS 203) | keygen ~20ms, enc/dec fast |
| **HPKE** (P-256 + HKDF + AES-GCM) | Hybrid | KEM + AEAD | RFC 9180 | very fast |
| **NTRU** | Lattice | KEM (confidentiality) | NIST round finalist | keygen ~200ms, enc/dec ~20ms |
| **FrodoKEM** (FrodoKEM-976-AES) | Lattice (plain LWE) | KEM (confidentiality) | ISO standardization | keygen + encap ~25ms |
| **HQC** (HQC-256) | Code-based | KEM (confidentiality) | NIST selected backup KEM (2025) | keygen ~50ms, encap ~90ms |
| **Classic McEliece** | Code-based | KEM (confidentiality) | NIST candidate | keygen 4–19s (very slow), enc/dec ~200ms |
| **CRYSTALS-Dilithium** | Lattice | Signature (authenticity) | NIST **ML-DSA** (FIPS 204) | keygen ~3s, sign/verify ~6ms |
| **superDilithium** | Lattice (hybrid) | Signature | — | keygen ~100ms, sign/verify 2–10ms |
| **Falcon** | Lattice | Signature | NIST selected (FN-DSA) | keygen/sign/verify ~100ms |
| **MAYO** (MAYO-5) | Multivariate | Signature | NIST additional-signatures round | keygen ~14ms, sign ~19ms |
| **SPHINCS+** | Hash-based | Signature | NIST **SLH-DSA** (FIPS 205) | keygen ~2-3s, sign/verify ~30s (very slow) |
| **superSPHINCS** | Hash-based (hybrid) | Signature | — | keygen ~3s, sign/verify ~30s (very slow) |

> Tiers are cumulative: **Fast** = Kyber, NTRU, FrodoKEM, HPKE, Falcon, MAYO, superDilithium; **Medium** adds Dilithium and HQC; **High** adds Classic McEliece; **Ultra High** adds SPHINCS+ and superSPHINCS. The slow / single-maintainer SPHINCS+ schemes run only on the opt-in Ultra High tier. The roadmap consolidates toward the standardized **ML-KEM / ML-DSA** primitives while preserving the multi-layer goal.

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

- **Client:** [Qwik](https://qwik.dev/) + Qwik City (SSR), Vite, Tailwind CSS, `socket.io-client`. PQC libraries: `crystals-kyber-js`, `@hpke/core`, `ntru`, `mceliece`, `@oqs/liboqs-js` (HQC, FrodoKEM, MAYO), `dilithium-crystals`, `superdilithium`, `falcon-crypto`, `sphincs`, `supersphincs`. Tests: Vitest. Firebase auth is planned but not yet a dependency.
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
```

---

## Current status

**Implemented**
- Room lifecycle over Socket.IO with abuse control (rate limits, per-IP caps, TTLs) and automatic rejoin after reconnects.
- Join codes enforced on join, 5-minute expiry with automatic link rotation (one-time-code mode supported server-side).
- Authenticated public-key handshake (receiver keys MAC'd with the link's `#fragment` secret).
- Cascading `encryptMultipleTimes` / `dencryptMultipleData` with an HKDF KEM combiner; four "encryption duration" tiers.
- Mandatory Dilithium signing bound to room + receiver keys; fingerprint in the link or read out of band (numeric/alphanumeric, QR handoff).
- Transport: per-receiver WebRTC data channels (text + files up to 100 MB) with an encrypted WebSocket relay fallback for text (≤ 1 MB).
- Security headers: per-request nonce CSP, HSTS, origin allow-list; CI with audits, tests and pinned actions.

**Known limitations**
- Anyone holding the full link can act as the receiver while the code is valid (short authentication string planned).
- No pre-send algorithm self-test; signature schemes in the cascade add no security (see the note above).
- WebRTC reveals peers' IP addresses; no TURN server (hard NATs fall back to the relay, text only).
- No persistence (rooms are in-memory); both people must be online at once.

---

## Roadmap

**Phase 1 — MVP (relay transport)** — ✅ done.

**Phase 2 — Correct & consolidate crypto** — partly done: HKDF KEM combiner ✅, single outer signature ✅, slow schemes behind "Ultra High" ✅. Open: remove/replace the signature "layers" in the cascade, consolidate toward ML-KEM / ML-DSA, pre-send self-test, move heavy crypto into a Web Worker.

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
- **Mandatory signing:** every transfer is Dilithium-signed and receive links must carry the sender's fingerprint (or an out-of-band code mode); there is no unsigned mode.
- **This project has not been independently audited.** Do not rely on it for high-stakes secrets yet.

