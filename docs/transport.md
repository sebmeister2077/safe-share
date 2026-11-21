# Transports

The sender has two ways to deliver a payload to the receiver. Both are wired up in parallel; the sender picks one per send.

| Transport | Triggered by | Path | Limits |
| --- | --- | --- | --- |
| WebRTC data channel | Direct peer connection succeeds | Sender browser ↔ Receiver browser (peer-to-peer) | 100 MB per file (browser/client cap) |
| WebSocket relay | WebRTC fails (hostile NAT, no TURN) | Sender → NestJS gateway → Receiver | 1 MB plaintext / 3 MB on the wire |

> The server only ever sees ciphertext on either path. The relay carries the encrypted JSON envelope; it cannot read it. Plaintext never crosses a network boundary.

## Picking a transport

The sender code (`client/src/routes/share/[roomId]/index.tsx`) reads `socketStore.channel?.readyState` at send time:

```
if (channel?.readyState === 'open') → WebRTC data channel
else                                  → socket.emit('send-room', …) relay
```

The choice is per-send, not sticky — if the WebRTC handshake finishes after the relay was used once, the next send goes peer-to-peer.

A 12-second watchdog (`peerStatus.value === 'connecting' → 'relay'`) flips the UI label so users see the truth, but the actual `readyState` check still wins at send time.

### When does WebRTC fail?

- Both peers behind symmetric NATs and no TURN server in `RTC_CONFIG` (the project ships only a public STUN). About 8–15 % of consumer connections.
- Corporate firewalls that block UDP entirely.
- Mobile networks that drop UDP after idle.
- The receiver disabled WebRTC (some hardened browser profiles).

In all these cases the relay path is used instead and the receiver shows the same UI — the only difference is the “Direct peer-to-peer” / “Server relay” label on the sender's progress card.

## WebRTC channel multiplex

Both transports carry data, but only the WebRTC channel can carry files. To make one channel handle both, every JSON frame is wrapped in a `kind`-tagged envelope:

```ts
type Envelope =
  | { kind: 'text';      wire: string }   // packForWire output (signed text payload)
  | { kind: 'file-meta'; wire: string }   // signed file metadata + cascade layers
  | { kind: 'file-end';  wire: string }   // signed sentinel with ciphertext digest
```

Plus raw binary chunks (no JSON):

```
[ 0..3   ] uint32 LE  chunk index
[ 4..end ] bytes      that chunk's slice of the cascade ciphertext
```

`parseEnvelope(raw)` in `client/src/utils/transport/payload.ts` returns the discriminated union. The receiver also has a no-envelope fallback path: if `parseEnvelope` returns `null`, the raw frame is treated as a legacy (envelope-less) text payload — keeps the relay path forward-compatible while old senders are around.

## Relay path is text-only

Files are not allowed on the relay. The UI disables the “File” mode toggle until `peerStatus.value === 'p2p-ready'`, and the sender code aborts a file submit with `notifyError` if the channel is not open. There is no chunked relay protocol because:

1. Each socket.io frame is bounded by `engine.io.maxHttpBufferSize = 16 MB`. Chunking a 100 MB file would mean ~1500 round trips through the server with no flow control.
2. Files routed through a server tempt the operator to log them, which would defeat the privacy story.
3. WebRTC's data channel is the right tool: built-in flow control, in-order delivery, encrypted in transit by DTLS.

## Signaling

The server is *only* a signaling broker for WebRTC, plus a fallback relay. The events involved:

- `webrtc-offer` — sender → one specific receiver (`to`), starts the SDP handshake.
- `webrtc-answer` — receiver → sender (server tags it with `from`), completes it.
- `webrtc-ice-candidate` — both directions, ICE trickle; addressed with `to` / tagged with `from` like the above.

None of these carry payload data. Once `RTCDataChannel` opens, the data path is direct.
