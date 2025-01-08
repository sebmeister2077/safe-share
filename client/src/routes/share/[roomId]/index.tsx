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
import toastr from 'toastr';
import { EncryptionTypes, getTextForEncriptionType } from '~/enums/encryptionTypes';
import styles from './styles.css?inline';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import { encryptData, EncryptDataInput, encryptMultipleTimes } from '~/utils/encryption/encryptData';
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

const encryptions = Object.values(EncryptionTypes).filter(Number.isInteger) as EncryptionTypes[];
export default component$(() => {
    useStylesScoped$(styles);
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null }>({ socket: null });
    const { roomId } = loc.params;

    useVisibleTask$(({ track, cleanup }) => {
        track(() => roomId);
        cleanup(() => {
            socket.emit(SocketEventTypes.LeaveRoom);
        });
        const apiURL: string = import.meta.env.PUBLIC_API_URL;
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

        socket.on(SocketEventTypes.UserConnected, function (otherId) {
            console.log(`another user connected  otherId:${otherId}  myId:${socket.id}`);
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
        const data = Object.fromEntries(formData.entries()) as unknown as { encryptionDuration: EncryptionDuration; text: string };
        const { encryptionDuration, text } = data;
        if (!text || !encryptionDuration) return;

        // encryption types which require a pulic key to sign the data
        handlePrepareEncryption(AbortSignal.timeout(1 * MINUTE_MS), encryptionDuration, socketStore.socket, roomId).then(
            async (encryptionInputs) => {
                const encodedData = encodeData(text);

                const orderedEncryptionTypes = getCascadingEncryptionTypesForDuration(encryptionDuration);

                const encryptedData = encryptMultipleTimes(
                    encodedData,
                    orderedEncryptionTypes.map((type) => {
                        if (!encryptionsThatRequireInput.includes(type as any))
                            return {
                                type,
                            } as EncryptDataInput;

                        const input = encryptionInputs.find((input) => input.type == type);
                        if (!input) throw Error('Input data was not found while encrypting');
                        let recipientPublicKey: CryptoKey | Uint8Array | null = null;

                        switch (input.type) {
                            case EncryptionTypes.hpkeJs:
                                break;
                            case EncryptionTypes.crystalsKyber:
                            case EncryptionTypes.ntru:
                                recipientPublicKey = input.keys.publicKey;
                                break;
                            case EncryptionTypes.mceliece:
                                recipientPublicKey = (input.keys as KeygenResultObject).publicKey;
                                break;
                        }
                        if (!recipientPublicKey) throw new Error('Public key is null while encrypting');
                        return {
                            type,
                            recipientPublicKey,
                        } as EncryptDataInput;
                    }),
                );
                console.log('🚀 ~ encryptedData:', encryptedData);
            },
        );

        // encrypt text using selected options

        //socketStore.socket.emitWithAck(SocketEventTypes.SendRoom);
    });

    const handleCopyRoomClick$ = $(() => {
        const code = nanoid();
        const url = loc.url.href.replace('share', 'receive') + `?code=${code}`;
        const body: CreateRoomDto = { roomId, useOneTimeCodes: false };

        socketStore.socket?.emit(SocketEventTypes.CreateRoomCode, body);
        navigator.clipboard.writeText(url).then(() => {
            toastr.success('Copied to clipboard');
        });
    });

    return (
        <form preventdefault:submit class="flex flex-col gap-6 p-8 text-white" onSubmit$={handleSendContentsSubmit$}>
            <TextAreaInput name="text" label="Write your secret text here" defaultValue="Test encryption sending" />
            <SelectInput name="encryptionDuration" label="Encryption Duration" values={encryptionDurationsList} />
            <Button type="submit">Send Contents</Button>
            <Button onClick$={handleCopyRoomClick$}>Copy room to clipboard</Button>
        </form>
    );
});
