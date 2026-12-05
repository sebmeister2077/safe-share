# Encryption cascade

The plaintext is wrapped by an ordered list of post-quantum key-encapsulation (KEM) layers from different mathematical families, so a single algorithmic break does not expose the data. Only algorithms that can actually encrypt are layers; signature schemes authenticate the sender instead (see [signing-and-fingerprint.md](signing-and-fingerprint.md)).

## Why a cascade?

Standard practice in PQ deployments today: each finalist algorithm has a different mathematical hardness assumption. If a lattice attack broke Kyber you'd want to be standing on a different lattice problem (FrodoKEM's plain LWE) or a code-based one (HQC, McEliece). A cascade gives you **multiple** independent reasons the message stays secret.

## Layers

[`client/src/enums/encryptionTypes.ts`](../client/src/enums/encryptionTypes.ts) lists the available types; [`encryptionFamilies.ts`](../client/src/enums/encryptionFamilies.ts) classifies each as `encryption` or `authentication`. The encryption ones:

| Family | Member(s) | Backed by (see `utils/encryption/cryptoLazy.ts`) |
| --- | --- | --- |
| Lattice (Module-LWE) | `crystalsKyber`, `mlKem` | `crystals-kyber-js` (round-3 Kyber1024), `@oqs/liboqs-js` (ML-KEM-1024, FIPS 203) |
| Lattice (NTRU Prime) | `ntru` | `ntru` (Streamlined NTRU Prime, sntrup1277 — despite the package name) |
| Lattice (NTRU) | `ntruHps` | `@oqs/liboqs-js` (NTRU-HPS-4096-1229) |
| Lattice (LWE, Frodo) | `frodokem` | `@oqs/liboqs-js` (FrodoKEM-976-AES) |
| Code-based | `hqc`, `mceliece` | `@oqs/liboqs-js` (HQC-256), `mceliece` |
| Classical — **disabled** | `hpkeJs` | `@hpke/core` (DHKEM P-256, HKDF-SHA256, AES-128-GCM) |

KEM layers are wrapped with WebCrypto AES-GCM keyed by the combiner below. All liboqs-js KEMs go through `withLiboqsKem` in `cryptoLazy.ts` (one factory table, instance always destroyed).

ML-KEM-1024 shares Kyber's module-LWE assumption, so it adds no new hardness assumption; it is there because the `crystals-kyber-js` layer is the pre-standard round-3 Kyber, and ML-KEM gives the FIPS 203 algorithm from an independent implementation (a bug in either library no longer exposes that layer). NTRU-HPS and NTRU Prime use different rings (xⁿ − 1 vs. the field-like xᵖ − x − 1), which is why both are kept.

### Candidates evaluated and not added (Nov 2026)

- **sntrup761** (liboqs-js) — weaker parameter set of the NTRU Prime layer already present (sntrup1277).
- **eFrodoKEM** (liboqs-js) — ephemeral variant of FrodoKEM; same problem, same cost.
- **BIKE** — no browser build (not in liboqs-js; no maintained npm port).
- **NTRU+ / SMAUG-T** (Korean KpqC standards) — only single-maintainer npm ports (`kpqc`, `@killd21/kpqc`) with no review history; any library runs in the app origin and could read plaintext, so these fail the supply-chain bar.
- **NTRU Prime pure-JS** (`@hicaru/ntrup.js`, 0.0.x) and **LNQC** (`@lanitlabs/pqc-lnqc714`, non-standard unreviewed scheme) — same reason.

**HPKE is disabled.** Its P-256 ECDH is broken by Shor's algorithm on a large quantum computer, so it is in no tier and the share page shows it greyed out with that reason. The code path is kept so re-enabling it is a one-line tier change.

Hash-based, multivariate and isogeny families have no encryption layer on purpose: hashes can only build signatures, no multivariate encryption scheme has survived cryptanalysis, and SIKE (isogeny) was broken in 2022. The share page leaves hash-based and multivariate out of the encryption section entirely, because those families can't do encryption. It keeps the isogeny card and explains why it is empty.

Tiers in [`encryptionDuration.ts`](../client/src/enums/encryptionDuration.ts) (`encryptionDurationMappings`) pick which subset to cascade: `Fast` = NTRU Prime, Kyber, FrodoKEM, NTRU-HPS, ML-KEM; `Medium` adds HQC; `High` adds Classic McEliece. `UltraHigh` adds nothing to encryption and is not offered in the encryption picker. Receiver-side keygen (McEliece) is what makes `High` slow.

