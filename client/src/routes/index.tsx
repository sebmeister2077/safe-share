import { $, component$, useVisibleTask$ } from '@builder.io/qwik';
import type { DocumentHead } from '@builder.io/qwik-city';
import { Kyber1024 } from 'crystals-kyber-js';
import { mceliece } from 'mceliece';
import { ntru } from 'ntru';
import { useFirebaseContext } from '~/components/providers/firebase-provider';
import { EncryptionTypes } from '~/enums/encryptionTypes';
import { PickFromConditionalType } from '~/models/UtilityTypes';
import { decodeText, decryptData, dencryptMultipleData } from '~/utils/encryption/decryptData';
import { EncryptionOutput, encodeText, encryptData, encryptMultipleTimes, hpkeJsSuite } from '~/utils/encryption/encryptData';
import { getFirebase } from '~/utils/firebaseLoginOptions';

export default component$(() => {
    useVisibleTask$(async () => {
        const message = 'Hello there hooman how are you today huh?';
        const encoded = new TextEncoder().encode(message);
        const { privateKey: ntruPvk, publicKey: ntruPbk } = await ntru.keyPair();
        const { privateKey: mceliecePvk, publicKey: mceliecePbk } = await mceliece.keyPair();
        encryptMultipleTimes(encoded, [
            { type: EncryptionTypes.ntru, recipientPublicKey: ntruPbk },
            {
                type: EncryptionTypes.mceliece,
                recipientPublicKey: mceliecePbk,
            },
            {
                type: EncryptionTypes.dilithiumCrystals,
            },
        ] as const).then((result) => {
            if (!result) return;
            const { encryptedData, otherReturned } = result;
            console.log('🚀 ~ file: index.tsx:30 ~ ]asconst).then ~ encryptedData:', encryptedData);
            dencryptMultipleData(encryptedData, [
                {
                    ...otherReturned[0],
                    privateKey: ntruPvk,
                },
                {
                    ...otherReturned[1],
                    privateKey: mceliecePvk,
                },
                // otherReturned[2],
            ] as const).then((output) => {
                if (!output) return;
                console.log(decodeText(output));
            });
        });
        // const {privateKey,publicKey } =await hpkeJsSuite.kem.generateKeyPair()
        // const encryption = await encryptData(new TextEncoder().encode(message), EncryptionTypes.hpkeJs, publicKey)
        // if (!encryption) return;
        // const { encryptedData } = encryption

        // decryptData(encryptedData,{enc:hpkeJsSuite.kem.});
    });

    return <>Home page</>;
});

export const head: DocumentHead = {
    title: 'Safe file share',
    meta: [
        {
            name: 'description',
            content: 'Qwik site description',
        },
    ],
};
