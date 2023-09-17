import { $, component$, type NoSerialize, noSerialize, useSignal, useStore, useVisibleTask$ } from '@builder.io/qwik';
import { useLocation } from '@builder.io/qwik-city';
import { io, type Socket } from 'socket.io-client';

import.meta;
export default component$(() => {
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null; userResponse: string }>({ socket: null, userResponse: 'None' });
    const inputSignal = useSignal<string>('null');

    useVisibleTask$(({ track }) => {
        track(() => loc.params.roomId);
        const socket = io(import.meta.env.PUBLIC_API_URL);
        socketStore.socket = noSerialize(socket);
        socket.emit('join-room', loc.params.roomId);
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
        <div class="flex flex-col gap-6 p-8 text-white">
            This is receive
            {process.env.HI}
            <div>{loc.params.roomId}</div>
            <input type="text" bind:value={inputSignal} class="text-black" />
            <button onClick$={sendMessage}>Send message to room</button>
            <h3>Response from user:{socketStore.userResponse}</h3>
        </div>
    );
});
