# Room lifecycle

The server is a thin coordinator. It tracks who is in each room, brokers the WebRTC handshake, and (within the size cap) can relay payloads when WebRTC fails. It never sees plaintext.

## Server state

[`backend/src/gateway/gateway.ts`](../backend/src/gateway/gateway.ts) keeps an in-memory `activeRooms: Room[]`:

```ts
type Room = {
  id: string;
  senderId: string;        // socket.id of the sender
  receiverIds: Set<string>;
  validCodes: Set<string>; // join codes; each expires after codeCleanupTime (5 min)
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

- `CreateRoom { roomId, useOneTimeCodes }` — sender creates the room. The handler evicts any ghost room with a dead sender id, claims the channel, and adopts sockets still in the channel (only receivers that already redeemed a valid code, e.g. before a sender reload, can be there).
- `JoinRoom { roomId, code }` — receivers must present a currently valid `code`; otherwise the server replies `JoinRejected { reason: 'invalid-code' }` and the socket never enters the room channel. A receiver that opens the URL **before** the sender has created the room is parked outside the channel (`'sender-missing'`) and admitted or rejected as soon as the sender registers its code. The sender re-joining its own room needs no code.
- `LeaveRoom` — explicit leave. Implicit leave on disconnect is in `socket.on('disconnect')`.
- `CreateRoomCode { roomId, code, ttlMs? }` — sender-only; registers a join code. Codes expire after `room.codeCleanupTime` (5 min), or after `ttlMs` if smaller (a reloaded sender re-registering its existing code). The share page rotates to a fresh code and link when the old one expires. With `useOneTimeCodes` a code is also consumed on first use.

### Signaling

- `WebRtcOffer { to, offer }` — sender → one receiver of the sender's room (`to` must be in `receiverIds`).
- `WebRtcAnswer { answer }` — receiver → sender; the server adds `from: <receiver socket id>`.
- `WebRtcIceCandidate { to?, candidate }` — sender → the addressed receiver, or receiver → sender (tagged with `from`).

### Cascade key exchange

- `RequestPublicRequestKey { encryptionTypes, nonce }` — sender → receivers. The receiver answers with public halves the sender will encrypt against.
- `SendPublicRequestKey { keys, mac }` — receiver → sender; the server adds `from`. `mac` is an HMAC-SHA256 over the room id, the sender's nonce and the key bundle, keyed by the secret in the share link's `#k=` fragment (which never reaches the server). The sender ignores any bundle whose MAC fails, so neither the server nor someone who only knows the room id can substitute keys. Carries the McEliece public key (~1.3 MB) on high tiers — this is why the gateway's `maxHttpBufferSize` is 16 MB.
- `KeygenProgress <event>` — receiver → sender, used purely for progress UI on the sender's side (so a 9 s McEliece keygen doesn't freeze the progress bar).

### Payload

