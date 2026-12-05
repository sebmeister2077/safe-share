# Signing and fingerprint

Encryption alone protects the secrecy of the payload, not the identity of the sender. A network attacker who controls the URL or the signaling channel can swap their own public key in and read the receiver's traffic. A multi-algorithm signature + out-of-band fingerprint defends against that.

Signature schemes cannot encrypt, so this is where every signature algorithm in the project is used: Dilithium, Falcon, MAYO, superDilithium, SPHINCS+ and superSPHINCS. They are **not** layers of the encryption cascade.

## Sender identity

The sender picks an **authentication strength** on the share page (separate from the encryption strength). Tiers are cumulative ([`authenticationDurationMappings`](../client/src/enums/encryptionDuration.ts)):

| Tier | Adds | Family | Sign cost (browser, per signature) |
| --- | --- | --- | --- |
| Fast | Dilithium (ML-DSA, always on), Falcon, MAYO-5 | lattice, lattice (NTRU), multivariate | < 0.2 s together |
| Medium | superDilithium (Dilithium + Ed25519) | lattice + classical | ~30 ms |
| High | SPHINCS+ (SLH-DSA) | hash-based | ~14 s |
| Ultra High | superSPHINCS (SPHINCS+ + Ed25519) | hash-based + classical | ~14 s |

For that tier the sender browser:

1. Generates one keypair per scheme with [`generateSignerKey`](../client/src/utils/encryption/signatures.ts) (Dilithium ~3 s on first use because of the WASM init; SPHINCS+ ~0.5–1 s).
2. Persists every generated keypair and the chosen tier in `sessionStorage` under `safe-file-share:signing-identity:<roomId>`, so a refresh — or switching the tier back — restores the same identity instead of invalidating URLs already shared.
3. Computes the **fingerprint**: a 16-byte SHA-256 prefix over a canonical encoding of every signer (`label ‖ count ‖ Σ sorted-by-type (type ‖ len ‖ publicKey)`, see `fingerprintBytesForIdentity` in `payload.ts`).

Because the fingerprint covers the whole signer set, changing the authentication tier changes the fingerprint and therefore the link. The selector is locked while a receiver is connected (it has already pinned the current fingerprint).

The fingerprint travels out-of-band — either inside the share URL (compact mode) or read aloud over a separate channel (numeric/alpha modes). The receiver never gets the public keys directly; it only checks that the signer set in a signed message hashes to the fingerprint it expects.

The share link is only shown (and the Copy/QR buttons only enabled) once the keypairs exist, so every link carries a trust anchor. This document covers the **sender → receiver** direction. The opposite direction — proving to the sender that the public keys it encrypts to came from the receiver holding the link — is the HMAC over the key bundle keyed by the link's `#k` secret; see [security-model.md](security-model.md) (control 3) and `client/src/utils/encryption/receiverAuth.ts`.

## URL formats

| Format | URL contents | OOB requirement | Defeats |
| --- | --- | --- | --- |
| `compact` | `?fp=<base64url-16>` | None — fingerprint is in the URL | Passive eavesdroppers, server tampering with the wire payload. |
| `numeric` | `?fp-mode=numeric` | 20-digit code read aloud | Active MITM on the channel that carries the URL (email, chat, server) — the attacker can't see or guess the spoken code. |
| `alpha` | `?fp-mode=alpha` | 16-char Crockford base32 read aloud | Same as numeric but typeable. |

The numeric form keeps 8 bytes (64 bits) of the digest; alpha keeps 10 bytes (80 bits); compact keeps the full 16 bytes (128 bits). All three are leading-byte truncations of the same SHA-256 prefix — the verification code in `parseFingerprint` simply compares the leading bytes.

64 bits of preimage resistance is enough for a once-per-room comparison at sub-cryptographic threat models (a remote attacker has to forge a signer set whose fingerprint collides at 8 bytes — 2^64 work). For a stronger out-of-band check at the cost of length, use compact.

## QR handoff

For in-person sharing, the sender can flip on the **Show QR** toggle next to the share link. The QR encodes whatever URL is currently displayed, so:

- With format `compact`, the QR is fully self-contained — scanning it on the receiver's phone opens the room link with the fingerprint already pinned. No spoken code is required.
- With format `numeric` or `alpha`, the URL omits the fingerprint by design. The QR carries the URL; the readable verify code is shown directly under the QR for the sender to read aloud once the receiver has scanned. This preserves the OOB property even though the QR is shown next to the code.

The QR component (`client/src/components/qr-code/index.tsx`) lazy-imports the encoder on first render so it doesn't enter the SSR bundle, and the `ShareQr` card (`client/src/components/share-qr/index.tsx`) only mounts while the toggle is open.

