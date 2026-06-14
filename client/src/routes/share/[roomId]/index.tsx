import {
    type NoSerialize,
    component$,
    useSignal,
    useStore,
    useVisibleTask$,
    noSerialize,
    $,
    useStylesScoped$,
    type QwikSubmitEvent,
} from '@builder.io/qwik';
import { Form, useLocation } from '@builder.io/qwik-city';
import { type Socket, io } from 'socket.io-client';
import { notifyError, notifySuccess } from '~/utils/notify';
import { EncryptionTypes, getTextForEncriptionType } from '~/enums/encryptionTypes';
import styles from './styles.css?inline';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import { encryptData, EncryptDataInput, encryptMultipleTimes } from '~/utils/encryption/encryptData';
import { getDilithium, getHpkeSuite } from '~/utils/encryption/cryptoLazy';
import { decryptData } from '~/utils/encryption/decryptData';
import { nanoid } from 'nanoid';
import RadioInput from '~/components/inputs/RadioInput';
import { CreateRoomDto } from '~/models/Room';
import TextInput from '~/components/inputs/TextInput';
import Button from '~/components/button';
import SelectInput, { SelectValue } from '~/components/inputs/SelectInput';
import { EncryptionDuration, encryptionDurationsList } from '~/enums/encryptionDuration';
import TextAreaInput from '~/components/inputs/TextAreaInput';
import { Kyber1024 } from 'crystals-kyber-js';
import { PickFromConditionalType } from '~/models/UtilityTypes';
import {
    handlePrepareEncryption,
    KeygenResultObject,
    CascadingTypesForDuration,
    getCascadingEncryptionTypesForDuration,
    encryptionsThatRequireInput,
} from '~/utils/encryption/handlePrepareEncription';
import { MINUTE_MS } from '~/constants/time';
import { encodeData } from '~/utils/encryption/encodeData';
import { fingerprintForPublicKey, packForWire, type SignerKeys } from '~/utils/transport/payload';
import { createSenderPeer } from '~/utils/transport/webrtc';

