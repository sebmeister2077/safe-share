import { EncryptionTypes } from '~/enums/encryptionTypes';
import { sphincs } from 'sphincs';
import { type MakeConditionalType } from '~/models/UtilityTypes';
import { superSphincs } from 'supersphincs';
import { superDilithium } from 'superdilithium';
import { falcon } from 'falcon-crypto';
import { dilithium } from 'dilithium-crystals';
import { AeadId, CipherSuite, KdfId, KemId } from 'hpke-js';

export async function encryptData<Type extends EncryptionTypes>(
    data: Uint8Array,
    type: Type,
    recipientPublicKey?: Type extends EncryptionTypes.hpkeJs ? CryptoKey : never,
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
            if (!recipientPublicKey) return null;
            const sender = await hpkeJsSuite.createSenderContext({
                recipientPublicKey: recipientPublicKey,
            });
            const buffer = await sender.seal(data);
            const encryptedData = Uint8Array.from(buffer);
            return { encryptedData, publicKey: Uint8Array.of() };
        }
        default:
            return null;
    }
}

export const hpkeJsSuite = new CipherSuite({
    kem: KemId.DhkemP256HkdfSha256,
    kdf: KdfId.HkdfSha256,
    aead: AeadId.Aes128Gcm,
});

declare global {
    interface Uint8ArrayConstructor {
        from(arrayLike: Iterable<number> | ArrayBuffer, mapfn?: (v: number, k: number) => number, thisArg?: any): Uint8Array;
    }
}
