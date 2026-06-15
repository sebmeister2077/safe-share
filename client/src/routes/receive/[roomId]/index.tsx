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
import {
    fingerprintBytesFromCompact,
    type FingerprintFormat,
    parseFingerprint,
    unpackFromWire,
} from '~/utils/transport/payload';
import { createReceiverPeer } from '~/utils/transport/webrtc';
import FingerprintDisplay from '~/components/fingerprint/FingerprintDisplay';
import { type EncryptionDuration, encryptionDurationEstimates, formatDurationMs } from '~/enums/encryptionDuration';
import styles from './styles.css?inline';

type ReceiveStatus =
    | 'connecting'
    | 'sender-missing'
    | 'waiting-for-send'
    | 'awaiting-code'
    | 'sending'
    | 'preparing-keys'
    | 'decrypting'
    | 'received'
    | 'rejected';

type RoomStatePayload = { participantCount: number; hasSender: boolean; receiverCount: number };
type SendStartedPayload = { encryptionDuration: EncryptionDuration; estimatedMs: number; startedAt: number };

export default component$(() => {
    useStylesScoped$(styles);
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null }>({ socket: null });
    const receiverKeysStore = useStore<{ keys: NoSerialize<Record<number, unknown>> | null }>({ keys: null });
    const receivedText = useSignal<string>('');
    const verificationStatus = useSignal<'verified' | 'unsigned' | ''>('');
    const status = useSignal<ReceiveStatus>('connecting');
    // OOB verification mode driven by the URL. `'compact'` means the link
    // already carries the fingerprint; the other two mean the receiver has to
    // type in the code the sender shared face-to-face / over the phone.
    const fingerprintMode = useSignal<FingerprintFormat>('compact');
    // Raw fingerprint bytes used for the actual signature check. Set from the
    // URL `fp` (compact) or from the receiver's typed-in code (numeric/alpha).
    const expectedFingerprintStore = useStore<{ bytes: NoSerialize<Uint8Array> | null }>({ bytes: null });
    // Latest typed-in code, kept here so the input is reactive to validation.
    const codeInput = useSignal<string>('');
    // If a payload arrives before the receiver has entered the OOB code, hold
    // it here and replay once the code is verified.
    const pendingPayload = useSignal<string>('');
    // Reference to the visible-task's handleIncoming so the OOB-code submit
    // (defined outside the task) can replay a stashed payload.
    const incomingRef = useStore<{ handle: NoSerialize<(serialized: string) => Promise<void>> | null }>({ handle: null });
    const participantCount = useSignal<number>(0);
    const senderPresent = useSignal<boolean>(false);
    // Live timer mirrored from the SendStarted broadcast. `startedAt` flips on
    // when the sender clicks Send; `nowMs` ticks every 250 ms so elapsed/
    // remaining text re-renders smoothly.
    const transferTimer = useStore<{ startedAt: number; estimatedMs: number; nowMs: number; tier: EncryptionDuration | 0 }>({
        startedAt: 0,
        estimatedMs: 0,
        nowMs: 0,
        tier: 0,
    });
    const { roomId } = loc.params;

    useVisibleTask$(({ track, cleanup }) => {
        track(() => roomId);
        // Out-of-band trust anchor:
        //   * `fp=<value>` in the URL → compact mode, fingerprint travels with
        //     the link and is verified automatically.
        //   * `fp-mode=numeric|alpha` → the link is intentionally clean; the
        //     fingerprint must be entered manually from a code the sender
        //     read out face-to-face / over the phone.
        const fp = loc.url.searchParams.get('fp');
        const fpMode = loc.url.searchParams.get('fp-mode');
        if (fp) {
            try {
                expectedFingerprintStore.bytes = noSerialize(fingerprintBytesFromCompact(fp));
            } catch {
                /* malformed fp — leave bytes null and let the receiver see no-trust state */
            }
            fingerprintMode.value = 'compact';
        } else if (fpMode === 'numeric' || fpMode === 'alpha') {
            fingerprintMode.value = fpMode;
        }
        const apiURL: string = import.meta.env.PUBLIC_API_URL || 'http://localhost:3000';
        const socket = io(apiURL);
        cleanup(() => {
            socket.emit(SocketEventTypes.LeaveRoom);
            socket.disconnect();
        });

        // Register every listener BEFORE the JoinRoom emit. With a
        // multiplexed/cached socket.io manager the JoinRoom response can
        // otherwise arrive before the listener attaches and get dropped,
        // which is what was leaving the page stuck on "Sender offline".
        socket.on('connect', () => {
            // Socket is up; the actual sender-presence answer arrives on the
            // RoomState broadcast. Until then, assume the worst (no sender)
            // so we don't sit on "Connecting…" forever if RoomState is lost.
            if (status.value === 'connecting') status.value = 'sender-missing';
        });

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
                transferTimer.startedAt = 0;
                transferTimer.estimatedMs = 0;
                transferTimer.tier = 0;
            }
        });

        socket.on(SocketEventTypes.SendStarted, (payload: SendStartedPayload) => {
            // Sender just clicked Send — flip into the synchronized progress
            // view. Use the receiver's local clock as the start so we don't
            // skew on cross-machine clock drift, but keep the sender's
            // estimate for the countdown target.
            transferTimer.startedAt = Date.now();
            transferTimer.nowMs = transferTimer.startedAt;
            transferTimer.estimatedMs = payload.estimatedMs;
            transferTimer.tier = payload.encryptionDuration;
            if (status.value === 'waiting-for-send' || status.value === 'sender-missing' || status.value === 'connecting') {
                status.value = 'sending';
            }
        });

        const handleIncoming = async (serialized: string) => {
            // OOB-code mode: if the receiver hasn't typed in the verification
            // code yet, stash the payload and surface a prompt instead of
            // rejecting outright.
            if (fingerprintMode.value !== 'compact' && !expectedFingerprintStore.bytes) {
                pendingPayload.value = serialized;
                status.value = 'awaiting-code';
                return;
            }
            status.value = 'decrypting';
            const privateKeys = receiverKeysStore.keys;
            if (!privateKeys) {
                notifyError('Received data before the keys were ready');
                status.value = senderPresent.value ? 'waiting-for-send' : 'sender-missing';
                return;
            }
            const unpacked = await unpackFromWire(serialized, expectedFingerprintStore.bytes ?? null);
            if (!unpacked.ok) {
                status.value = 'rejected';
                transferTimer.startedAt = 0;
                transferTimer.estimatedMs = 0;
                transferTimer.tier = 0;
                switch (unpacked.reason) {
                    case 'downgrade':
                        notifyError('Rejected: sender did not sign this transfer (possible MITM)');
                        break;
                    case 'fingerprint-mismatch':
                        // Re-enter mode: most likely the receiver mistyped the
                        // OOB code. Keep the stashed payload, clear the bytes,
                        // and drop back to 'awaiting-code' so the input
                        // re-enables and the user can try again.
                        if (fingerprintMode.value !== 'compact') {
                            pendingPayload.value = serialized;
                            expectedFingerprintStore.bytes = null;
                            status.value = 'awaiting-code';
                            notifyError('Code did not match the sender — double-check and try again');
                            return;
                        }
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
            // Decryption succeeded — drop any stashed copy.
            pendingPayload.value = '';
            const payload = unpacked.payload;
            const decryptOptions = [...payload.layers].reverse().map((layer: any) => {
                switch (layer.type) {
                    case EncryptionTypes.hpkeJs:
                        return { type: layer.type, enc: new Uint8Array(layer.enc), privateKey: privateKeys[layer.type] };
                    case EncryptionTypes.ntru:
                    case EncryptionTypes.crystalsKyber:
                    case EncryptionTypes.mceliece:
                    case EncryptionTypes.hqc:
                    case EncryptionTypes.frodokem:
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
            transferTimer.startedAt = 0;
            transferTimer.estimatedMs = 0;
            transferTimer.tier = 0;
            notifySuccess(unpacked.verified ? 'Received a verified secret' : 'Received a secret (unsigned)');
        };

        createReceiverPeer(socket, roomId, (data) => handleIncoming(data));

        socket.on(
            SocketEventTypes.RequestPublicRequestKey,
            async ({ encryptionTypes }: Record<'encryptionTypes', EncryptionTypesThatRequireInputs[]>) => {
                status.value = 'preparing-keys';
                const result = await prepareKeygens(AbortSignal.timeout(60 * SECOND_MS), encryptionTypes, (event) => {
                    // Forward keygen progress to the sender so its progress
                    // bar can move while we're chewing through McEliece.
                    socket.emit(SocketEventTypes.KeygenProgress, event);
                });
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

        // Listeners are all wired up — safe to join now.
        socket.emit(SocketEventTypes.JoinRoom, { roomId: loc.params.roomId });
        socketStore.socket = noSerialize(socket);
        incomingRef.handle = noSerialize(handleIncoming);

        // 250 ms tick that drives elapsed/remaining text in the timer card.
        const interval = window.setInterval(() => {
            if (transferTimer.startedAt) transferTimer.nowMs = Date.now();
        }, 250);
        cleanup(() => window.clearInterval(interval));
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

    const handleSubmitCode$ = $(() => {
        const raw = codeInput.value.trim();
        if (!raw) {
            notifyError('Enter the code the sender shared with you');
            return;
        }
        const bytes = parseFingerprint(raw, fingerprintMode.value);
        if (!bytes) {
            notifyError(
                fingerprintMode.value === 'numeric'
                    ? 'That does not look like a 20-digit numeric code'
                    : 'That does not look like a 16-character code',
            );
            return;
        }
        expectedFingerprintStore.bytes = noSerialize(bytes);
        notifySuccess('Code accepted — verifying transfer');
        if (pendingPayload.value && incomingRef.handle) {
            const stashed = pendingPayload.value;
            pendingPayload.value = '';
            incomingRef.handle(stashed);
        }
    });

    const statusLabel: Record<ReceiveStatus, string> = {
        connecting: 'Connecting to the room…',
        'sender-missing': 'Waiting for the sender to connect',
        'waiting-for-send': 'Connected — waiting for the sender to hit Send',
        'awaiting-code': 'Transfer arrived — enter the verification code to continue',
        sending: 'Sender is encrypting and sending…',
        'preparing-keys': 'Generating decryption keys in your browser…',
        decrypting: 'Decrypting the cascade locally…',
        received: 'Secret received',
        rejected: 'Transfer rejected',
    };
    const statusDot: Record<ReceiveStatus, string> = {
        connecting: 'dot dot--info dot--pulse',
        'sender-missing': 'dot dot--warn',
        'waiting-for-send': 'dot dot--ok dot--pulse',
        'awaiting-code': 'dot dot--warn dot--pulse',
        sending: 'dot dot--info dot--pulse',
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

            {fingerprintMode.value === 'compact' && expectedFingerprintStore.bytes ? (
                <FingerprintDisplay bytes={expectedFingerprintStore.bytes} label="Pinned signing key" defaultFormat="compact" />
            ) : fingerprintMode.value !== 'compact' ? (
                <section class="surface stack">
                    <div class="row">
                        <strong>Verification code required</strong>
                        {expectedFingerprintStore.bytes && <span class="badge badge--ok">Code entered</span>}
                    </div>
                    {!expectedFingerprintStore.bytes && (
                        <p class="hint">
                            The sender chose to keep the fingerprint <em>out</em> of the link. Ask them to read you the
                            {fingerprintMode.value === 'numeric' ? ' numeric ' : ' alphanumeric '}
                            code shown on their screen, type it below, and we'll use it to verify the signature on the transfer.
                        </p>
                    )}
                    {!expectedFingerprintStore.bytes && (
                        <form preventdefault:submit class="code-form" onSubmit$={handleSubmitCode$}>
                            <input
                                class={`code-input code-input--${fingerprintMode.value}`}
                                placeholder={
                                    fingerprintMode.value === 'numeric'
                                        ? '12345-67890-12345-67890'
                                        : 'K3R9-7XQ2-MN8P-AB42'
                                }
                                value={codeInput.value}
                                onInput$={(_, el) => {
                                    // Live format the code as the user types so it lines up
                                    // with what the sender is reading off their screen.
                                    if (fingerprintMode.value === 'numeric') {
                                        const digits = el.value.replace(/\D/g, '').slice(0, 20);
                                        const grouped = digits.replace(/(\d{5})(?=\d)/g, '$1-');
                                        codeInput.value = grouped;
                                        el.value = grouped;
                                    } else {
                                        const chars = el.value.replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 16);
                                        const grouped = chars.replace(/(.{4})(?=.)/g, '$1-');
                                        codeInput.value = grouped;
                                        el.value = grouped;
                                    }
                                }}
                                autoComplete="off"
                                spellcheck={false}
                                inputMode={fingerprintMode.value === 'numeric' ? 'numeric' : 'text'}
                                aria-label={fingerprintMode.value === 'numeric' ? 'Numeric verification code' : 'Alphanumeric verification code'}
                                maxLength={fingerprintMode.value === 'numeric' ? 23 : 19}
                            />
                            <Button type="submit" variant="secondary">
                                Verify
                            </Button>
                        </form>
                    )}
                    {expectedFingerprintStore.bytes && (
                        <div class="verified-block">
                            <span class="verified-block__check" aria-hidden="true">
                                ✓
                            </span>
                            <div class="verified-block__body">
                                <span class="verified-block__label">Verified code</span>
                                <code class="verified-block__value">{codeInput.value}</code>
                                <span class="verified-block__hint">
                                    Incoming transfers will be checked against this fingerprint. If the signature on a payload doesn't
                                    match, the transfer is rejected.
                                </span>
                            </div>
                        </div>
                    )}
                </section>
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

            {transferTimer.startedAt > 0 &&
                !receivedText.value &&
                (() => {
                    const elapsed = Math.max(0, transferTimer.nowMs - transferTimer.startedAt);
                    const remaining = Math.max(0, transferTimer.estimatedMs - elapsed);
                    const overrun = elapsed > transferTimer.estimatedMs;
                    const tierBaseline = transferTimer.tier ? encryptionDurationEstimates[transferTimer.tier] : '';
                    return (
                        <section class="surface stack">
                            <div class="card-row">
                                <strong>{overrun ? 'Taking longer than expected…' : 'Sender is sending—estimated time remaining'}</strong>
                                <span class="mono">
                                    {overrun ? `+${formatDurationMs(elapsed - transferTimer.estimatedMs)}` : formatDurationMs(remaining)}
                                </span>
                            </div>
                            <span class="muted small">
                                {formatDurationMs(elapsed)} elapsed of ~{formatDurationMs(transferTimer.estimatedMs)}
                                {tierBaseline ? ` · tier baseline ${tierBaseline}` : ''}
                            </span>
                        </section>
                    );
                })()}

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
                    {status.value === 'sending' && (
                        <>
                            <strong>Sender is encrypting and sending…</strong>
                            <p>Hang tight — the timer above shows roughly how long this tier takes.</p>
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
