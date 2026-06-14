import { $, component$, type NoSerialize, noSerialize, useSignal, useStore, useVisibleTask$ } from '@builder.io/qwik';
import { useLocation } from '@builder.io/qwik-city';
import { io, type Socket } from 'socket.io-client';
import { getHpkeSuite } from '~/utils/encryption/cryptoLazy';
import { dencryptMultipleData } from '~/utils/encryption/decryptData';
import { notifyError, notifySuccess } from '~/utils/notify';
import Button from '~/components/button';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import { EncryptionTypes } from '~/enums/encryptionTypes';
import { prepareKeygens } from '~/utils/encryption/prepareKeyGens';
import { SECOND_MS } from '~/constants/time';
import { type EncryptionTypesThatRequireInputs } from '~/utils/encryption/handlePrepareEncription';
import { unpackFromWire } from '~/utils/transport/payload';
import { createReceiverPeer } from '~/utils/transport/webrtc';

type ReceiveStatus = 'connecting' | 'waiting' | 'preparing-keys' | 'decrypting' | 'received' | 'rejected';

export default component$(() => {
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null }>({ socket: null });
    const receiverKeysStore = useStore<{ keys: NoSerialize<Record<number, unknown>> | null }>({ keys: null });
    const receivedText = useSignal<string>('');
    const verificationStatus = useSignal<'verified' | 'unsigned' | ''>('');
    const status = useSignal<ReceiveStatus>('connecting');
    const expectedFingerprint = useSignal<string>('');
    const { roomId } = loc.params;

    useVisibleTask$(({ track, cleanup }) => {
        track(() => roomId);
        // Out-of-band trust anchor: if the URL we were given carries a fingerprint,
        // every incoming transfer MUST be signed by the matching key. That's what
        // upgrades "signature attached" into actual MITM resistance.
        const fp = loc.url.searchParams.get('fp');
        expectedFingerprint.value = fp ?? '';
        const apiURL: string = import.meta.env.PUBLIC_API_URL || 'http://localhost:3000';
        const socket = io(apiURL);
        cleanup(() => {
            socket.emit(SocketEventTypes.LeaveRoom);
            socket.disconnect();
        });
        socket.emit(SocketEventTypes.JoinRoom, { roomId: loc.params.roomId });
        socketStore.socket = noSerialize(socket);
        status.value = 'waiting';

        // Decrypts an incoming serialized payload (from either transport) and displays it.
        const handleIncoming = async (serialized: string) => {
            status.value = 'decrypting';
            const privateKeys = receiverKeysStore.keys;
            if (!privateKeys) {
                notifyError('Received data before the keys were ready');
                status.value = 'waiting';
                return;
            }
            const unpacked = await unpackFromWire(serialized, expectedFingerprint.value || null);
            if (!unpacked.ok) {
                status.value = 'rejected';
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
                status.value = 'waiting';
                return;
            }
            receivedText.value = new TextDecoder().decode(decrypted);
            verificationStatus.value = unpacked.verified ? 'verified' : 'unsigned';
            status.value = 'received';
            notifySuccess(unpacked.verified ? 'Received a verified secret' : 'Received a secret (unsigned)');
        };

        // Preferred transport: answer the sender's WebRTC offer and receive over the data channel.
        createReceiverPeer(socket, roomId, (data) => handleIncoming(data));

        socket.on(
            SocketEventTypes.RequestPublicRequestKey,
            async ({ encryptionTypes }: Record<'encryptionTypes', EncryptionTypesThatRequireInputs[]>) => {
                status.value = 'preparing-keys';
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
                status.value = 'decrypting';
            },
        );
        // Fallback transport: ciphertext relayed through the server (still end-to-end encrypted).
        socket.on(SocketEventTypes.SendRoom, (data: string) => handleIncoming(data));
    });

    const handleCopyText$ = $(async () => {
        if (!receivedText.value) return;
        try {
            await navigator.clipboard.writeText(receivedText.value);
            notifySuccess('Copied to clipboard');
        } catch {
            notifyError('Could not copy — select the text manually');
        }
    });

    const handleClear$ = $(() => {
        receivedText.value = '';
        verificationStatus.value = '';
        status.value = 'waiting';
    });

    const statusLabel: Record<ReceiveStatus, string> = {
        connecting: 'Connecting to the room…',
        waiting: 'Waiting for the sender…',
        'preparing-keys': 'Generating decryption keys in your browser…',
        decrypting: 'Decrypting the cascade locally…',
        received: 'Secret received',
        rejected: 'Transfer rejected',
    };
    const statusDot: Record<ReceiveStatus, string> = {
        connecting: 'bg-blue-400 animate-pulse',
        waiting: 'bg-yellow-400',
        'preparing-keys': 'bg-blue-400 animate-pulse',
        decrypting: 'bg-blue-400 animate-pulse',
        received: 'bg-green-400',
        rejected: 'bg-red-400',
    };

    return (
        <div class="mx-auto flex max-w-2xl flex-col gap-6 p-6 text-white sm:p-8">
            <header class="flex flex-col gap-1">
                <h1 class="text-2xl font-semibold">Receive a secret</h1>
                <p class="text-sm opacity-70">Decryption happens in your browser. Private keys never leave this device.</p>
            </header>

            <section class="flex items-center gap-2 rounded-lg bg-white/5 px-4 py-3 text-sm">
                <span class={`inline-block h-2.5 w-2.5 rounded-full ${statusDot[status.value]}`} aria-hidden="true" />
                <span>{statusLabel[status.value]}</span>
            </section>

            {expectedFingerprint.value ? (
                <p class="rounded bg-white/5 p-3 text-xs opacity-80">
                    Pinned signing key: <code class="break-all font-mono">{expectedFingerprint.value}</code>
                </p>
            ) : (
                <p class="rounded bg-yellow-500/10 p-3 text-xs text-yellow-200">
                    No signing fingerprint in the URL — transfers will be accepted as unsigned. Ask the sender to enable signing for
                    active-MITM protection.
                </p>
            )}

            {verificationStatus.value === 'verified' && (
                <p class="rounded bg-green-500/10 p-3 text-sm text-green-300">
                    ✓ Signature verified — sender matches the room URL fingerprint.
                </p>
            )}
            {verificationStatus.value === 'unsigned' && (
                <p class="rounded bg-yellow-500/10 p-3 text-sm text-yellow-200">
                    ⚠ Unsigned transfer — confidential, but sender identity not verified.
                </p>
            )}

            {receivedText.value ? (
                <section class="flex flex-col gap-3">
                    <div class="flex items-center justify-between">
                        <h2 class="text-lg font-medium">Received secret</h2>
                        <div class="flex gap-2">
                            <Button onClick$={handleCopyText$} variant="secondary">
                                Copy
                            </Button>
                            <Button onClick$={handleClear$} variant="ghost">
                                Clear
                            </Button>
                        </div>
                    </div>
                    <pre class="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded border border-white/10 bg-black/30 p-4 text-sm">
                        {receivedText.value}
                    </pre>
                </section>
            ) : (
                <section class="rounded border border-dashed border-white/15 p-6 text-center text-sm opacity-70">
                    Nothing received yet. Keep this tab open until the sender hits “Send Contents”.
                </section>
            )}
        </div>
    );
});