const encryptions = Object.values(EncryptionTypes).filter(Number.isInteger) as EncryptionTypes[];
export default component$(() => {
    useStylesScoped$(styles);
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null; channel: NoSerialize<RTCDataChannel> | null }>({
        socket: null,
        channel: null,
    });
    // Sender's signing identity. Generated on mount so it's ready by the time the
    // user copies the URL or sends the payload. The fingerprint travels in the
    // room URL out of band, which is what makes the signature an actual MITM
    // defence rather than a self-signed rubber stamp.
    const signerStore = useStore<{ keys: NoSerialize<SignerKeys> | null }>({ keys: null });
    const fingerprint = useSignal<string>('');
    const signingEnabled = useSignal<boolean>(true);
    const { roomId } = loc.params;

    useVisibleTask$(({ track, cleanup }) => {
        track(() => roomId);
        cleanup(() => {
            socket.emit(SocketEventTypes.LeaveRoom);
        });
        const apiURL: string = import.meta.env.PUBLIC_API_URL || 'http://localhost:3000';
        console.log('🚀 ~ apiURL:', apiURL);
        const socket = io(apiURL);
        setTimeout(() => {
            console.log(socket.id);
        }, 100);
        const code = nanoid();
        const url = loc.url.href.replace('share', 'receive') + `?code=${code}`;
        const body: CreateRoomDto = { roomId, useOneTimeCodes: false };

        socket.emit(SocketEventTypes.CreateRoom, body);

        socket.emit(SocketEventTypes.JoinRoom, { roomId: loc.params.roomId });
        socketStore.socket = noSerialize(socket);

        // Eagerly generate the Dilithium signing keypair (~3s) so the user isn't
        // waiting on it when they click Send.
        (async () => {
            const dilithium = await getDilithium();
            const keys = (await dilithium.keyPair()) as SignerKeys;
            signerStore.keys = noSerialize(keys);
            fingerprint.value = await fingerprintForPublicKey(keys.publicKey);
        })();

        socket.on(SocketEventTypes.UserConnected, function (otherId) {
            console.log(`another user connected  otherId:${otherId}  myId:${socket.id}`);
            // A receiver joined: try to set up a direct peer-to-peer channel so the
            // ciphertext never has to pass through the server.
            const { channel } = createSenderPeer(socket, roomId);
            socketStore.channel = noSerialize(channel);
        });

        // console.log('testing encryption...');
        const message = 'Hello';
        const bytes = new TextEncoder().encode(message);

        // const recipient = new Kyber1024();
        // console.time('generate keys');
        // recipient.generateKeyPair().then(([recipientPublicKey, privateKey]) => {
        //     console.timeLog('generate keys');
        //     console.time('decrypted message');
        //     encryptData(bytes, { type: EncryptionTypes.crystalsKyber, recipientPublicKey }).then((opts) => {
        //         if (!opts) return;
        //         const { encryptedData, cypherText, iv } = opts as PickFromConditionalType<typeof opts, EncryptionTypes.crystalsKyber>;

        //         decryptData(encryptedData, { type: EncryptionTypes.crystalsKyber, iv, cypherText, privateKey }).then((res) => {
        //             if (!res) return;
        //             console.timeLog('decrypted message');
        //             console.log('Decrypted: ', new TextDecoder().decode(res));
        //         });
        //     });
        // });
    });

    const handleSendContentsSubmit$ = $(({ target }: QwikSubmitEvent) => {
        if (!(target instanceof HTMLFormElement) || !socketStore.socket) return;
        console.log('clicked on sending contents');
        const formData = new FormData(target);
        const data = Object.fromEntries(formData.entries()) as unknown as { encryptionDuration: string; text: string };
        const { text } = data;
        // FormData values are strings; the cascading switch compares numerically.
        const encryptionDuration = Number(data.encryptionDuration) as EncryptionDuration;
        if (!text || !encryptionDuration) return;

        // encryption types which require a pulic key to sign the data
        handlePrepareEncryption(AbortSignal.timeout(1 * MINUTE_MS), encryptionDuration, socketStore.socket, roomId).then(
            async (encryptionInputs) => {
                const publicKeyBundles = encryptionInputs as unknown as { type: EncryptionTypes; publicKey: Uint8Array }[];
                const encodedData = encodeData(text);

                const orderedEncryptionTypes = getCascadingEncryptionTypesForDuration(encryptionDuration);

                const encryptionOptions = await Promise.all(
                    orderedEncryptionTypes.map(async (type) => {
                        if (!encryptionsThatRequireInput.includes(type as any)) {
                            return { type } as EncryptDataInput;
                        }

                        const input = publicKeyBundles.find((bundle) => bundle.type === type);
                        if (!input) throw new Error('Public key was not found while encrypting');

                        let recipientPublicKey: CryptoKey | Uint8Array | null = null;
                        switch (type) {
                            case EncryptionTypes.hpkeJs:
                                recipientPublicKey = await (
                                    await getHpkeSuite()
                                ).kem.deserializePublicKey(new Uint8Array(input.publicKey).buffer as ArrayBuffer);
                                break;
                            case EncryptionTypes.crystalsKyber:
                            case EncryptionTypes.ntru:
                            case EncryptionTypes.mceliece:
                                recipientPublicKey = new Uint8Array(input.publicKey);
                                break;
                        }
                        if (!recipientPublicKey) throw new Error('Public key is null while encrypting');
                        return { type, recipientPublicKey } as EncryptDataInput;
                    }),
                );

                const result = await encryptMultipleTimes(encodedData, encryptionOptions);
                if (!result || !socketStore.socket) {
                    notifyError('Encryption failed');
                    return;
                }

                const signer = signingEnabled.value ? (signerStore.keys ?? null) : null;
                if (signingEnabled.value && !signer) {
                    notifyError('Signing keypair is not ready yet');
                    return;
                }
                const serialized = await packForWire(
                    {
                        encryptedData: result.encryptedData,
                        layers: result.otherReturned as unknown as any[],
                    },
                    signer,
                );

                const channel = socketStore.channel;
                if (channel && channel.readyState === 'open') {
                    // Preferred path: peer-to-peer, the server never sees the ciphertext.
                    channel.send(serialized);
                    notifySuccess('Encrypted contents sent (peer-to-peer)');
                } else {
                    // Fallback: relay through the server (still end-to-end encrypted).
                    socketStore.socket.emit(SocketEventTypes.SendRoom, { roomId, data: serialized });
                    notifySuccess('Encrypted contents sent (relay)');
                }
            },
        );
    });

    const handleCopyRoomClick$ = $(() => {
        const code = nanoid();
        let url = loc.url.href.replace('share', 'receive') + `?code=${code}`;
        // When signing is on, bake the signing-key fingerprint into the URL so the
        // receiver can refuse any transfer not signed by this exact keypair.
        if (signingEnabled.value && fingerprint.value) {
            url += `&fp=${encodeURIComponent(fingerprint.value)}`;
        }
        const body: CreateRoomDto = { roomId, useOneTimeCodes: false };

        socketStore.socket?.emit(SocketEventTypes.CreateRoomCode, body);
        navigator.clipboard.writeText(url).then(() => {
            notifySuccess('Copied to clipboard');
        });
    });

    return (
        <form preventdefault:submit class="flex flex-col gap-6 p-8 text-white" onSubmit$={handleSendContentsSubmit$}>
            <TextAreaInput name="text" label="Write your secret text here" defaultValue="Test encryption sending" />
            <SelectInput name="encryptionDuration" label="Encryption Duration" values={encryptionDurationsList} />
            <label class="flex items-center gap-2">
                <input type="checkbox" checked={signingEnabled.value} onChange$={(_, el) => (signingEnabled.value = el.checked)} />
                <span>Verify signatures (recommended) — protects against active man-in-the-middle</span>
            </label>
            {signingEnabled.value && (
                <p class="text-sm opacity-70">
                    Signing key fingerprint: <code>{fingerprint.value || 'generating…'}</code>
                </p>
            )}
            <Button type="submit">Send Contents</Button>
            <Button onClick$={handleCopyRoomClick$}>Copy room to clipboard</Button>
        </form>
    );
});
