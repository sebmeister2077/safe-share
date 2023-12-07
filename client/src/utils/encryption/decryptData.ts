import { EncryptionTypes } from '~/enums/encryptionTypes';
import { sphincs } from 'sphincs';
import { type MakeConditionalType } from '~/models/UtilityTypes';
import { superSphincs } from 'supersphincs';

type ExtraData = MakeConditionalType<{ publicKey: Uint8Array }, EncryptionTypes.sphincs | EncryptionTypes.supersphincs>;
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
        default:
            return null;
    }
}