## Order

`getCascadingEncryptionTypesForDuration(tier)` returns the layer order. The cascade applies them in the returned order; the receiver reverses the array and decrypts in reverse.

Tiers are cumulative and applied in tier order (all `Fast` algorithms first, then `Medium`, …), so heavier algorithms from higher tiers sit outermost. `encryptMultipleTimes` stops early if a layer fails. Order is also bound into the **KEM combiner** transcript (below), so it is part of what the AEAD tags authenticate — an attacker cannot silently reorder or drop layers.

## KEM combiner (HKDF)

The KEM layers (`ntru`, `crystalsKyber`, `mceliece`, `hqc`, `frodokem`, `ntruHps`, `mlKem`) do **not** each key their `AES-GCM` wrap from their own shared secret in isolation — that "naive cascade" only forces an attacker to break KEMs one at a time as they peel layers. Instead, [`kemCombiner.ts`](../client/src/utils/encryption/kemCombiner.ts) derives every KEM layer key from *all* shared secrets at once:

```
IKM        = label ‖ Σ_i ( type_i ‖ len(ss_i) ‖ ss_i )            // cascade order
transcript = label ‖ |order| ‖ Σ order_j
                   ‖ |kem|   ‖ Σ_i ( type_i ‖ len(ct_i) ‖ ct_i )
salt       = SHA-256(transcript)
key_i      = HKDF-Expand( HKDF-Extract(salt, IKM),
                          label ‖ type_i ‖ i ‖ |kem|, 32 )
```

`WebCrypto` does Extract+Expand in a single `deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info })` call. The result:

- **All-or-nothing.** Every `key_i` depends on every `ss_i`, so an attacker must break **all** KEMs before deriving any layer key.
- **Transcript binding / downgrade resistance.** The salt covers the full algorithm list, its order, and every KEM ciphertext. Swapping the algorithm list or tampering with a KEM ciphertext changes the keys and every AES-GCM tag fails.
- **Domain separation.** The HKDF `info` carries the layer type and index, so no two layers ever share a key.

Keys are 32-byte AES-GCM with a fresh 12-byte nonce per layer. HPKE (disabled) is **not** part of the combiner: it is a self-contained RFC 9180 KEM+AEAD that already HKDFs its own secret. Versioning lives in the `label` (`safe-file-share/kem-combiner/v1`); bumping it deliberately invalidates older ciphertexts.

## What `encryptMultipleTimes` returns

```ts
{
  encryptedData: Uint8Array,                       // final ciphertext after all layers
  otherReturned: Array<Record<string, unknown>>    // per-layer descriptor (IV, KEM ciphertext)
}
```

The descriptors travel with the ciphertext as `WirePayload.layers`. The receiver iterates them in reverse, plus its own private keys, to undo each layer.

## What `dencryptMultipleData` does

```ts
const opts = buildDecryptOptions(layers, receiverPrivateKeys); // reversed; null if any layer isn't a KEM/HPKE layer we hold a key for
const plaintext = opts && await dencryptMultipleData(ciphertext, opts);
```

For each layer, the matching `decryptData` branch:

- KEM (Kyber/NTRU/McEliece/HQC/Frodo) — `dencryptMultipleData` first decapsulates **every** KEM layer's `cypherText` with the matching `privateKey` to recover all shared secrets, re-runs the same HKDF combiner to re-derive the per-layer keys, then AES-GCM-decrypts each KEM layer in reverse order. A single missing/mismatched secret (or any tampered KEM ciphertext) yields different keys and the AES-GCM tags fail.
- HPKE (disabled) — feeds the layer's `enc` ephemeral key plus the recipient `privateKey` into `@hpke/core` to open the AEAD.

Signature "layers" from older senders are rejected by `buildDecryptOptions`. A failure at any layer returns `null`; the UI surfaces "Failed to decrypt the received data".

## Notable cost (sender wall time)

Measured on an i7-9750H with Node 22 (browser is ~1.5–2× slower when cold); `client/scripts/bench-pq.mjs` reproduces the liboqs rows:

