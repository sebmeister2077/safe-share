import { beforeAll, describe, expect, it } from 'vitest';
import { EncryptionTypes } from '~/enums/encryptionTypes';
import { type LiboqsKemType, withLiboqsKem } from './cryptoLazy';
import { deriveCombinedKemKeys, kemDecapsulate, kemEncapsulate } from './kemCombiner';

// The two new KEMs plus the refactored HQC / FrodoKEM path share withLiboqsKem.
const liboqsKems: LiboqsKemType[] = [EncryptionTypes.frodokem, EncryptionTypes.hqc, EncryptionTypes.ntruHps, EncryptionTypes.mlKem];

describe('liboqs KEMs through the combiner', () => {
    const keys: Record<number, { publicKey: Uint8Array; secretKey: Uint8Array }> = {};

    beforeAll(async () => {
        for (const type of liboqsKems) {
            keys[type] = await withLiboqsKem(type, (kem) => {
                const kp = kem.generateKeyPair();
                return { publicKey: new Uint8Array(kp.publicKey), secretKey: new Uint8Array(kp.secretKey) };
            });
        }
    });

    async function receiverKeys(layers: { type: EncryptionTypes; cypherText: Uint8Array }[]) {
        const recovered = await Promise.all(
            layers.map(async (l) => ({ ...l, sharedSecret: await kemDecapsulate(l.type, keys[l.type].secretKey, l.cypherText) })),
        );
        return deriveCombinedKemKeys(recovered, liboqsKems);
    }

    it('derives the same layer keys on both sides', async () => {
        const layers = await Promise.all(liboqsKems.map(async (type) => ({ type, ...(await kemEncapsulate(type, keys[type].publicKey)) })));
        const senderKeys = await deriveCombinedKemKeys(layers, liboqsKems);

        const iv = crypto.getRandomValues(new Uint8Array(12));
        const plaintext = new TextEncoder().encode('post-quantum hello');
        let ct = plaintext;
        for (const key of senderKeys) ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, ct));

        let pt = ct;
        for (const key of [...(await receiverKeys(layers))].reverse()) {
            pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, pt));
        }
        expect(pt).toEqual(plaintext);
    });

    it.each([
        { name: 'NTRU-HPS', target: EncryptionTypes.ntruHps },
        { name: 'ML-KEM', target: EncryptionTypes.mlKem },
    ])('rejects a tampered $name ciphertext', async ({ target }) => {
        const layers = await Promise.all(liboqsKems.map(async (type) => ({ type, ...(await kemEncapsulate(type, keys[type].publicKey)) })));
        const [senderKey] = await deriveCombinedKemKeys(layers, liboqsKems);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, senderKey, new Uint8Array([1, 2, 3]));

        const tampered = layers.map((l) => {
            if (l.type !== target) return l;
            const cypherText = new Uint8Array(l.cypherText);
            cypherText[0] ^= 1;
            return { ...l, cypherText };
        });
        const [receiverKey] = await receiverKeys(tampered);
        await expect(crypto.subtle.decrypt({ name: 'AES-GCM', iv }, receiverKey, ct)).rejects.toThrow();
    });
});
