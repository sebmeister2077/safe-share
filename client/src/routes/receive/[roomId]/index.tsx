import { $, component$, type NoSerialize, noSerialize, useSignal, useStore, useVisibleTask$ } from '@builder.io/qwik';
import { useLocation, useNavigate } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';
import { io, type Socket } from 'socket.io-client';
import { encryptData } from '~/utils/encryption/encryptData';
import { getHpkeSuite } from '~/utils/encryption/cryptoLazy';
import { dencryptMultipleData } from '~/utils/encryption/decryptData';
import { notifyError, notifySuccess } from '~/utils/notify';
import Button from '~/components/button';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import { EncryptionTypes } from '~/enums/encryptionTypes';
import { prepareKeygens } from '~/utils/encryption/prepareKeyGens';
import { SECOND_MS } from '~/constants/time';
import { encryptionsThatRequireInput, EncryptionTypesThatRequireInputs } from '~/utils/encryption/handlePrepareEncription';
import { unpackFromWire } from '~/utils/transport/payload';
import { createReceiverPeer } from '~/utils/transport/webrtc';

export default component$(() => {
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null; userResponse: string }>({ socket: null, userResponse: 'None' });
    const inputSignal = useSignal<string>('hi');
    const receiverKeysStore = useStore<{ keys: NoSerialize<Record<number, unknown>> | null }>({ keys: null });
    const receivedText = useSignal<string>('');
    const verificationStatus = useSignal<'verified' | 'unsigned' | ''>('');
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
        // Out-of-band trust anchor: if the URL we were given carries a fingerprint,
        // every incoming transfer MUST be signed by the matching key. That's what
        // upgrades "signature attached" into actual MITM resistance.
        const expectedFingerprint = loc.url.searchParams.get('fp');
        const apiURL: string = import.meta.env.PUBLIC_API_URL || 'http://localhost:3000';
        console.log('🚀 ~ apiURL:', apiURL);
        const socket = io(apiURL);
        cleanup(() => {
            socket.emit(SocketEventTypes.LeaveRoom);
        });
        socket.emit(SocketEventTypes.JoinRoom, { roomId: loc.params.roomId });
        socketStore.socket = noSerialize(socket);
        // socket.emit('join-room', loc.params.roomId, code);

        // Decrypts an incoming serialized payload (from either transport) and displays it.
        const handleIncoming = async (serialized: string) => {
            const privateKeys = receiverKeysStore.keys;
            if (!privateKeys) {
                notifyError('Received data before the keys were ready');
                return;
            }
            const unpacked = await unpackFromWire(serialized, expectedFingerprint);
            if (!unpacked.ok) {
                switch (unpacked.reason) {
                    case 'downgrade':
                        notifyError('Rejected: sender did not sign this transfer (possible MITM)');
                        break;
                    case 'fingerprint-mismatch':
                        notifyError('Rejected: signing key does not match the room URL (possible MITM)');
                        break;
                    case 'signature-invalid':
                        notifyError('Rejected: signature is invalid (data was tampered with)');
                        break;
                    default:
                        notifyError('Received malformed data');
                }
                return;
            }
            const payload = unpacked.payload;
            // Decrypt the cascade in reverse, supplying the locally-held private key for each KEM layer.
            const decryptOptions = [...payload.layers].reverse().map((layer: any) => {
                switch (layer.type) {
                    case EncryptionTypes.hpkeJs:
                        return { type: layer.type, enc: new Uint8Array(layer.enc), privateKey: privateKeys[layer.type] };
                    case EncryptionTypes.ntru:
                    case EncryptionTypes.crystalsKyber:
                    case EncryptionTypes.mceliece:
                        return {
                            type: layer.type,
                            cypherText: new Uint8Array(layer.cypherText),
                            iv: new Uint8Array(layer.iv),
                            privateKey: privateKeys[layer.type],
                        };
                    default:
                        return { type: layer.type, publicKey: new Uint8Array(layer.publicKey) };
                }
            });
            const decrypted = await dencryptMultipleData(new Uint8Array(payload.encryptedData), decryptOptions as any);
            if (!decrypted) {
                notifyError('Failed to decrypt the received data');
                return;
            }
            receivedText.value = new TextDecoder().decode(decrypted);
            verificationStatus.value = unpacked.verified ? 'verified' : 'unsigned';
            notifySuccess(unpacked.verified ? 'Received a verified secret' : 'Received a secret (unsigned)');
        };

        // Preferred transport: answer the sender's WebRTC offer and receive over the data channel.
        createReceiverPeer(socket, roomId, (data) => handleIncoming(data));

        setTimeout(() => {
            console.log(socket.id);
        }, 100);
        socket.on(
            SocketEventTypes.RequestPublicRequestKey,
            async ({ encryptionTypes }: Record<'encryptionTypes', EncryptionTypesThatRequireInputs[]>) => {
                const result = await prepareKeygens(AbortSignal.timeout(5 * SECOND_MS), encryptionTypes);

                // Keep the private keys on the receiver only; they must never leave this client.
                const privateKeys: Record<number, unknown> = {};
                for (const entry of result) {
                    privateKeys[entry.type] = (entry.keys as { privateKey: unknown })?.privateKey;
                }
                receiverKeysStore.keys = noSerialize(privateKeys);

                // Send only the public keys back to the sender.
                const publicKeys = await Promise.all(
                    result.map(async (entry) => {
                        if (entry.type === EncryptionTypes.hpkeJs) {
                            const suite = await getHpkeSuite();
                            const serialized = await suite.kem.serializePublicKey(entry.keys.publicKey as CryptoKey);
                            return { type: entry.type, publicKey: new Uint8Array(serialized) };
                        }
                        return { type: entry.type, publicKey: (entry.keys as { publicKey: Uint8Array }).publicKey };
                    }),
                );
                socket.emit(SocketEventTypes.SendPublicRequestKey, publicKeys);
            },
        );
        // Fallback transport: ciphertext relayed through the server (still end-to-end encrypted).
        socket.on(SocketEventTypes.SendRoom, (data: string) => handleIncoming(data));
    });

    return (
        <div class="flex flex-col gap-6 p-8 text-white">
            <h2>Received secret</h2>
            {verificationStatus.value === 'verified' && (
                <p class="text-sm text-green-400">Signature verified — sender matches the room URL fingerprint.</p>
            )}
            {verificationStatus.value === 'unsigned' && (
                <p class="text-sm text-yellow-400">Unsigned transfer — confidential, but sender identity not verified.</p>
            )}
            {receivedText.value ? (
                <pre class="whitespace-pre-wrap break-words rounded bg-black/30 p-4">{receivedText.value}</pre>
            ) : (
                <p>Waiting for the sender to share something…</p>
            )}
        </div>
    );
});
