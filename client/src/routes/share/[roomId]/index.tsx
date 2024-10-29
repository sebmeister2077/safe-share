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
import { encryptData } from '~/utils/encryption/encryptData';
import { decryptData } from '~/utils/encryption/decryptData';
import { nanoid } from 'nanoid';
import RadioInput from '~/components/inputs/RadioInput';
import { CreateRoomDto } from '~/models/Room';
import TextInput from '~/components/inputs/TextInput';
import Button from '~/components/button';
import SelectInput, { SelectValue } from '~/components/inputs/SelectInput';
import { encryptionLevelsList } from '~/enums/encryptionLevel';
import TextAreaInput from '~/components/inputs/TextAreaInput';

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
        const socket = io(apiURL);
        socket.emit(SocketEventTypes.JoinRoom, loc.params.roomId);
        socketStore.socket = noSerialize(socket);

        socket.on(SocketEventTypes.UserConnected, function (otherId) {
            console.log(`another user connected  otherId:${otherId}  myId:${socket.id}`);
        });

        // console.log('testing encryption...');
        // const message = 'Hello';
        // const bytes = new TextEncoder().encode(message);

        // encryptData(bytes, EncryptionTypes.sphincs).then((opts) => {
        //     if (!opts) return;
        //     const { encryptedData, publicKey } = opts;

        //     decryptData(encryptedData, { publicKey, type: EncryptionTypes.sphincs }).then((res) => {
        //         if (!res) return;
        //         console.log('Decrypted: ', new TextDecoder().decode(res));
        //     });
        // });
    });

    const handleSendContentsSubmit$ = $(({ target }: QwikSubmitEvent) => {
        if (!(target instanceof HTMLFormElement) || !socketStore.socket) return;
        const textContent = new FormData(target).get('text');
        if (!textContent) return;

        // encrypt text using selected options

        socketStore.socket.emitWithAck(SocketEventTypes.SendRoom);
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
            <TextAreaInput name="text" label="Write your secret text here" />
            <SelectInput name="encryptionLevel" label="Encryption Level" values={encryptionLevelsList} />
            <Button type="submit">Send Contents</Button>
            <Button onClick$={handleCopyRoomClick$}>Copy room to clipboard</Button>
        </form>
    );
});
