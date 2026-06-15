# Room lifecycle

The server is a thin coordinator. It tracks who is in each room, brokers the WebRTC handshake, and (within the size cap) can relay payloads when WebRTC fails. It never sees plaintext.

## Server state

[`backend/src/gateway/gateway.ts`](../backend/src/gateway/gateway.ts) keeps an in-memory `activeRooms: Room[]`:

```ts
type Room = {
  id: string;
  senderId: string;        // socket.id of the sender
  receiverIds: Set<string>;
  validCodes: Set<string>; // one-time access codes (currently always-valid; see useOneTimeCodes)
  codeCleanupTime?: number;
  useOneTimeCodes: boolean;
  creatorIp: string;       // pinned at creation; used to roll back the per-IP room counter
  createdAt: number;       // bounds total lifetime regardless of activity
  lastActivityAt: number;  // refreshed on every in-room handler hit; drives idle-TTL
};
```

There is no persistence. Restart the server and every room is gone — appropriate for a service that handles ephemeral, short-lived secrets.

## Events

### Room mgmt

- `CreateRoom { roomId, useOneTimeCodes }` — sender creates the room. The handler evicts any ghost room with a dead sender id, claims the channel, and adopts any receivers that joined ahead of time.
- `JoinRoom { roomId, code }` — anyone joining (sender re-joins their own room too). The receiver is allowed to open the URL **before** the sender has clicked Create — the handler keeps them in the channel as `'sender-missing'` until `CreateRoom` fires.
- `LeaveRoom` — explicit leave. Implicit leave on disconnect is in `socket.on('disconnect')`.
- `CreateRoomCode { roomId, code }` — registers a one-time access code. If `room.codeCleanupTime` is set, the code is auto-removed after that many ms.

### Signaling

- `WebRtcOffer { roomId, offer }` — sender → receiver (server forwards to everyone in the room except the sender).
- `WebRtcAnswer { roomId, answer }` — receiver → sender.
- `WebRtcIceCandidate { roomId, candidate }` — both directions.

### Cascade key exchange

- `RequestPublicRequestKey { roomId, encryptionTypes }` — sender → receiver. The receiver answers with public halves the sender will encrypt against.
- `SendPublicRequestKey <bundle>` — receiver → sender. Carries the McEliece public key (~1.3 MB) on high tiers — this is why the gateway's `maxHttpBufferSize` is 16 MB.
- `KeygenProgress <event>` — receiver → sender, used purely for progress UI on the sender's side (so a 9 s McEliece keygen doesn't freeze the progress bar).

### Payload

- `SendStarted { roomId, encryptionDuration, estimatedMs }` — sender → receivers, syncs the timer card.
- `SendRoom { roomId, data: string }` — relay fallback. **Capped at 3 MB on the wire**, server-enforced (see [size-limits.md](size-limits.md)).

### Status broadcast

- `RoomState { participantCount, hasSender, receiverCount }` — broadcast on every join/leave/create/disconnect. Drives the green/orange dots in both UIs.

## Disconnect handling

`socket.on('disconnect', ...)` does two things:

1. If the disconnecting socket is a *receiver* in any rooms → remove it from `receiverIds` and broadcast `RoomState` so the sender's UI updates. Emit `UserDisconnected { role: 'receiver' }` so the sender's WebRTC code can close the data channel.
2. If the disconnecting socket is a *sender* → emit `UserDisconnected { role: 'sender' }` to the room and emit `LeaveRoom` to all receivers (forces them out of the socket.io channel; their UI flips to `'sender-missing'`). The room is removed from `activeRooms`.

A page refresh on the sender side is treated like a fresh connection — the new socket has a different `socket.id`, so the old room (with the dead `senderId`) is evicted by `CreateRoom`'s ghost-cleanup. The Dilithium signing key survives the refresh via `sessionStorage`, so the fingerprint in the URL stays valid.

## Room-state UI

