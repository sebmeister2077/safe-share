import { EncryptionTypes } from '~/enums/encryptionTypes';
import { type PickFromConditionalType, type MakeConditionalType } from '~/models/UtilityTypes';
import { $ } from '@builder.io/qwik';
import {
    getDilithium,
    getFalcon,
    getHpkeSuite,
    getKyber1024,
    getLiboqs,
    getMceliece,
    getNtru,
    getSphincs,
    getSuperDilithium,
    getSuperSphincs,
} from './cryptoLazy';
import { COMBINER_IV_BYTES, deriveCombinedKemKeys, isCombinerKemType, kemEncapsulate } from './kemCombiner';

export type EncryptionOutput = {
    encryptedData: Uint8Array;
} & (
        | MakeConditionalType<
            {
                publicKey: Uint8Array;
            },
            | EncryptionTypes.sphincs
            | EncryptionTypes.supersphincs
            | EncryptionTypes.superdilithium
            | EncryptionTypes.falcon
            | EncryptionTypes.dilithiumCrystals
            | EncryptionTypes.mayo
        >
        | MakeConditionalType<
            {
                enc: ArrayBuffer;
            },
            EncryptionTypes.hpkeJs
        >
        | MakeConditionalType<
            {
                cypherText: Uint8Array;
                iv: Uint8Array;
            },
            EncryptionTypes.ntru | EncryptionTypes.crystalsKyber | EncryptionTypes.mceliece | EncryptionTypes.hqc | EncryptionTypes.frodokem
        >
    );
export type EncryptDataInput =
    | MakeConditionalType<
        // eslint-disable-next-line @typescript-eslint/no-empty-object-type
        {},
        | EncryptionTypes.sphincs
        | EncryptionTypes.supersphincs
        | EncryptionTypes.superdilithium
        | EncryptionTypes.falcon
        | EncryptionTypes.dilithiumCrystals
        | EncryptionTypes.mayo
    >
    | MakeConditionalType<
        {
            recipientPublicKey: CryptoKey;
        },
        EncryptionTypes.hpkeJs
    >
    | MakeConditionalType<
        {
            recipientPublicKey: Uint8Array;
        },
        EncryptionTypes.ntru | EncryptionTypes.crystalsKyber | EncryptionTypes.mceliece | EncryptionTypes.hqc | EncryptionTypes.frodokem
    >;
