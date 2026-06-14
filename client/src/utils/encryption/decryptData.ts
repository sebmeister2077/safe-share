import { EncryptionTypes } from '~/enums/encryptionTypes';
import { type MakeConditionalType } from '~/models/UtilityTypes';
import { SUBTLE_ENCRYPTION_ALGORITHM } from './encryptData';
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

type ExtraData =
    | MakeConditionalType<
        { publicKey: Uint8Array },
        | EncryptionTypes.sphincs
        | EncryptionTypes.supersphincs
        | EncryptionTypes.superdilithium
        | EncryptionTypes.falcon
        | EncryptionTypes.dilithiumCrystals
    >
    | MakeConditionalType<{ privateKey: CryptoKey; enc: Uint8Array }, EncryptionTypes.hpkeJs>
    | MakeConditionalType<
        { privateKey: Uint8Array; cypherText: Uint8Array; iv: Uint8Array },
        EncryptionTypes.ntru | EncryptionTypes.crystalsKyber | EncryptionTypes.mceliece
    >;
export const decryptData = $(async function (data: Uint8Array, opts: ExtraData): Promise<Uint8Array | null> {
    try {
        switch (opts.type) {
            case EncryptionTypes.sphincs: {
                const { publicKey } = opts;
                const sphincs = await getSphincs();
                return await sphincs.open(data, publicKey);
            }
            case EncryptionTypes.supersphincs: {
                const { publicKey } = opts;
                const superSphincs = await getSuperSphincs();
                return await superSphincs.open(data, publicKey);
            }
            case EncryptionTypes.superdilithium: {
                const { publicKey } = opts;
                const superDilithium = await getSuperDilithium();
                return await superDilithium.open(data, publicKey);
            }
            case EncryptionTypes.falcon: {
                const { publicKey } = opts;
                const falcon = await getFalcon();
                return await falcon.open(data, publicKey);
            }
            case EncryptionTypes.dilithiumCrystals: {
                const { publicKey } = opts;
                const dilithium = await getDilithium();
                return await dilithium.open(data, publicKey);
            }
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
    let decrypted: Uint8Array | null = data;
    for (const option of decriptionOptions) {
        if (decrypted == null) return null;
        decrypted = await decryptData(decrypted, option);
    }
    return decrypted;
});
