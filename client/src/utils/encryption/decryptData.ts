import { EncryptionTypes } from '~/enums/encryptionTypes';
import { type MakeConditionalType } from '~/models/UtilityTypes';
import { SUBTLE_ENCRYPTION_ALGORITHM } from './encryptData';
import { $ } from '@builder.io/qwik';
import {
    getHpkeSuite,
    getKyber1024,
    getLiboqs,
    getMceliece,
    getNtru,
} from './cryptoLazy';
import { deriveCombinedKemKeys, isCombinerKemType, kemDecapsulate } from './kemCombiner';

type ExtraData =
    | MakeConditionalType<{ privateKey: CryptoKey; enc: Uint8Array }, EncryptionTypes.hpkeJs>
    | MakeConditionalType<
        { privateKey: Uint8Array; cypherText: Uint8Array; iv: Uint8Array },
        EncryptionTypes.ntru | EncryptionTypes.crystalsKyber | EncryptionTypes.mceliece | EncryptionTypes.hqc | EncryptionTypes.frodokem
    >;

// Turns the sender's layer descriptors (innermost first) into decrypt options
// (outermost first) paired with this receiver's private keys. Returns null for
// any layer that isn't a KEM/HPKE layer this receiver holds a key for — e.g. a
// signature "layer" from an older sender, which carries no confidentiality.
export function buildDecryptOptions(layers: unknown[], privateKeys: Record<number, unknown>): ExtraData[] | null {
    const options: ExtraData[] = [];
    for (const raw of [...layers].reverse()) {
        if (!raw || typeof raw !== 'object') return null;
        const layer = raw as { type?: unknown; enc?: unknown; cypherText?: unknown; iv?: unknown };
        const privateKey = privateKeys[layer.type as number];
        if (!privateKey) return null;
        switch (layer.type) {
            case EncryptionTypes.hpkeJs:
                if (!(layer.enc instanceof Uint8Array)) return null;
                options.push({ type: layer.type, enc: new Uint8Array(layer.enc), privateKey: privateKey as CryptoKey });
                break;
            case EncryptionTypes.ntru:
            case EncryptionTypes.crystalsKyber:
            case EncryptionTypes.mceliece:
            case EncryptionTypes.hqc:
            case EncryptionTypes.frodokem:
                if (!(layer.cypherText instanceof Uint8Array) || !(layer.iv instanceof Uint8Array)) return null;
                options.push({
                    type: layer.type,
                    cypherText: new Uint8Array(layer.cypherText),
                    iv: new Uint8Array(layer.iv),
                    privateKey: privateKey as Uint8Array,
                });
                break;
            default:
                return null;
        }
    }
    return options;
}

export const decryptData = $(async function (data: Uint8Array, opts: ExtraData): Promise<Uint8Array | null> {
    try {
        switch (opts.type) {
            case EncryptionTypes.hpkeJs: {
                const { privateKey, enc } = opts;
                const suite = await getHpkeSuite();
                const receiver = await suite.createRecipientContext({
                    recipientKey: privateKey,
                    enc,
                });
                const buffer = await receiver.open(data);
                return new Uint8Array(buffer);
            }

            //Code based encryptions
            case EncryptionTypes.ntru: {
                const { privateKey, cypherText, iv } = opts;
                const ntru = await getNtru();
                const secret = await ntru.decrypt(cypherText, privateKey);

                const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                    name: SUBTLE_ENCRYPTION_ALGORITHM,
                    iv: iv as BufferSource,
                };
                const key = await crypto.subtle.importKey('raw', secret as BufferSource, algorithm, false, ['decrypt']);
                const encryptedData = await crypto.subtle.decrypt(algorithm, key, data as BufferSource);

                return new Uint8Array(encryptedData);
            }
            case EncryptionTypes.mceliece: {
                const { privateKey, cypherText, iv } = opts;
                const mceliece = await getMceliece();
                const secret = await mceliece.decrypt(cypherText, privateKey);

                const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                    name: SUBTLE_ENCRYPTION_ALGORITHM,
                    iv: iv as BufferSource,
                };
                const key = await crypto.subtle.importKey('raw', secret as BufferSource, algorithm, false, ['decrypt']);
                const encryptedData = await crypto.subtle.decrypt(algorithm, key, data as BufferSource);

                return new Uint8Array(encryptedData);
            }
            case EncryptionTypes.crystalsKyber: {
                const { privateKey, cypherText, iv } = opts;
                const Kyber1024 = await getKyber1024();
                const recipient = new Kyber1024();
                const secret = await recipient.decap(cypherText, privateKey);

                const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                    name: SUBTLE_ENCRYPTION_ALGORITHM,
                    iv: iv as BufferSource,
                };
                const key = await crypto.subtle.importKey('raw', secret as BufferSource, algorithm, false, ['decrypt']);
                const encryptedData = await crypto.subtle.decrypt(algorithm, key, data as BufferSource);

                return new Uint8Array(encryptedData);
            }
            case EncryptionTypes.hqc: {
                const { privateKey, cypherText, iv } = opts;
                const oqs = await getLiboqs();
                const inst = await oqs.createHQC256();
                try {
                    const secret = inst.decapsulate(cypherText, privateKey);
                    const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                        name: SUBTLE_ENCRYPTION_ALGORITHM,
                        iv: iv as BufferSource,
                    };
                    // Mirror the SHA-256 derivation in encryptData (HQC ss = 64 B).
                    const aesKeyBytes = await crypto.subtle.digest('SHA-256', secret as BufferSource);
                    const key = await crypto.subtle.importKey('raw', aesKeyBytes, algorithm, false, ['decrypt']);
                    const encryptedData = await crypto.subtle.decrypt(algorithm, key, data as BufferSource);
                    return new Uint8Array(encryptedData);
                } finally {
                    inst.destroy();
                }
            }
            case EncryptionTypes.frodokem: {
                const { privateKey, cypherText, iv } = opts;
                const oqs = await getLiboqs();
                const inst = await oqs.createFrodoKEM976AES();
                try {
                    const secret = inst.decapsulate(cypherText, privateKey);
                    const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                        name: SUBTLE_ENCRYPTION_ALGORITHM,
                        iv: iv as BufferSource,
                    };
                    // Mirror the SHA-256 derivation in encryptData (FrodoKEM-976 ss = 24 B).
                    const aesKeyBytes = await crypto.subtle.digest('SHA-256', secret as BufferSource);
                    const key = await crypto.subtle.importKey('raw', aesKeyBytes, algorithm, false, ['decrypt']);
                    const encryptedData = await crypto.subtle.decrypt(algorithm, key, data as BufferSource);
                    return new Uint8Array(encryptedData);
                } finally {
                    inst.destroy();
                }
            }
            default:
                return null;
        }
    } catch (e) {
        console.error(`Error decrypting algorithm: ${EncryptionTypes[opts.type]}`, e);
        return null;
    }
});

