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
import { type DocumentHead, useLocation } from '@builder.io/qwik-city';
import { type Socket, io } from 'socket.io-client';
import { notifyError, notifySuccess } from '~/utils/notify';
import { EncryptionTypes, getTextForEncriptionType } from '~/enums/encryptionTypes';
import roomStyles from '~/styles/room.css?inline';
import styles from './styles.css?inline';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import { type EncryptDataInput, encryptMultipleTimes } from '~/utils/encryption/encryptData';
import { getHpkeSuite } from '~/utils/encryption/cryptoLazy';
import { generateSignerKey, type SignerKey } from '~/utils/encryption/signatures';
import { CreateRoomDto } from '~/models/Room';
import {
    loadOrCreateShareSession,
    randomToken,
    ROOM_CODE_TTL_MS,
    saveShareSession,
    SHARE_LINK_SECRET_PARAM,
} from '~/utils/encryption/receiverAuth';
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
    authenticationDurationsList,
    getAuthenticationTypesForDuration,
    signingCostMs,
} from '~/enums/encryptionDuration';
import TextAreaInput from '~/components/inputs/TextAreaInput';
import {
    handlePrepareEncryption,
    getCascadingEncryptionTypesForDuration,
    encryptionsThatRequireInput,
} from '~/utils/encryption/handlePrepareEncription';
import { isCombinerKemType } from '~/utils/encryption/kemCombiner';
import { type KemSelfTestResult, CASCADE_MIN_KEMS, CASCADE_MIN_PROBLEMS, cascadeStrength, selfTestKems } from '~/utils/encryption/selfTest';
import EncryptionFamiliesPanel from '~/components/encryption-families';
import { keyExchangeTimeoutMs } from '~/constants/time';
import {
    encodeFileHeader,
    type FileMeta,
    fingerprintBytesForIdentity,
    fingerprintForIdentity,
    type FingerprintFormat,
    formatFingerprint,
    loadSignerKeyCache,
    packForWire,
    packTextEnvelope,
    packFileMetaEnvelope,
    packFileEndEnvelope,
    packMetadataAsPayload,
    sha256Hex,
    saveSignerKeyCache,
    type SigningIdentity,
} from '~/utils/transport/payload';
import { createSenderPeer, type SenderPeer, waitForDrain } from '~/utils/transport/webrtc';
import FingerprintDisplay from '~/components/fingerprint/FingerprintDisplay';
import ShareQr from '~/components/share-qr';
import {
    FILE_CHUNK_BYTES,
    FILE_MAX_BYTES,
    RELAY_PLAINTEXT_MAX_BYTES,
    RELAY_WIRE_MAX_BYTES,
    formatBytes,
} from '~/constants/transportLimits';
import { resolveSocketUrl } from '~/utils/transport/socketUrl';
import { checkBrowserSupport, NO_WEBRTC_MESSAGE, unsupportedBrowserMessage } from '~/utils/browserSupport';

type PeerStatus = 'waiting' | 'connecting' | 'p2p-ready' | 'relay';
type ShareMode = 'text' | 'file';
type RoomStatePayload = { participantCount: number; hasSender: boolean; receiverCount: number };

// Rooms with more than sender + one receiver deserve a second look before
// anything secret is sent.
const CROWDED_ROOM_PARTICIPANTS = 3;

function buildShareUrl(opts: {
    href: string;
    code: string;
    linkSecret: string;
    fingerprint: string;
    format: FingerprintFormat;
}): string {
    const base = opts.href.split('#')[0].split('?')[0].replace('/share/', '/receive/');
    const params: string[] = [`code=${encodeURIComponent(opts.code)}`];
    if (opts.format === 'compact') {
        params.push(`fp=${encodeURIComponent(opts.fingerprint)}`);
    } else {
        params.push(`fp-mode=${opts.format}`);
    }
    // The fragment is never sent to any server; it authenticates the receiver's keys.
    return `${base}?${params.join('&')}#${SHARE_LINK_SECRET_PARAM}=${opts.linkSecret}`;
}

