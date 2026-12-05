import { EncryptionTypes } from '~/enums/encryptionTypes';
import { getKyber1024, getMceliece, getNtru, withLiboqsKem } from './cryptoLazy';

// KEM algorithms whose raw shared secrets feed the HKDF combiner.
//
// HPKE is intentionally excluded: it is a self-contained RFC 9180 KEM + AEAD
// that already runs its shared secret through HKDF internally and never exposes
// a raw secret to combine. Signature schemes (Dilithium/Falcon/SPHINCS+/MAYO/…)
// carry no shared secret at all — they provide integrity, not confidentiality.
export const COMBINER_KEM_TYPES = [
    EncryptionTypes.ntru,
    EncryptionTypes.crystalsKyber,
    EncryptionTypes.mceliece,
    EncryptionTypes.hqc,
    EncryptionTypes.frodokem,
    EncryptionTypes.ntruHps,
    EncryptionTypes.mlKem,
] as const;

const KEM_TYPE_SET = new Set<EncryptionTypes>(COMBINER_KEM_TYPES);

export function isCombinerKemType(type: EncryptionTypes): boolean {
    return KEM_TYPE_SET.has(type);
}

// Domain-separation label + version. Bumping the version deliberately changes
// every derived key and therefore invalidates in-flight ciphertexts produced by
// an older client — acceptable (and desirable) for a transient real-time
// transfer where both peers run the same deployed build.
const COMBINER_LABEL = 'safe-file-share/kem-combiner/v1';
const COMBINER_LABEL_BYTES = new TextEncoder().encode(COMBINER_LABEL);

// AES-GCM standard 96-bit nonce. Each layer draws a fresh random nonce; the
// derived key is unique per layer so there is no nonce-reuse-across-keys risk.
export const COMBINER_IV_BYTES = 12;

export type KemEncapResult = { sharedSecret: Uint8Array; cypherText: Uint8Array };
export type KemKeyPair = { publicKey: Uint8Array; privateKey: Uint8Array };

export async function kemGenerateKeyPair(type: EncryptionTypes): Promise<KemKeyPair> {
    switch (type) {
        case EncryptionTypes.ntru: {
            const { publicKey, privateKey } = await (await getNtru()).keyPair();
            return { publicKey: new Uint8Array(publicKey), privateKey: new Uint8Array(privateKey) };
        }
        case EncryptionTypes.mceliece: {
            const { publicKey, privateKey } = await (await getMceliece()).keyPair();
            return { publicKey: new Uint8Array(publicKey), privateKey: new Uint8Array(privateKey) };
        }
        case EncryptionTypes.crystalsKyber: {
            const Kyber1024 = await getKyber1024();
            const [publicKey, privateKey] = await new Kyber1024().generateKeyPair();
            return { publicKey: new Uint8Array(publicKey), privateKey: new Uint8Array(privateKey) };
        }
        case EncryptionTypes.hqc:
        case EncryptionTypes.frodokem:
        case EncryptionTypes.ntruHps:
        case EncryptionTypes.mlKem:
            return withLiboqsKem(type, (kem) => {
                const { publicKey, secretKey } = kem.generateKeyPair();
                return { publicKey: new Uint8Array(publicKey), privateKey: new Uint8Array(secretKey) };
            });
        default:
            throw new Error(`kemGenerateKeyPair called with non-KEM type ${EncryptionTypes[type]}`);
    }
}

// Encapsulate against the receiver's public key. KEM encapsulation is
// data-independent, so the cascade pre-runs every layer's encapsulation up
// front to gather all shared secrets before deriving any layer key.
export async function kemEncapsulate(type: EncryptionTypes, recipientPublicKey: Uint8Array): Promise<KemEncapResult> {
    switch (type) {
        case EncryptionTypes.ntru: {
            const ntru = await getNtru();
            const { cyphertext, secret } = await ntru.encrypt(recipientPublicKey);
            return { sharedSecret: new Uint8Array(secret), cypherText: new Uint8Array(cyphertext) };
        }
        case EncryptionTypes.mceliece: {
            const mceliece = await getMceliece();
            const { cyphertext, secret } = await mceliece.encrypt(recipientPublicKey);
            return { sharedSecret: new Uint8Array(secret), cypherText: new Uint8Array(cyphertext) };
        }
        case EncryptionTypes.crystalsKyber: {
            const Kyber1024 = await getKyber1024();
            const sender = new Kyber1024();
            const [cypherText, secret] = await sender.encap(recipientPublicKey);
            return { sharedSecret: new Uint8Array(secret), cypherText: new Uint8Array(cypherText) };
        }
        case EncryptionTypes.hqc:
        case EncryptionTypes.frodokem:
        case EncryptionTypes.ntruHps:
        case EncryptionTypes.mlKem:
            return withLiboqsKem(type, (kem) => {
                const { ciphertext, sharedSecret } = kem.encapsulate(recipientPublicKey);
                return { sharedSecret: new Uint8Array(sharedSecret), cypherText: new Uint8Array(ciphertext) };
            });
        default:
            throw new Error(`kemEncapsulate called with non-KEM type ${EncryptionTypes[type]}`);
    }
}