| `RoomState` snapshot | Sender UI | Receiver UI |
| --- | --- | --- |
| `hasSender=false, count=0` | (sender wouldn't see this — they are the sender) | "Sender offline" badge, status `'sender-missing'`. |
| `hasSender=true, count=1` | "Waiting for receiver to open the link", peer status `'waiting'`. | (receiver wouldn't see this — they are the receiver) |
| `hasSender=true, count=2` | "Receiver joined — establishing direct connection". | "Connected — waiting for the sender to hit Send" or further if SendStarted fired. |
| `hasSender=true, count>2` | "N receivers online" badge. Each receiver gets its own data channel. | Same as above per-receiver. |

The server allows multiple receivers per room. The sender's data-channel state targets only the most recently connected receiver (the `UserConnected` handler creates a fresh `RTCPeerConnection`); earlier receivers fall through to the relay path. This is a v1 limitation — multi-receiver fanout would require parallel peer connections on the sender side.

## Size-cap enforcement

The relay handler is the only place server-side that touches payload bytes:

```ts
@SubscribeMessage(SocketEventTypes.SendRoom)
onSendRoom(@MessageBody('roomId') roomId, @MessageBody('data') data: string, ...) {
  if (typeof data !== 'string') throw 'BadRequest';
  if (Buffer.byteLength(data, 'utf8') > RELAY_WIRE_MAX_BYTES) {
    console.warn(...);
    throw 'PayloadTooLarge';
  }
  this.server.to(roomId).except(client.id).emit(SocketEventTypes.SendRoom, data);
}
```

No other handler size-checks because no other handler relays a user-controlled payload. `SendPublicRequestKey` carries a fixed-shape bundle of public keys; the largest member is the McEliece public key at ≈1.3 MB, well below the 16 MB engine.io ceiling.

## Authorization

`getCurrentUserRoom(client)` matches the socket id against either `senderId` or `receiverIds`. Every handler that mutates state or relays a payload checks this and throws `Unauthorized` if the socket is not a member. There is no token-based auth — membership is derived from the socket connection itself, gated by the share URL (which carries the room id and optionally a one-time code).

## Abuse control

The relay is a small, stateful in-memory service, so the threat model is *resource exhaustion* rather than data theft. Defences are layered, all coordinated by [`AbuseControlService`](../backend/src/gateway/abuse-control.service.ts) and configured in [`backend/src/constants/abuse.ts`](../backend/src/constants/abuse.ts):

| Defence | Where | Default |
| --- | --- | --- |
| Per-IP simultaneous-connection cap | engine.io middleware (`io.use`) — rejected before a `Socket` is attached | 25 |
| Per-IP active-room cap (as sender) | `CreateRoom` handler | 5 |
| Global active-room cap | `CreateRoom` handler | 5,000 |
| Per-room one-time-code cap | `CreateRoomCode` handler | 50 |
| Per-event token-bucket rate limit | every `@SubscribeMessage` handler | per-event (see `EVENT_LIMITS`) |
| Idle-room TTL | background sweeper | 30 min since last activity |
| Max-lifetime TTL | background sweeper | 6 h since `createdAt` |
| Orphan reclaim | background sweeper | sender disconnected and no receivers |
| Engine.io frame size | gateway decorator | 16 MB |
| Relay payload size | `SendRoom` handler | 3 MB (see [size-limits.md](size-limits.md)) |

### Token-bucket rate limits

Each event has its own bucket keyed by `socket.id|event`. Buckets are shaped to the legitimate traffic of that event:

- `CreateRoom`: small burst, slow refill — a real user creates one room and rarely retries.
- `CreateRoomCode`, `RequestPublicRequestKey`, `SendPublicRequestKey`, `SendRoom`, `SendStarted`, `WebRtcOffer`/`WebRtcAnswer`: small bursts (3–10), slow refill (0.2–1/s).
- `KeygenProgress`, `WebRtcIceCandidate`: chatty by design — capacity 200, refill 50/s.

Throttled events are dropped silently with a server-side warn log; only the relay path (`SendRoom`) escalates to a `429 Too Many Requests` exception so a tampered client can't just retry the same big payload silently.

### Background sweeper

A `setInterval` (every 30 s, `unref`'d so it never blocks shutdown) walks `activeRooms` and reclaims any whose state matches one of the conditions above. Reclaim emits `UserDisconnected{role:'sender'}` and `LeaveRoom` to the channel so still-attached clients flip to their `'sender-missing'` UI just as if the sender had hit close.

All room destruction — disconnect, `CreateRoom` ghost-evict, sweeper — funnels through a single `destroyRoom(room)` so `AbuseControlService.noteRoomDestroyed(room.creatorIp)` is always called and the per-IP counter cannot drift positive.

### IP attribution

`AbuseControlService.ipOf(socket)` returns `socket.handshake.address` by default. When the relay is deployed behind a trusted reverse proxy (IIS, nginx) set `TRUST_PROXY=true` in the backend env to honour the first hop of `X-Forwarded-For`. Without that flag the header is ignored to prevent header-spoofed cap evasion.