The QR is a **trusted out-of-band channel only when the receiver's camera reads it directly off the sender's screen.** A photo of the QR in a chat app has the same threat model as the URL itself — a MITM on that channel could substitute the image. In that case keep using `numeric` / `alpha` and read the verify code on a separate channel.

## Wire envelope

`packForWire(payload, identity, context, onSign?)` always returns a signed envelope with one detached signature per signer, all over the same `message` bytes:

```ts
{ signed: true, v: 2, signers: [{ type, publicKey }, …], message: Uint8Array, signatures: Uint8Array[] }
```

Signing is mandatory. There is no unsigned mode: the signalling server relays the receiver's public keys, so without a signature it could encrypt and inject a transfer of its own. For the same reason a receive link must carry a trust anchor (`fp=` or `fp-mode=`); links without one are refused.

`unpackFromWire(serialized, expectedFingerprint, context)` does the symmetric thing:

1. Parse outer JSON.
2. The wire **must** be `signed: true`. Returns `{ ok: false, reason: 'downgrade' }` otherwise.
3. The signer list must contain only known signature schemes, no duplicates, always Dilithium, and exactly one signature per signer (`'malformed'` otherwise).
4. The fingerprint of the signer set must start with `expectedFingerprint` (leading-byte match — the comparison is over whatever the OOB code carried). Since the fingerprint covers **every** signer, stripping a signer to downgrade (e.g. dropping SPHINCS+) changes it and fails here.
5. **Every** signature must verify under its signer's key ([`verifyDetached`](../client/src/utils/encryption/signatures.ts)). One failure returns `'signature-invalid'`. A forger therefore has to break every scheme in the sender's tier. Each verified signature must also **fail** on a one-bit-altered message, or the result is `'verifier-self-test-failed'` (a verifier that accepts anything would fail open). The sender runs the same check on each signature it makes, before sending.
6. The inner JSON (`message`) is `{ v: 1, roomId, keysDigest, payload }`. `roomId` must equal this room (`'wrong-room'`) and `keysDigest` (SHA-256 of the public-key bundle the receiver handed out for this Send) must match (`'wrong-recipient'`). This stops a valid signature from being replayed into another room or onto another receiver.

On success it also returns the list of schemes that verified; the receive page shows it ("✓ Signatures verified (Dilithium Crystals, Falcon Crypto, MAYO-5)").

In `numeric` / `alpha` mode the receiver has no fingerprint until the user types the code: a text payload is stashed and verified once the code is entered, while a `file-meta` frame is refused with a prompt to enter the code and have the sender resend (chunks can't be stashed).

## Signed file frames

The file path uses the same `packForWire` / `unpackFromWire` machinery for both `file-meta` and `file-end` envelopes — the sender's identity is one signer set per room, and every JSON envelope on the channel is signed by all of it (so a file pays the signing cost twice). Binary chunk frames are **not** individually signed; they are protected by:

- DTLS at the WebRTC layer (point-to-point).
- The signed `ciphertextSha256` in `file-meta` plus the duplicate digest in `file-end` — the receiver verifies both before assembling and discards on mismatch.

A per-chunk signature would add kilobytes per 64 KB chunk (tens of kilobytes with SPHINCS+) for no additional security beyond what DTLS + the digest already give us.

## Failure surface

| Receiver `unpacked.reason` | Meaning |
| --- | --- |
| `downgrade` | The payload was not signed. Senders always sign, so treat as forgery/MITM. |
| `fingerprint-mismatch` | The sender's signer set is not the one the URL/OOB code points at. Likely cause: the sender changed the authentication strength, or refreshed after its session storage was lost, before the URL was re-shared. Worst case: active MITM, or a signer was stripped. The receiver re-shows the OOB code prompt so the user can retry. |
| `signature-invalid` | At least one signature did not verify under its signer's public key. Definitely tampered with. |
| `verifier-self-test-failed` | A signature verified, but this browser's verifier also accepted it on a one-bit-altered message. The local library is broken (it would accept forgeries), so the transfer can't be trusted. |
| `wrong-room` | Validly signed, but for a different room. Replay attempt. |
| `wrong-recipient` | Validly signed, but encrypted to a different receiver's keys (e.g. another tab in the same room answered the key request). |
| `malformed` | JSON parse failure, unknown/duplicate signer, missing Dilithium, or signature count mismatch. Usually a corrupt relay frame. |

The receiver UI surfaces each reason in a distinct toast and flips `status.value = 'rejected'` so a tampered transfer cannot accidentally be displayed as "received".
