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

const encryptions = Object.values(EncryptionTypes).filter(Number.isInteger) as EncryptionTypes[];
export default component$(() => {
    useStylesScoped$(styles);
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null; userResponse: string }>({ socket: null, userResponse: 'None' });
    const inputSignal = useSignal<string>('hello');
    const { roomId } = loc.params;

    useVisibleTask$(({ track, cleanup }) => {
        track(() => roomId);
        cleanup(() => {
            socket.emit(SocketEventTypes.LeaveRoom);
        });
        const apiURL = import.meta.env.PUBLIC_API_URL;
        const socket = io(apiURL);
        socket.emit(SocketEventTypes.JoinRoom, loc.params.roomId);
        socketStore.socket = noSerialize(socket);

        socket.on(SocketEventTypes.SendRoom, (val) => {
            socketStore.userResponse = val;
        });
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
    const sendMessage = $((event: QwikSubmitEvent<HTMLFormElement>, form: HTMLFormElement) => {
        socketStore.socket?.emit(SocketEventTypes.SendRoom, {
            roomId,
            data: inputSignal.value,
        });
        form.reset();
    });

    return (
        <form preventdefault:submit class="flex flex-col gap-6 p-8 text-white" onSubmit$={sendMessage}>
            This is roomid {roomId}
            url:{' '}
            <button
                onClick$={() => {
                    const code = nanoid(12);
                    const url = loc.url.href.replace('share', 'receive') + `?code=${code}`;
                    socketStore.socket?.emit(SocketEventTypes.CreateRoomCode, { roomId, code });
                    navigator.clipboard.writeText(url).then(() => {
                        toastr.success('Copied to clipboard');
                    });
                }}
            >
                Copy room to clipboard
            </button>
            <input type="text" bind:value={inputSignal} class="text-black" />
            <button type="submit">Send message to room using encryptions</button>
            <h3>Response from other user: {socketStore.userResponse}</h3>
            <div class="form">
                {encryptions.map((type) => {
                    const name = EncryptionTypes[type].toString();
                    return (
                        <div key={type} class="input">
                            <input type="checkbox" name={name} id={name} />
                            <label for={name}>{getTextForEncriptionType(type)}</label>
                        </div>
                    );
                })}
            </div>
        </form>
    );
});
