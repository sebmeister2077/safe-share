import type { Socket } from 'socket.io-client';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import {
    DATA_CHANNEL_BUFFER_HIGH_WATERMARK,
    DATA_CHANNEL_BUFFER_LOW_WATERMARK,
} from '~/constants/transportLimits';

// Cloudflare's STUN server: Cloudflare already fronts the site, so no extra third party
// (previously Google) learns users' IPs. Hardest NATs would additionally need a TURN
// server; otherwise the WebSocket relay fallback is used.
const RTC_CONFIG: RTCConfiguration = {
    iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
};

const DATA_CHANNEL_LABEL = 'secure-transfer';

export type SenderPeer = {
    pc: RTCPeerConnection;
    channel: RTCDataChannel;
    close: () => void;
};

// Sender-side helper: pause once the channel is congested and resume when it
// drains below the low watermark. Use around every `channel.send()` call when
// shipping a large file so we don't OOM the SCTP send buffer.
export async function waitForDrain(channel: RTCDataChannel): Promise<void> {
    if (channel.bufferedAmount <= DATA_CHANNEL_BUFFER_HIGH_WATERMARK) return;
    await new Promise<void>((resolve) => {
        const handler = () => {
            channel.removeEventListener('bufferedamountlow', handler);
            resolve();
        };
        channel.addEventListener('bufferedamountlow', handler);
    });
}

function configureChannel(channel: RTCDataChannel) {
    channel.binaryType = 'arraybuffer';
    try {
        channel.bufferedAmountLowThreshold = DATA_CHANNEL_BUFFER_LOW_WATERMARK;
    } catch {
        /* not supported on some browsers — backpressure still works via the polling check */
    }
}

// Sender side: one peer per receiver socket. Offers and ICE candidates are
// addressed to that receiver only, and answers/candidates from any other
// socket are ignored, so a second room member cannot hijack this connection.
export function createSenderPeer(socket: Socket, roomId: string, receiverId: string, onOpen?: () => void): SenderPeer {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const channel = pc.createDataChannel(DATA_CHANNEL_LABEL);
    configureChannel(channel);
    if (onOpen) channel.addEventListener('open', () => onOpen());

    pc.addEventListener('icecandidate', (event) => {
        if (event.candidate) {
            socket.emit(SocketEventTypes.WebRtcIceCandidate, { roomId, to: receiverId, candidate: event.candidate.toJSON() });
        }
    });

    const onAnswer = async ({ answer, from }: { answer: RTCSessionDescriptionInit; from: string }) => {
        if (from !== receiverId) return;
        if (!pc.currentRemoteDescription) await pc.setRemoteDescription(answer);
    };
    const onIceCandidate = async ({ candidate, from }: { candidate: RTCIceCandidateInit; from: string }) => {
        if (from !== receiverId) return;
        try {
            await pc.addIceCandidate(candidate);
        } catch {
            /* candidate may arrive before remote description; ignored */
        }
    };
    socket.on(SocketEventTypes.WebRtcAnswer, onAnswer);
    socket.on(SocketEventTypes.WebRtcIceCandidate, onIceCandidate);

    pc.createOffer()
        .then(async (offer) => {
            await pc.setLocalDescription(offer);
            socket.emit(SocketEventTypes.WebRtcOffer, { roomId, to: receiverId, offer });
        })
        .catch(() => {
            /* signaling failure; caller falls back to the relay */
        });

    const close = () => {
        socket.off(SocketEventTypes.WebRtcAnswer, onAnswer);
        socket.off(SocketEventTypes.WebRtcIceCandidate, onIceCandidate);
        try {
            channel.close();
            pc.close();
        } catch {
            /* already closed */
        }
    };

    return { pc, channel, close };
}

export type ReceiverHandlers = {
    // String frame — caller parses with `parseEnvelope`.
    onJson: (raw: string) => void;
    // Binary chunk frame. First 4 bytes are the chunk index (uint32 LE), rest
    // is the chunk's ciphertext bytes.
    onBinary: (buffer: ArrayBuffer) => void;
};

// Receiver side: answers the sender's offer and surfaces incoming messages.
// The caller picks the demux: JSON envelopes vs binary chunk frames. Every new
// offer (sender reload or reconnect) gets a fresh connection, because an
// established RTCPeerConnection cannot be re-pointed at a different peer.
export function createReceiverPeer(socket: Socket, roomId: string, handlers: ReceiverHandlers): { close: () => void } {
    let pc: RTCPeerConnection | null = null;

    const build = () => {
        const next = new RTCPeerConnection(RTC_CONFIG);
        next.addEventListener('datachannel', (event) => {
            const channel = event.channel;
            configureChannel(channel);
            channel.addEventListener('message', (ev) => {
                if (typeof ev.data === 'string') {
                    handlers.onJson(ev.data);
                    return;
                }
                if (ev.data instanceof ArrayBuffer) {
                    handlers.onBinary(ev.data);
                }
            });
        });
        next.addEventListener('icecandidate', (event) => {
            if (event.candidate) {
                socket.emit(SocketEventTypes.WebRtcIceCandidate, { roomId, candidate: event.candidate.toJSON() });
            }
        });
        return next;
    };

    socket.on(SocketEventTypes.WebRtcOffer, async ({ offer }: { offer: RTCSessionDescriptionInit }) => {
        pc?.close();
        const current = build();
        pc = current;
        await current.setRemoteDescription(offer);
        const answer = await current.createAnswer();
        if (pc !== current) return;
        await current.setLocalDescription(answer);
        socket.emit(SocketEventTypes.WebRtcAnswer, { roomId, answer });
    });
    socket.on(SocketEventTypes.WebRtcIceCandidate, async ({ candidate }: { candidate: RTCIceCandidateInit }) => {
        try {
            await pc?.addIceCandidate(candidate);
        } catch {
            /* candidate may arrive before remote description; ignored */
        }
    });

    return { close: () => pc?.close() };
}
