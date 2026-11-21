# Safe File Share

A web app for sending sensitive information (text and files) to another person over the internet, **end-to-end encrypted with multiple layered post-quantum cryptographic (PQC) algorithms**.

The goal is resistance against *"harvest now, decrypt later"* attacks: an adversary recording today's traffic in the hope that a future quantum computer (running Shor's algorithm) will break classical RSA/ECC encryption. By layering several independent PQC algorithms, the data stays protected even if one algorithm (or its implementation) is later broken.

> Status: **work in progress.** The room/handshake skeleton and the encryption primitives exist, but the end-to-end transfer is being completed. See [Current status](#current-status) and [Roadmap](#roadmap).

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
| **A PQC library misbehaves** | Run a self-test round-trip before sending; any algorithm that fails to encrypt/decrypt correctly is disabled automatically. |
| **The server is compromised or malicious** | The server only brokers the connection (signaling + optional relay). It never holds private keys or plaintext. With the WebRTC path, the ciphertext does not pass through the server at all. |
| **Eavesdropper on the wire** | Payload is encrypted client-side before it leaves the browser (end-to-end). |

**Out of scope / assumptions:** the integrity of the user's own device and browser, and out-of-band sharing of the room link/code (the link itself should be sent over a trusted channel).

---

## How it works

There are two roles: a **Sender** (shares the secret) and a **Receiver** (collects it). A short-lived **room** connects them.

1. **Sender** opens a share page, which creates a room on the signaling server and produces a room link (optionally protected by a one-time code).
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
- **Authenticity — one signature.** A single PQC signature scheme (ML-DSA/Dilithium or Falcon) signs the ciphertext so the receiver can verify it came from the sender untampered. *Cascading multiple signatures adds no confidentiality* — only one is needed for authenticity.
- **User-selectable strength.** The user picks an "encryption duration" tier (Fast → Ultra High). Higher tiers add slower but independent algorithms.
- **Self-test safety net.** Before a real transfer, each selected algorithm is exercised with a round-trip test; failing algorithms are dropped so a buggy library can never silently corrupt or weaken the transfer.

> Note: the original prototype treated signature schemes (SPHINCS+, Dilithium, Falcon) as if they provided confidentiality. They do not — they provide authenticity. The roadmap separates these roles.

---

## Algorithms

| Algorithm | Family | Role | Standardization | Approx. cost |
| --- | --- | --- | --- | --- |
| **CRYSTALS-Kyber** (Kyber1024) | Lattice | KEM (confidentiality) | NIST **ML-KEM** (FIPS 203) | keygen ~20ms, enc/dec fast |
| **HPKE** (P-256 + HKDF + AES-GCM) | Hybrid | KEM + AEAD | RFC 9180 | very fast |
| **NTRU** | Lattice | KEM (confidentiality) | NIST round finalist | keygen ~200ms, enc/dec ~20ms |
| **Classic McEliece** | Code-based | KEM (confidentiality) | NIST candidate | keygen 4–19s (very slow), enc/dec ~200ms |
| **CRYSTALS-Dilithium** | Lattice | Signature (authenticity) | NIST **ML-DSA** (FIPS 204) | keygen ~3s, sign/verify ~6ms |
| **superDilithium** | Lattice (hybrid) | Signature | — | keygen ~100ms, sign/verify 2–10ms |
| **Falcon** | Lattice | Signature | NIST selected (FN-DSA) | keygen/sign/verify ~100ms |
| **SPHINCS+** | Hash-based | Signature | NIST **SLH-DSA** (FIPS 205) | keygen ~2-3s, sign/verify ~30s (very slow) |
| **superSPHINCS** | Hash-based (hybrid) | Signature | — | keygen ~3s, sign/verify ~30s (very slow) |

> The slow / single-maintainer schemes (SPHINCS+, superSPHINCS) are intended to sit behind an opt-in "Ultra High" tier. The roadmap consolidates toward the standardized **ML-KEM / ML-DSA** primitives while preserving the multi-layer goal.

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

- **Client:** [Qwik](https://qwik.dev/) + Qwik City, Vite, Tailwind CSS, `socket.io-client`. PQC libraries: `crystals-kyber-js`, `hpke-js` / `@hpke/core`, `ntru`, `mceliece`, `dilithium-crystals`, `superdilithium`, `falcon-crypto`, `sphincs`, `supersphincs`. Firebase auth is planned but not yet a dependency.
- **Server:** [NestJS](https://nestjs.com/) 11 with `@nestjs/websockets` + `@nestjs/platform-socket.io` (Socket.IO 4). Acts as the signaling/relay broker; rooms are kept in memory.

---

## Project structure

```
backend/   NestJS signaling server
  src/
    gateway/gateway.ts        Socket.IO room gateway (create/join/leave, codes, key handshake, relay)
    enums/SocketEventTypes.ts WebSocket event names
    models/Room.d.ts          In-memory room shape
client/    Qwik web client
  src/
    routes/share/[roomId]/    Sender page
    routes/receive/[roomId]/  Receiver page
    utils/encryption/         encrypt / decrypt / key generation / handshake
    enums/                    encryptionTypes, encryptionDuration, SocketEventTypes
    models/                   Room + TypeScript utility types
```

---

## Getting started

Prerequisites: Node.js (LTS) and npm.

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
- Room lifecycle over Socket.IO: create, join, leave, disconnect cleanup.
- Join codes enforced on join, expiring after 5 minutes (one-time-code mode supported).
- Public-key handshake events (`RequestPublicRequestKey` / `SendPublicRequestKey`).
- Per-algorithm encrypt/decrypt primitives and a cascading `encryptMultipleTimes` / `dencryptMultipleData` pipeline.
- "Encryption duration" tiers mapping to algorithm cascades.

**Unfinished / known issues**
- The sender encrypts but did not emit the ciphertext; the receiver had no handler to receive/decrypt it. (Being wired up.)
- The receiver was sending its **private** keys to the sender — it must keep them locally and send only public keys.
- The signaling relay only targeted the most-recently-joined receiver.
- Signature vs. encryption roles are conflated (see [Cryptographic design](#cryptographic-design)).
- No WebRTC transport yet (relay only).
- File sending UI not built (text only so far).
- No persistence (rooms are in-memory).

---

## Roadmap

**Phase 1 — Finish the MVP (relay transport)**
Wire the sender to actually transmit the ciphertext; add the receiver decrypt handler; have the receiver retain private keys and share only public keys; fix server-side receiver targeting; define a serializable wire payload.

**Phase 2 — Correct & consolidate crypto**
Separate KEM-cascade confidentiality (combined via HKDF) from a single PQC signature for authenticity; consolidate toward standardized ML-KEM / ML-DSA; gate slow schemes behind "Ultra High"; add the pre-send self-test; move heavy crypto into a Web/Service Worker.

**Phase 3 — WebRTC hybrid transport**
Use the gateway for SDP/ICE signaling; transfer over an `RTCDataChannel`; fall back to the WebSocket relay automatically; add file chunking + reassembly.

**Phase 4 — Hardening**
Enforce one-time codes; CORS from `CLIENT_URL`; timeouts, aborts, and error UX; file picker with progress and size limits.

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

