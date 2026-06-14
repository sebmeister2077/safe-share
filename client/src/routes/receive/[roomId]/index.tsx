import { $, component$, type NoSerialize, noSerialize, useSignal, useStore, useStylesScoped$, useVisibleTask$ } from '@builder.io/qwik';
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
import styles from './styles.css?inline';

type ReceiveStatus = 'connecting' | 'sender-missing' | 'waiting-for-send' | 'preparing-keys' | 'decrypting' | 'received' | 'rejected';

type RoomStatePayload = { participantCount: number; hasSender: boolean; receiverCount: number };

export default component$(() => {
    useStylesScoped$(styles);
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null }>({ socket: null });
    const receiverKeysStore = useStore<{ keys: NoSerialize<Record<number, unknown>> | null }>({ keys: null });
    const receivedText = useSignal<string>('');
    const verificationStatus = useSignal<'verified' | 'unsigned' | ''>('');
    const status = useSignal<ReceiveStatus>('connecting');
    const expectedFingerprint = useSignal<string>('');
    const participantCount = useSignal<number>(0);
    const senderPresent = useSignal<boolean>(false);
    const { roomId } = loc.params;

    useVisibleTask$(({ track, cleanup }) => {
        track(() => roomId);
        // Out-of-band trust anchor: if the URL we were given carries a
        // fingerprint, every incoming transfer MUST be signed by the matching
        // key. That's what upgrades "signature attached" to actual MITM
        // resistance.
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

        socket.on(SocketEventTypes.RoomState, (state: RoomStatePayload) => {
            participantCount.value = state.participantCount;
            senderPresent.value = state.hasSender;
            // Only adjust between connection-level states. Don't stomp on
            // 'preparing-keys' / 'decrypting' / 'received' which describe what
            // we're doing locally with already-received data.
            if (status.value === 'connecting' || status.value === 'sender-missing' || status.value === 'waiting-for-send') {
                status.value = state.hasSender ? 'waiting-for-send' : 'sender-missing';
            }
        });

        socket.on(SocketEventTypes.UserDisconnected, ({ role }: { id: string; role: 'sender' | 'receiver' }) => {
            if (role === 'sender') {
                notifyError('Sender left the room');
                if (!receivedText.value) status.value = 'sender-missing';
            }
        });

        const handleIncoming = async (serialized: string) => {
            status.value = 'decrypting';
            const privateKeys = receiverKeysStore.keys;
            if (!privateKeys) {
                notifyError('Received data before the keys were ready');
                status.value = senderPresent.value ? 'waiting-for-send' : 'sender-missing';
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
                status.value = senderPresent.value ? 'waiting-for-send' : 'sender-missing';
                return;
            }
            receivedText.value = new TextDecoder().decode(decrypted);
            verificationStatus.value = unpacked.verified ? 'verified' : 'unsigned';
            status.value = 'received';
            notifySuccess(unpacked.verified ? 'Received a verified secret' : 'Received a secret (unsigned)');
        };

        createReceiverPeer(socket, roomId, (data) => handleIncoming(data));

        socket.on(
            SocketEventTypes.RequestPublicRequestKey,
            async ({ encryptionTypes }: Record<'encryptionTypes', EncryptionTypesThatRequireInputs[]>) => {
                status.value = 'preparing-keys';
                const result = await prepareKeygens(AbortSignal.timeout(60 * SECOND_MS), encryptionTypes);
                const privateKeys: Record<number, unknown> = {};
                for (const entry of result) {
                    privateKeys[entry.type] = (entry.keys as { privateKey: unknown })?.privateKey;
                }
                receiverKeysStore.keys = noSerialize(privateKeys);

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
                // Public keys are out the door — sit and wait for the sender
                // to finish encrypting.
                status.value = 'waiting-for-send';
            },
        );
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
        status.value = senderPresent.value ? 'waiting-for-send' : 'sender-missing';
    });

    const statusLabel: Record<ReceiveStatus, string> = {
        connecting: 'Connecting to the room…',
        'sender-missing': 'Waiting for the sender to connect',
        'waiting-for-send': 'Connected — waiting for the sender to hit Send',
        'preparing-keys': 'Generating decryption keys in your browser…',
        decrypting: 'Decrypting the cascade locally…',
        received: 'Secret received',
        rejected: 'Transfer rejected',
    };
    const statusDot: Record<ReceiveStatus, string> = {
        connecting: 'dot dot--info dot--pulse',
        'sender-missing': 'dot dot--warn',
        'waiting-for-send': 'dot dot--ok dot--pulse',
        'preparing-keys': 'dot dot--info dot--pulse',
        decrypting: 'dot dot--info dot--pulse',
        received: 'dot dot--ok',
        rejected: 'dot dot--danger',
    };

    return (
        <div class="page">
            <header class="page__header">
                <h1>Receive a secret</h1>
                <p>Decryption happens in your browser. Private keys never leave this device.</p>
            </header>

            <section class="surface card-row">
                <div class="row">
                    <span class={statusDot[status.value]} aria-hidden="true" />
                    <span>{statusLabel[status.value]}</span>
                </div>
                <div class="badges">
                    <div class="badge">
                        {participantCount.value} {participantCount.value === 1 ? 'person' : 'people'} in room
                    </div>
                    <div class={`badge ${senderPresent.value ? 'badge--ok' : 'badge--warn'}`}>
                        {senderPresent.value ? 'Sender online' : 'Sender offline'}
                    </div>
                </div>
            </section>

            {expectedFingerprint.value ? (
                <p class="callout callout--neutral">
                    <strong>Pinned signing key:</strong> <code class="mono break">{expectedFingerprint.value}</code>
                </p>
            ) : (
                <p class="callout callout--warn">
                    No signing fingerprint in the URL — transfers will be accepted as unsigned. Ask the sender to enable signing for
                    active-MITM protection.
                </p>
            )}

            {verificationStatus.value === 'verified' && (
                <p class="callout callout--ok">✓ Signature verified — sender matches the room URL fingerprint.</p>
            )}
            {verificationStatus.value === 'unsigned' && (
                <p class="callout callout--warn">⚠ Unsigned transfer — confidential, but sender identity not verified.</p>
            )}

            {receivedText.value ? (
                <section class="surface stack">
                    <div class="card-row">
                        <h2 class="section-title">Received secret</h2>
                        <div class="row gap">
                            <Button onClick$={handleCopyText$} variant="secondary">
                                Copy
                            </Button>
                            <Button onClick$={handleClear$} variant="ghost">
                                Clear
                            </Button>
                        </div>
                    </div>
                    <pre class="received-text">{receivedText.value}</pre>
                </section>
            ) : (
                <section class="empty-state">
                    {status.value === 'sender-missing' && (
                        <>
                            <strong>The sender hasn't connected yet.</strong>
                            <p>Once they open the share link, this page will react automatically.</p>
                        </>
                    )}
                    {status.value === 'connecting' && (
                        <>
                            <strong>Connecting…</strong>
                            <p>Establishing the websocket session.</p>
                        </>
                    )}
                    {status.value === 'waiting-for-send' && (
                        <>
                            <strong>Sender is online — waiting for them to send.</strong>
                            <p>Keep this tab open. The decryption keys are ready on your device.</p>
                        </>
                    )}
                    {status.value === 'preparing-keys' && (
                        <>
                            <strong>Generating your decryption keys…</strong>
                            <p>This stays on your device — only the public halves are sent back.</p>
                        </>
                    )}
                    {status.value === 'decrypting' && (
                        <>
                            <strong>Decrypting the cascade…</strong>
                            <p>Each layer is unwrapped in reverse, locally.</p>
                        </>
                    )}
                    {status.value === 'rejected' && (
                        <>
                            <strong>That transfer was rejected.</strong>
                            <p>Check the toast for the exact reason. The sender can try again.</p>
                        </>
                    )}
                </section>
            )}
        </div>
    );
});
