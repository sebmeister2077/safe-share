# Text flow

End-to-end walkthrough of the text path. File path is in [file-flow.md](file-flow.md).

## Sequence

```mermaid
sequenceDiagram
    autonumber
    actor S as Sender browser
    participant G as NestJS gateway
    actor R as Receiver browser

    S->>G: CreateRoom(roomId)
    S->>G: CreateRoomCode(roomId, code)
    S->>G: JoinRoom(roomId)
    Note over S,G: Sender mints one signing keypair per scheme in its auth tier, derives fingerprint over all of them

    R->>G: JoinRoom(roomId, code)
    G->>S: UserConnected(receiverId)
    G->>R: RoomState(hasSender=true)

    S->>G: WebRtcOffer(to=receiverId)
    G->>R: WebRtcOffer
    R->>G: WebRtcAnswer
    G->>S: WebRtcAnswer(from=receiverId)
    Note over S,R: ICE trickle, RTCDataChannel opens

    S->>S: User picks tier, types text, clicks Send
    S->>G: SendStarted(estimatedMs)
    G->>R: SendStarted

    S->>G: RequestPublicRequestKey(types, nonce)
    G->>R: RequestPublicRequestKey
    R->>R: prepareKeygens (per type)
    R-->>G: KeygenProgress (×N, relayed to S for UI)
    R->>G: SendPublicRequestKey(keys, mac)
    G->>S: SendPublicRequestKey(keys, mac, from)
    S->>S: verify MAC with #k secret (drop forgeries)

    S->>S: encryptMultipleTimes (cascade)
    S->>S: packForWire (every signer signs, bound to roomId + keys digest)

    alt RTCDataChannel open
        S->>R: data channel: { kind:'text', wire }
    else relay fallback
        S->>G: SendRoom(roomId, data)
        G->>R: SendRoom(data)
    end

    R->>R: parseEnvelope → unpackFromWire (verify fingerprint + every signature)
    R->>R: dencryptMultipleData (reverse cascade)
    R->>R: TextDecoder.decode → render in <pre>
```

## Step-by-step

### 1. Room setup

[`client/src/routes/share/[roomId]/index.tsx`](../client/src/routes/share/%5BroomId%5D/index.tsx) `useVisibleTask$`:

1. Connect to the server (`socket.io-client`).
2. Listen for `RoomState`, `UserConnected`, `UserDisconnected` **before** any emit.
3. Eagerly build the signing identity: one keypair per scheme in the chosen authentication tier (Dilithium, Falcon and MAYO by default; see [signing-and-fingerprint.md](signing-and-fingerprint.md)). Keys and tier persist in `sessionStorage` keyed by `roomId`, and the fingerprint is derived over every signer's public key. Refreshing the page reuses them so URLs stay valid.
4. Load or create the per-room share session in `sessionStorage`: a join `code` (valid 5 min, rotated automatically) and a 32-byte link secret.
5. Emit `CreateRoom`, `CreateRoomCode`, then `JoinRoom`.

The share link is `/receive/<roomId>?code=<code>[&fp=…|&fp-mode=…]#k=<secret>`. The fragment is never sent to any server.

The receiver does the symmetric setup in [`client/src/routes/receive/[roomId]/index.tsx`](../client/src/routes/receive/%5BroomId%5D/index.tsx). It does **not** mint signing keys — verification keys travel inside the envelope, not separately. The receiver only needs the sender's fingerprint, read from the URL (`fp=`) or typed in OOB (`fp-mode=numeric|alpha`). It fails closed: a damaged `fp`, unknown `fp-mode`, or missing `code`/`#k` stops the page before connecting, and an expired or invalid code (`JoinRejected`) shows "link expired".

### 2. WebRTC handshake

On every `UserConnected(receiverId)` the sender calls `createSenderPeer(socket, roomId, receiverId, onOpen)`, which builds an `RTCPeerConnection` for that receiver only, creates a data channel (`label: 'secure-transfer'`), and emits `webrtc-offer` addressed to it. Answers and candidates from other sockets are ignored. The receiver listens for `webrtc-offer`, replies with `webrtc-answer`. ICE candidates trickle through `webrtc-ice-candidate`. When the channel transitions to `open`, the sender flips `peerStatus.value = 'p2p-ready'`.

If the channel doesn't open within 12 seconds, the UI flips to the `'relay'` label. The `readyState` check at send time is what actually picks the transport, not the label.

### 3. SendStarted broadcast

When the user clicks **Send**, the sender emits `SendStarted` with the estimated ms for this tier+size. The server relays it to receivers, which mirror the timer card.

### 4. Receiver-side keygen

Every cascade layer is a KEM that needs a recipient public key. The sender emits `RequestPublicRequestKey(types, nonce)`; the server forwards to the receiver. The receiver runs [`prepareKeygens`](../client/src/utils/encryption/prepareKeyGens.ts) for each requested type (Kyber, ML-KEM, NTRU Prime, NTRU-HPS, FrodoKEM, plus HQC and McEliece on higher tiers) and stores the private halves in a `Record<EncryptionTypes, ...>` it never sends.

