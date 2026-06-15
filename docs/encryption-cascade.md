# Encryption cascade

The plaintext is wrapped by an ordered list of post-quantum-safe encryption layers, each chosen from a different family so a single algorithmic break does not expose the data.

## Why a cascade?

Standard practice in PQ deployments today: each finalist algorithm has a different mathematical hardness assumption. If RSA broke tomorrow you'd want to be standing on at least one PQ algorithm; if a lattice attack broke Kyber you'd want to be standing on a code-based or hash-based one. A cascade gives you **multiple** independent reasons the message stays secret.

## Layers

[`client/src/enums/encryptionTypes.ts`](../client/src/enums/encryptionTypes.ts) lists the available types. They group into:

| Family | Member(s) | Backed by |
| --- | --- | --- |
| Lattice (Module-LWE) | `crystalsKyber` | `mlkem` (npm) |
| Lattice (NTRU) | `ntru` | `ntru-js` (npm) |
| Lattice (LWE, Frodo) | `frodokem` | `liboqs-js` |
| Code-based | `mceliece`, `hqc` | `mceliece` (npm), `liboqs-js` |
| Hybrid public-key encryption | `hpkeJs` | `@hpke/core` (X25519+ChaCha20-Poly1305) — the classical anchor |
| Symmetric | `chacha20`, `aes256` | WebCrypto (AES-GCM) and `@noble/ciphers` |
| Signature (separate) | `dilithium`, `sphincs`, `superSphincs` | `pqcrypto.js`, `sphincs`, `supersphincs` |

Tiers in [`encryptionDuration.ts`](../client/src/enums/encryptionDuration.ts) pick which subset to cascade. `Fast` uses ~2 KEM layers; `UltraHigh` adds Classic McEliece and SPHINCS+ on top, which is why receiver-side keygen and sender-side signing both balloon.

## Order

`getCascadingEncryptionTypesForDuration(tier)` returns the layer order. The cascade applies them in the returned order; the receiver reverses the array and decrypts in reverse.

The cheapest layer goes innermost (closest to plaintext) and the heaviest outermost. This isn't strictly required — the cascade is order-invariant from a security standpoint — but it produces predictable size growth and lets us stop chunking early in `encryptMultipleTimes` if a layer fails.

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

- KEM (Kyber/NTRU/McEliece/HQC/Frodo) — uses `cypherText` + `iv` + `privateKey` to recover an AEAD key, then AES-GCM-decrypts the layer payload.
- HPKE — feeds the layer's `enc` ephemeral key plus the recipient `privateKey` into `@hpke/core` to open the AEAD.
- Symmetric (AES/ChaCha) — uses the wrapping layer's recovered key.

A failure at any layer returns `null`; the UI surfaces "Failed to decrypt the received data".

## Notable cost (sender wall time)

From `/memories/repo/perf-notes.md`, on i7-9750H Node 22 (browser is ~1.5–2× cold):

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