export const encryptData = $(async function <Type extends EncryptionTypes>(
    data: Uint8Array,
    opts: { type: Type } & EncryptDataInput,
): Promise<null | EncryptionOutput> {
    const __t0 = performance.now();
    const __log = (stage: string, extra?: Record<string, unknown>) => {
        console.log(
            `[encryptData] ${opts.type} ${stage} @ ${Math.round(performance.now() - __t0)} ms` +
            (extra ? ' ' + JSON.stringify(extra) : ''),
        );
    };
    __log('begin', { inputBytes: data.byteLength });
    switch (opts.type) {
        //Message type encryptions
        case EncryptionTypes.sphincs: {
            const sphincs = await getSphincs();
            __log('module loaded');
            const { privateKey, publicKey } = await sphincs.keyPair();
            __log('keyPair done');
            const encryptedData = await sphincs.sign(data, privateKey);
            __log('sign done', { signatureBytes: encryptedData.byteLength });
            return { encryptedData, publicKey, type: opts.type };
        }
        case EncryptionTypes.supersphincs: {
            const superSphincs = await getSuperSphincs();
            __log('module loaded');
            const { privateKey, publicKey } = await superSphincs.keyPair();
            __log('keyPair done');
            const encryptedData = await superSphincs.sign(data, privateKey);
            __log('sign done', { signatureBytes: encryptedData.byteLength });
            return { encryptedData, publicKey, type: opts.type };
        }
        case EncryptionTypes.superdilithium: {
            const superDilithium = await getSuperDilithium();
            __log('module loaded');
            const { privateKey, publicKey } = await superDilithium.keyPair();
            __log('keyPair done');
            const encryptedData = await superDilithium.sign(data, privateKey);
            __log('sign done', { signatureBytes: encryptedData.byteLength });
            return { encryptedData, publicKey, type: opts.type };
        }
        case EncryptionTypes.falcon: {
            const falcon = await getFalcon();
            __log('module loaded');
            const { privateKey, publicKey } = await falcon.keyPair();
            __log('keyPair done');
            const encryptedData = await falcon.sign(data, privateKey);
            __log('sign done', { signatureBytes: encryptedData.byteLength });
            return { encryptedData, publicKey, type: opts.type };
        }
        case EncryptionTypes.dilithiumCrystals: {
            const dilithium = await getDilithium();
            __log('module loaded');
            const { privateKey, publicKey } = await dilithium.keyPair();
            __log('keyPair done');
            const encryptedData = await dilithium.sign(data, privateKey);
            __log('sign done', { signatureBytes: encryptedData.byteLength });
            return { encryptedData, publicKey, type: opts.type };
        }
        case EncryptionTypes.hpkeJs: {
            const { recipientPublicKey } = opts as PickFromConditionalType<EncryptDataInput, EncryptionTypes.hpkeJs>;
            const suite = await getHpkeSuite();
            __log('suite ready');
            const sender = await suite.createSenderContext({
                recipientPublicKey: recipientPublicKey,
            });
            __log('sender context');
            const buffer = await sender.seal(data);
            const encryptedData = new Uint8Array(buffer);
            __log('seal done', { ctBytes: encryptedData.byteLength });
            return { encryptedData, type: opts.type, enc: sender.enc };
        }

        //Code based encryptions
        case EncryptionTypes.ntru: {
            const { recipientPublicKey } = opts as PickFromConditionalType<EncryptDataInput, EncryptionTypes.ntru>;
            const ntru = await getNtru();
            __log('module loaded');
            const { cyphertext: cypherText, secret } = await ntru.encrypt(recipientPublicKey);
            __log('kem encap done');

            const iv = crypto.getRandomValues(new Uint8Array(24));
            const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                name: SUBTLE_ENCRYPTION_ALGORITHM,
                iv,
                length: 256, // Key length in bits (modify according to your needs)
            };
            const key = await crypto.subtle.importKey('raw', secret as BufferSource, algorithm, false, ['encrypt']);
            const encryptedData = await crypto.subtle.encrypt(algorithm, key, data as BufferSource);
            __log('aes-gcm done', { ctBytes: encryptedData.byteLength });

            return { encryptedData: new Uint8Array(encryptedData), type: opts.type, cypherText, iv };
        }
        case EncryptionTypes.mceliece: {
            const { recipientPublicKey } = opts as PickFromConditionalType<EncryptDataInput, EncryptionTypes.mceliece>;
            const mceliece = await getMceliece();
            __log('module loaded');
            const { cyphertext: cypherText, secret } = await mceliece.encrypt(recipientPublicKey);
            __log('kem encap done');

            const iv = crypto.getRandomValues(new Uint8Array(24));
            const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                name: SUBTLE_ENCRYPTION_ALGORITHM,
                iv,
                length: 256, // Key length in bits (modify according to your needs)
            };
            const key = await crypto.subtle.importKey('raw', secret as BufferSource, algorithm, false, ['encrypt']);
            const encryptedData = await crypto.subtle.encrypt(algorithm, key, data as BufferSource);
            __log('aes-gcm done', { ctBytes: encryptedData.byteLength });

            return { encryptedData: new Uint8Array(encryptedData), type: opts.type, cypherText, iv };
        }
        case EncryptionTypes.crystalsKyber: {
            const { recipientPublicKey } = opts as PickFromConditionalType<EncryptDataInput, EncryptionTypes.crystalsKyber>;
            const Kyber1024 = await getKyber1024();
            __log('module loaded');
            const sender = new Kyber1024();
            const [cypherText, secret] = await sender.encap(recipientPublicKey);
            __log('kem encap done');

            const iv = crypto.getRandomValues(new Uint8Array(24));
            const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                name: SUBTLE_ENCRYPTION_ALGORITHM,
                iv,
                length: 256, // Key length in bits (modify according to your needs)
            };
            const key = await crypto.subtle.importKey('raw', secret as BufferSource, algorithm, false, ['encrypt']);
            const encryptedData = await crypto.subtle.encrypt(algorithm, key, data as BufferSource);
            __log('aes-gcm done', { ctBytes: encryptedData.byteLength });
            return { encryptedData: new Uint8Array(encryptedData), type: opts.type, cypherText, iv };
        }
        case EncryptionTypes.hqc: {
            const { recipientPublicKey } = opts as PickFromConditionalType<EncryptDataInput, EncryptionTypes.hqc>;
            const oqs = await getLiboqs();
            __log('module loaded');
            const inst = await oqs.createHQC256();
            try {
                const { ciphertext, sharedSecret } = inst.encapsulate(recipientPublicKey);
                __log('kem encap done');
                const iv = crypto.getRandomValues(new Uint8Array(24));
                const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                    name: SUBTLE_ENCRYPTION_ALGORITHM,
                    iv,
                    length: 256,
                };
                // HQC-256 ss is 64 B; AES-GCM only accepts 16/24/32 B keys.
                // SHA-256 derives a fixed 32 B AES key from the KEM secret.
                const aesKeyBytes = await crypto.subtle.digest('SHA-256', sharedSecret as BufferSource);
                const key = await crypto.subtle.importKey('raw', aesKeyBytes, algorithm, false, ['encrypt']);
                const encryptedData = await crypto.subtle.encrypt(algorithm, key, data as BufferSource);
                __log('aes-gcm done', { ctBytes: encryptedData.byteLength });
                return { encryptedData: new Uint8Array(encryptedData), type: opts.type, cypherText: ciphertext, iv };
            } finally {
                inst.destroy();
            }
        }
        case EncryptionTypes.frodokem: {
            const { recipientPublicKey } = opts as PickFromConditionalType<EncryptDataInput, EncryptionTypes.frodokem>;
            const oqs = await getLiboqs();
            __log('module loaded');
            const inst = await oqs.createFrodoKEM976AES();
            try {
                const { ciphertext, sharedSecret } = inst.encapsulate(recipientPublicKey);
                __log('kem encap done');
                const iv = crypto.getRandomValues(new Uint8Array(24));
                const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                    name: SUBTLE_ENCRYPTION_ALGORITHM,
                    iv,
                    length: 256,
                };
                // FrodoKEM-976 ss is 24 B; SHA-256 to a 32 B AES key keeps a single shape across KEMs.
                const aesKeyBytes = await crypto.subtle.digest('SHA-256', sharedSecret as BufferSource);
                const key = await crypto.subtle.importKey('raw', aesKeyBytes, algorithm, false, ['encrypt']);
                const encryptedData = await crypto.subtle.encrypt(algorithm, key, data as BufferSource);
                __log('aes-gcm done', { ctBytes: encryptedData.byteLength });
                return { encryptedData: new Uint8Array(encryptedData), type: opts.type, cypherText: ciphertext, iv };
            } finally {
                inst.destroy();
            }
        }
        case EncryptionTypes.mayo: {
            const oqs = await getLiboqs();
            __log('module loaded');
            const inst = await oqs.createMAYO5();
            try {
                const { publicKey, secretKey } = inst.generateKeyPair();
                __log('keyPair done');
                const signature = inst.sign(data, secretKey);
                __log('sign done', { signatureBytes: signature.byteLength });
                // liboqs-js sign() is detached; pack as [u32 LE sigLen][sig][msg]
                // so the decrypt side can split + verify with just the publicKey.
                const envelope = new Uint8Array(4 + signature.length + data.length);
                new DataView(envelope.buffer).setUint32(0, signature.length, true);
                envelope.set(signature, 4);
                envelope.set(data, 4 + signature.length);
                return { encryptedData: envelope, publicKey, type: opts.type };
            } finally {
                inst.destroy();
            }
        }
        default:
            return null;
    }
});