While that runs, the receiver pumps `KeygenProgress` events to the sender so its progress bar advances per keypair completion (Classic McEliece keygen is the dominant cost — see `/memories/repo/perf-notes.md`).

The public halves come back as a single `SendPublicRequestKey { keys, mac }` emit, where `mac` is HMAC-SHA256 (keyed by the link's `#k` secret) over the room id, nonce and keys — see [`receiverAuth.ts`](../client/src/utils/encryption/receiverAuth.ts). The sender drops any response whose MAC fails and encrypts only to the first authenticated bundle; at send time it uses that receiver's data channel. McEliece's public key is ~1.3 MB raw — close to socket.io's stock 1 MB limit, which is why the gateway sets `maxHttpBufferSize = 16 MB`.

### 5. Cascade encryption

[`encryptMultipleTimes`](../client/src/utils/encryption/encryptData.ts) runs each layer in declared order:

```
plaintext  →  Layer 1 (NTRU Prime)  →  Layer 2 (Kyber)  →  Layer 3 (FrodoKEM)  →  …  →  ciphertext
```

Each layer wraps the previous output, so the final ciphertext is decryptable only by stacking the receiver's private keys in reverse. The cascade also returns a `layers` array with per-layer descriptors (IV, KEM ciphertext, etc.) the receiver needs.

### 6. Sign + serialize

`packForWire(payload, identity, { roomId, keysDigest }, onSign)`:

1. `serializePayload` — JSON-stringifies the payload, encoding every `Uint8Array` as `{ __bin: <base64> }` (chunked at 32 KB to avoid call-stack overflow on `String.fromCharCode(...)`).
2. Wrap it with its context `{ v: 1, roomId, keysDigest, payload }` (`keysDigest` is the SHA-256 of the receiver key bundle used), so a signature cannot be replayed into another room or onto another receiver.
3. Sign those bytes with **every** key in the identity (detached signatures) and wrap as `{ signed: true, v: 2, signers, message, signatures }`. `onSign` advances the progress bar per signature (SPHINCS+ takes ~14 s). Signing is mandatory; the share link is only offered once the signing keys exist, and a receiver rejects anything unsigned as `'downgrade'`.

### 7. Send

```ts
if (channel?.readyState === 'open') {
  channel.send(packTextEnvelope(serialized));         // { kind:'text', wire }
} else {
  if (wireBytes > RELAY_WIRE_MAX_BYTES) abort();
  socket.emit('send-room', { roomId, data: serialized });
}
```

The relay path emits the raw `serialized` string (no envelope tag) — that keeps backwards compatibility with the demux on the receiver, which falls back to "treat as legacy text payload" if `parseEnvelope` returns `null`.

### 8. Receiver demux

The receiver listens for two sources:

- `socket.on('send-room', handleIncoming)` — relay frames.
- `createReceiverPeer(..., { onJson: handleEnvelope, onBinary: handleBinary })` — data channel frames. `handleEnvelope` parses the `{ kind, wire }` JSON and dispatches; the legacy/relay path goes through `handleIncoming` directly.

### 9. Verify + decrypt + render

`unpackFromWire(serialized, expectedFingerprintBytes, { roomId, keysDigest })`:

- If `expectedFingerprintBytes` is set, the wire **must** be signed. Falls back to `{ ok: false, reason: 'downgrade' }` otherwise.
- The fingerprint of the envelope's signer set must match the URL/OOB fingerprint (16 bytes for `compact`, 8 for `numeric`, 10 for `alpha` — comparison is over the leading bytes only). Dropping a signer changes it.
- Every signer's detached signature over `message` must verify; any failure returns `'signature-invalid'`.
- The inner context must match this room (`'wrong-room'`) and the keys this receiver handed out (`'wrong-recipient'`).

On success, `buildDecryptOptions` + `dencryptMultipleData` reverse the cascade using the stored private keys and `TextDecoder` produces the plaintext. The UI flips to `status === 'received'`, shows the text in a `<pre>` and lists the signature schemes that verified.

## Failure modes

| Receiver outcome | Most likely cause |
| --- | --- |
| `'downgrade'` | Payload was unsigned — senders always sign, so this is a forgery attempt. |
| `'fingerprint-mismatch'` | Sender's signer set changed (new authentication tier, or lost session storage) without re-sharing the URL, a signer was stripped, or active MITM. |
| `'signature-invalid'` | Payload was tampered with on the wire (at least one signature fails). |
| `'malformed'` | JSON parse failure — usually a corrupt relay frame. |
| `'wrong-room'` | Payload was signed for a different room. |
| `'wrong-recipient'` | Payload was encrypted to another receiver's keys (e.g. several receivers in one room). |
| `'integrity-mismatch'` | (File path only) ciphertext SHA-256 didn't match meta. |
