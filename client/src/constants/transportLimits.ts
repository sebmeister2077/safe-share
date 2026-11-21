// Hard limits for the two transports. Kept in sync (by hand) with
// `backend/src/constants/transportLimits.ts`.
//
// Why these numbers (relay):
//  * Backend gateway sets `maxHttpBufferSize = 16 MB` so the McEliece public
//    key bundle on `SendPublicRequestKey` (≈1.3 MB raw) and any signed
//    cascade ciphertext both fit. Anything above that is silently dropped by
//    engine.io with no error event — see `/memories/repo/perf-notes.md`.
//  * Cascade ciphertext grows over plaintext (each KEM layer adds an IV +
//    ciphertext header, ~1.5× plaintext in the worst tier), JSON+base64
//    inflates ~1.4×, and the Dilithium signature envelope adds another fixed
//    chunk. 1 MB of plaintext therefore stays well under a 3 MB wire cap and
//    leaves ~13 MB of headroom for the public-key exchange.
//  * 1 MB also happens to be roughly the size of a long technical document
//    or a small image — past that, users should use the WebRTC file path.

export const RELAY_PLAINTEXT_MAX_BYTES = 1 * 1024 * 1024;
export const RELAY_WIRE_MAX_BYTES = 3 * 1024 * 1024;

// File transfer (WebRTC data-channel only).
export const FILE_MAX_BYTES = 100 * 1024 * 1024;
// Upper bound for the cascade ciphertext of a file. Layers add headers and
// attached signatures (worst tier ≈1.5× plaintext); anything larger is
// rejected before the receiver allocates memory for it.
export const FILE_MAX_CIPHERTEXT_BYTES = FILE_MAX_BYTES * 2;
// 64 KB stays under the 256 KB per-message ceiling some browsers apply on
// SCTP and avoids fragmentation jitter on slower links.
export const FILE_CHUNK_BYTES = 64 * 1024;
// Pause sender chunking once the data channel has more than this much queued.
export const DATA_CHANNEL_BUFFER_HIGH_WATERMARK = 4 * 1024 * 1024;
// Resume threshold — must be below the high-watermark.
export const DATA_CHANNEL_BUFFER_LOW_WATERMARK = 1 * 1024 * 1024;

export function formatBytes(n: number): string {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