export const encryptMultipleTimes = async function <Options extends readonly ({ type: EncryptionTypes } & EncryptDataInput)[]>(
    data: Uint8Array,
    encryptionOptions: Options,
    onStep?: (info: { index: number; total: number; type: EncryptionTypes; phase: 'before' | 'after' }) => void,
): Promise<{
    encryptedData: Uint8Array;
    otherReturned: ExtractMultipleEncryptionOutput<Options>;
} | null> {
    if (encryptionOptions.length === 0) return null;
    const total = encryptionOptions.length;
    const fullOrder = encryptionOptions.map((o) => o.type);

    // Phase 1 — KEM combiner setup. Encapsulation only needs the receiver's
    // public key (it is data-independent), so every KEM layer is encapsulated
    // up front. The combiner then derives one AES-GCM key per KEM layer that is
    // bound to ALL shared secrets, so breaking a single KEM no longer peels a
    // single layer — an attacker must break every KEM in the cascade.
    const kemLayers: { index: number; type: EncryptionTypes; sharedSecret: Uint8Array; cypherText: Uint8Array }[] = [];
    for (let index = 0; index < encryptionOptions.length; index++) {
        const option = encryptionOptions[index];
        if (!isCombinerKemType(option.type)) continue;
        const recipientPublicKey = (option as { recipientPublicKey?: Uint8Array }).recipientPublicKey;
        if (!recipientPublicKey) return null;
        const { sharedSecret, cypherText } = await kemEncapsulate(option.type, recipientPublicKey);
        kemLayers.push({ index, type: option.type, sharedSecret, cypherText });
    }
    const combinedKeys = kemLayers.length > 0 ? await deriveCombinedKemKeys(kemLayers, fullOrder) : [];
    const combinedByIndex = new Map<number, { cypherText: Uint8Array; key: CryptoKey }>();
    kemLayers.forEach((layer, j) => combinedByIndex.set(layer.index, { cypherText: layer.cypherText, key: combinedKeys[j] }));

    // Phase 2 — wrap in cascade order. KEM layers use their combined key; HPKE
    // and signature layers keep their existing self-contained handling.
    let encrypted = data;
    const extraData: Omit<EncryptionOutput, 'encryptedData'>[] = [];
    for (let index = 0; index < encryptionOptions.length; index++) {
        const option = encryptionOptions[index];
        onStep?.({ index, total, type: option.type, phase: 'before' });
        const combined = combinedByIndex.get(index);
        if (combined) {
            const iv = crypto.getRandomValues(new Uint8Array(COMBINER_IV_BYTES));
            const ct = await crypto.subtle.encrypt(
                { name: SUBTLE_ENCRYPTION_ALGORITHM, iv: iv as BufferSource },
                combined.key,
                encrypted as BufferSource,
            );
            encrypted = new Uint8Array(ct);
            extraData.push({ type: option.type, cypherText: combined.cypherText, iv } as Omit<EncryptionOutput, 'encryptedData'>);
        } else {
            const result = await encryptData(encrypted, option);
            if (result == null) return null;
            const { encryptedData, ...other } = result;
            encrypted = encryptedData;
            extraData.push(other);
        }
        onStep?.({ index, total, type: option.type, phase: 'after' });
    }
    return { encryptedData: encrypted, otherReturned: extraData as any };
};

export const SUBTLE_ENCRYPTION_ALGORITHM = 'AES-GCM';
export { getHpkeSuite };

export const encodeText = $(function (message: string): Uint8Array {
    const encoder = new TextEncoder();
    return encoder.encode(message);
});
type ExtractMultipleEncryptionOutput<Arr extends readonly { type: EncryptionTypes }[]> = Arr extends readonly [
    { type: infer First },
    ...infer Rest,
]
    ? First extends EncryptionTypes
    ? Rest extends { type: EncryptionTypes }[]
    ? readonly [PickFromConditionalType<EncryptionOutput, First>, ...ExtractMultipleEncryptionOutput<Rest>]
    : readonly []
    : readonly []
    : readonly [];
