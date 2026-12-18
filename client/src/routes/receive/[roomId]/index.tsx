import { $, component$, type NoSerialize, noSerialize, useSignal, useStore, useStylesScoped$, useVisibleTask$ } from '@builder.io/qwik';
import { type DocumentHead, useLocation } from '@builder.io/qwik-city';
import { io, type Socket } from 'socket.io-client';
import { getHpkeSuite } from '~/utils/encryption/cryptoLazy';
import { buildDecryptOptions, dencryptMultipleData } from '~/utils/encryption/decryptData';
import { notifyError, notifySuccess } from '~/utils/notify';
import Button from '~/components/button';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import { EncryptionTypes, getTextForEncriptionType } from '~/enums/encryptionTypes';
import { prepareKeygens } from '~/utils/encryption/prepareKeyGens';
import { keyExchangeTimeoutMs } from '~/constants/time';
import { type EncryptionTypesThatRequireInputs } from '~/utils/encryption/handlePrepareEncription';
import { isCombinerKemType } from '~/utils/encryption/kemCombiner';
import { CASCADE_MIN_KEMS, CASCADE_MIN_PROBLEMS, cascadeStrength } from '~/utils/encryption/selfTest';
import {
    keyBundlesDigest,
    macKeyBundles,
    readShareLinkSecret,
    recallReceiveLink,
    rememberReceiveLink,
} from '~/utils/encryption/receiverAuth';
import {
    decodeFilePlaintext,
    type FingerprintFormat,
    parseFingerprint,
    parseEnvelope,
    sha256Hex,
    unpackFromWire,
    unpackMetadataFromPayload,
    type FileMeta,
    expectedChunkLength,
    validateFileMeta,
} from '~/utils/transport/payload';
import { createReceiverPeer } from '~/utils/transport/webrtc';
import FingerprintDisplay from '~/components/fingerprint/FingerprintDisplay';
import { type EncryptionDuration, encryptionDurationEstimates, formatDurationMs } from '~/enums/encryptionDuration';
import { formatBytes } from '~/constants/transportLimits';
import { resolveSocketUrl } from '~/utils/transport/socketUrl';
import { checkBrowserSupport, NO_WEBRTC_MESSAGE, unsupportedBrowserMessage } from '~/utils/browserSupport';
import roomStyles from '~/styles/room.css?inline';
import styles from './styles.css?inline';

type ReceiveStatus =
    | 'connecting'
    | 'sender-missing'
    | 'waiting-for-send'
    | 'awaiting-code'
    | 'sending'
    | 'preparing-keys'
    | 'receiving-file'
    | 'decrypting'
    | 'received'
    | 'aborted'
    | 'rejected'
    | 'link-invalid';

type RoomStatePayload = { participantCount: number; hasSender: boolean; receiverCount: number };
type SendStartedPayload = { encryptionDuration: EncryptionDuration; estimatedMs: number; startedAt: number };

