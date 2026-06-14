import type { Socket } from 'socket.io-client';
import { SocketEventTypes } from '~/enums/SocketEventTypes';

// Public STUN server is enough for most direct connections. Hardest NATs would
// additionally need a TURN server; otherwise the WebSocket relay fallback is used.
const RTC_CONFIG: RTCConfiguration = {
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

const DATA_CHANNEL_LABEL = 'secure-transfer';

export type SenderPeer = {
    pc: RTCPeerConnection;
    channel: RTCDataChannel;
};

// Sender side: creates the data channel and the WebRTC offer, then relies on the
// socket for signaling (answer + ICE candidates).
export function createSenderPeer(socket: Socket, roomId: string, onOpen?: () => void): SenderPeer {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const channel = pc.createDataChannel(DATA_CHANNEL_LABEL);
    channel.binaryType = 'arraybuffer';
    if (onOpen) channel.addEventListener('open', () => onOpen());

    pc.addEventListener('icecandidate', (event) => {
        if (event.candidate) {
            socket.emit(SocketEventTypes.WebRtcIceCandidate, { roomId, candidate: event.candidate.toJSON() });
        }
    });

    socket.on(SocketEventTypes.WebRtcAnswer, async ({ answer }: { answer: RTCSessionDescriptionInit }) => {
        if (!pc.currentRemoteDescription) await pc.setRemoteDescription(answer);
    });
    socket.on(SocketEventTypes.WebRtcIceCandidate, async ({ candidate }: { candidate: RTCIceCandidateInit }) => {
        try {
            await pc.addIceCandidate(candidate);
        } catch {
            /* candidate may arrive before remote description; ignored */
        }
    });

    pc.createOffer()
        .then(async (offer) => {
            await pc.setLocalDescription(offer);
            socket.emit(SocketEventTypes.WebRtcOffer, { roomId, offer });
        })
        .catch(() => {
            /* signaling failure; caller falls back to the relay */
        });

    return { pc, channel };
}

// Receiver side: answers the sender's offer and surfaces incoming messages.
export function createReceiverPeer(socket: Socket, roomId: string, onMessage: (data: string) => void): RTCPeerConnection {
    const pc = new RTCPeerConnection(RTC_CONFIG);

    pc.addEventListener('datachannel', (event) => {
        const channel = event.channel;
        channel.binaryType = 'arraybuffer';
        channel.addEventListener('message', (ev) => {
            const data = typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data);
            onMessage(data);
        });
    });

    pc.addEventListener('icecandidate', (event) => {
        if (event.candidate) {
            socket.emit(SocketEventTypes.WebRtcIceCandidate, { roomId, candidate: event.candidate.toJSON() });
        }
    });

    socket.on(SocketEventTypes.WebRtcOffer, async ({ offer }: { offer: RTCSessionDescriptionInit }) => {
        await pc.setRemoteDescription(offer);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit(SocketEventTypes.WebRtcAnswer, { roomId, answer });
    });
    socket.on(SocketEventTypes.WebRtcIceCandidate, async ({ candidate }: { candidate: RTCIceCandidateInit }) => {
        try {
            await pc.addIceCandidate(candidate);
        } catch {
            /* candidate may arrive before remote description; ignored */
        }
    });

    return pc;
}
