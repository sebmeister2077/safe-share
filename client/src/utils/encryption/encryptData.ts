import { EncryptionTypes } from '~/enums/encryptionTypes';
import { sphincs } from 'sphincs';
import { type MakeConditionalType } from '~/models/UtilityTypes';
import { superSphincs } from 'supersphincs';
import { superDilithium } from 'superdilithium';
import { falcon } from 'falcon-crypto';
import { dilithium } from 'dilithium-crystals';
import {} from 'hpke-js';

export async function encryptData(
    data: Uint8Array,
    type: EncryptionTypes,
): Promise<Record<'publicKey' | 'encryptedData', Uint8Array> | null> {
    switch (type) {
        case EncryptionTypes.sphincs: {
            const { privateKey, publicKey } = await sphincs.keyPair();
            const encryptedData = await sphincs.sign(data, privateKey);
            return { encryptedData, publicKey };
        }
        case EncryptionTypes.supersphincs: {
            const { privateKey, publicKey } = await superSphincs.keyPair();
            const encryptedData = await superSphincs.sign(data, privateKey);
            return { encryptedData, publicKey };
        }
        case EncryptionTypes.superdilithium: {
            const { privateKey, publicKey } = await superDilithium.keyPair();
            const encryptedData = await superDilithium.sign(data, privateKey);
            return { encryptedData, publicKey };
        }
        case EncryptionTypes.falcon: {
            const { privateKey, publicKey } = await falcon.keyPair();
            const encryptedData = await falcon.sign(data, privateKey);
            return { encryptedData, publicKey };
        }
        case EncryptionTypes.dilithiumCrystals: {
            const { privateKey, publicKey } = await dilithium.keyPair();
            const encryptedData = await dilithium.sign(data, privateKey);
            return { encryptedData, publicKey };
        }
        case EncryptionTypes.hpkeJs: {
            throw new Error('Not implemented');
        }
        default:
            return null;
    }
}
