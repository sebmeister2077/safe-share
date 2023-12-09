import { EncryptionTypes } from '~/enums/encryptionTypes';
import { sphincs } from 'sphincs';
import { type MakeConditionalType } from '~/models/UtilityTypes';
import { superSphincs } from 'supersphincs';
import { superDilithium } from 'superdilithium';
import { falcon } from 'falcon-crypto';
import { dilithium } from 'dilithium-crystals';
import { hpkeJsSuite } from './encryptData';

type ExtraData =
    | MakeConditionalType<
          { publicKey: Uint8Array },
          | EncryptionTypes.sphincs
          | EncryptionTypes.supersphincs
          | EncryptionTypes.superdilithium
          | EncryptionTypes.falcon
          | EncryptionTypes.dilithiumCrystals
      >
    | MakeConditionalType<{ privateKey: CryptoKey; enc: Uint8Array }, EncryptionTypes.hpkeJs>;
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
            return Uint8Array.from(buffer);
        }
        default:
            return null;
    }
}