- `SendStarted { encryptionDuration, estimatedMs, content }` — sender → receivers, syncs the timer card. `content` (`text`/`file`) is only counted for usage totals and is not relayed.
- `SendCompleted { content, route }` — sender → server only, after a successful send; `route` is `p2p` or `relay`. Counted for [usage totals](development.md#usage-analytics), never relayed.
- `SendRoom { data: string }` — relay fallback, sender-only. **Capped at 3 MB on the wire**, server-enforced (see [size-limits.md](size-limits.md)).

### Status broadcast

- `RoomState { participantCount, hasSender, receiverCount }` — broadcast on every join/leave/create/disconnect. Drives the green/orange dots in both UIs.

## Disconnect handling

`socket.on('disconnect', ...)` does two things:

1. If the disconnecting socket is a *receiver* in any rooms → remove it from `receiverIds` and broadcast `RoomState` so the sender's UI updates. Emit `UserDisconnected { role: 'receiver' }` so the sender's WebRTC code can close the data channel.
2. If the disconnecting socket is a *sender* → emit `UserDisconnected { role: 'sender' }` to the room and emit `LeaveRoom` to all receivers (forces them out of the socket.io channel; their UI flips to `'sender-missing'`). The room is removed from `activeRooms`.

Both clients use bounded socket.io reconnection (5 attempts). After a reconnect the sender re-emits `CreateRoom`/`CreateRoomCode`/`JoinRoom`; `CreateRoom` adopts receivers still in the channel and re-sends `UserConnected` for each so the sender rebuilds their WebRTC peers. A reconnected receiver re-sends `JoinRoom` with its code (rejected if the code expired meanwhile). While disconnected, the sender's Send button is disabled.

A page refresh on the sender side is treated like a fresh connection — the new socket has a different `socket.id`, so the old room (with the dead `senderId`) is evicted by `CreateRoom`'s ghost-cleanup. The signing keys and authentication tier survive the refresh via `sessionStorage`, so the fingerprint in the URL stays valid.

## Room-state UI

| `RoomState` snapshot | Sender UI | Receiver UI |
| --- | --- | --- |
| `hasSender=false, count=0` | (sender wouldn't see this — they are the sender) | "Sender offline" badge, status `'sender-missing'`. |
| `hasSender=true, count=1` | "Waiting for receiver to open the link", peer status `'waiting'`. | (receiver wouldn't see this — they are the receiver) |
| `hasSender=true, count=2` | "Receiver joined — establishing direct connection". | "Connected — waiting for the sender to hit Send" or further if SendStarted fired. |
| `hasSender=true, count>2` | "N receivers online" badge. Each receiver gets its own data channel. | Same as above per-receiver. |

The server allows multiple receivers per room. The sender keeps one `RTCPeerConnection` per receiver socket and, at send time, uses the channel of the receiver whose key bundle authenticated (`from`); if that channel isn't open the payload falls back to the relay, where it is useless to anyone but that receiver. With three or more participants the share page shows a warning that must be dismissed before sending.

## Size-cap enforcement

The relay handler is the only place server-side that touches payload bytes:

```ts
@SubscribeMessage(SocketEventTypes.SendRoom)
onSendRoom(@MessageBody('data') data: string, ...) {
  const room = this.requireSenderRoom(client);
  if (typeof data !== 'string') throw 'BadRequest';
  if (Buffer.byteLength(data, 'utf8') > RELAY_WIRE_MAX_BYTES) {
    this.logger.warn(...);
    throw 'PayloadTooLarge';
  }
  this.server.to(room.id).except(client.id).emit(SocketEventTypes.SendRoom, data);
}
```

No other handler size-checks because no other handler relays a user-controlled payload. `SendPublicRequestKey` carries a fixed-shape bundle of public keys; the largest member is the McEliece public key at ≈1.3 MB, well below the 16 MB engine.io ceiling.

## Authorization

Relay handlers never trust a client-supplied room id. `requireSenderRoom(client)` / `requireReceiverRoom(client)` resolve the caller's own room and role, and every emit targets that room (or its sender) — so a member of one room cannot inject events into another, and receivers cannot send sender-only events (`SendRoom`, `RequestPublicRequestKey`, `SendStarted`, `SendCompleted`, `SendAborted`, `WebRtcOffer`). Membership itself is gated by the join code in the share URL. Room ids are logged only as a truncated SHA-256 hash.

Browser origins are restricted to `CLIENT_URL` (comma-separated) for both HTTP CORS and WebSocket upgrades (`allowRequest`). If `CLIENT_URL` is unset, any origin is allowed outside production and none in production.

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
- `CreateRoomCode`, `RequestPublicRequestKey`, `SendPublicRequestKey`, `SendRoom`, `SendStarted`, `SendCompleted`, `WebRtcOffer`/`WebRtcAnswer`: small bursts (3–10), slow refill (0.2–1/s).
- `KeygenProgress`, `WebRtcIceCandidate`: chatty by design — capacity 200, refill 50/s.

Throttled events are dropped silently with a server-side warn log; only the relay path (`SendRoom`) escalates to a `429 Too Many Requests` exception so a tampered client can't just retry the same big payload silently.

### Background sweeper

A `setInterval` (every 30 s, `unref`'d so it never blocks shutdown) walks `activeRooms` and reclaims any whose state matches one of the conditions above. Reclaim emits `UserDisconnected{role:'sender'}` and `LeaveRoom` to the channel so still-attached clients flip to their `'sender-missing'` UI just as if the sender had hit close.

All room destruction — disconnect, `CreateRoom` ghost-evict, sweeper — funnels through a single `destroyRoom(room)` so `AbuseControlService.noteRoomDestroyed(room.creatorIp)` is always called and the per-IP counter cannot drift positive.

### IP attribution

`AbuseControlService.ipOf(socket)` returns `socket.handshake.address` by default — which, behind a proxy, is the proxy's address for every client. Set `CLIENT_IP_HEADER` to a header the edge proxy writes and clients cannot inject (production sets `Fly-Client-IP` in `fly.toml`). Alternatively, behind a single trusted reverse proxy (IIS, nginx) set `TRUST_PROXY=true` to use the **right-most** `X-Forwarded-For` entry, the one that proxy appended; entries to its left are client-controlled and ignored to prevent header-spoofed cap evasion.