export default component$(() => {
    useStylesScoped$(roomStyles);
    useStylesScoped$(styles);
    const loc = useLocation();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null }>({ socket: null });
    const receiverKeysStore = useStore<{ keys: NoSerialize<Record<number, unknown>> | null }>({ keys: null });
    // Digest of the public keys this tab last handed out; transfers must be bound to it.
    const keysDigest = useSignal<string>('');
    const linkProblem = useSignal<string>('');
    const browserProblem = useSignal<string>('');
    const webRtcMissing = useSignal(false);
    const receivedText = useSignal<string>('');
    const verificationStatus = useSignal<'verified' | ''>('');
    // Names of the signature algorithms that all verified the last transfer.
    const verifiedSigners = useSignal<string>('');
    // Which encryption algorithms the last transfer used, out of those this tab handed out keys for.
    const cascadeSummary = useStore({ used: '', usedCount: 0, requestedCount: 0, skipped: '' });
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
    // File-receive state. `chunks` holds ciphertext slices indexed by their
    // sender-assigned index; `received` is the count actually filled so we
    // can render progress without scanning the array.
    const fileTransferStore = useStore<{
        meta: NoSerialize<FileMeta> | null;
        chunks: NoSerialize<Uint8Array[]> | null;
        received: number;
    }>({ meta: null, chunks: null, received: 0 });
    const receivedFileStore = useStore<{
        url: string;
        name: string;
        mime: string;
        plaintextBytes: number;
    }>({ url: '', name: '', mime: '', plaintextBytes: 0 });
    const { roomId } = loc.params;

    useVisibleTask$(({ track, cleanup }) => {
        track(() => roomId);
        const support = checkBrowserSupport();
        if (support.missing.length > 0) {
            browserProblem.value = unsupportedBrowserMessage(support.missing);
            return;
        }
        webRtcMissing.value = !support.webRtc;
        // Out-of-band trust anchor:
        //   * `fp=<value>` in the URL → compact mode, fingerprint travels with
        //     the link and is verified automatically.
        //   * `fp-mode=numeric|alpha` → the link is intentionally clean; the
        //     fingerprint must be entered manually from a code the sender
        //     read out face-to-face / over the phone.
        const fp = loc.url.searchParams.get('fp');
        const fpMode = loc.url.searchParams.get('fp-mode');
        // The fragment never reaches the server, so read it from the browser.
        // After a reload the address bar no longer carries code/#k (see below),
        // so fall back to what this tab remembered.
        const urlCode = loc.url.searchParams.get('code');
        const urlSecret = readShareLinkSecret(window.location.hash);
        const remembered = urlCode || window.location.hash ? null : recallReceiveLink(roomId);
        const joinCode = remembered ? remembered.code : urlCode;
        const linkSecret = remembered ? remembered.linkSecret : urlSecret;
        const failLink = (message: string) => {
            linkProblem.value = message;
            status.value = 'link-invalid';
        };
        // Fail closed: every transfer is signed, so a link without a usable
        // trust anchor (fp or an fp-mode for an out-of-band code) is unusable.
        if (fp) {
            const bytes = parseFingerprint(fp, 'compact');
            if (!bytes) {
                failLink('The signing fingerprint in this link is damaged. Ask the sender to copy the link again.');
                return;
            }
            expectedFingerprintStore.bytes = noSerialize(bytes);
            fingerprintMode.value = 'compact';
        } else if (fpMode === 'numeric' || fpMode === 'alpha') {
            fingerprintMode.value = fpMode;
        } else if (fpMode !== null) {
            failLink('This link has an unknown verification mode. Ask the sender to copy the link again.');
            return;
        } else {
            failLink("This link doesn't identify the sender, so their transfers can't be verified. Ask the sender to copy the link again.");
            return;
        }
        if (!joinCode || !linkSecret) {
            failLink('This link is incomplete — make sure you copied all of it, including the part after "#".');
            return;
        }
        rememberReceiveLink(roomId, { code: joinCode, linkSecret });
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('code');
        cleanUrl.hash = '';
        window.history.replaceState(window.history.state, '', cleanUrl.pathname + cleanUrl.search);
        const expectedContext = () => ({ roomId, keysDigest: keysDigest.value });
        const socket = io(resolveSocketUrl(), {
            // Bounded retries (~15 s with the default backoff): enough to ride
            // out a server restart, without retrying forever.
            reconnectionAttempts: 5,
        });
        socket.io.on('reconnect_failed', () => notifyError('Lost connection to the server — reload the page to continue'));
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

        socket.on('disconnect', () => {
            senderPresent.value = false;
            participantCount.value = 0;
            if (status.value === 'waiting-for-send' || status.value === 'sender-missing') status.value = 'connecting';
        });

        socket.on(SocketEventTypes.JoinRejected, () => {
            failLink('This link has expired or is no longer valid. Ask the sender for a fresh link.');
            socket.disconnect();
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

        socket.on(SocketEventTypes.SendAborted, () => {
            // Sender cancelled the in-flight transfer. Clear the synchronized
            // timer + any partially-received file state, surface a notice,
            // and drop back to a passive waiting state. We don't touch a
            // payload that already decrypted (status 'received') — abort only
            // applies to the work in flight.
            if (status.value === 'received') return;
            notifyError('Sender aborted the transfer');
            transferTimer.startedAt = 0;
            transferTimer.estimatedMs = 0;
            transferTimer.tier = 0;
            fileTransferStore.meta = null;
            fileTransferStore.chunks = null;
            fileTransferStore.received = 0;
            pendingPayload.value = '';
            status.value = 'aborted';
        });

        // Private keys are single-use: each Send requests a fresh keypair set,
        // so discard them as soon as a transfer has been decrypted.
        const dropReceiverKeys = () => {
            receiverKeysStore.keys = null;
            keysDigest.value = '';
        };

        // The layer list is signed and bound into the KEM combiner, so only the
        // sender can shrink it (by dropping KEMs that failed its self-test).
        // Enforce the same minimum here and show the receiver what was used.
        const checkCascade = (layers: unknown[], privateKeys: Record<number, unknown>): boolean => {
            const used = cascadeStrength(layers.map((l) => (l && typeof l === 'object' ? (l as { type?: unknown }).type : undefined)));
            if (!used.meetsMinimum) {
                notifyError(
                    `Rejected: encrypted with only ${used.kems.length} algorithm${used.kems.length === 1 ? '' : 's'}; ` +
                        `at least ${CASCADE_MIN_KEMS} covering ${CASCADE_MIN_PROBLEMS} different problems are required`,
                );
                status.value = 'rejected';
                transferTimer.startedAt = 0;
                transferTimer.estimatedMs = 0;
                transferTimer.tier = 0;
                return false;
            }
            const requested = Object.keys(privateKeys)
                .map(Number)
                .filter((t) => isCombinerKemType(t));
            const skipped = requested.filter((t) => !used.kems.includes(t));
            cascadeSummary.used = used.kems.map(getTextForEncriptionType).join(', ');
            cascadeSummary.usedCount = used.kems.length;
            cascadeSummary.requestedCount = requested.length;
            cascadeSummary.skipped = skipped.map(getTextForEncriptionType).join(', ');
            return true;
        };

        const handleIncoming = async (serialized: string) => {
            // OOB-code mode: if the receiver hasn't typed in the verification
            // code yet, stash the payload and surface a prompt instead of
            // rejecting outright.
            const pinned = expectedFingerprintStore.bytes;
            if (!pinned) {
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
            const unpacked = await unpackFromWire(serialized, pinned, expectedContext());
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
                    case 'verifier-self-test-failed':
                        notifyError('Rejected: a signature check in this browser failed its self-test, so the transfer cannot be trusted');
                        break;
                    case 'wrong-room':
                        notifyError('Rejected: this transfer was made for a different room');
                        break;
                    case 'wrong-recipient':
                        notifyError('Rejected: this transfer was encrypted for a different receiver');
                        break;
                    default:
                        notifyError('Received malformed data');
                }
                return;
            }
            // Decryption succeeded — drop any stashed copy.
            pendingPayload.value = '';
            const payload = unpacked.payload;
            if (!checkCascade(payload.layers, privateKeys)) return;
            const decryptOptions = buildDecryptOptions(payload.layers, privateKeys);
            const decrypted = decryptOptions && (await dencryptMultipleData(new Uint8Array(payload.encryptedData), decryptOptions));
            if (!decrypted) {
                notifyError('Failed to decrypt the received data');
                status.value = senderPresent.value ? 'waiting-for-send' : 'sender-missing';
                return;
            }
            receivedText.value = new TextDecoder().decode(decrypted);
            dropReceiverKeys();
            verifiedSigners.value = unpacked.signers.map(getTextForEncriptionType).join(', ');
            verificationStatus.value = 'verified';
            status.value = 'received';
            transferTimer.startedAt = 0;
            transferTimer.estimatedMs = 0;
            transferTimer.tier = 0;
            notifySuccess('Received a verified secret');
        };

        // Decrypt the assembled file ciphertext using the same private keys
        // and layer descriptors path the text receiver uses, then build a
        // Blob URL the user can save. Called from the file-end handler.
        const finalizeFile = async () => {
            const meta = fileTransferStore.meta;
            const chunks = fileTransferStore.chunks;
            if (!meta || !chunks) return;
            // Some chunks may be missing if the channel dropped — surface a
            // clear error rather than producing a corrupt blob.
            for (let i = 0; i < meta.totalChunks; i++) {
                if (!chunks[i]) {
                    notifyError(`File transfer incomplete (chunk ${i + 1}/${meta.totalChunks} missing)`);
                    status.value = 'rejected';
                    fileTransferStore.meta = null;
                    fileTransferStore.chunks = null;
                    fileTransferStore.received = 0;
                    return;
                }
            }
            status.value = 'decrypting';
            const ciphertext = new Uint8Array(meta.ciphertextBytes);
            let offset = 0;
            for (let i = 0; i < meta.totalChunks; i++) {
                ciphertext.set(chunks[i], offset);
                offset += chunks[i].byteLength;
            }
            // Drop chunk references so the 100 MB array can be GC'd as soon
            // as we've concatenated.
            fileTransferStore.chunks = null;
            const digest = await sha256Hex(ciphertext);
            if (digest !== meta.ciphertextSha256) {
                notifyError('File integrity check failed — discarding');
                status.value = 'rejected';
                fileTransferStore.meta = null;
                fileTransferStore.received = 0;
                return;
            }
            const privateKeys = receiverKeysStore.keys;
            if (!privateKeys) {
                notifyError('Received file before keys were ready');
                status.value = senderPresent.value ? 'waiting-for-send' : 'sender-missing';
                return;
            }
            const decryptOptions = buildDecryptOptions(meta.layers, privateKeys);
            const decrypted = decryptOptions && (await dencryptMultipleData(ciphertext, decryptOptions));
            const file = decrypted && decodeFilePlaintext(decrypted);
            if (!file) {
                notifyError(decrypted ? 'Received file is in an unknown format (is the sender on an older version?)' : 'Failed to decrypt the received file');
                status.value = senderPresent.value ? 'waiting-for-send' : 'sender-missing';
                fileTransferStore.meta = null;
                fileTransferStore.received = 0;
                return;
            }
            // Never use the sender-supplied MIME type: a blob URL inherits this
            // origin, so an HTML/SVG file opened from it could run script here.
            const blob = new Blob([file.data as BlobPart], { type: 'application/octet-stream' });
            dropReceiverKeys();
            // Revoke any previous URL before overwriting so the browser can
            // free the buffer behind it.
            if (receivedFileStore.url) URL.revokeObjectURL(receivedFileStore.url);
            receivedFileStore.url = URL.createObjectURL(blob);
            receivedFileStore.name = file.name;
            receivedFileStore.mime = file.mime;
            receivedFileStore.plaintextBytes = file.data.byteLength;
            verificationStatus.value = 'verified';
            status.value = 'received';
            transferTimer.startedAt = 0;
            transferTimer.estimatedMs = 0;
            transferTimer.tier = 0;
            fileTransferStore.meta = null;
            fileTransferStore.received = 0;
            notifySuccess(`Received a verified file (${formatBytes(file.data.byteLength)})`);
        };

        const handleEnvelope = async (raw: string) => {
            const envelope = parseEnvelope(raw);
            if (!envelope) {
                // Legacy / relay-only frames don't carry an envelope tag —
                // treat as a text payload, same as before the multiplex.
                handleIncoming(raw);
                return;
            }
            if (envelope.kind === 'text') {
                handleIncoming(envelope.wire);
                return;
            }
            if (envelope.kind === 'file-meta') {
                const pinned = expectedFingerprintStore.bytes;
                if (!pinned) {
                    // A file can't be stashed like text, so it is refused until
                    // the receiver has entered the sender's verification code.
                    notifyError('Enter the verification code first, then ask the sender to send the file again');
                    status.value = 'awaiting-code';
                    return;
                }
                const unpacked = await unpackFromWire(envelope.wire, pinned, expectedContext());
                if (!unpacked.ok) {
                    notifyError(`File rejected: ${unpacked.reason}`);
                    status.value = 'rejected';
                    return;
                }
                const meta = validateFileMeta(unpackMetadataFromPayload<FileMeta>(unpacked.payload));
                if (!meta) {
                    notifyError('File metadata malformed');
                    status.value = 'rejected';
                    return;
                }
                // Checked before any chunk memory is allocated.
                const keysForFile = receiverKeysStore.keys;
                if (keysForFile && !checkCascade(meta.layers, keysForFile)) return;
                verifiedSigners.value = unpacked.signers.map(getTextForEncriptionType).join(', ');
                fileTransferStore.meta = noSerialize(meta);
                fileTransferStore.chunks = noSerialize(new Array<Uint8Array>(meta.totalChunks));
                fileTransferStore.received = 0;
                status.value = 'receiving-file';
                return;
            }
            if (envelope.kind === 'file-end') {
                const pinned = expectedFingerprintStore.bytes;
                if (!pinned || !fileTransferStore.meta) return;
                const unpacked = await unpackFromWire(envelope.wire, pinned, expectedContext());
                if (!unpacked.ok) {
                    notifyError(`File-end rejected: ${unpacked.reason}`);
                    status.value = 'rejected';
                    return;
                }
                await finalizeFile();
                return;
            }
        };

        const handleBinary = (buffer: ArrayBuffer) => {
            const meta = fileTransferStore.meta;
            const chunks = fileTransferStore.chunks;
            if (!meta || !chunks) {
                // Chunk arrived before meta — drop it. This happens if the
                // sender's channel state and ours diverged; the next file
                // attempt will re-establish.
                return;
            }
            if (buffer.byteLength < 4) return;
            const view = new DataView(buffer);
            const index = view.getUint32(0, true);
            if (index >= meta.totalChunks || chunks[index]) return;
            if (buffer.byteLength - 4 !== expectedChunkLength(meta, index)) return;
            chunks[index] = new Uint8Array(buffer, 4);
            fileTransferStore.received += 1;
        };

        // Frames are processed strictly in arrival order: verifying the signed
        // file-meta is async (and slow on a cold Dilithium load), and chunks
        // that overtook it used to be dropped, corrupting the transfer.
        let frameQueue: Promise<void> = Promise.resolve();
        const enqueueFrame = (work: () => Promise<void> | void) => {
            frameQueue = frameQueue.then(work).catch((err) => console.error('[receive] frame handling failed', err));
        };

        if (support.webRtc) {
            createReceiverPeer(socket, roomId, {
                onJson: (raw) => enqueueFrame(() => handleEnvelope(raw)),
                onBinary: (buffer) => enqueueFrame(() => handleBinary(buffer)),
            });
        }

        socket.on(
            SocketEventTypes.RequestPublicRequestKey,
            async ({ encryptionTypes, nonce }: { encryptionTypes: EncryptionTypesThatRequireInputs[]; nonce: string }) => {
                if (!Array.isArray(encryptionTypes) || typeof nonce !== 'string' || !nonce) return;
                status.value = 'preparing-keys';
                try {
                    const result = await prepareKeygens(
                        AbortSignal.timeout(keyExchangeTimeoutMs(transferTimer.estimatedMs)),
                        encryptionTypes,
                        (event) => {
                            // Forward keygen progress to the sender so its progress
                            // bar can move while we're chewing through McEliece.
                            socket.emit(SocketEventTypes.KeygenProgress, event);
                        },
                    );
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
                    // The MAC (keyed by the link's #fragment secret) proves to the
                    // sender that these keys come from someone holding the link.
                    const mac = await macKeyBundles(linkSecret, roomId, nonce, publicKeys);
                    keysDigest.value = await keyBundlesDigest(publicKeys);
                    socket.emit(SocketEventTypes.SendPublicRequestKey, { keys: publicKeys, mac });
                    // Public keys are out the door — sit and wait for the sender
                    // to finish encrypting.
                    status.value = 'waiting-for-send';
                } catch (err) {
                    console.error('[keygen] failed', err);
                    receiverKeysStore.keys = null;
                    keysDigest.value = '';
                    notifyError(`Could not generate decryption keys: ${err instanceof Error ? err.message : 'unknown error'}`);
                    transferTimer.startedAt = 0;
                    status.value = senderPresent.value ? 'waiting-for-send' : 'sender-missing';
                }
            },
        );
        socket.on(SocketEventTypes.SendRoom, (data: string) => handleIncoming(data));

        // Listeners are all wired up — safe to join now.
        socket.emit(SocketEventTypes.JoinRoom, { roomId: loc.params.roomId, code: joinCode });
        // After a reconnect the server sees a brand-new socket: present the
        // code again (rejected with a clear message if it expired meanwhile).
        socket.io.on('reconnect', () => {
            if (status.value === 'link-invalid') return;
            socket.emit(SocketEventTypes.JoinRoom, { roomId, code: joinCode });
        });
        socketStore.socket = noSerialize(socket);
        incomingRef.handle = noSerialize(handleIncoming);

        // 250 ms tick that drives elapsed/remaining text in the timer card.
        const interval = window.setInterval(() => {
            if (transferTimer.startedAt) transferTimer.nowMs = Date.now();
        }, 250);
        cleanup(() => {
            window.clearInterval(interval);
            // Free any blob URL we still hold on route teardown.
            if (receivedFileStore.url) URL.revokeObjectURL(receivedFileStore.url);
        });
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
        cascadeSummary.usedCount = 0;
        cascadeSummary.skipped = '';
        if (receivedFileStore.url) {
            URL.revokeObjectURL(receivedFileStore.url);
            receivedFileStore.url = '';
            receivedFileStore.name = '';
            receivedFileStore.mime = '';
            receivedFileStore.plaintextBytes = 0;
        }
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
        'receiving-file': 'Receiving file…',
        decrypting: 'Decrypting the cascade locally…',
        received: 'Secret received',
        aborted: 'Sender aborted the transfer',
        rejected: 'Transfer rejected',
        'link-invalid': 'This link cannot be used',
    };
    const statusDot: Record<ReceiveStatus, string> = {
        connecting: 'dot dot--info dot--pulse',
        'sender-missing': 'dot dot--warn',
        'waiting-for-send': 'dot dot--ok dot--pulse',
        'awaiting-code': 'dot dot--warn dot--pulse',
        sending: 'dot dot--info dot--pulse',
        'preparing-keys': 'dot dot--info dot--pulse',
        'receiving-file': 'dot dot--info dot--pulse',
        decrypting: 'dot dot--info dot--pulse',
        received: 'dot dot--ok',
        aborted: 'dot dot--warn',
        rejected: 'dot dot--danger',
        'link-invalid': 'dot dot--danger',
    };

    // Nothing else on the page can work, so don't show a connection that will never start.
    if (browserProblem.value) {
        return (
            <div class="page">
                <header class="page__header">
                    <h1>Receive a secret</h1>
                </header>
                <section class="surface stack callout callout--warn" role="alert">
                    <strong>This browser can't receive secrets.</strong>
                    <span>{browserProblem.value}</span>
                </section>
            </div>
        );
    }

    return (
        <div class="page">
            <header class="page__header">
                <h1>Receive a secret</h1>
                <p>Decryption happens in your browser. Private keys never leave this device.</p>
                <p class="page__note">
                    Transfers go peer-to-peer when possible, so you and the sender can see each other's IP address.{' '}
                    <a href="/privacy/">Privacy policy</a>
                </p>
            </header>

            {webRtcMissing.value && (
                <section class="surface callout callout--neutral" role="status">
                    {NO_WEBRTC_MESSAGE}
                </section>
            )}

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
                                placeholder={fingerprintMode.value === 'numeric' ? '12345-67890-12345-67890' : 'K3R9-7XQ2-MN8P-AB42'}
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
                                        const chars = el.value
                                            .replace(/[^0-9A-Za-z]/g, '')
                                            .toUpperCase()
                                            .slice(0, 16);
                                        const grouped = chars.replace(/(.{4})(?=.)/g, '$1-');
                                        codeInput.value = grouped;
                                        el.value = grouped;
                                    }
                                }}
                                autoComplete="off"
                                spellcheck={false}
                                inputMode={fingerprintMode.value === 'numeric' ? 'numeric' : 'text'}
                                aria-label={
                                    fingerprintMode.value === 'numeric' ? 'Numeric verification code' : 'Alphanumeric verification code'
                                }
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
            ) : null}

            {verificationStatus.value === 'verified' && (
                <p class="callout callout--ok">
                    ✓ Signatures verified{verifiedSigners.value ? ` (${verifiedSigners.value})` : ''} — sender matches the room URL
                    fingerprint.
                </p>
            )}

            {verificationStatus.value === 'verified' && cascadeSummary.usedCount > 0 && (
                <p class={cascadeSummary.skipped ? 'callout callout--warn' : 'muted small'}>
                    Encrypted with {cascadeSummary.usedCount} of {cascadeSummary.requestedCount} requested algorithms ({cascadeSummary.used}).
                    {cascadeSummary.skipped &&
                        ` The sender left out ${cascadeSummary.skipped} after ${cascadeSummary.skipped.includes(',') ? 'they' : 'it'} failed the self-test in the sender's browser.`}
                </p>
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

            {fileTransferStore.meta && status.value === 'receiving-file' && (
                <section class="surface stack">
                    <div class="card-row">
                        <strong>Receiving file…</strong>
                        <span class="mono">
                            {fileTransferStore.received} / {fileTransferStore.meta.totalChunks} chunks
                        </span>
                    </div>
                    <div class="progress__track">
                        <div
                            class="progress__fill"
                            style={{
                                width: `${Math.min(100, (fileTransferStore.received / Math.max(1, fileTransferStore.meta.totalChunks)) * 100)}%`,
                            }}
                        />
                    </div>
                    <span class="muted small">
                        Name and type are encrypted and shown after decryption ·{' '}
                        {formatBytes(
                            Math.min(
                                fileTransferStore.meta.ciphertextBytes,
                                fileTransferStore.received *
                                    (fileTransferStore.meta.ciphertextBytes / Math.max(1, fileTransferStore.meta.totalChunks)),
                            ),
                        )}{' '}
                        / {formatBytes(fileTransferStore.meta.ciphertextBytes)} (ciphertext)
                    </span>
                </section>
            )}

            {receivedFileStore.url ? (
                <section class="surface stack">
                    <div class="card-row">
                        <h2 class="section-title">Received file</h2>
                        <div class="row gap">
                            <a class="button button--primary" href={receivedFileStore.url} download={receivedFileStore.name}>
                                Save
                            </a>
                            <Button onClick$={handleClear$} variant="ghost">
                                Discard
                            </Button>
                        </div>
                    </div>
                    <div class="meta-row">
                        <span>
                            <strong>{receivedFileStore.name}</strong> <span class="muted small">{receivedFileStore.mime}</span>
                        </span>
                        <span class="mono">{formatBytes(receivedFileStore.plaintextBytes)}</span>
                    </div>
                </section>
            ) : receivedText.value ? (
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
                    {status.value === 'link-invalid' && (
                        <>
                            <strong>This link cannot be used.</strong>
                            <p>{linkProblem.value}</p>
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

export const head: DocumentHead = {
    title: 'Receive a secret · safeshare',
    meta: [{ name: 'robots', content: 'noindex' }],
};