export default component$(() => {
    useStylesScoped$(roomStyles);
    useStylesScoped$(styles);
    const loc = useLocation();
    // `peers` holds one WebRTC connection per receiver socket; `channel` is the
    // most recent one and only drives UI hints and pre-flight checks.
    const socketStore = useStore<{
        socket: NoSerialize<Socket> | null;
        channel: NoSerialize<RTCDataChannel> | null;
        peers: NoSerialize<Map<string, SenderPeer>> | null;
    }>({
        socket: null,
        channel: null,
        peers: null,
    });
    // Sender's signing identity: one keypair per scheme in the chosen
    // authentication tier. Generated on mount so it's ready by the time the
    // user copies the URL or sends the payload. The fingerprint (over every
    // signer's public key) travels in the room URL out of band — that's what
    // upgrades the signatures from a self-signed rubber stamp to actual MITM
    // defence.
    const signerStore = useStore<{ keys: NoSerialize<SigningIdentity> | null }>({ keys: null });
    const browserProblem = useSignal<string>('');
    const webRtcMissing = useSignal(false);
    const authDuration = useSignal<EncryptionDuration>(EncryptionDuration.Fast);
    const identityBusy = useSignal<boolean>(false);
    // Bumped per identity rebuild so a slow keygen for an old selection can't
    // overwrite a newer one.
    const identityRequest = useSignal<number>(0);
    const fingerprint = useSignal<string>('');
    // Raw 16-byte fingerprint, kept alongside the URL-safe form so the
    // FingerprintDisplay can render the same value as digits or Crockford
    // base32 for face-to-face / voice OOB verification.
    const fingerprintBytesStore = useStore<{ bytes: NoSerialize<Uint8Array> | null }>({ bytes: null });
    // Display format the sender picks. Drives both the on-screen rendering
    // and the URL: `compact` puts the value directly in the link, while
    // `numeric`/`alpha` keep the link clean and ship the human-readable code
    // to the receiver out of band.
    const fingerprintFormat = useSignal<FingerprintFormat>('compact');
    // Toggle for the in-person QR handoff card. Off by default so the QR
    // canvas only mounts (and lazy-loads the encoder) when the user asks
    // for it.
    const showQr = useSignal<boolean>(false);
    const peerStatus = useSignal<PeerStatus>('waiting');
    const receiverCount = useSignal<number>(0);
    const participantCount = useSignal<number>(0);
    const isEncrypting = useSignal<boolean>(false);
    // AbortController for the in-flight send. Created at submit, exposed via
    // a NoSerialize store so the Abort button (a separate $-handler) can
    // signal the running encrypt/send pipeline to bail out.
    const abortStore = useStore<{ ctrl: NoSerialize<AbortController> | null }>({ ctrl: null });
    // Pending "send with fewer algorithms?" question raised after a self-test failure.
    const cascadeConfirm = useStore<{
        open: boolean;
        failed: string;
        kept: string;
        keptCount: number;
        totalCount: number;
        resolve: NoSerialize<(ok: boolean) => void> | null;
    }>({ open: false, failed: '', kept: '', keptCount: 0, totalCount: 0, resolve: null });
    const selectedDuration = useSignal<EncryptionDuration>(EncryptionDuration.Fast);
    const shareCode = useSignal<string>('');
    const codeIssuedAt = useSignal<number>(0);
    const linkSecret = useSignal<string>('');
    const clockMs = useSignal<number>(0);
    // Participant count the sender last acknowledged in the crowded-room warning.
    const crowdAcknowledgedAt = useSignal<number>(0);
    const messageText = useSignal<string>('');
    const shareMode = useSignal<ShareMode>('text');
    // Selected file lives in a NoSerialize store because Qwik can't serialize
    // a `File` handle. Ditto for the in-memory ciphertext kept around just
    // long enough to chunk it through the data channel.
    const fileStore = useStore<{ file: NoSerialize<File> | null }>({ file: null });
    const fileMeta = useStore<{ name: string; size: number; mime: string }>({ name: '', size: 0, mime: '' });
    const { roomId } = loc.params;

    const progress = useStore({ pct: 0, phase: '' as string, detail: '' as string });
    // Live timer for the current transfer. `startedAt` flips on at Send time
    // and back to 0 once the bar is reset; `nowMs` ticks every 250 ms while
    // the timer is active so elapsed/remaining re-render smoothly.
    const transferTimer = useStore<{ startedAt: number; estimatedMs: number; nowMs: number }>({
        startedAt: 0,
        estimatedMs: 0,
        nowMs: 0,
    });

    // (Re)builds the signing identity for an authentication tier. Keys are
    // cached per scheme in sessionStorage, so a reload or switching back to an
    // earlier tier restores the same fingerprint instead of minting a new one.
    const applyAuthDuration$ = $(async (tier: EncryptionDuration) => {
        const request = ++identityRequest.value;
        authDuration.value = tier;
        identityBusy.value = true;
        signerStore.keys = null;
        fingerprint.value = '';
        fingerprintBytesStore.bytes = null;
        try {
            const cached = loadSignerKeyCache(roomId).keys;
            const identity: SigningIdentity = [];
            const generated: SignerKey[] = [];
            for (const type of getAuthenticationTypesForDuration(tier)) {
                let key = cached.find((k) => k.type === type) ?? generated.find((k) => k.type === type);
                if (!key) {
                    key = await generateSignerKey(type);
                    generated.push(key);
                }
                identity.push(key);
            }
            // Re-read before saving so keys minted by an overlapping rebuild are kept.
            const latest = loadSignerKeyCache(roomId);
            const keys = [...latest.keys, ...generated.filter((g) => !latest.keys.some((k) => k.type === g.type))];
            const isCurrent = request === identityRequest.value;
            saveSignerKeyCache(roomId, { tier: isCurrent ? tier : latest.tier, keys });
            if (!isCurrent) return;
            signerStore.keys = noSerialize(identity);
            fingerprint.value = await fingerprintForIdentity(identity);
            fingerprintBytesStore.bytes = noSerialize(await fingerprintBytesForIdentity(identity));
        } catch (err) {
            console.error('[identity] signing key generation failed', err);
            if (request === identityRequest.value) notifyError('Could not generate the signing keys — reload the page');
        } finally {
            if (request === identityRequest.value) identityBusy.value = false;
        }
    });

    useVisibleTask$(({ track, cleanup }) => {
        track(() => roomId);
        const support = checkBrowserSupport();
        if (support.missing.length > 0) {
            browserProblem.value = unsupportedBrowserMessage(support.missing);
            return;
        }
        webRtcMissing.value = !support.webRtc;
        const session = loadOrCreateShareSession(roomId);
        shareCode.value = session.code;
        codeIssuedAt.value = session.codeIssuedAt;
        linkSecret.value = session.linkSecret;
        clockMs.value = Date.now();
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

        // Register listeners BEFORE any emit. socket.io-client buffers emits
        // until connect, but if the manager is multiplexed/cached the response
        // can otherwise arrive before the listener is attached and get
        // silently dropped — RoomState was hitting this on receiver join.
        socket.on(SocketEventTypes.RoomState, (state: RoomStatePayload) => {
            receiverCount.value = state.receiverCount;
            participantCount.value = state.participantCount;
        });

        // While the server is unreachable nothing can be sent (the key
        // exchange needs it), and emits would only be replayed into a room
        // that no longer exists — so drop back to the waiting state.
        socket.on('disconnect', () => {
            peerStatus.value = 'waiting';
            receiverCount.value = 0;
            participantCount.value = 0;
        });

        const peers = new Map<string, SenderPeer>();
        socketStore.peers = noSerialize(peers);
        cleanup(() => peers.forEach((peer) => peer.close()));

        socket.on(SocketEventTypes.UserConnected, function (receiverId: string) {
            if (!support.webRtc) {
                peerStatus.value = 'relay';
                return;
            }
            peerStatus.value = 'connecting';
            peers.get(receiverId)?.close();
            const peer = createSenderPeer(socket, roomId, receiverId, () => {
                peerStatus.value = 'p2p-ready';
            });
            peers.set(receiverId, peer);
            socketStore.channel = noSerialize(peer.channel);
            // Hostile NAT fallback: if the data channel never opens, mark relay
            // as the active transport. The actual transport pick at send time
            // still prefers the channel if it eventually opens.
            setTimeout(() => {
                if (peerStatus.value === 'connecting') peerStatus.value = 'relay';
            }, 12000);
        });

        socket.on(SocketEventTypes.UserDisconnected, ({ id, role }: { id: string; role: 'sender' | 'receiver' }) => {
            if (role === 'receiver') {
                notifyError('Receiver left the room');
                peers.get(id)?.close();
                peers.delete(id);
                const remaining = [...peers.values()].pop();
                socketStore.channel = remaining ? noSerialize(remaining.channel) : null;
                if (!remaining) peerStatus.value = 'waiting';
            }
        });

        const body: CreateRoomDto = { roomId, useOneTimeCodes: false };
        socket.emit(SocketEventTypes.CreateRoom, body);
        // Room codes expire server-side after ROOM_CODE_TTL_MS. A reloaded
        // page re-registers its still-valid code for the remaining lifetime,
        // otherwise a fresh code (and therefore a fresh link) is issued.
        const registerCode = () => {
            const remaining = codeIssuedAt.value + ROOM_CODE_TTL_MS - Date.now();
            if (remaining <= 0) {
                shareCode.value = randomToken(16);
                codeIssuedAt.value = Date.now();
                saveShareSession(roomId, { code: shareCode.value, codeIssuedAt: codeIssuedAt.value, linkSecret: linkSecret.value });
            }
            socket.emit(SocketEventTypes.CreateRoomCode, {
                roomId,
                code: shareCode.value,
                ttlMs: Math.max(1, codeIssuedAt.value + ROOM_CODE_TTL_MS - Date.now()),
            });
        };
        registerCode();
        socket.emit(SocketEventTypes.JoinRoom, { roomId: loc.params.roomId });
        socketStore.socket = noSerialize(socket);
        // A reconnected socket has a new id and the server has already torn
        // down the old room, so rebuild it; still-admitted receivers are
        // re-announced by the server and get fresh peers.
        socket.io.on('reconnect', () => {
            peers.forEach((peer) => peer.close());
            peers.clear();
            socketStore.channel = null;
            peerStatus.value = 'waiting';
            socket.emit(SocketEventTypes.CreateRoom, body);
            registerCode();
            socket.emit(SocketEventTypes.JoinRoom, { roomId });
        });
        const codeInterval = window.setInterval(() => {
            clockMs.value = Date.now();
            if (clockMs.value >= codeIssuedAt.value + ROOM_CODE_TTL_MS) registerCode();
        }, 1000);
        cleanup(() => window.clearInterval(codeInterval));

        // Eagerly generate the signing keypairs (Dilithium takes ~3 s) so the
        // user isn't waiting on them when they click Send. The tier and keys
        // persist per room in sessionStorage so a reload doesn't mint a new
        // fingerprint and invalidate URLs the user already shared.
        applyAuthDuration$(loadSignerKeyCache(roomId).tier ?? EncryptionDuration.Fast);

        // 250 ms tick that drives elapsed/remaining text in the timer card.
        // Only writes while a transfer is active so idle state stays cheap.
        const interval = window.setInterval(() => {
            if (transferTimer.startedAt) transferTimer.nowMs = Date.now();
        }, 250);
        cleanup(() => window.clearInterval(interval));
    });

    const handleSendContentsSubmit$ = $(async ({ target }: QwikSubmitEvent) => {
        if (!(target instanceof HTMLFormElement) || !socketStore.socket) return;
        if (isEncrypting.value) return;
        if (!socketStore.socket.connected) {
            notifyError('Not connected to the server — reconnecting…');
            return;
        }
        const formData = new FormData(target);
        const data = Object.fromEntries(formData.entries()) as unknown as { encryptionDuration: string; text: string };
        const encryptionDuration = Number(data.encryptionDuration) as EncryptionDuration;
        if (!encryptionDuration) return;
        if (peerStatus.value === 'waiting') {
            notifyError('No receiver has joined the room yet');
            return;
        }
        if (participantCount.value >= CROWDED_ROOM_PARTICIPANTS && participantCount.value > crowdAcknowledgedAt.value) {
            notifyError('Review the warning about extra people in the room before sending');
            return;
        }
        // Captured now so the identity can't change under an in-flight send.
        const signer = signerStore.keys;
        if (!signer || identityBusy.value) {
            notifyError('Signing keys are not ready yet');
            return;
        }

        // Resolve plaintext source up front so the relay pre-flight and the
        // estimate both see the same byte count regardless of mode.
        const mode = shareMode.value;
        let plaintextBytes: Uint8Array;
        let plaintextSize: number;
        let isFileTransfer = false;
        if (mode === 'file') {
            const file = fileStore.file;
            if (!file) {
                notifyError('Pick a file first');
                return;
            }
            if (file.size > FILE_MAX_BYTES) {
                notifyError(`File is too large — limit is ${formatBytes(FILE_MAX_BYTES)}`);
                return;
            }
            // File transfer requires a direct peer connection (no relay path).
            const channelOpen = socketStore.channel?.readyState === 'open';
            if (!channelOpen) {
                notifyError('File transfer needs a direct peer connection. Waiting on the receiver…');
                return;
            }
            // The name and type go inside the cascade as a header in front of
            // the file bytes. Blob concatenation avoids an extra 100 MB copy.
            const header = encodeFileHeader({ name: file.name, mime: file.type || 'application/octet-stream' });
            plaintextBytes = new Uint8Array(await new Blob([header as BlobPart, file]).arrayBuffer());
            plaintextSize = file.size;
            isFileTransfer = true;
        } else {
            const text = data.text;
            if (!text) {
                notifyError('Write something to send first');
                return;
            }
            // Relay pre-flight: if the data channel isn't open, the send will
            // fall through to the socket relay. Block oversized plaintexts
            // before we burn cycles on the cascade.
            const channelOpen = socketStore.channel?.readyState === 'open';
            const willUseRelay = !channelOpen;
            const utf8Bytes = new TextEncoder().encode(text);
            if (willUseRelay && utf8Bytes.length > RELAY_PLAINTEXT_MAX_BYTES) {
                notifyError(
                    `Server relay is limited to ${formatBytes(RELAY_PLAINTEXT_MAX_BYTES)}; you have ${formatBytes(utf8Bytes.length)}. Wait for the peer-to-peer link, or shorten the text.`,
                );
                return;
            }
            plaintextBytes = utf8Bytes;
            plaintextSize = utf8Bytes.length;
        }

        // Build the weighted milestone table for the progress bar. Each entry
        // is the cumulative cost (ms) up to and including that phase, mapped
        // to a 0–99 % bar fill. We reserve the final 1 % for the actual send.
        const orderedEncryptionTypes = getCascadingEncryptionTypesForDuration(encryptionDuration);
        const prepCost = receiverKeygenCostMs[encryptionDuration];
        const stepCosts = orderedEncryptionTypes.map((t) => algorithmSenderCostMs[t]);
        // Text signs one envelope; a file signs file-meta and file-end.
        const signedFrames = isFileTransfer ? 2 : 1;
        const signingCost = signingCostMs(authDuration.value, signedFrames);
        const sendingCost = 50;
        const totalCost = prepCost + stepCosts.reduce((a, b) => a + b, 0) + signingCost + sendingCost;
        const toPct = (acc: number) => Math.min(99, (acc / totalCost) * 99);

        const abortController = new AbortController();
        abortStore.ctrl = noSerialize(abortController);
        const abortSignal = abortController.signal;
        const throwIfAborted = () => {
            if (abortSignal.aborted) throw new DOMException('Aborted by user', 'AbortError');
        };

        isEncrypting.value = true;
        progress.pct = 1;
        progress.phase = 'Asking receiver for public keys…';
        const kemCount = orderedEncryptionTypes.filter((t) => encryptionsThatRequireInput.includes(t as any)).length;
        progress.detail = `Receiver generates ${kemCount} keypair${kemCount === 1 ? '' : 's'}`;
        let cumulative = 0;

        // Kick off the live timer and tell receivers we just hit Send so they
        // can show the same countdown.
        const messageBytes = plaintextSize;
        const transferEstimateMs = estimateEncryptionDurationMs(encryptionDuration, messageBytes, authDuration.value, signedFrames);
        transferTimer.startedAt = Date.now();
        transferTimer.nowMs = transferTimer.startedAt;
        transferTimer.estimatedMs = transferEstimateMs;
        socketStore.socket.emit(SocketEventTypes.SendStarted, {
            roomId,
            encryptionDuration,
            estimatedMs: transferEstimateMs,
            content: isFileTransfer ? 'file' : 'text',
        });
        // Anonymous usage totals: the server can't see peer-to-peer sends. Skipped while
        // disconnected, because socket.io would replay it before the room is re-created.
        const reportCompleted = (route: 'p2p' | 'relay') => {
            if (!socketStore.socket?.connected) return;
            socketStore.socket.emit(SocketEventTypes.SendCompleted, { content: isFileTransfer ? 'file' : 'text', route });
        };

        try {
            // While the receiver chews through keygen, light up the progress
            // bar per keypair completion. McEliece in particular takes ~9 s
            // and otherwise leaves the bar frozen at 1 %.
            const onKeygenProgress = (event: {
                phase: 'start' | 'done';
                type: EncryptionTypes;
                label: string;
                index: number;
                total: number;
                tookMs?: number;
            }) => {
                if (event.phase === 'start') {
                    progress.phase = `Receiver: ${event.label}…`;
                    progress.detail = `Generating keypair ${event.index + 1} of ${event.total}`;
                } else {
                    // Apportion the receiver-keygen budget across the keys we
                    // know about so each completion advances the bar.
                    const slice = prepCost / Math.max(1, event.total);
                    cumulative = Math.min(prepCost, cumulative + slice);
                    progress.pct = toPct(cumulative);
                    progress.detail = `Generated ${event.index + 1} of ${event.total} (${event.label} took ${(event.tookMs ?? 0) > 1000 ? Math.round((event.tookMs ?? 0) / 100) / 10 + 's' : (event.tookMs ?? 0) + 'ms'})`;
                }
            };
            socketStore.socket.on(SocketEventTypes.KeygenProgress, onKeygenProgress);

            // Same tier-aware budget the receiver applies to its keygen
            // (see keyExchangeTimeoutMs), so both sides give up together.
            const prepareTimeoutMs = keyExchangeTimeoutMs(transferEstimateMs);

            // Combine the user-driven abort with the prepare timeout so either
            // can cancel the receiver-keygen wait.
            const prepareSignal = AbortSignal.any([abortSignal, AbortSignal.timeout(prepareTimeoutMs)]);
            // The KEM self-test runs while the receiver generates its keys, so
            // it normally adds no wait. It starts once the request is out.
            const kemTypes = orderedEncryptionTypes.filter((t) => isCombinerKemType(t));
            const selfTestRun: { results?: Promise<KemSelfTestResult[]> } = {};
            let encryptionInputs;
            let warnedAboutForgedKeys = false;
            try {
                encryptionInputs = await handlePrepareEncryption(
                    prepareSignal,
                    encryptionDuration,
                    socketStore.socket,
                    roomId,
                    linkSecret.value,
                    () => {
                        if (warnedAboutForgedKeys) return;
                        warnedAboutForgedKeys = true;
                        notifyError('Ignored public keys that did not come from your share link (possible tampering)');
                    },
                    () => {
                        selfTestRun.results = selfTestKems(kemTypes);
                    },
                );
            } finally {
                socketStore.socket.off(SocketEventTypes.KeygenProgress, onKeygenProgress);
            }
            throwIfAborted();
            progress.phase = 'Self-testing algorithms';
            progress.detail = '';
            const failedSelfTests = (await (selfTestRun.results ?? selfTestKems(kemTypes))).filter(
                (r): r is Extract<KemSelfTestResult, { ok: false }> => !r.ok,
            );
            throwIfAborted();
            const failedTypes = new Set<EncryptionTypes>(failedSelfTests.map((r) => r.type));
            const cascadeTypes = orderedEncryptionTypes.filter((t) => !failedTypes.has(t));
            if (failedSelfTests.length > 0) {
                for (const r of failedSelfTests) console.warn(`[self-test] ${getTextForEncriptionType(r.type)} failed: ${r.reason}`);
                const kept = cascadeStrength(cascadeTypes);
                const keptNames = kept.kems.map((t) => getTextForEncriptionType(t)).join(', ') || 'none';
                if (!kept.meetsMinimum) {
                    throw new Error(
                        `Only ${kept.kems.length} encryption algorithm${kept.kems.length === 1 ? '' : 's'} passed the self-test in this browser (${keptNames}); ` +
                            `at least ${CASCADE_MIN_KEMS} covering ${CASCADE_MIN_PROBLEMS} different problems are required. Nothing was sent.`,
                    );
                }
                // A degraded cascade is only used with the sender's explicit consent.
                progress.phase = 'Waiting for your confirmation';
                progress.detail = '';
                const confirmed = await new Promise<boolean>((resolve) => {
                    cascadeConfirm.failed = failedSelfTests.map((r) => getTextForEncriptionType(r.type)).join(', ');
                    cascadeConfirm.kept = keptNames;
                    cascadeConfirm.keptCount = kept.kems.length;
                    cascadeConfirm.totalCount = kemTypes.length;
                    cascadeConfirm.resolve = noSerialize(resolve);
                    cascadeConfirm.open = true;
                    abortSignal.addEventListener('abort', () => resolve(false), { once: true });
                });
                cascadeConfirm.open = false;
                cascadeConfirm.resolve = null;
                if (!confirmed) throw new DOMException('Cancelled by user', 'AbortError');
            }
            // Snap to the full receiver-keygen budget in case the slice math
            // undershot (events can be missed if the receiver lost the socket).
            cumulative = Math.max(cumulative, prepCost);
            progress.pct = toPct(cumulative);
            progress.phase = 'Encrypting cascade';
            progress.detail = '';

            const publicKeyBundles = encryptionInputs.bundles;
            const wireContext = { roomId, keysDigest: encryptionInputs.keysDigest };
            console.log(
                `[cascade] received ${publicKeyBundles.length} public key bundle(s); cascade order:`,
                cascadeTypes.map((t) => getTextForEncriptionType(t)).join(' -> '),
            );
            const encodedData = plaintextBytes;
            console.log(`[cascade] encoded plaintext: ${encodedData.byteLength} bytes`);

            const optsBuildStart = performance.now();
            const encryptionOptions = await Promise.all(
                cascadeTypes.map(async (type) => {
                    const input = publicKeyBundles.find((bundle) => bundle.type === type);
                    if (!input) throw new Error('Public key was not found while encrypting');
                    let recipientPublicKey: CryptoKey | Uint8Array | null = null;
                    // Widened so the disabled HPKE path stays ready to re-enable.
                    switch (type as EncryptionTypes) {
                        case EncryptionTypes.hpkeJs: {
                            const t0 = performance.now();
                            const suite = await getHpkeSuite();
                            console.log(`[cascade] hpke suite ready in ${Math.round(performance.now() - t0)} ms`);
                            const t1 = performance.now();
                            recipientPublicKey = await suite.kem.deserializePublicKey(
                                new Uint8Array(input.publicKey).buffer as ArrayBuffer,
                            );
                            console.log(`[cascade] hpke deserializePublicKey in ${Math.round(performance.now() - t1)} ms`);
                            break;
                        }
                        case EncryptionTypes.crystalsKyber:
                        case EncryptionTypes.ntru:
                        case EncryptionTypes.mceliece:
                        case EncryptionTypes.hqc:
                        case EncryptionTypes.frodokem:
                        case EncryptionTypes.ntruHps:
                        case EncryptionTypes.mlKem:
                            recipientPublicKey = new Uint8Array(input.publicKey);
                            break;
                    }
                    if (!recipientPublicKey) throw new Error('Public key is null while encrypting');
                    return { type, recipientPublicKey } as EncryptDataInput;
                }),
            );
            console.log(`[cascade] built encryptionOptions in ${Math.round(performance.now() - optsBuildStart)} ms; starting cascade`);

            const result = await encryptMultipleTimes(encodedData, encryptionOptions, ({ index, total, type, phase }) => {
                throwIfAborted();
                if (phase === 'before') {
                    progress.phase = `Layer ${index + 1} of ${total}: ${getTextForEncriptionType(type)}`;
                    progress.detail = 'Encrypting…';
                    console.log(
                        `[cascade] layer ${index + 1}/${total} ${getTextForEncriptionType(type)} — start (input bytes will be logged inside encryptData)`,
                    );
                    (window as any).__layerStart = performance.now();
                } else {
                    cumulative += algorithmSenderCostMs[type];
                    progress.pct = toPct(cumulative);
                    const took = Math.round(performance.now() - ((window as any).__layerStart ?? performance.now()));
                    console.log(`[cascade] layer ${index + 1}/${total} ${getTextForEncriptionType(type)} — done in ${took} ms`);
                }
            });
            if (!result || !socketStore.socket) {
                notifyError('Encryption failed');
                return;
            }

            progress.phase = 'Signing payload';
            progress.detail = signer.map((k) => getTextForEncriptionType(k.type)).join(' + ');
            // Advances the bar per signature (SPHINCS+ alone can take ~14 s)
            // without ever moving it backwards, e.g. for file-end after the chunks.
            const signBase = cumulative;
            const onSign = (type: EncryptionTypes, index: number, total: number) => {
                const done = signer.slice(0, index).reduce((sum, k) => sum + algorithmSenderCostMs[k.type], 0);
                progress.pct = Math.max(progress.pct, toPct(signBase + done));
                progress.detail = `${getTextForEncriptionType(type)} signature (${index + 1} of ${total})`;
            };

            // Only the receiver whose keys authenticated may get the payload
            // over its peer connection; everyone else is left to the relay,
            // where the ciphertext is useless to them.
            const channel = socketStore.peers?.get(encryptionInputs.from)?.channel ?? null;
            const channelOpen = channel && channel.readyState === 'open';

            if (isFileTransfer) {
                // File path — WebRTC only. The cascade ciphertext is already
                // in `result.encryptedData`. We:
                //   1. SHA-256 it for end-to-end integrity (signed inside meta).
                //   2. Send a signed `file-meta` envelope with the sizes and the
                //      cascade layer descriptors. Name and type are encrypted.
                //   3. Stream the ciphertext as binary chunks (4-byte index
                //      header + chunk bytes) with backpressure.
                //   4. Send a signed `file-end` envelope.
                if (!channelOpen) {
                    notifyError('Peer connection dropped before send');
                    return;
                }
                const ciphertext = result.encryptedData;
                // Free the plaintext copy as soon as the cascade is done — for
                // a 100 MB file this halves peak memory.
                plaintextBytes = new Uint8Array(0);
                const ciphertextSha256 = await sha256Hex(ciphertext);
                const totalChunks = Math.ceil(ciphertext.byteLength / FILE_CHUNK_BYTES);
                const meta: FileMeta = {
                    ciphertextBytes: ciphertext.byteLength,
                    totalChunks,
                    ciphertextSha256,
                    layers: result.otherReturned as unknown as Array<Record<string, unknown>>,
                };
                const metaWire = await packForWire(packMetadataAsPayload(meta), signer, wireContext, onSign);
                channel.send(packFileMetaEnvelope(metaWire));

                progress.phase = 'Sending file';
                for (let i = 0; i < totalChunks; i++) {
                    throwIfAborted();
                    const start = i * FILE_CHUNK_BYTES;
                    const end = Math.min(start + FILE_CHUNK_BYTES, ciphertext.byteLength);
                    const slice = ciphertext.subarray(start, end);
                    const frame = new Uint8Array(4 + slice.byteLength);
                    new DataView(frame.buffer).setUint32(0, i, true);
                    frame.set(slice, 4);
                    await waitForDrain(channel);
                    channel.send(frame.buffer);
                    progress.pct = Math.min(99, ((i + 1) / totalChunks) * 99);
                    progress.detail = `${formatBytes(end)} / ${formatBytes(ciphertext.byteLength)}`;
                }
                progress.phase = 'Signing file end';
                const endWire = await packForWire(packMetadataAsPayload({ ciphertextSha256, totalChunks }), signer, wireContext, onSign);
                channel.send(packFileEndEnvelope(endWire));
                reportCompleted('p2p');
                cumulative += signingCost;
                cumulative += sendingCost;
                progress.pct = 100;
                progress.phase = 'Sent';
                progress.detail = `Direct peer-to-peer · ${formatBytes(ciphertext.byteLength)}`;
                notifySuccess('File sent (peer-to-peer)');
            } else {
                const serialized = await packForWire(
                    {
                        encryptedData: result.encryptedData,
                        layers: result.otherReturned as unknown as any[],
                    },
                    signer,
                    wireContext,
                    onSign,
                );
                cumulative += signingCost;
                progress.pct = toPct(cumulative);

                progress.phase = 'Sending';
                if (channelOpen) {
                    channel!.send(packTextEnvelope(serialized));
                    reportCompleted('p2p');
                    progress.detail = 'Direct peer-to-peer';
                    notifySuccess('Encrypted contents sent (peer-to-peer)');
                } else {
                    // Final relay-size guard. The pre-flight already capped
                    // plaintext, but the serialized JSON+base64+signature
                    // envelope can still grow past the wire cap on edge cases.
                    const wireBytes = new TextEncoder().encode(serialized).length;
                    if (wireBytes > RELAY_WIRE_MAX_BYTES) {
                        notifyError(
                            `Encrypted payload (${formatBytes(wireBytes)}) exceeds the ${formatBytes(RELAY_WIRE_MAX_BYTES)} relay cap. Wait for peer-to-peer.`,
                        );
                        return;
                    }
                    socketStore.socket.emit(SocketEventTypes.SendRoom, { roomId, data: serialized });
                    reportCompleted('relay');
                    progress.detail = 'Server relay';
                    notifySuccess('Encrypted contents sent (relay)');
                }
                cumulative += sendingCost;
                progress.pct = 100;
                progress.phase = 'Sent';
                progress.detail = 'The receiver is decrypting now';
            }
        } catch (err) {
            const aborted = err instanceof DOMException && err.name === 'AbortError';
            if (aborted) {
                notifyError('Send aborted');
                progress.phase = 'Aborted';
                progress.detail = 'Cancelled by user';
                socketStore.socket?.emit(SocketEventTypes.SendAborted, { roomId });
            } else {
                console.error(err);
                notifyError('Failed to send: ' + (err instanceof Error ? err.message : 'unknown error'));
                progress.phase = 'Failed';
                progress.detail = err instanceof Error ? err.message : 'Unknown error';
            }
        } finally {
            abortStore.ctrl = null;
            cascadeConfirm.open = false;
            cascadeConfirm.resolve = null;
            isEncrypting.value = false;
            // Keep the bar visible briefly so the user can see "Sent" or
            // "Aborted", then reset.
            setTimeout(() => {
                if (!isEncrypting.value && (progress.pct === 100 || progress.phase === 'Aborted' || progress.phase === 'Failed')) {
                    progress.pct = 0;
                    progress.phase = '';
                    progress.detail = '';
                    transferTimer.startedAt = 0;
                    transferTimer.estimatedMs = 0;
                    transferTimer.nowMs = 0;
                }
            }, 4000);
        }
    });

    const handleAbortClick$ = $(() => {
        const ctrl = abortStore.ctrl;
        if (!ctrl || !isEncrypting.value) return;
        ctrl.abort();
    });

    const handleCopyRoomClick$ = $(async () => {
        // The link must carry the signing fingerprint, so it isn't offered
        // until the Dilithium keypair exists.
        if (!fingerprint.value) {
            notifyError('Still preparing the signing key — try again in a moment');
            return;
        }
        const url = buildShareUrl({
            href: loc.url.href,
            code: shareCode.value,
            linkSecret: linkSecret.value,
            fingerprint: fingerprint.value,
            format: fingerprintFormat.value,
        });
        try {
            await navigator.clipboard.writeText(url);
            notifySuccess('Link copied to clipboard');
        } catch {
            notifyError('Could not copy — long-press the link to copy manually');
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

    const channelOpen = socketStore.channel?.readyState === 'open';
    const fileSelected = Boolean(fileStore.file);
    const sendDisabled =
        isEncrypting.value ||
        peerStatus.value === 'waiting' ||
        (participantCount.value >= CROWDED_ROOM_PARTICIPANTS && participantCount.value > crowdAcknowledgedAt.value) ||
        !fingerprint.value ||
        (shareMode.value === 'text' && !messageText.value.trim()) ||
        (shareMode.value === 'file' && (!fileSelected || !channelOpen));

    const contentBytes = shareMode.value === 'file' ? fileMeta.size : new TextEncoder().encode(messageText.value || '').length;
    const estimatedMs = estimateEncryptionDurationMs(selectedDuration.value, contentBytes, authDuration.value, shareMode.value === 'file' ? 2 : 1);
    // A receiver that already joined pinned the current fingerprint; changing
    // the signer set would make it reject every transfer.
    const authLocked = isEncrypting.value || identityBusy.value || receiverCount.value > 0;
    const baselineEstimate = encryptionDurationEstimates[selectedDuration.value];
    const willUseRelay = !channelOpen;
    const overRelayLimit = willUseRelay && shareMode.value === 'text' && contentBytes > RELAY_PLAINTEXT_MAX_BYTES;

    // Build the share URL based on the picked format. `compact` (URL form) is
    // the only mode that puts the fingerprint *in* the link — the others ship
    // only an `fp-mode` hint so the receiver knows to ask for the OOB code.
    const linkReady = Boolean(fingerprint.value);
    const shareUrl = linkReady
        ? buildShareUrl({
              href: loc.url.href,
              code: shareCode.value,
              linkSecret: linkSecret.value,
              fingerprint: fingerprint.value,
              format: fingerprintFormat.value,
          })
        : '';
    const codeRemainingMs = Math.max(0, codeIssuedAt.value + ROOM_CODE_TTL_MS - clockMs.value);
    const showCrowdWarning =
        participantCount.value >= CROWDED_ROOM_PARTICIPANTS && participantCount.value > crowdAcknowledgedAt.value;

    const isActive = transferTimer.startedAt > 0;
    const elapsed = Math.max(0, transferTimer.nowMs - transferTimer.startedAt);
    const remaining = Math.max(0, transferTimer.estimatedMs - elapsed);
    const overrun = elapsed > transferTimer.estimatedMs;

    // Out-of-band fingerprint code shown next to the QR when the URL form
    // doesn't already carry it. For `compact`, the URL is self-contained so
    // we leave this empty; for `numeric` / `alpha` the receiver still needs
    // the spoken code to pin the signing key.
    const fingerprintBytes = fingerprintBytesStore.bytes;
    const qrFingerprintCode =
        fingerprintBytes && fingerprintFormat.value !== 'compact'
            ? formatFingerprint(fingerprintBytes, fingerprintFormat.value)
            : undefined;
    const qrFingerprintLabel =
        fingerprintFormat.value === 'numeric'
            ? 'Numeric verify code'
            : fingerprintFormat.value === 'alpha'
              ? 'Alphanumeric verify code'
              : undefined;

    // Nothing else on the page can work, so don't show a room that will never be created.
    if (browserProblem.value) {
        return (
            <div class="page">
                <header class="page__header">
                    <h1>Share a secret</h1>
                </header>
                <section class="surface stack callout callout--warn" role="alert">
                    <strong>This browser can't send secrets.</strong>
                    <span>{browserProblem.value}</span>
                </section>
            </div>
        );
    }

    return (
        <div class="page">
            <header class="page__header">
                <h1>Share a secret</h1>
                <p>Everything is encrypted in your browser before it leaves. Send the link below over a channel you trust.</p>
                <p class="page__note">
                    Transfers go peer-to-peer when possible, so you and the receiver can see each other's IP address.{' '}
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
                    <span class={statusDot[peerStatus.value]} aria-hidden="true" />
                    <span>{statusLabel[peerStatus.value]}</span>
                </div>
                <div class="badges">
                    <div class="badge">
                        {participantCount.value} {participantCount.value === 1 ? 'person' : 'people'} in room
                    </div>
                    <div class={`badge ${receiverCount.value > 0 ? 'badge--ok' : 'badge--warn'}`}>
                        {receiverCount.value === 0
                            ? 'No receivers yet'
                            : receiverCount.value === 1
                              ? '1 receiver online'
                              : `${receiverCount.value} receivers online`}
                    </div>
                </div>
            </section>

            {showCrowdWarning && (
                <section class="surface stack callout callout--warn" role="alert">
                    <strong>{participantCount.value} people are in this room.</strong>
                    <span>
                        You and one receiver should be the only participants. Anyone else who opened your share link can also ask for
                        the secret, and only one receiver's keys are used per transfer. If you don't recognise everyone, stop and
                        share a fresh link instead.
                    </span>
                    <div class="row gap">
                        <Button type="button" variant="secondary" onClick$={$(() => (crowdAcknowledgedAt.value = participantCount.value))}>
                            I understand, continue
                        </Button>
                    </div>
                </section>
            )}

            <section class="surface stack">
                <label for="share-link" class="label">
                    Share link
                </label>
                <div class="link-row">
                    <input
                        id="share-link"
                        readOnly
                        value={linkReady ? shareUrl : 'Preparing signing keys…'}
                        class="link-input"
                        onFocus$={(_, el) => el.select()}
                    />
                    <Button onClick$={handleCopyRoomClick$} variant="secondary" disabled={!linkReady}>
                        Copy link
                    </Button>
                    <Button type="button" variant="ghost" disabled={!linkReady} onClick$={$(() => (showQr.value = !showQr.value))}>
                        {showQr.value ? 'Hide QR' : 'Show QR'}
                    </Button>
                </div>
                <p class="hint">
                    {fingerprintFormat.value === 'compact'
                        ? 'The fingerprint is baked into the URL. Anyone who reads the link can verify the sender — but so can a snoop on the channel that carries it.'
                        : fingerprintFormat.value === 'numeric'
                          ? 'The link no longer contains the fingerprint. Read the numeric code below to the recipient over a separate channel (in person, phone call, video meeting).'
                          : 'The link no longer contains the fingerprint. Tell the recipient the alphanumeric code below over a separate channel (in person, phone, video meeting).'}
                </p>
                <p class="hint">
                    Whoever opens this link can receive the secret, so send it only to the intended person.{' '}
                    {codeRemainingMs > 0
                        ? `It stops admitting new receivers in ${formatDurationMs(codeRemainingMs)}; a fresh link is generated after that.`
                        : 'Generating a fresh link…'}
                </p>
                {showQr.value && linkReady && (
                    <ShareQr
                        url={shareUrl}
                        fingerprintCode={qrFingerprintCode}
                        fingerprintLabel={qrFingerprintLabel}
                        onClose$={$(() => (showQr.value = false))}
                    />
                )}
            </section>

            <form preventdefault:submit class="surface stack" onSubmit$={handleSendContentsSubmit$}>
                <div class="row gap">
                    <div class="segmented" role="group" aria-label="What to send">
                        <button
                            type="button"
                            class={`segmented__item${shareMode.value === 'text' ? ' segmented__item--active' : ''}`}
                            aria-pressed={shareMode.value === 'text'}
                            onClick$={$(() => (shareMode.value = 'text'))}
                        >
                            Text
                        </button>
                        <button
                            type="button"
                            class={`segmented__item${shareMode.value === 'file' ? ' segmented__item--active' : ''}`}
                            aria-pressed={shareMode.value === 'file'}
                            onClick$={$(() => (shareMode.value = 'file'))}
                            disabled={!channelOpen}
                        >
                            File
                        </button>
                    </div>
                    {shareMode.value === 'file' && !channelOpen && (
                        <span class="muted small">File mode is disabled until the peer link is up.</span>
                    )}
                </div>

                {shareMode.value === 'text' ? (
                    <>
                        <TextAreaInput
                            name="text"
                            label="Secret text"
                            defaultValue=""
                            onInput$={$((_: Event, el: HTMLTextAreaElement) => (messageText.value = el.value))}
                        />
                        <div class="meta-row">
                            <span class={overRelayLimit ? 'callout callout--warn' : ''}>
                                {willUseRelay
                                    ? `${formatBytes(contentBytes)} / ${formatBytes(RELAY_PLAINTEXT_MAX_BYTES)} · server relay`
                                    : `${formatBytes(contentBytes)} · peer-to-peer (no relay limit)`}
                            </span>
                            <span>
                                Estimate: <span class="mono">{formatDurationMs(estimatedMs)}</span>
                                <span class="muted"> (tier baseline {baselineEstimate})</span>
                            </span>
                        </div>
                    </>
                ) : (
                    <div class="stack">
                        <label class="label">Pick a file</label>
                        <input
                            type="file"
                            onChange$={$((_: Event, el: HTMLInputElement) => {
                                const f = el.files?.[0] ?? null;
                                if (!f) {
                                    fileStore.file = null;
                                    fileMeta.name = '';
                                    fileMeta.size = 0;
                                    fileMeta.mime = '';
                                    return;
                                }
                                if (f.size > FILE_MAX_BYTES) {
                                    notifyError(`File is too large — limit is ${formatBytes(FILE_MAX_BYTES)}`);
                                    el.value = '';
                                    return;
                                }
                                fileStore.file = noSerialize(f);
                                fileMeta.name = f.name;
                                fileMeta.size = f.size;
                                fileMeta.mime = f.type || 'application/octet-stream';
                            })}
                        />
                        {fileSelected && (
                            <div class="meta-row">
                                <span>
                                    <strong>{fileMeta.name}</strong>{' '}
                                    <span class="muted small">{fileMeta.mime || 'application/octet-stream'}</span>
                                </span>
                                <span>
                                    {formatBytes(fileMeta.size)} / {formatBytes(FILE_MAX_BYTES)}
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        onClick$={$(() => {
                                            fileStore.file = null;
                                            fileMeta.name = '';
                                            fileMeta.size = 0;
                                            fileMeta.mime = '';
                                        })}
                                    >
                                        Clear
                                    </Button>
                                </span>
                            </div>
                        )}
                        <p class="hint">
                            Files are encrypted in your browser with the same cascade as text and streamed peer-to-peer over WebRTC. The
                            relay is never used for files.
                        </p>
                    </div>
                )}

                <fieldset class="crypto-section">
                    <legend class="crypto-section__title">Encryption — keeps the contents secret</legend>
                    <p class="hint">
                        Key-encapsulation algorithms from different mathematical families. All their secrets are combined, so an attacker
                        has to break every active one to read anything.
                    </p>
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
                    <EncryptionFamiliesPanel purpose="encryption" duration={selectedDuration.value} title="Encryption algorithms by family" />
                </fieldset>

                <fieldset class="crypto-section">
                    <legend class="crypto-section__title">Sender authentication — proves it came from you</legend>
                    <p class="hint">
                        Every transfer is signed with each active signature algorithm, and the receiver requires all of them to verify.
                        The fingerprint below covers every signing key, so a forger has to break every active algorithm.
                    </p>
                    <SelectInput
                        name="authenticationDuration"
                        label="Authentication strength"
                        values={authenticationDurationsList}
                        value={authDuration.value}
                        disabled={authLocked}
                        onChange$={$((e: Event) => {
                            const target = e.target as HTMLSelectElement | null;
                            if (!target) return;
                            applyAuthDuration$(Number(target.value) as EncryptionDuration);
                        })}
                    />
                    <p class="hint">
                        {identityBusy.value
                            ? 'Generating signing keys…'
                            : receiverCount.value > 0
                              ? 'Locked while a receiver is connected — they already pinned this fingerprint.'
                              : 'Changing this changes the fingerprint and the share link; links you already sent stop working.'}
                    </p>
                    <EncryptionFamiliesPanel
                        purpose="authentication"
                        duration={authDuration.value}
                        title="Signature algorithms by family"
                    />

                    <div class="stack">
                        <FingerprintDisplay
                            bytes={fingerprintBytesStore.bytes ?? null}
                            label="Signing identity fingerprint"
                            format={fingerprintFormat.value}
                            onFormatChange$={$((next: FingerprintFormat) => (fingerprintFormat.value = next))}
                        />
                        <details class="tip">
                            <summary>When should I use Numeric or Alphanumeric?</summary>
                            <p>
                                The URL form goes wherever the link goes — if you're forwarding the link through email, chat, or a server
                                you don't fully trust, an attacker on that channel sees the fingerprint and can't be caught swapping it.
                                Pick <em>Numeric</em> or <em>Alphanumeric</em> when you can read the code aloud in a meeting, on a call, or
                                in person; the link stays clean and the verification check moves to a channel the attacker isn't on.
                            </p>
                        </details>
                    </div>
                </fieldset>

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

                {cascadeConfirm.open && (
                    <div class="callout callout--warn stack" role="alert">
                        <strong>{cascadeConfirm.failed} failed the self-test in this browser.</strong>
                        <span>
                            Sending now encrypts with {cascadeConfirm.keptCount} of the {cascadeConfirm.totalCount} algorithms in the tier you
                            chose ({cascadeConfirm.kept}). That still meets the minimum, and the receiver will see which ones were left out.
                            Reloading the page or using another browser may fix the failure.
                        </span>
                        <div class="row gap">
                            <Button type="button" variant="secondary" onClick$={$(() => cascadeConfirm.resolve?.(true))}>
                                Send with {cascadeConfirm.keptCount} algorithms
                            </Button>
                            <Button type="button" variant="ghost" onClick$={$(() => cascadeConfirm.resolve?.(false))}>
                                Cancel
                            </Button>
                        </div>
                    </div>
                )}

                {isActive && (
                    <div class="timer">
                        <span class="timer__label">{overrun ? 'Taking longer than expected' : 'Time remaining'}</span>
                        <span class="timer__value mono">
                            {overrun ? `+${formatDurationMs(elapsed - transferTimer.estimatedMs)}` : formatDurationMs(remaining)}
                        </span>
                        <span class="muted small">
                            {formatDurationMs(elapsed)} elapsed of {formatDurationMs(transferTimer.estimatedMs)}
                        </span>
                    </div>
                )}

                <div class="send-row">
                    <Button type="submit" disabled={sendDisabled || overRelayLimit}>
                        {isEncrypting.value ? 'Encrypting & sending…' : shareMode.value === 'file' ? 'Send file' : 'Send securely'}
                    </Button>
                    {isEncrypting.value && (
                        <Button type="button" variant="danger" onClick$={handleAbortClick$}>
                            Abort
                        </Button>
                    )}
                    {!isEncrypting.value && peerStatus.value === 'waiting' && (
                        <span class="muted small">Send is disabled until the receiver joins.</span>
                    )}
                    {!isEncrypting.value && peerStatus.value !== 'waiting' && shareMode.value === 'text' && !messageText.value.trim() && (
                        <span class="muted small">Type a secret to enable Send.</span>
                    )}
                    {!isEncrypting.value && peerStatus.value !== 'waiting' && shareMode.value === 'file' && !fileSelected && (
                        <span class="muted small">Pick a file to enable Send.</span>
                    )}
                    {!isEncrypting.value &&
                        peerStatus.value !== 'waiting' &&
                        shareMode.value === 'file' &&
                        fileSelected &&
                        !channelOpen && <span class="muted small">Waiting for the peer link before file send is allowed.</span>}
                    {!isEncrypting.value && peerStatus.value !== 'waiting' && shareMode.value === 'text' && messageText.value.trim() && (
                        <span class="muted small">
                            Estimated time for current message: {formatDurationMs(estimatedMs)}
                            {overRelayLimit && ' — over relay limit'}
                        </span>
                    )}
                    {!isEncrypting.value && peerStatus.value !== 'waiting' && shareMode.value === 'file' && fileSelected && channelOpen && (
                        <span class="muted small">Estimated time for this file: {formatDurationMs(estimatedMs)}</span>
                    )}
                </div>
            </form>
        </div>
    );
});

export const head: DocumentHead = {
    title: 'Share a secret · safeshare',
    meta: [{ name: 'robots', content: 'noindex' }],
};
