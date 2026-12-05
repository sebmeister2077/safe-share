# File flow

WebRTC-only. The relay path does not carry files (see [transport.md](transport.md) for the rationale).

## Preconditions

1. `peerStatus.value === 'p2p-ready'` — the data channel must be open before the file picker is enabled.
2. `file.size <= FILE_MAX_BYTES` (100 MB).

The UI disables the **File** mode toggle when the channel is not open and surfaces the explanation copy.

## Sequence

```mermaid
sequenceDiagram
    autonumber
    actor S as Sender browser
    actor R as Receiver browser

    Note over S,R: WebRTC handshake completed in advance (see text-flow)

    S->>S: User picks file, clicks Send
    S->>R: SendStarted(estimatedMs)  via socket
    Note over S,R: Cascade keygen handshake (same as text path)

    S->>S: file.arrayBuffer() → Uint8Array
    S->>S: encryptMultipleTimes (cascade)
    S->>S: ciphertextSha256 = SHA-256(ciphertext)
    S->>S: packForWire(meta, signer)

    S->>R: data channel: { kind:'file-meta', wire }

    loop For each 64 KB chunk
        S->>S: waitForDrain(channel) if bufferedAmount > 4 MB
        S->>R: data channel: ArrayBuffer [u32 idx | bytes]
    end

    S->>S: packForWire({ ciphertextSha256, totalChunks }, signer)
    S->>R: data channel: { kind:'file-end', wire }

    R->>R: Verify file-end signature
    R->>R: Concat chunks → ciphertext
    R->>R: SHA-256 check vs meta.ciphertextSha256
    R->>R: dencryptMultipleData (reverse cascade)
    R->>R: Blob + URL.createObjectURL → "Save" anchor
```

## Sender side

[`client/src/routes/share/[roomId]/index.tsx`](../client/src/routes/share/%5BroomId%5D/index.tsx) `handleSendContentsSubmit$`:

1. **Validate**:
   - `peerStatus.value !== 'waiting'`
   - `shareMode.value === 'file' && fileStore.file !== null`
   - `file.size <= FILE_MAX_BYTES`
   - `socketStore.channel?.readyState === 'open'` — file mode requires P2P, no relay fallback.
