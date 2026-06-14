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
import { notifyError, notifySuccess } from '~/utils/notify';
import { EncryptionTypes } from '~/enums/encryptionTypes';
import styles from './styles.css?inline';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import { type EncryptDataInput, encryptMultipleTimes } from '~/utils/encryption/encryptData';
import { getDilithium, getHpkeSuite } from '~/utils/encryption/cryptoLazy';
import { nanoid } from 'nanoid';
import { CreateRoomDto } from '~/models/Room';
import Button from '~/components/button';
import SelectInput from '~/components/inputs/SelectInput';
import { EncryptionDuration, encryptionDurationsList, encryptionDurationEstimates } from '~/enums/encryptionDuration';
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

export default component$(() => {
    useStylesScoped$(styles);
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null; channel: NoSerialize<RTCDataChannel> | null }>({
        socket: null,
        channel: null,
    });
    // Sender's signing identity. Generated on mount so it's ready by the time the
    // user copies the URL or sends the payload. The fingerprint travels in the
    // room URL out of band, which is what makes the signature an actual MITM
    // defence rather than a self-signed rubber stamp.
    const signerStore = useStore<{ keys: NoSerialize<SignerKeys> | null }>({ keys: null });
    const fingerprint = useSignal<string>('');
    const signingEnabled = useSignal<boolean>(true);
    const peerStatus = useSignal<PeerStatus>('waiting');
    const isEncrypting = useSignal<boolean>(false);
    const selectedDuration = useSignal<EncryptionDuration>(EncryptionDuration.Fast);
    const shareCode = useSignal<string>('');
    const { roomId } = loc.params;

    useVisibleTask$(({ track, cleanup }) => {
        track(() => roomId);
        // Generate a stable share code once per room load so the URL stays the
        // same as long as the page is open.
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

        // Eagerly generate the Dilithium signing keypair (~3s) so the user isn't
        // waiting on it when they click Send.
        (async () => {
            const dilithium = await getDilithium();
            const keys = (await dilithium.keyPair()) as SignerKeys;
            signerStore.keys = noSerialize(keys);
            fingerprint.value = await fingerprintForPublicKey(keys.publicKey);
        })();

        socket.on(SocketEventTypes.UserConnected, function () {
            peerStatus.value = 'connecting';
            // A receiver joined: try to set up a direct peer-to-peer channel so the
            // ciphertext never has to pass through the server.
            const { channel } = createSenderPeer(socket, roomId, () => {
                peerStatus.value = 'p2p-ready';
            });
            socketStore.channel = noSerialize(channel);
            // If the data channel never opens (hostile NAT, etc.), fall back to
            // marking the relay as the active transport.
            setTimeout(() => {
                if (peerStatus.value === 'connecting') peerStatus.value = 'relay';
            }, 8000);
        });
    });

    const buildShareUrl = $(() => {
        let url = loc.url.href.replace('share', 'receive') + `?code=${shareCode.value}`;
        if (signingEnabled.value && fingerprint.value) {
            url += `&fp=${encodeURIComponent(fingerprint.value)}`;
        }
        return url;
    });

    const handleSendContentsSubmit$ = $(async ({ target }: QwikSubmitEvent) => {
        if (!(target instanceof HTMLFormElement) || !socketStore.socket) return;
        if (isEncrypting.value) return;
        const formData = new FormData(target);
        const data = Object.fromEntries(formData.entries()) as unknown as { encryptionDuration: string; text: string };
        const { text } = data;
        // FormData values are strings; the cascading switch compares numerically.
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

        isEncrypting.value = true;
        try {
            const encryptionInputs = await handlePrepareEncryption(
                AbortSignal.timeout(1 * MINUTE_MS),
                encryptionDuration,
                socketStore.socket,
                roomId,
            );
            const publicKeyBundles = encryptionInputs as unknown as { type: EncryptionTypes; publicKey: Uint8Array }[];
            const encodedData = encodeData(text);

            const orderedEncryptionTypes = getCascadingEncryptionTypesForDuration(encryptionDuration);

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

            const result = await encryptMultipleTimes(encodedData, encryptionOptions);
            if (!result || !socketStore.socket) {
                notifyError('Encryption failed');
                return;
            }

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

            const channel = socketStore.channel;
            if (channel && channel.readyState === 'open') {
                channel.send(serialized);
                notifySuccess('Encrypted contents sent (peer-to-peer)');
            } else {
                socketStore.socket.emit(SocketEventTypes.SendRoom, { roomId, data: serialized });
                notifySuccess('Encrypted contents sent (relay)');
            }
        } catch (err) {
            console.error(err);
            notifyError('Failed to send: ' + (err instanceof Error ? err.message : 'unknown error'));
        } finally {
            isEncrypting.value = false;
        }
    });

    const handleCopyRoomClick$ = $(async () => {
        const url = await buildShareUrl();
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
        waiting: 'Waiting for receiver to open the link…',
        connecting: 'Receiver joined — establishing direct connection…',
        'p2p-ready': 'Direct peer-to-peer ready (server never sees the ciphertext)',
        relay: 'Relay fallback active (still end-to-end encrypted)',
    };
    const statusDot: Record<PeerStatus, string> = {
        waiting: 'bg-yellow-400',
        connecting: 'bg-blue-400 animate-pulse',
        'p2p-ready': 'bg-green-400',
        relay: 'bg-orange-400',
    };

    const sendDisabled = isEncrypting.value || peerStatus.value === 'waiting' || (signingEnabled.value && !fingerprint.value);
    const estimate = encryptionDurationEstimates[selectedDuration.value];

    return (
        <div class="mx-auto flex max-w-2xl flex-col gap-6 p-6 text-white sm:p-8">
            <header class="flex flex-col gap-1">
                <h1 class="text-2xl font-semibold">Share a secret</h1>
                <p class="text-sm opacity-70">
                    Everything is encrypted in your browser before it leaves. Send the link below to the recipient over a channel you trust.
                </p>
            </header>

            <section class="flex items-center gap-2 rounded-lg bg-white/5 px-4 py-3 text-sm">
                <span class={`inline-block h-2.5 w-2.5 rounded-full ${statusDot[peerStatus.value]}`} aria-hidden="true" />
                <span>{statusLabel[peerStatus.value]}</span>
            </section>

            <section class="flex flex-col gap-2">
                <label for="share-link" class="text-sm font-medium">
                    Share link
                </label>
                <div class="flex flex-col gap-2 sm:flex-row">
                    <input
                        id="share-link"
                        readOnly
                        value={`${loc.url.href.replace('share', 'receive')}?code=${shareCode.value}${
                            signingEnabled.value && fingerprint.value ? `&fp=${encodeURIComponent(fingerprint.value)}` : ''
                        }`}
                        class="flex-1 truncate rounded border border-white/15 bg-[#1f2937] px-3 py-2 font-mono text-sm"
                        onFocus$={(_, el) => el.select()}
                    />
                    <Button onClick$={handleCopyRoomClick$} variant="secondary">
                        Copy link
                    </Button>
                </div>
            </section>

            <form preventdefault:submit class="flex flex-col gap-5" onSubmit$={handleSendContentsSubmit$}>
                <TextAreaInput name="text" label="Secret text" defaultValue="" />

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
                <p class="text-xs opacity-60">
                    Estimated time on a modern laptop: <span class="font-mono">{estimate}</span>. Higher tiers cascade additional algorithms
                    — slower, but each layer must be broken independently.
                </p>

                <label class="flex items-start gap-2 text-sm">
                    <input
                        class="mt-1"
                        type="checkbox"
                        checked={signingEnabled.value}
                        onChange$={(_, el) => (signingEnabled.value = el.checked)}
                    />
                    <span>
                        <span class="font-medium">Sign transfers (recommended)</span>
                        <span class="block opacity-70">
                            Adds a Dilithium signature pinned to this room URL — protects against an active man-in-the-middle.
                        </span>
                    </span>
                </label>

                {signingEnabled.value && (
                    <div class="flex flex-wrap items-center gap-2 rounded bg-white/5 p-3 text-xs">
                        <span class="opacity-70">Signing key fingerprint:</span>
                        <code class="break-all font-mono">{fingerprint.value || 'generating…'}</code>
                        {fingerprint.value && (
                            <button
                                type="button"
                                onClick$={handleCopyFingerprintClick$}
                                class="ml-auto rounded border border-white/15 px-2 py-1 text-xs hover:bg-white/10"
                            >
                                Copy
                            </button>
                        )}
                    </div>
                )}

                <div class="flex flex-wrap items-center gap-3">
                    <Button type="submit" disabled={sendDisabled}>
                        {isEncrypting.value ? 'Encrypting & sending…' : 'Send Contents'}
                    </Button>
                    {isEncrypting.value && <span class="text-xs opacity-70">This can take {estimate} — please keep the tab open.</span>}
                    {!isEncrypting.value && peerStatus.value === 'waiting' && (
                        <span class="text-xs opacity-70">Send is disabled until the receiver joins.</span>
                    )}
                </div>
            </form>
        </div>
    );
});
