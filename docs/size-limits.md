# Size limits

Every cap, where it lives, who enforces it, and the reasoning.

## At a glance

| Constant | Value | Who enforces |
| --- | --- | --- |
| `RELAY_PLAINTEXT_MAX_BYTES` | 1 MB | Sender (pre-flight, before encrypting) |
| `RELAY_WIRE_MAX_BYTES` | 3 MB | Sender (post-encrypt) + Backend (gateway) |
| `engine.io.maxHttpBufferSize` | 16 MB | socket.io internals (silent drop) |
| `FILE_MAX_BYTES` | 100 MB | Sender (file picker + submit) |
| `FILE_CHUNK_BYTES` | 64 KB | Sender (chunking loop) |
| `DATA_CHANNEL_BUFFER_HIGH_WATERMARK` | 4 MB | Sender (backpressure) |
| `DATA_CHANNEL_BUFFER_LOW_WATERMARK` | 1 MB | `bufferedAmountLowThreshold` on the `RTCDataChannel` |

The client constants live in [`client/src/constants/transportLimits.ts`](../client/src/constants/transportLimits.ts), the backend constant in [`backend/src/constants/transportLimits.ts`](../backend/src/constants/transportLimits.ts) (kept in sync by hand — there is no shared package).

## Why 1 MB plaintext on the relay?

The relay path has to fit inside the engine.io socket frame, which is configured for 16 MB on the server. Past that, socket.io silently drops the emit and the sender hangs.

A 1 MB plaintext through the cascade typically lands around 1.5–2 MB ciphertext (each KEM layer adds an IV plus a small ciphertext header). Wrapped in JSON with all `Uint8Array` values base64-encoded, it inflates to roughly 2.5–3 MB on the wire. The signed envelope adds a fixed overhead that depends on the authentication tier: about 20 KB of base64-encoded signatures and public keys at Fast (Dilithium + Falcon + MAYO), plus ~40 KB per SPHINCS+ / superSPHINCS signature on High and Ultra High.

The 3 MB wire cap therefore comfortably accommodates a 1 MB plaintext at every tier and leaves ~13 MB of headroom inside the 16 MB engine.io ceiling. That headroom is reserved for the Classic McEliece public-key bundle (≈1.3 MB raw) sent on `SendPublicRequestKey` during the high tiers — that emit is **not** size-capped because it is a one-shot key exchange the protocol depends on.

## Why 100 MB on files?

Files are encrypted in memory, all at once, by the existing PQ cascade. A 100 MB file means roughly 200 MB peak RAM during the cascade (plaintext + ciphertext both held until the cascade returns). On modern desktops that is fine; on mobile it is the upper end of safe.

Larger uploads would need streaming AEAD (each chunk encrypted independently with a session key), which is deliberately out of scope.

## Why 64 KB chunks?

- WebRTC SCTP has a 256 KB per-message practical ceiling on Chrome and Firefox; 64 KB stays well under it.
- Smaller chunks cap memcpy spikes in the ciphertext slice loop.
- Larger chunks add latency to each `bufferedamountlow` event because the buffer can't shrink past one chunk.

## Why the 4 MB / 1 MB watermarks?

The data channel's send buffer is the bottleneck on slow links. Without backpressure, the sender will happily queue 100 MB into the SCTP send buffer in a few hundred milliseconds and the browser will run out of address space.

`waitForDrain(channel)` parks the sender once `bufferedAmount > 4 MB` and waits for `bufferedamountlow` (which fires when the queue drops below the 1 MB threshold). Steady-state, `bufferedAmount` oscillates between 1 MB and 4 MB.

## What if a tampered client tries to bypass the relay cap?

Defense in depth lives in the gateway:

```ts
// backend/src/gateway/gateway.ts
@SubscribeMessage(SocketEventTypes.SendRoom)
onSendRoom(@MessageBody('data') data: string, @ConnectedSocket() client: Socket) {
  const room = this.requireSenderRoom(client); // sender-only, caller's own room
  if (Buffer.byteLength(data, 'utf8') > RELAY_WIRE_MAX_BYTES) {
    throw new HttpException('Payload too large for relay', HttpStatus.PAYLOAD_TOO_LARGE);
  }
  this.server.to(room.id).except(client.id).emit(SocketEventTypes.SendRoom, data);
}
```

The friendly cap rejects the message with a 413 before broadcasting; the engine.io ceiling at 16 MB is the hard backstop above that.
