import { type NoSerialize, component$, useSignal, useStore, useVisibleTask$, noSerialize, $ } from '@builder.io/qwik';
import { useLocation } from '@builder.io/qwik-city';
import { type Socket, io } from 'socket.io-client';
// import toastr from 'toastr';

export default component$(() => {
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null; userResponse: string }>({ socket: null, userResponse: 'None' });
    const inputSignal = useSignal<string>('null');

    useVisibleTask$(({ track }) => {
        track(() => loc.params.roomId);
        const socket = io(import.meta.env.PUBLIC_API_URL);
        socket.emit('join-room', loc.params.roomId);
        socketStore.socket = noSerialize(socket);

        socket.on('send-room', (val) => {
            socketStore.userResponse = val;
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
        <div class="flex flex-col gap-6 p-8">
            This is roomid
            {loc.params.roomId}
            {/* <button
                onClick$={() => {
                    navigator.clipboard.writeText(loc.url.href.replace('share', 'receive')).then(() => {
                        toastr.success('Copied to clipboard');
                    });
                }}
            >
                Copy to clipboard
            </button> */}
            <input type="text" bind:value={inputSignal} class="text-black" />
            <button onClick$={sendMessage}>Send message to room</button>
            <h3>Response from user:{socketStore.userResponse}</h3>
        </div>
    );
});
