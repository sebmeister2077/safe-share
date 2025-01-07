import { $, component$, type NoSerialize, noSerialize, useSignal, useStore, useVisibleTask$ } from '@builder.io/qwik';
import { useLocation, useNavigate } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';
import { io, type Socket } from 'socket.io-client';
import { encryptData } from '~/utils/encryption/encryptData';
import toastr from 'toastr';
import Button from '~/components/button';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import { EncryptionTypes } from '~/enums/encryptionTypes';
import { prepareKeygens } from '~/utils/encryption/prepareKeyGens';
import { SECOND_MS } from '~/constants/time';
import { encryptionsThatRequireInput, EncryptionTypesThatRequireInputs } from '~/utils/encryption/handlePrepareEncription';

export default component$(() => {
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null; userResponse: string }>({ socket: null, userResponse: 'None' });
    const inputSignal = useSignal<string>('hi');
    const nav = useNavigate();
    const { roomId } = loc.params;

    useVisibleTask$(({ track, cleanup }) => {
        // track(() => loc.params.roomId);
        // console.log('helloo');
        // const code = loc.url.searchParams.get('code');
        // if (!code) {
        //     toastr.error('Missing security code');
        //     return;
        // }
        // console.log(code);
        track(() => roomId);
        cleanup(() => {
            socket.emit(SocketEventTypes.LeaveRoom);
        });
        const apiURL: string = import.meta.env.PUBLIC_API_URL;
        console.log('🚀 ~ apiURL:', apiURL);
        const socket = io(apiURL);
        socket.emit(SocketEventTypes.JoinRoom, { roomId: loc.params.roomId });
        socketStore.socket = noSerialize(socket);
        // socket.emit('join-room', loc.params.roomId, code);

        socket.on(SocketEventTypes.RequestPublicRequestKey, () => {
            console.log('RECEIVED EVENT');
            return 'HELLOOO';
        });
        // socket.on(
        //     SocketEventTypes.RequestPublicRequestKey,
        //     async ({ encryptionTypes }: Record<'encryptionTypes', EncryptionTypesThatRequireInputs[]>) => {
        //         console.log('🚀 ~ encryptionTypes:', encryptionTypes);
        //         console.log('received prepare keygen request');
        //         const result = await prepareKeygens(AbortSignal.timeout(5 * SECOND_MS), encryptionTypes);
        //         console.log('🚀 ~ result:', result);
        //         return result;
        //     },
        // );
        // socket.on('send-room', (val) => {
        //     console.log('🚀 ~ file: index.tsx:16 ~ socket.on ~ val:', val);
        //     socketStore.userResponse = val;
        // });
        // socket.on('user-connected', function (otherId) {
        //     console.log(`another user connected  otherId:${otherId}  myId:${socket.id}`);
        // });
    });

    const sendMessage = $(() => {
        socketStore.socket?.emit(SocketEventTypes.SendRoom, {
            roomId: loc.params.roomId,
            data: inputSignal.value,
        });
        inputSignal.value = '';
    });

    return (
        <div class="flex flex-col gap-6 p-8 text-white">
            <h2>RECEIVE</h2>
        </div>
    );
});
