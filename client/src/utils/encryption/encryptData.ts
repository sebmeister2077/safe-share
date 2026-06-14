import { EncryptionTypes } from '~/enums/encryptionTypes';
import { type PickFromConditionalType, type MakeConditionalType } from '~/models/UtilityTypes';
import { $ } from '@builder.io/qwik';
import {
    getDilithium,
    getFalcon,
    getHpkeSuite,
    getKyber1024,
    getMceliece,
    getNtru,
    getSphincs,
    getSuperDilithium,
    getSuperSphincs,
} from './cryptoLazy';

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
            EncryptionTypes.ntru | EncryptionTypes.crystalsKyber | EncryptionTypes.mceliece
        >
    );
export type EncryptDataInput =
    | MakeConditionalType<
        {},
        | EncryptionTypes.sphincs
        | EncryptionTypes.supersphincs
        | EncryptionTypes.superdilithium
        | EncryptionTypes.falcon
        | EncryptionTypes.dilithiumCrystals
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
        EncryptionTypes.ntru | EncryptionTypes.crystalsKyber | EncryptionTypes.mceliece
    >;
export const encryptData = $(async function <Type extends EncryptionTypes>(
    data: Uint8Array,
    opts: { type: Type } & EncryptDataInput,
): Promise<null | EncryptionOutput> {
    switch (opts.type) {
        //Message type encryptions
        case EncryptionTypes.sphincs: {
            const sphincs = await getSphincs();
            const { privateKey, publicKey } = await sphincs.keyPair();
            const encryptedData = await sphincs.sign(data, privateKey);
            return { encryptedData, publicKey, type: opts.type };
        }
        case EncryptionTypes.supersphincs: {
            const superSphincs = await getSuperSphincs();
            const { privateKey, publicKey } = await superSphincs.keyPair();
            const encryptedData = await superSphincs.sign(data, privateKey);
            return { encryptedData, publicKey, type: opts.type };
        }
        case EncryptionTypes.superdilithium: {
            const superDilithium = await getSuperDilithium();
            const { privateKey, publicKey } = await superDilithium.keyPair();
            const encryptedData = await superDilithium.sign(data, privateKey);
            return { encryptedData, publicKey, type: opts.type };
        }
        case EncryptionTypes.falcon: {
            const falcon = await getFalcon();
            const { privateKey, publicKey } = await falcon.keyPair();
            const encryptedData = await falcon.sign(data, privateKey);
            return { encryptedData, publicKey, type: opts.type };
        }
        case EncryptionTypes.dilithiumCrystals: {
            const dilithium = await getDilithium();
            const { privateKey, publicKey } = await dilithium.keyPair();
            const encryptedData = await dilithium.sign(data, privateKey);
            return { encryptedData, publicKey, type: opts.type };
        }
        case EncryptionTypes.hpkeJs: {
            const { recipientPublicKey } = opts as PickFromConditionalType<EncryptDataInput, EncryptionTypes.hpkeJs>;
            const suite = await getHpkeSuite();
            const sender = await suite.createSenderContext({
                recipientPublicKey: recipientPublicKey,
            });
            const buffer = await sender.seal(data);
            const encryptedData = new Uint8Array(buffer);
            return { encryptedData, type: opts.type, enc: sender.enc };
        }

        //Code based encryptions
        case EncryptionTypes.ntru: {
            const { recipientPublicKey } = opts as PickFromConditionalType<EncryptDataInput, EncryptionTypes.ntru>;
            const ntru = await getNtru();
            const { cyphertext: cypherText, secret } = await ntru.encrypt(recipientPublicKey);

            const iv = crypto.getRandomValues(new Uint8Array(24));
            const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                name: SUBTLE_ENCRYPTION_ALGORITHM,
                iv,
                length: 256, // Key length in bits (modify according to your needs)
            };
            const key = await crypto.subtle.importKey('raw', secret as BufferSource, algorithm, false, ['encrypt']);
            const encryptedData = await crypto.subtle.encrypt(algorithm, key, data as BufferSource);

            return { encryptedData: new Uint8Array(encryptedData), type: opts.type, cypherText, iv };
        }
        case EncryptionTypes.mceliece: {
            const { recipientPublicKey } = opts as PickFromConditionalType<EncryptDataInput, EncryptionTypes.mceliece>;
            const mceliece = await getMceliece();
            const { cyphertext: cypherText, secret } = await mceliece.encrypt(recipientPublicKey);

            const iv = crypto.getRandomValues(new Uint8Array(24));
            const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                name: SUBTLE_ENCRYPTION_ALGORITHM,
                iv,
                length: 256, // Key length in bits (modify according to your needs)
            };
            const key = await crypto.subtle.importKey('raw', secret as BufferSource, algorithm, false, ['encrypt']);
            const encryptedData = await crypto.subtle.encrypt(algorithm, key, data as BufferSource);

            return { encryptedData: new Uint8Array(encryptedData), type: opts.type, cypherText, iv };
        }
        case EncryptionTypes.crystalsKyber: {
            const { recipientPublicKey } = opts as PickFromConditionalType<EncryptDataInput, EncryptionTypes.crystalsKyber>;
            const Kyber1024 = await getKyber1024();
            const sender = new Kyber1024();
            const [cypherText, secret] = await sender.encap(recipientPublicKey);

            const iv = crypto.getRandomValues(new Uint8Array(24));
            const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                name: SUBTLE_ENCRYPTION_ALGORITHM,
                iv,
                length: 256, // Key length in bits (modify according to your needs)
            };
            const key = await crypto.subtle.importKey('raw', secret as BufferSource, algorithm, false, ['encrypt']);
            const encryptedData = await crypto.subtle.encrypt(algorithm, key, data as BufferSource);
            return { encryptedData: new Uint8Array(encryptedData), type: opts.type, cypherText, iv };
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
    let encrypted = data;
    const extraData: Omit<EncryptionOutput, 'encryptedData'>[] = [];
    const total = encryptionOptions.length;
    for (let index = 0; index < encryptionOptions.length; index++) {
        const option = encryptionOptions[index];
        onStep?.({ index, total, type: option.type, phase: 'before' });
        const result = await encryptData(encrypted, option);
        if (result == null) return null;
        const { encryptedData, ...other } = result;
        encrypted = encryptedData;
        extraData.push(other);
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
