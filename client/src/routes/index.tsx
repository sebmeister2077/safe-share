import { component$, useVisibleTask$ } from '@builder.io/qwik';
import type { DocumentHead } from '@builder.io/qwik-city';
import { mceliece } from 'mceliece';
import { ntru } from 'ntru';
import { EncryptionTypes } from '~/enums/encryptionTypes';
import { decodeText, dencryptMultipleData } from '~/utils/encryption/decryptData';
import { encryptMultipleTimes } from '~/utils/encryption/encryptData';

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
            dencryptMultipleData(encryptedData, [
                otherReturned[2],
                {
                    ...otherReturned[1],
                    privateKey: mceliecePvk,
                },
                {
                    ...otherReturned[0],
                    privateKey: ntruPvk,
                },
            ] as const).then((output) => {
                if (!output) return;
                decodeText(output).then(console.log);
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
