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
import { useLocation } from '@builder.io/qwik-city';
import { type Socket, io } from 'socket.io-client';
import { notifyError, notifySuccess } from '~/utils/notify';
import { EncryptionTypes, getTextForEncriptionType } from '~/enums/encryptionTypes';
import styles from './styles.css?inline';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import { type EncryptDataInput, encryptMultipleTimes } from '~/utils/encryption/encryptData';
import { getDilithium, getHpkeSuite } from '~/utils/encryption/cryptoLazy';
import { nanoid } from 'nanoid';
import { CreateRoomDto } from '~/models/Room';
import Button from '~/components/button';
import SelectInput from '~/components/inputs/SelectInput';
import {
    EncryptionDuration,
    encryptionDurationsList,
    encryptionDurationEstimates,
    estimateEncryptionDurationMs,
    formatDurationMs,
    algorithmSenderCostMs,
    receiverKeygenCostMs,
} from '~/enums/encryptionDuration';
import TextAreaInput from '~/components/inputs/TextAreaInput';
import {
    handlePrepareEncryption,
    getCascadingEncryptionTypesForDuration,
    encryptionsThatRequireInput,
} from '~/utils/encryption/handlePrepareEncription';
import { MINUTE_MS } from '~/constants/time';
import { encodeData } from '~/utils/encryption/encodeData';
import { fingerprintForPublicKey, packForWire, type SignerKeys } from '~/utils/transport/payload';
import { createSenderPeer } from '~/utils/transport/webrtc';

type PeerStatus = 'waiting' | 'connecting' | 'p2p-ready' | 'relay';
type RoomStatePayload = { participantCount: number; hasSender: boolean; receiverCount: number };

