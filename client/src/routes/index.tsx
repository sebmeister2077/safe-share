import { $, component$, useVisibleTask$ } from '@builder.io/qwik';
import type { DocumentHead } from '@builder.io/qwik-city';
import { Kyber1024 } from 'crystals-kyber-js';
import { ntru } from 'ntru';
import { useFirebaseContext } from '~/components/providers/firebase-provider';
import { EncryptionTypes } from '~/enums/encryptionTypes';
import { PickFromConditionalType } from '~/models/UtilityTypes';
import { decodeText, decryptData } from '~/utils/encryption/decryptData';
import { EncryptionOutput, encodeText, encryptData, hpkeJsSuite } from '~/utils/encryption/encryptData';
import { getFirebase } from '~/utils/firebaseLoginOptions';

export default component$(() => {
    useVisibleTask$(async () => {
        const message = 'Hello there hooman how are you today huh?';
        const encoded = new TextEncoder().encode(message);

        const idk = new Kyber1024();

        idk.generateKeyPair().then(([publicKey, privateKey]) => {
            encryptData(encoded, { type: EncryptionTypes.crystalsKyber, recipientPublicKey: publicKey }).then((result) => {
                if (!result) return;
                const { cypherText, encryptedData, iv } = result as PickFromConditionalType<EncryptionOutput, EncryptionTypes.ntru>;
                console.log('🚀 ~ file: index.tsx:23 ~ encryptData ~ encryptedData:', decodeText(cypherText));
                decryptData(encryptedData, {
                    type: EncryptionTypes.crystalsKyber,
                    cypherText,
                    privateKey,
                    iv,
                }).then((decoded) => {
                    if (!decoded) return;
                    const decodedMessage = new TextDecoder().decode(decoded);
                    console.log('🚀 ~ file: index.tsx:27 ~ encryptData ~ decodedMessage:', decodedMessage);
                });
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
