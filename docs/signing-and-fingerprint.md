# Signing and fingerprint

Encryption alone protects the secrecy of the payload, not the identity of the sender. A network attacker who controls the URL or the signaling channel can swap their own public key in and read the receiver's traffic. The Dilithium signature + out-of-band fingerprint defends against that.

## Sender identity

On mount, the sender browser:

1. Calls `dilithium.keyPair()` (CRYSTALS-Dilithium, post-quantum signature). About 3 s on first use because of the WASM init.
2. Persists the keypair in `sessionStorage` under `safe-file-share:signing-key:<roomId>` so a refresh doesn't mint a new identity (which would invalidate any URL the user already shared).
3. Computes a 16-byte SHA-256 prefix of the public key — this is the **fingerprint**.

The fingerprint travels out-of-band — either inside the share URL (compact mode) or read aloud over a separate channel (numeric/alpha modes). The receiver never gets the public key directly; it only checks that the public key in a signed message hashes to the same fingerprint it expects.

## URL formats

| Format | URL contents | OOB requirement | Defeats |
| --- | --- | --- | --- |
| `compact` | `?fp=<base64url-16>` | None — fingerprint is in the URL | Passive eavesdroppers, server tampering with the wire payload. |
| `numeric` | `?fp-mode=numeric` | 20-digit code read aloud | Active MITM on the channel that carries the URL (email, chat, server) — the attacker can't see or guess the spoken code. |
| `alpha` | `?fp-mode=alpha` | 16-char Crockford base32 read aloud | Same as numeric but typeable. |

The numeric form keeps 8 bytes (64 bits) of the digest; alpha keeps 10 bytes (80 bits); compact keeps the full 16 bytes (128 bits). All three are leading-byte truncations of the same SHA-256 prefix — the verification code in `parseFingerprint` simply compares the leading bytes.

64 bits of preimage resistance is enough for a once-per-room comparison at sub-cryptographic threat models (a remote attacker has to forge a Dilithium key whose fingerprint collides at 8 bytes — 2^64 work). For a stronger out-of-band check at the cost of length, use compact.

## Wire envelope

`packForWire(payload, signer)` returns one of:

```ts
{ signed: true,  publicKey: Uint8Array, signedMessage: Uint8Array }   // Dilithium-signed
{ signed: false, inner: string }                                       // unsigned (when signing toggle is off)
```

`unpackFromWire(serialized, expectedFingerprint)` does the symmetric thing:

1. Parse outer JSON.
2. If `expectedFingerprint` is set, the wire **must** be `signed: true`. Returns `{ ok: false, reason: 'downgrade' }` otherwise.
3. Compare `SHA-256(publicKey)[0..expectedFingerprint.length] === expectedFingerprint` (leading-byte match — the comparison is over whatever the OOB code carried).
4. `dilithium.open(signedMessage, publicKey)` recovers the inner JSON. Failure returns `'signature-invalid'`.

## Signed file frames

The file path uses the same `packForWire` / `unpackFromWire` machinery for both `file-meta` and `file-end` envelopes — the sender's identity is one Dilithium key per room, and every JSON envelope on the channel is signed by it. Binary chunk frames are **not** individually signed; they are protected by:

- DTLS at the WebRTC layer (point-to-point).
- The signed `ciphertextSha256` in `file-meta` plus the duplicate digest in `file-end` — the receiver verifies both before assembling and discards on mismatch.

A per-chunk signature would be ~3 KB extra per 64 KB chunk (≈5 % overhead) for no additional security beyond what DTLS + the digest already give us.

## Failure surface

| Receiver `unpacked.reason` | Meaning |
| --- | --- |
| `downgrade` | The receiver pinned a fingerprint but the sender disabled signing. Treat as MITM. |
| `fingerprint-mismatch` | The sender's signing key is not the one the URL/OOB code points at. Likely cause: sender refreshed and a new key was minted before the URL was re-shared. Worst case: active MITM. The receiver re-shows the OOB code prompt so the user can retry. |
| `signature-invalid` | The signed message did not verify under the bundled public key. Definitely tampered with. |
| `malformed` | JSON parse failure. Usually a corrupt relay frame. |

The receiver UI surfaces each reason in a distinct toast and flips `status.value = 'rejected'` so a tampered transfer cannot accidentally be displayed as "received".