export default component$(() => {
    useStylesScoped$(styles);
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null; channel: NoSerialize<RTCDataChannel> | null }>({
        socket: null,
        channel: null,
    });
    // Sender's signing identity. Generated on mount so it's ready by the time
    // the user copies the URL or sends the payload. The fingerprint travels in
    // the room URL out of band — that's what upgrades the signature from a
    // self-signed rubber stamp to actual MITM defence.
    const signerStore = useStore<{ keys: NoSerialize<SignerKeys> | null }>({ keys: null });
    const fingerprint = useSignal<string>('');
    const signingEnabled = useSignal<boolean>(true);
    const peerStatus = useSignal<PeerStatus>('waiting');
    const receiverCount = useSignal<number>(0);
    const isEncrypting = useSignal<boolean>(false);
    const selectedDuration = useSignal<EncryptionDuration>(EncryptionDuration.Fast);
    const shareCode = useSignal<string>('');
    const messageText = useSignal<string>('');
    const { roomId } = loc.params;

    const progress = useStore({ pct: 0, phase: '' as string, detail: '' as string });

    useVisibleTask$(({ track, cleanup }) => {
        track(() => roomId);
        shareCode.value = nanoid();
        const apiURL: string = import.meta.env.PUBLIC_API_URL || 'http://localhost:3000';
        const socket = io(apiURL);
        cleanup(() => {
            socket.emit(SocketEventTypes.LeaveRoom);
            socket.disconnect();
        });
        const body: CreateRoomDto = { roomId, useOneTimeCodes: false };

        socket.emit(SocketEventTypes.CreateRoom, body);
        socket.emit(SocketEventTypes.JoinRoom, { roomId: loc.params.roomId });
        socketStore.socket = noSerialize(socket);

        // Eagerly generate the Dilithium signing keypair (~3 s) so the user
        // isn't waiting on it when they click Send.
        (async () => {
            const dilithium = await getDilithium();
            const keys = (await dilithium.keyPair()) as SignerKeys;
            signerStore.keys = noSerialize(keys);
            fingerprint.value = await fingerprintForPublicKey(keys.publicKey);
        })();

        socket.on(SocketEventTypes.RoomState, (state: RoomStatePayload) => {
            receiverCount.value = state.receiverCount;
        });

        socket.on(SocketEventTypes.UserConnected, function () {
            peerStatus.value = 'connecting';
            const { channel } = createSenderPeer(socket, roomId, () => {
                peerStatus.value = 'p2p-ready';
            });
            socketStore.channel = noSerialize(channel);
            // Hostile NAT fallback: if the data channel never opens, mark relay
            // as the active transport. The actual transport pick at send time
            // still prefers the channel if it eventually opens.
            setTimeout(() => {
                if (peerStatus.value === 'connecting') peerStatus.value = 'relay';
            }, 12000);
        });

        socket.on(SocketEventTypes.UserDisconnected, ({ role }: { id: string; role: 'sender' | 'receiver' }) => {
            if (role === 'receiver') {
                notifyError('Receiver left the room');
                peerStatus.value = 'waiting';
                socketStore.channel?.close?.();
                socketStore.channel = noSerialize(undefined as unknown as RTCDataChannel);
            }
        });
    });

    const handleSendContentsSubmit$ = $(async ({ target }: QwikSubmitEvent) => {
        if (!(target instanceof HTMLFormElement) || !socketStore.socket) return;
        if (isEncrypting.value) return;
        const formData = new FormData(target);
        const data = Object.fromEntries(formData.entries()) as unknown as { encryptionDuration: string; text: string };
        const { text } = data;
        const encryptionDuration = Number(data.encryptionDuration) as EncryptionDuration;
        if (!text) {
            notifyError('Write something to send first');
            return;
        }
        if (!encryptionDuration) return;
        if (peerStatus.value === 'waiting') {
            notifyError('No receiver has joined the room yet');
            return;
        }

        // Build the weighted milestone table for the progress bar. Each entry
        // is the cumulative cost (ms) up to and including that phase, mapped
        // to a 0–99 % bar fill. We reserve the final 1 % for the actual send.
        const orderedEncryptionTypes = getCascadingEncryptionTypesForDuration(encryptionDuration);
        const prepCost = receiverKeygenCostMs[encryptionDuration];
        const stepCosts = orderedEncryptionTypes.map((t) => algorithmSenderCostMs[t]);
        const signingCost = signingEnabled.value ? 60 : 0;
        const sendingCost = 50;
        const totalCost = prepCost + stepCosts.reduce((a, b) => a + b, 0) + signingCost + sendingCost;
        const toPct = (acc: number) => Math.min(99, (acc / totalCost) * 99);

        isEncrypting.value = true;
        progress.pct = 1;
        progress.phase = 'Asking receiver for public keys…';
        const kemCount = orderedEncryptionTypes.filter((t) => encryptionsThatRequireInput.includes(t as any)).length;
        progress.detail = `Receiver generates ${kemCount} keypair${kemCount === 1 ? '' : 's'}`;
        let cumulative = 0;

        try {
            const encryptionInputs = await handlePrepareEncryption(
                AbortSignal.timeout(2 * MINUTE_MS),
                encryptionDuration,
                socketStore.socket,
                roomId,
            );
            cumulative += prepCost;
            progress.pct = toPct(cumulative);

            const publicKeyBundles = encryptionInputs as unknown as { type: EncryptionTypes; publicKey: Uint8Array }[];
            const encodedData = encodeData(text);

            const encryptionOptions = await Promise.all(
                orderedEncryptionTypes.map(async (type) => {
                    if (!encryptionsThatRequireInput.includes(type as any)) {
                        return { type } as EncryptDataInput;
                    }
                    const input = publicKeyBundles.find((bundle) => bundle.type === type);
                    if (!input) throw new Error('Public key was not found while encrypting');
                    let recipientPublicKey: CryptoKey | Uint8Array | null = null;
                    switch (type) {
                        case EncryptionTypes.hpkeJs:
                            recipientPublicKey = await (
                                await getHpkeSuite()
                            ).kem.deserializePublicKey(new Uint8Array(input.publicKey).buffer as ArrayBuffer);
                            break;
                        case EncryptionTypes.crystalsKyber:
                        case EncryptionTypes.ntru:
                        case EncryptionTypes.mceliece:
                            recipientPublicKey = new Uint8Array(input.publicKey);
                            break;
                    }
                    if (!recipientPublicKey) throw new Error('Public key is null while encrypting');
                    return { type, recipientPublicKey } as EncryptDataInput;
                }),
            );

            const result = await encryptMultipleTimes(encodedData, encryptionOptions, ({ index, total, type, phase }) => {
                if (phase === 'before') {
                    progress.phase = `Layer ${index + 1} of ${total}: ${getTextForEncriptionType(type)}`;
                    progress.detail = 'Encrypting…';
                } else {
                    cumulative += algorithmSenderCostMs[type];
                    progress.pct = toPct(cumulative);
                }
            });
            if (!result || !socketStore.socket) {
                notifyError('Encryption failed');
                return;
            }

            progress.phase = 'Signing payload';
            progress.detail = signingEnabled.value ? 'Dilithium signature' : 'Skipped (signing disabled)';
            const signer = signingEnabled.value ? (signerStore.keys ?? null) : null;
            if (signingEnabled.value && !signer) {
                notifyError('Signing keypair is not ready yet');
                return;
            }
            const serialized = await packForWire(
                {
                    encryptedData: result.encryptedData,
                    layers: result.otherReturned as unknown as any[],
                },
                signer,
            );
            cumulative += signingCost;
            progress.pct = toPct(cumulative);

            progress.phase = 'Sending';
            const channel = socketStore.channel;
            if (channel && channel.readyState === 'open') {
                channel.send(serialized);
                progress.detail = 'Direct peer-to-peer';
                notifySuccess('Encrypted contents sent (peer-to-peer)');
            } else {
                socketStore.socket.emit(SocketEventTypes.SendRoom, { roomId, data: serialized });
                progress.detail = 'Server relay';
                notifySuccess('Encrypted contents sent (relay)');
            }
            cumulative += sendingCost;
            progress.pct = 100;
            progress.phase = 'Sent';
            progress.detail = 'The receiver is decrypting now';
        } catch (err) {
            console.error(err);
            notifyError('Failed to send: ' + (err instanceof Error ? err.message : 'unknown error'));
            progress.phase = 'Failed';
            progress.detail = err instanceof Error ? err.message : 'Unknown error';
        } finally {
            isEncrypting.value = false;
            // Keep the bar visible briefly so the user can see "Sent", then reset.
            setTimeout(() => {
                if (!isEncrypting.value && progress.pct === 100) {
                    progress.pct = 0;
                    progress.phase = '';
                    progress.detail = '';
                }
            }, 4000);
        }
    });

    const handleCopyRoomClick$ = $(async () => {
        const url = `${loc.url.href.replace('share', 'receive')}?code=${shareCode.value}${
            signingEnabled.value && fingerprint.value ? `&fp=${encodeURIComponent(fingerprint.value)}` : ''
        }`;
        const body: CreateRoomDto = { roomId, useOneTimeCodes: false };
        socketStore.socket?.emit(SocketEventTypes.CreateRoomCode, body);
        try {
            await navigator.clipboard.writeText(url);
            notifySuccess('Link copied to clipboard');
        } catch {
            notifyError('Could not copy — long-press the link to copy manually');
        }
    });

    const handleCopyFingerprintClick$ = $(async () => {
        if (!fingerprint.value) return;
        try {
            await navigator.clipboard.writeText(fingerprint.value);
            notifySuccess('Fingerprint copied');
        } catch {
            notifyError('Could not copy fingerprint');
        }
    });

    const statusLabel: Record<PeerStatus, string> = {
        waiting: 'Waiting for receiver to open the link',
        connecting: 'Receiver joined — establishing direct connection',
        'p2p-ready': 'Direct peer-to-peer ready',
        relay: 'Relay fallback (still end-to-end encrypted)',
    };
    const statusDot: Record<PeerStatus, string> = {
        waiting: 'dot dot--warn',
        connecting: 'dot dot--info dot--pulse',
        'p2p-ready': 'dot dot--ok',
        relay: 'dot dot--orange',
    };

    const sendDisabled = isEncrypting.value || peerStatus.value === 'waiting' || (signingEnabled.value && !fingerprint.value);

    const contentBytes = new TextEncoder().encode(messageText.value || '').length;
    const estimatedMs = estimateEncryptionDurationMs(selectedDuration.value, contentBytes);
    const baselineEstimate = encryptionDurationEstimates[selectedDuration.value];

    const shareUrl = `${loc.url.href.replace('share', 'receive')}?code=${shareCode.value}${
        signingEnabled.value && fingerprint.value ? `&fp=${encodeURIComponent(fingerprint.value)}` : ''
    }`;

    return (
        <div class="page">
            <header class="page__header">
                <h1>Share a secret</h1>
                <p>Everything is encrypted in your browser before it leaves. Send the link below over a channel you trust.</p>
            </header>

            <section class="surface card-row">
                <div class="row">
                    <span class={statusDot[peerStatus.value]} aria-hidden="true" />
                    <span>{statusLabel[peerStatus.value]}</span>
                </div>
                <div class="badge">
                    {receiverCount.value === 0
                        ? 'No receivers'
                        : receiverCount.value === 1
                          ? '1 receiver in room'
                          : `${receiverCount.value} receivers in room`}
                </div>
            </section>

            <section class="surface stack">
                <label for="share-link" class="label">
                    Share link
                </label>
                <div class="link-row">
                    <input id="share-link" readOnly value={shareUrl} class="link-input" onFocus$={(_, el) => el.select()} />
                    <Button onClick$={handleCopyRoomClick$} variant="secondary">
                        Copy link
                    </Button>
                </div>
                <p class="hint">
                    {signingEnabled.value
                        ? 'The fingerprint is baked into the URL so the recipient can refuse a tampered transfer.'
                        : 'Signing is off — the recipient will accept any sender on this room id.'}
                </p>
            </section>

            <form preventdefault:submit class="surface stack" onSubmit$={handleSendContentsSubmit$}>
                <TextAreaInput
                    name="text"
                    label="Secret text"
                    defaultValue=""
                    onInput$={$((_: Event, el: HTMLTextAreaElement) => (messageText.value = el.value))}
                />
                <div class="meta-row">
                    <span>{contentBytes.toLocaleString()} bytes</span>
                    <span>
                        Estimate: <span class="mono">{formatDurationMs(estimatedMs)}</span>
                        <span class="muted"> (tier baseline {baselineEstimate})</span>
                    </span>
                </div>

                <SelectInput
                    name="encryptionDuration"
                    label="Encryption strength"
                    values={encryptionDurationsList}
                    defaultValue={EncryptionDuration.Fast}
                    onChange$={$((e: Event) => {
                        const target = e.target as HTMLSelectElement | null;
                        if (!target) return;
                        selectedDuration.value = Number(target.value) as EncryptionDuration;
                    })}
                />

                <label class="check">
                    <input type="checkbox" checked={signingEnabled.value} onChange$={(_, el) => (signingEnabled.value = el.checked)} />
                    <span>
                        <strong>Sign transfers (recommended)</strong>
                        <span class="check-desc">
                            Adds a Dilithium signature pinned to this room URL — protects against an active man-in-the-middle.
                        </span>
                    </span>
                </label>

                {signingEnabled.value && (
                    <div class="fp-row">
                        <span class="muted">Signing key fingerprint:</span>
                        <code class="mono break">{fingerprint.value || 'generating…'}</code>
                        {fingerprint.value && (
                            <button type="button" onClick$={handleCopyFingerprintClick$} class="chip">
                                Copy
                            </button>
                        )}
                    </div>
                )}

                {(isEncrypting.value || progress.pct > 0) && (
                    <div class="progress">
                        <div class="progress__head">
                            <span class="progress__label">{progress.phase || 'Working…'}</span>
                            <span class="progress__pct mono">{Math.round(progress.pct)}%</span>
                        </div>
                        <div class="progress__track">
                            <div class="progress__fill" style={{ width: `${progress.pct}%` }} />
                        </div>
                        {progress.detail && <p class="progress__detail">{progress.detail}</p>}
                    </div>
                )}

                <div class="row gap">
                    <Button type="submit" disabled={sendDisabled}>
                        {isEncrypting.value ? 'Encrypting & sending…' : 'Send Contents'}
                    </Button>
                    {!isEncrypting.value && peerStatus.value === 'waiting' && (
                        <span class="muted small">Send is disabled until the receiver joins.</span>
                    )}
                    {!isEncrypting.value && peerStatus.value !== 'waiting' && (
                        <span class="muted small">Estimated time for current message: {formatDurationMs(estimatedMs)}</span>
                    )}
                </div>
            </form>
        </div>
    );
});
