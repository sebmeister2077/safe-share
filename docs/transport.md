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
- The receiver or sender disabled WebRTC (some hardened browser profiles). Both room pages detect this (`utils/browserSupport.ts`), skip peer creation and say that only text works.

In all these cases text goes over the relay path and the receiver shows the same UI — the only difference is the “Direct peer-to-peer” / “Server relay” label on the sender's progress card. **Files cannot be sent** (the relay is text-only), which is what a TURN server would fix.

## Planned: TURN relay

Not implemented; documented for a future change. TURN is a relay that WebRTC falls back to on its own when STUN can't open a direct path. It forwards the DTLS-encrypted data channel, so like the socket relay it only ever sees ciphertext (our cascade sits inside DTLS). It would make file transfers work on the networks above, and would be the basis for the deferred "relay only" mode (`iceTransportPolicy: 'relay'` hides each peer's IP from the other).

Suggested design with **Cloudflare Realtime TURN** (Cloudflare already fronts the site and runs our STUN, so no new party learns users' IPs; pay-per-GB after a free allowance):

1. Create a TURN key once (dashboard → Realtime → TURN Server). Store its id/secret as Fly secrets `TURN_KEY_ID` / `TURN_KEY_API_TOKEN` — never in the client.
2. Backend: a rate-limited socket event or HTTP endpoint, only for sockets admitted to a room, that calls `POST https://rtc.live.cloudflare.com/v1/turn/keys/$TURN_KEY_ID/credentials/generate-ice-servers` with `Authorization: Bearer $TURN_KEY_API_TOKEN` and `{"ttl": <room lifetime, ≤ 6 h>}`, and returns the `iceServers` array. Short TTLs limit what a leaked credential is worth; gating on room admission stops strangers from burning our bandwidth.
3. Client: `webrtc.ts` builds `RTCPeerConnection` with those `iceServers` instead of the static `RTC_CONFIG`, falling back to STUN-only if the request fails.
4. No CSP change is needed (CSP doesn't govern ICE servers). Update `/privacy` (TURN sees IPs and traffic volume), `docs/security-model.md` known gap 6, and `TODOS.md`.

Alternatives: self-hosted coturn with the shared-secret ("TURN REST API") credential scheme — no per-GB fees, but another server to run — or Twilio Network Traversal.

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