2. **Read**: `plaintextBytes = new Uint8Array(await new Blob([encodeFileHeader({ name, mime }), file]).arrayBuffer())`. The header (`u32 length ‖ JSON { v: 1, name, mime }`) puts the file's name and type **inside** the cascade. Blob concatenation builds the buffer in one allocation.
3. **Cascade**: same `encryptMultipleTimes` call as the text path, after the KEM self-test (see [encryption-cascade.md](encryption-cascade.md#pre-send-self-test)). Returns `{ encryptedData, otherReturned }` where `otherReturned` is the per-layer descriptor list.
4. **Free plaintext**: immediately overwrite `plaintextBytes = new Uint8Array(0)` so the 100 MB plaintext can be GC'd while we still hold the ciphertext. Halves peak RAM.
5. **Hash**: `ciphertextSha256 = await sha256Hex(ciphertext)` — hex-encoded, embedded in the signed `file-meta` for end-to-end integrity.
6. **Meta envelope** (transport fields only; name and type are encrypted):
   ```ts
   const meta: FileMeta = {
     ciphertextBytes, totalChunks,
     ciphertextSha256, layers: result.otherReturned,
   };
   const wire = await packForWire(packMetadataAsPayload(meta), signer, wireContext);
   channel.send(packFileMetaEnvelope(wire));   // { kind:'file-meta', wire }
   ```
7. **Chunk loop**:
   ```ts
   for (let i = 0; i < totalChunks; i++) {
     const slice = ciphertext.subarray(i*64*1024, (i+1)*64*1024);
     const frame = new Uint8Array(4 + slice.byteLength);
     new DataView(frame.buffer).setUint32(0, i, true);  // little-endian chunk index
     frame.set(slice, 4);
     await waitForDrain(channel);                       // backpressure
     channel.send(frame.buffer);
   }
   ```
8. **End envelope**: another signed envelope carrying just `{ ciphertextSha256, totalChunks }`. Tells the receiver "all bytes are sent, verify and finalize".

## Receiver side

[`client/src/routes/receive/[roomId]/index.tsx`](../client/src/routes/receive/%5BroomId%5D/index.tsx):

```ts
createReceiverPeer(socket, roomId, {
  onJson:   handleEnvelope,    // { kind, wire }
  onBinary: handleBinary,      // ArrayBuffer chunks
});
```

### `handleEnvelope`

- `parseEnvelope(raw)` returns the discriminated union or `null`.
- `null` → treat as a legacy text payload (relay fallback).
- `kind: 'text'` → existing `handleIncoming` path.
- `kind: 'file-meta'`:
  - `unpackFromWire(wire, expectedFingerprintBytes)` verifies signature + fingerprint, exactly like text.
  - `validateFileMeta` (in [`payload.ts`](../client/src/utils/transport/payload.ts)) rejects metadata whose `ciphertextBytes` exceeds `FILE_MAX_CIPHERTEXT_BYTES` (2 × `FILE_MAX_BYTES`), whose `totalChunks` doesn't equal `ceil(ciphertextBytes / FILE_CHUNK_BYTES)`, or whose digest/sizes are malformed. It keeps only those transport fields.
  - Allocate `chunks: Uint8Array[](totalChunks)` and store `meta`.
  - Flip `status.value = 'receiving-file'`.
- `kind: 'file-end'`:
  - Re-verify signature.
  - Call `finalizeFile()` (below).

### `handleBinary`

- First 4 bytes (LE uint32) → chunk index.
- Reject if no `meta` is present, the index is out of range or already filled, or the chunk isn't exactly `expectedChunkLength(meta, index)` bytes (full chunks except a remainder-sized last one).
- All data-channel frames (JSON envelopes and binary chunks) go through one ordered queue, so chunks can't overtake the async signature check on `file-meta` and get dropped.
- Store `chunks[index] = new Uint8Array(buffer, 4)` and increment `received`.
- The progress bar reads `received / totalChunks`.

### `finalizeFile`

1. Walk `chunks[0..totalChunks-1]` — if any slot is empty, the transfer is incomplete (channel dropped mid-send). Surface error and discard.
2. Concat into `ciphertext: Uint8Array(meta.ciphertextBytes)`.
3. **Drop chunk references** — the array can be 100 MB; GC needs the references to be cleared.
4. `digest = sha256Hex(ciphertext)`. If `digest !== meta.ciphertextSha256` → status `'rejected'`, no Blob is created.
5. `dencryptMultipleData(ciphertext, decryptOptions)` reverses the cascade using the receiver-side private keys (same path as text).
6. `decodeFilePlaintext(decrypted)` splits off the encrypted header, sanitizes `name` (no path separators or control characters) and returns the file bytes as a view (no copy). A plaintext without a valid header (for example from an older sender) is refused.
7. `Blob([data], { type: 'application/octet-stream' })` → `URL.createObjectURL(blob)` → render a `<a download={name}>Save</a>` anchor styled as a primary button. The sender's `mime` is only displayed, never used for the Blob: a blob URL inherits the app's origin, so an HTML/SVG file opened from it could otherwise run script in the page.
8. The receiver's private keys are discarded after decryption; every Send requests a fresh set.

## Memory profile

| Stage | Sender peak | Receiver peak |
| --- | --- | --- |
| Read file | 100 MB plaintext | — |
| After cascade | 100 MB plaintext + ~150 MB ciphertext (~250 MB peak before mitigation) | — |
| After plaintext drop | ~150 MB ciphertext | grows as chunks arrive |
| Mid-receive | ~150 MB on sender (still chunking) | ~150 MB cumulative chunks |
| After concat | sender done — ciphertext can be released next GC | ~150 MB ciphertext |
| After decrypt | — | 100 MB Blob |
| After Discard | — | 0 (object URL revoked) |

A 100 MB file therefore peaks around 200 MB on the sender (with the plaintext drop) and around 250 MB on the receiver (concat + decrypt + Blob coexist briefly). This is the upper limit for safe operation on mobile devices and is the reason `FILE_MAX_BYTES = 100 MB`.

## Threat model

| Attacker capability | What protects | What does not |
| --- | --- | --- |
| Passive eavesdropper on the wire | TLS + DTLS hide the bytes; the cascade is end-to-end PQ and also covers the file's name and type. | The ciphertext size, chunk count and timing are visible to anyone who can see the data channel — see "File metadata" below. |
| Active MITM swapping data-channel frames | Multi-algorithm signatures on `file-meta` + `file-end` (signer set pinned to URL/OOB fingerprint) catch any swap. SHA-256 of ciphertext catches per-chunk tampering. | If the user shares the URL through the same channel an attacker controls, both URL and fingerprint can be swapped — that is what the OOB numeric/alpha mode is for. |
| Server operator | Sees only DTLS encapsulation on the data channel; cannot read or tamper. Relay path is text-only and capped at 3 MB. | If the server cooperates with an active MITM, signaling can swap WebRTC offer/answer; the OOB fingerprint mode is the only defense (compact mode trusts the URL channel). |
| Replay | `signedMessage` includes the full inner payload; sending a stale envelope to the same receiver decrypts back to whatever the sender originally sent. There is no per-message nonce keyed to a session. | Replay of the same payload is not currently detected. Out of scope for v1. |

### File metadata

The file's name and MIME type are encrypted: they travel in a header at the front of the cascade plaintext, so they are as protected as the file itself. The receiver only learns them after decrypting; while chunks arrive it shows the ciphertext size only.

The signed `file-meta` envelope carries only what the receiver needs before decrypting: `ciphertextBytes`, `totalChunks`, `ciphertextSha256` and the layer descriptors. It is protected by DTLS alone, which a server that tampers with the WebRTC signalling can strip, and DTLS key exchange is classical. So treat the file **size** (within the fixed per-layer overhead), and the transfer's timing, as visible to the server and to anyone who later breaks DTLS. Padding to size buckets would hide the size; it isn't implemented.

The header format is `u32 big-endian length ‖ UTF-8 JSON { v: 1, name, mime }`, capped at 4 KB. Changing it breaks transfers between clients on different builds (the receiver refuses unknown formats).
