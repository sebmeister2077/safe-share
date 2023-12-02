import { type NoSerialize, component$, useSignal, useStore, useVisibleTask$, noSerialize, $ } from '@builder.io/qwik';
import { Form, useLocation } from '@builder.io/qwik-city';
import { type Socket, io } from 'socket.io-client';
import toastr from 'toastr';
import { EncryptionTypes, getTextForEncriptionType } from '~/enums/encryptionTypes';

const encryptions = Object.values(EncryptionTypes).filter(Number.isInteger) as EncryptionTypes[];
export default component$(() => {
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null; userResponse: string }>({ socket: null, userResponse: 'None' });
    const inputSignal = useSignal<string>('null');
    useVisibleTask$(({ track }) => {
        track(() => loc.params.roomId);
        const apiURL = import.meta.env.PUBLIC_API_URL;
        const socket = io(apiURL);
        socket.emit('join-room', loc.params.roomId);
        socketStore.socket = noSerialize(socket);

        socket.on('send-room', (val) => {
            socketStore.userResponse = val;
        });
        socket.on('user-connected', function (otherId) {
            console.log(`another user connected  otherId:${otherId}  myId:${socket.id}`);
        });
    });
    const sendMessage = $(() => {
        socketStore.socket?.emit('send-room', {
            roomId: loc.params.roomId,
            data: inputSignal.value,
        });
        inputSignal.value = '';
    });

    return (
        <div class="flex flex-col gap-6 p-8 text-white">
            This is roomid {loc.params.roomId}
            url:{' '}
            <a href={'/receive/' + loc.params.roomId} target="_blank">
                Open
            </a>
            <button
                onClick$={() => {
                    navigator.clipboard.writeText(loc.url.href.replace('share', 'receive')).then(() => {
                        toastr.success('Copied to clipboard');
                    });
                }}
            >
                Copy to clipboard
            </button>
            <input type="text" bind:value={inputSignal} class="text-black" />
            <button onClick$={sendMessage}>Send message to room</button>
            <h3>Response from user:{socketStore.userResponse}</h3>
            <Form>
                {encryptions.map((type) => {
                    const name = EncryptionTypes[type].toString();
                    return (
                        <>
                            <label for={name}>{getTextForEncriptionType(type)}</label>
                            <input type="checkbox" name={name} id={name} />
                        </>
                    );
                })}
            </Form>
        </div>
    );
});