// Recover the shared secret from a KEM ciphertext with the receiver's private
// key. Mirrors `kemEncapsulate` exactly so both sides derive the same combiner
// input.
export async function kemDecapsulate(type: EncryptionTypes, privateKey: Uint8Array, cypherText: Uint8Array): Promise<Uint8Array> {
    switch (type) {
        case EncryptionTypes.ntru: {
            const ntru = await getNtru();
            return new Uint8Array(await ntru.decrypt(cypherText, privateKey));
        }
        case EncryptionTypes.mceliece: {
            const mceliece = await getMceliece();
            return new Uint8Array(await mceliece.decrypt(cypherText, privateKey));
        }
        case EncryptionTypes.crystalsKyber: {
            const Kyber1024 = await getKyber1024();
            const recipient = new Kyber1024();
            return new Uint8Array(await recipient.decap(cypherText, privateKey));
        }
        case EncryptionTypes.hqc:
        case EncryptionTypes.frodokem:
        case EncryptionTypes.ntruHps:
        case EncryptionTypes.mlKem:
            return withLiboqsKem(type, (kem) => new Uint8Array(kem.decapsulate(cypherText, privateKey)));
        default:
            throw new Error(`kemDecapsulate called with non-KEM type ${EncryptionTypes[type]}`);
    }
}

function u32(n: number): Uint8Array {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, n >>> 0, false);
    return b;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
    let total = 0;
    for (const p of parts) total += p.length;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const p of parts) {
        out.set(p, offset);
        offset += p.length;
    }
    return out;
}

export type CombinerKemLayer = { type: EncryptionTypes; sharedSecret: Uint8Array; cypherText: Uint8Array };

// HKDF-based KEM combiner.
//
// Instead of letting each KEM layer key its own AES-GCM wrap from its own shared
// secret (the "naive cascade"), every KEM layer key is derived from *all* KEM
// shared secrets at once. An attacker therefore has to break every KEM in the
// cascade before they can derive any layer key — the property a multi-family
// cascade is supposed to give.
//
//   IKM        = label ‖ Σ_i ( type_i ‖ len(ss_i) ‖ ss_i )           (cascade order)
//   transcript = label ‖ |order| ‖ Σ order_j
//                       ‖ |kem|  ‖ Σ_i ( type_i ‖ len(ct_i) ‖ ct_i )
//   salt       = SHA-256(transcript)
//   key_i      = HKDF-Expand(HKDF-Extract(salt, IKM),
//                            label ‖ type_i ‖ i ‖ |kem|, 32)
//
// The transcript binds the derived keys to the full algorithm list, its order,
// and every KEM ciphertext, which gives downgrade resistance (an attacker who
// swaps the algorithm list or tampers with a KEM ciphertext gets different keys
// and the AES-GCM tags fail) and domain separation across layers.
export async function deriveCombinedKemKeys(
    kemLayers: CombinerKemLayer[],
    fullLayerOrder: EncryptionTypes[],
): Promise<CryptoKey[]> {
    const ikmParts: Uint8Array[] = [COMBINER_LABEL_BYTES];
    for (const k of kemLayers) {
        ikmParts.push(Uint8Array.of(k.type & 0xff), u32(k.sharedSecret.length), k.sharedSecret);
    }
    const ikm = concatBytes(ikmParts);

    const transcriptParts: Uint8Array[] = [COMBINER_LABEL_BYTES, u32(fullLayerOrder.length)];
    for (const t of fullLayerOrder) transcriptParts.push(Uint8Array.of(t & 0xff));
    transcriptParts.push(u32(kemLayers.length));
    for (const k of kemLayers) {
        transcriptParts.push(Uint8Array.of(k.type & 0xff), u32(k.cypherText.length), k.cypherText);
    }
    const transcript = concatBytes(transcriptParts);
    const salt = new Uint8Array(await crypto.subtle.digest('SHA-256', transcript as BufferSource));

    const baseKey = await crypto.subtle.importKey('raw', ikm as BufferSource, 'HKDF', false, ['deriveBits']);

    const keys: CryptoKey[] = [];
    for (let i = 0; i < kemLayers.length; i++) {
        const info = concatBytes([COMBINER_LABEL_BYTES, Uint8Array.of(kemLayers[i].type & 0xff), u32(i), u32(kemLayers.length)]);
        const bits = await crypto.subtle.deriveBits(
            { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource },
            baseKey,
            256,
        );
        const key = await crypto.subtle.importKey('raw', bits, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
        keys.push(key);
    }
    return keys;
}
