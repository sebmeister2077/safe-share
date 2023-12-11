import { EncryptionTypes } from '~/enums/encryptionTypes';
import { sphincs } from 'sphincs';
import { type MakeConditionalType } from '~/models/UtilityTypes';
import { superSphincs } from 'supersphincs';
import { superDilithium } from 'superdilithium';
import { falcon } from 'falcon-crypto';
import { dilithium } from 'dilithium-crystals';
import { SUBTLE_ENCRYPTION_ALGORITHM, hpkeJsSuite } from './encryptData';
import { ntru } from 'ntru';
import { Kyber1024 } from 'crystals-kyber-js';
import { mceliece } from 'mceliece';
import { $ } from '@builder.io/qwik';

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
                return await sphincs.open(data, publicKey);
            }
            case EncryptionTypes.supersphincs: {
                const { publicKey } = opts;
                return await superSphincs.open(data, publicKey);
            }
            case EncryptionTypes.superdilithium: {
                const { publicKey } = opts;
                return await superDilithium.open(data, publicKey);
            }
            case EncryptionTypes.falcon: {
                const { publicKey } = opts;
                return await falcon.open(data, publicKey);
            }
            case EncryptionTypes.dilithiumCrystals: {
                const { publicKey } = opts;
                return await dilithium.open(data, publicKey);
            }
            case EncryptionTypes.hpkeJs: {
                const { privateKey, enc } = opts;
                if (!hpkeJsSuite) return null;
                const receiver = await hpkeJsSuite.createRecipientContext({
                    recipientKey: privateKey,
                    enc,
                });
                const buffer = await receiver.open(data);
                return new Uint8Array(buffer);
            }

            //Code based encryptions
            case EncryptionTypes.ntru: {
                const { privateKey, cypherText, iv } = opts;
                const secret = await ntru.decrypt(cypherText, privateKey);

                const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                    name: SUBTLE_ENCRYPTION_ALGORITHM,
                    iv,
                };
                const key = await crypto.subtle.importKey('raw', secret, algorithm, false, ['decrypt']);
                const encryptedData = await crypto.subtle.decrypt(algorithm, key, data);

                return new Uint8Array(encryptedData);
            }
            case EncryptionTypes.mceliece: {
                const { privateKey, cypherText, iv } = opts;
                const secret = await mceliece.decrypt(cypherText, privateKey);

                const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                    name: SUBTLE_ENCRYPTION_ALGORITHM,
                    iv,
                };
                const key = await crypto.subtle.importKey('raw', secret, algorithm, false, ['decrypt']);
                const encryptedData = await crypto.subtle.decrypt(algorithm, key, data);

                return new Uint8Array(encryptedData);
            }
            case EncryptionTypes.crystalsKyber: {
                const { privateKey, cypherText, iv } = opts;
                const recipient = new Kyber1024();
                const secret = await recipient.decap(cypherText, privateKey);

                const algorithm: Parameters<typeof crypto.subtle.encrypt>[0] = {
                    name: SUBTLE_ENCRYPTION_ALGORITHM,
                    iv,
                };
                const key = await crypto.subtle.importKey('raw', secret, algorithm, false, ['decrypt']);
                const encryptedData = await crypto.subtle.decrypt(algorithm, key, data);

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
