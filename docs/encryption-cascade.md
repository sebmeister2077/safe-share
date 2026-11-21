# Encryption cascade

The plaintext is wrapped by an ordered list of post-quantum-safe encryption layers, each chosen from a different family so a single algorithmic break does not expose the data.

## Why a cascade?

Standard practice in PQ deployments today: each finalist algorithm has a different mathematical hardness assumption. If RSA broke tomorrow you'd want to be standing on at least one PQ algorithm; if a lattice attack broke Kyber you'd want to be standing on a code-based or hash-based one. A cascade gives you **multiple** independent reasons the message stays secret.

## Layers

[`client/src/enums/encryptionTypes.ts`](../client/src/enums/encryptionTypes.ts) lists the available types. They group into:

| Family | Member(s) | Backed by (see `utils/encryption/cryptoLazy.ts`) |
| --- | --- | --- |
| Lattice (Module-LWE) | `crystalsKyber` | `crystals-kyber-js` (Kyber1024) |
| Lattice (NTRU) | `ntru` | `ntru` |
| Lattice (LWE, Frodo) | `frodokem` | `@oqs/liboqs-js` (FrodoKEM-976-AES) |
| Code-based | `mceliece`, `hqc` | `mceliece`, `@oqs/liboqs-js` (HQC-256) |
| Hybrid public-key encryption | `hpkeJs` | `@hpke/core` (DHKEM P-256, HKDF-SHA256, AES-128-GCM) — the classical anchor |
| Signature schemes used as "layers" | `superdilithium`, `falcon`, `dilithiumCrystals`, `mayo`, `sphincs`, `supersphincs` | `superdilithium`, `falcon-crypto`, `dilithium-crystals`, `@oqs/liboqs-js` (MAYO-5), `sphincs`, `supersphincs` |

KEM layers are wrapped with WebCrypto AES-GCM keyed by the combiner below.

> **Signature layers add no security.** Each signature "layer" generates a throwaway keypair, signs the data and ships the public key in the layer descriptor, so it provides neither confidentiality nor sender authenticity. Sender authenticity comes only from the outer Dilithium envelope (see [signing-and-fingerprint.md](signing-and-fingerprint.md)). Removing or replacing these layers is on the backlog.

Tiers in [`encryptionDuration.ts`](../client/src/enums/encryptionDuration.ts) (`encryptionDurationMappings`) pick which subset to cascade: `Fast` = superDilithium, HPKE, Falcon, NTRU, Kyber, FrodoKEM, MAYO; `Medium` adds Dilithium and HQC; `High` adds Classic McEliece; `UltraHigh` adds SPHINCS+ and superSPHINCS — which is why receiver-side keygen (McEliece) and sender-side signing (SPHINCS+) balloon on the top tiers.

## Order

`getCascadingEncryptionTypesForDuration(tier)` returns the layer order. The cascade applies them in the returned order; the receiver reverses the array and decrypts in reverse.

Tiers are cumulative and applied in tier order (all `Fast` algorithms first, then `Medium`, …), so heavier algorithms from higher tiers sit outermost. `encryptMultipleTimes` stops early if a layer fails. Order is also bound into the **KEM combiner** transcript (below), so it is part of what the AEAD tags authenticate — an attacker cannot silently reorder or drop layers.

## KEM combiner (HKDF)

The KEM layers (`ntru`, `crystalsKyber`, `mceliece`, `hqc`, `frodokem`) do **not** each key their `AES-GCM` wrap from their own shared secret in isolation — that "naive cascade" only forces an attacker to break KEMs one at a time as they peel layers. Instead, [`kemCombiner.ts`](../client/src/utils/encryption/kemCombiner.ts) derives every KEM layer key from *all* shared secrets at once:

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

Keys are 32-byte AES-GCM with a fresh 12-byte nonce per layer. HPKE and the signature layers are **not** part of the combiner: HPKE is a self-contained RFC 9180 KEM+AEAD that already HKDFs its own secret, and signatures carry no shared secret. Versioning lives in the `label` (`safe-file-share/kem-combiner/v1`); bumping it deliberately invalidates older ciphertexts.

## What `encryptMultipleTimes` returns

```ts
{
  encryptedData: Uint8Array,                       // final ciphertext after all layers
  otherReturned: Array<Record<string, unknown>>    // per-layer descriptor (IV, KEM ciphertext, public keys)
}
```

The descriptors travel with the ciphertext as `WirePayload.layers`. The receiver iterates them in reverse, plus its own private keys, to undo each layer.

## What `dencryptMultipleData` does

```ts
const opts = [...layers].reverse().map(layer => ({
  type: layer.type,
  ...stuffNeededForThisLayer,
  privateKey: receiverPrivateKeys[layer.type],
}));
const plaintext = await dencryptMultipleData(ciphertext, opts);
```

For each layer, the matching `decryptData` branch:

- KEM (Kyber/NTRU/McEliece/HQC/Frodo) — `dencryptMultipleData` first decapsulates **every** KEM layer's `cypherText` with the matching `privateKey` to recover all shared secrets, re-runs the same HKDF combiner to re-derive the per-layer keys, then AES-GCM-decrypts each KEM layer in reverse order. A single missing/mismatched secret (or any tampered KEM ciphertext) yields different keys and the AES-GCM tags fail.
- HPKE — feeds the layer's `enc` ephemeral key plus the recipient `privateKey` into `@hpke/core` to open the AEAD.
- Signature (Dilithium/Falcon/SPHINCS+/MAYO/…) — verifies and unwraps the signed envelope.

A failure at any layer returns `null`; the UI surfaces "Failed to decrypt the received data".

## Notable cost (sender wall time)

Measured on an i7-9750H with Node 22 (browser is ~1.5–2× slower when cold); `client/scripts/bench-pq.mjs` reproduces the HQC / FrodoKEM / MAYO rows:

| Algorithm | keypair | sign / encap | open / decap |
| --- | --- | --- | --- |
| sphincs | ~500 ms | **~6–7 s** | ~10 ms |
| superSphincs | ~600–740 ms | **~6.4–6.8 s** | ~10 ms |
| mceliece keygen (receiver) | **4–9 s** | — | — |
| HQC-256 | 47 ms | 91 ms | 145 ms |
| FrodoKEM-976-AES | 23 ms | 26 ms | 25 ms |
| MAYO-5 | 14 ms | 19 ms | 11 ms |

McEliece keygen dominates the high tiers' "preparing keys" phase, which is why the sender forwards `KeygenProgress` events to its own progress bar — otherwise the bar would freeze for 10+ seconds.

## What is **not** in the cascade

- File name and MIME type — these live in the signed `file-meta` envelope, not inside the cascade. See `file-flow.md` § Filename leakage.
- `transferTimer` / `SendStarted` payload — those are UI-only metadata, never carry secret data.