export const decodeText = $(function (encoded: Uint8Array): string {
    const decoder = new TextDecoder();
    return decoder.decode(encoded);
});

export const dencryptMultipleData = $(async function (data: Uint8Array, decriptionOptions: ExtraData[]): Promise<Uint8Array | null> {
    if (decriptionOptions.length === 0) return null;

    // Options arrive outermost-first (the receiver reverses `payload.layers`).
    // Recover the forward cascade order so the combiner transcript is rebuilt
    // byte-for-byte the way the sender built it.
    const forward = [...decriptionOptions].reverse();
    const fullOrder = forward.map((o) => o.type);

    // Phase 1 — recover every KEM shared secret, then re-derive the same
    // combined AES keys the sender used. A failure here (wrong key, tampered
    // ciphertext) collapses to a null result like any other decrypt failure.
    const combinedKeyByForwardIndex = new Map<number, CryptoKey>();
    try {
        const kemLayers: { sharedSecret: Uint8Array; cypherText: Uint8Array; type: EncryptionTypes }[] = [];
        const forwardIndexForKem: number[] = [];
        for (let i = 0; i < forward.length; i++) {
            const option = forward[i] as { type: EncryptionTypes; cypherText?: Uint8Array; privateKey?: Uint8Array };
            if (!isCombinerKemType(option.type)) continue;
            if (!option.cypherText || !(option.privateKey instanceof Uint8Array)) return null;
            const sharedSecret = await kemDecapsulate(option.type, option.privateKey, option.cypherText);
            kemLayers.push({ sharedSecret, cypherText: option.cypherText, type: option.type });
            forwardIndexForKem.push(i);
        }
        if (kemLayers.length > 0) {
            const keys = await deriveCombinedKemKeys(kemLayers, fullOrder);
            forwardIndexForKem.forEach((fi, j) => combinedKeyByForwardIndex.set(fi, keys[j]));
        }
    } catch (e) {
        console.error('Error deriving combined KEM keys', e);
        return null;
    }

    // Phase 2 — unwrap from outermost to innermost. KEM layers use the combined
    // key; everything else goes through the per-layer `decryptData`.
    let decrypted: Uint8Array | null = data;
    for (let i = forward.length - 1; i >= 0; i--) {
        if (decrypted == null) return null;
        const combinedKey = combinedKeyByForwardIndex.get(i);
        if (combinedKey) {
            const option = forward[i] as { type: EncryptionTypes; iv: Uint8Array };
            try {
                const plain: ArrayBuffer = await crypto.subtle.decrypt(
                    { name: SUBTLE_ENCRYPTION_ALGORITHM, iv: option.iv as BufferSource },
                    combinedKey,
                    decrypted as BufferSource,
                );
                decrypted = new Uint8Array(plain);
            } catch (e) {
                console.error(`Error decrypting combined KEM layer: ${EncryptionTypes[option.type]}`, e);
                return null;
            }
        } else {
            decrypted = await decryptData(decrypted, forward[i]);
        }
    }
    return decrypted;
});
