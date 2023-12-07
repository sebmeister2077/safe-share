import { EncryptionTypes } from '~/enums/encryptionTypes';
import { sphincs } from 'sphincs';
import { type MakeConditionalType } from '~/models/UtilityTypes';
import { superSphincs } from 'supersphincs';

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
        default:
            return null;
    }
}