| Algorithm | keypair | encap | decap |
| --- | --- | --- | --- |
| mceliece keygen (receiver) | **4–9 s** | — | — |
| HQC-256 | 47 ms | 91 ms | 145 ms |
| FrodoKEM-976-AES | 23 ms | 26 ms | 25 ms |
| NTRU-HPS-4096-1229 | 39 ms | 0.6 ms | 1.4 ms |
| ML-KEM-1024 | <1 ms | 0.4 ms | 0.5 ms |
| NTRU Prime sntrup1277 (`ntru`) | 105 ms | 20 ms | 5 ms |

McEliece keygen dominates the high tiers' "preparing keys" phase, which is why the sender forwards `KeygenProgress` events to its own progress bar — otherwise the bar would freeze for 10+ seconds. Signing costs (SPHINCS+ ≈ 5–7 s per signature in Node) are listed in [signing-and-fingerprint.md](signing-and-fingerprint.md).

## Pre-send self-test

Before the first real use of each KEM in a tab, [`selfTest.ts`](../client/src/utils/encryption/selfTest.ts) round-trips it with throwaway keys (`selfTestKem`). It fails a KEM if:

- decapsulation doesn't recover the encapsulated shared secret;
- the secret is shorter than 16 bytes or all zeros;
- two encapsulations to the same key give the same secret or ciphertext (broken randomness);
- decapsulating a ciphertext with one bit flipped yields the real secret (no implicit rejection).

The checks are behavioural, not known-answer tests: none of the libraries expose seeded key generation.

The share page starts `selfTestKems` right after it sends `RequestPublicRequestKey`, so it runs while the receiver generates its keys and normally adds no wait. Once the keys arrive the sender awaits the results. Passing results are cached for the tab. A failure is retried on the next Send, but a failed code download usually needs a page reload, because the browser caches failed module imports.

### Minimum cascade

Failing KEMs are dropped from the cascade, but never below a minimum: **at least 3 KEMs covering at least 2 different hardness problems** (`CASCADE_MIN_KEMS`, `CASCADE_MIN_PROBLEMS` and `cascadeStrength` in `selfTest.ts`). Problems are counted per KEM, not per family, because the Fast tier is all lattice:

| Problem | KEMs |
| --- | --- |
| module-LWE | Kyber, ML-KEM |
| NTRU | NTRU-HPS |
| NTRU Prime | NTRU Prime (`ntru`) |
| plain LWE | FrodoKEM |
| quasi-cyclic codes | HQC |
| Goppa codes | Classic McEliece |

Every tier meets the minimum on its own (`selfTest.test.ts` checks this).

- **Below the minimum:** the sender refuses to send and names what passed.
- **Above the minimum, with failures:** the send pauses at "Waiting for your confirmation" and the sender sees which algorithms failed and which will be used. Cancel aborts the transfer like the Abort button, and `SendAborted` resets the receiver.
- **On the receiver:** it compares the signed layer list with the keys it handed out. It rejects a transfer below the minimum (before allocating anything for a file), and otherwise shows "Encrypted with X of Y requested algorithms", as a warning naming the left-out algorithms when Y > X.

**Why a remote attacker can't force a downgrade:** the self-test takes no network input. Keys, encapsulation and decapsulation are all local to the sender's tab. What can make an algorithm fail is its code failing to download (a flaky network, the host, or someone resetting connections at the right moment) or the device running out of memory. The minimum and the explicit confirmation bound that. Dropping a layer is safe for the protocol: the receiver handed out keys for every requested type and simply doesn't use some of them, and the combiner transcript and the signed layer list bind the reduced set, so nobody else can shrink it further.

Signature schemes can't be dropped, because the fingerprint pins the whole signer set. They are checked on every real signature instead ([`signatures.ts`](../client/src/utils/encryption/signatures.ts)):

- **Sender:** `packForWire` verifies each fresh signature and checks that a one-bit change to the message makes it fail (`signatureBehaves`). If not, it throws and nothing is sent.
- **Receiver:** after a signature verifies, `unpackFromWire` checks that the same signature fails on an altered message (`verifierRejectsAlteredMessage`). A verifier that accepts anything would otherwise fail open; the transfer is rejected as `verifier-self-test-failed`.

## What is **not** in the cascade

- File size, chunk count and the ciphertext digest — these live in the signed `file-meta` envelope. The file's name and MIME type **are** encrypted (a header at the front of the plaintext). See `file-flow.md` § File metadata.
- `transferTimer` / `SendStarted` payload — those are UI-only metadata, never carry secret data.
