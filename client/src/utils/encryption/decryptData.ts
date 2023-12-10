import { EncryptionTypes } from '~/enums/encryptionTypes';
import { sphincs } from 'sphincs';
import { type MakeConditionalType } from '~/models/UtilityTypes';
import { superSphincs } from 'supersphincs';
import { superDilithium } from 'superdilithium';
import { falcon } from 'falcon-crypto';
import { dilithium } from 'dilithium-crystals';
import { hpkeJsSuite } from './encryptData';
import { ntru } from 'ntru';
import { Kyber1024 } from 'crystals-kyber-js';
import { mceliece } from 'mceliece';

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
export async function decryptData(data: Uint8Array, opts: ExtraData): Promise<Uint8Array | null> {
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
                name: 'AES-GCM',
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
                name: 'AES-GCM',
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
                name: 'AES-GCM',
                iv,
            };
            const key = await crypto.subtle.importKey('raw', secret, algorithm, false, ['decrypt']);
            const encryptedData = await crypto.subtle.decrypt(algorithm, key, data);

            return new Uint8Array(encryptedData);
        }
        default:
            return null;
    }
}

const decoder = new TextDecoder();
export function decodeText(encoded: Uint8Array): string {
    return decoder.decode(encoded);
}
