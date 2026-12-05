// A serializable, transport-agnostic representation of an encrypted transfer.
// The same string can be sent over a WebRTC data channel or relayed through the
// WebSocket server, so the receiver only needs a single parsing path.

import { FILE_CHUNK_BYTES, FILE_MAX_CIPHERTEXT_BYTES } from '~/constants/transportLimits';
import { EncryptionTypes, getTextForEncriptionType, isSignatureAlgorithm, type SignatureAlgorithm } from '~/enums/encryptionTypes';
import { type EncryptionDuration } from '~/enums/encryptionDuration';
import {
    type SignerKey,
    signatureBehaves,
    signDetached,
    verifierRejectsAlteredMessage,
    verifyDetached,
} from '~/utils/encryption/signatures';

export type WirePayload = {
    encryptedData: Uint8Array;
    layers: Array<Record<string, unknown>>;
};

// The sender's identity for a room: one keypair per selected signature scheme.
export type SigningIdentity = SignerKey[];
export type SignerPublicKey = { type: SignatureAlgorithm; publicKey: Uint8Array };

function toBase64(bytes: Uint8Array): string {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

export function toBase64Url(bytes: Uint8Array): string {
    return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(value: string): Uint8Array {
    const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (b64.length % 4)) % 4;
    return fromBase64(b64 + '='.repeat(padLen));
}

// Serializes a payload to a JSON string, encoding every binary value as base64
// so the format survives both transports unchanged.
export function serializePayload(payload: WirePayload): string {
    return JSON.stringify(payload, (_key, value) => {
        if (value instanceof Uint8Array) return { __bin: toBase64(value) };
        if (value instanceof ArrayBuffer) return { __bin: toBase64(new Uint8Array(value)) };
        return value;
    });
}

export function deserializePayload(serialized: string): WirePayload {
    return JSON.parse(serialized, (_key, value) => {
        if (value && typeof value === 'object' && typeof (value as { __bin?: unknown }).__bin === 'string') {
            return fromBase64((value as { __bin: string }).__bin);
        }
        return value;
    });
}

const IDENTITY_LABEL = new TextEncoder().encode('safe-file-share/signing-identity/v1');

// Canonical, order-independent encoding of every signer's type and public key.
// The fingerprint commits to the whole set, so a signer cannot be dropped or
// swapped without changing it.
function encodeIdentity(signers: SignerPublicKey[]): Uint8Array {
    const sorted = [...signers].sort((a, b) => a.type - b.type);
    const size = IDENTITY_LABEL.length + 1 + sorted.reduce((sum, s) => sum + 5 + s.publicKey.length, 0);
    const out = new Uint8Array(size);
    const view = new DataView(out.buffer);
    out.set(IDENTITY_LABEL, 0);
    let offset = IDENTITY_LABEL.length;
    out[offset++] = sorted.length;
    for (const signer of sorted) {
        out[offset++] = signer.type;
        view.setUint32(offset, signer.publicKey.length);
        offset += 4;
        out.set(signer.publicKey, offset);
        offset += signer.publicKey.length;
    }
    return out;
}

// 16-byte SHA-256 prefix is enough to uniquely identify a signing identity
// for OOB comparison while keeping the URL short. The raw bytes let callers
// render it as digits or Crockford base32 too.
export async function fingerprintBytesForIdentity(signers: SignerPublicKey[]): Promise<Uint8Array> {
    const digest = await crypto.subtle.digest('SHA-256', encodeIdentity(signers) as BufferSource);
    return new Uint8Array(digest).slice(0, 16);
}

export async function fingerprintForIdentity(signers: SignerPublicKey[]): Promise<string> {
    return toBase64Url(await fingerprintBytesForIdentity(signers));
}

// Reverses the base64url canonical fingerprint (the form used in the URL) back
// to its raw bytes so the receive page can re-render it in any display format.
export function fingerprintBytesFromCompact(compact: string): Uint8Array {
    return fromBase64Url(compact);
}

export type FingerprintFormat = 'compact' | 'numeric' | 'alpha';

// Crockford base32 — digits + uppercase letters minus I, L, O, U. Designed
// for human transcription: case-insensitive, no ambiguous characters.
const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

// 8 bytes / 64 bits — preimage cost 2^64. Padded to 20 digits (max value of
// 2^64-1). Grouped 5-5-5-5 for easier readout.
function bytesToNumeric(bytes: Uint8Array): string {
    let n = 0n;
    for (let i = 0; i < 8; i++) n = (n << 8n) | BigInt(bytes[i] ?? 0);
    return n.toString().padStart(20, '0').replace(/(\d{5})(?=\d)/g, '$1-');
}

// 10 bytes / 80 bits → exactly 16 base32 chars. Grouped 4-4-4-4.
function bytesToAlpha(bytes: Uint8Array): string {
    let bitBuffer = 0;
    let bitCount = 0;
    let out = '';
    for (let i = 0; i < 10; i++) {
        bitBuffer = ((bitBuffer << 8) | (bytes[i] ?? 0)) >>> 0;
        bitCount += 8;
        while (bitCount >= 5) {
            bitCount -= 5;
            out += CROCKFORD_ALPHABET[(bitBuffer >>> bitCount) & 0x1f];
        }
    }
    return out.replace(/(.{4})(?=.)/g, '$1-');
}

export function formatFingerprint(bytes: Uint8Array, format: FingerprintFormat): string {
    switch (format) {
        case 'compact':
            return toBase64Url(bytes);
        case 'numeric':
            return bytesToNumeric(bytes);
        case 'alpha':
            return bytesToAlpha(bytes);
    }
}

// How many bytes of the fingerprint each format actually carries. Numeric
// trades length for digits-only and ends up at 64 bits; alpha keeps 80 bits;
// compact carries the full 128-bit prefix used in the canonical URL form.
export const fingerprintByteLengthByFormat: Record<FingerprintFormat, number> = {
    compact: 16,
    numeric: 8,
    alpha: 10,
};

// Crockford base32 substitutions: I/L → 1, O → 0. U is reserved (skipped on
// encode) but accepted as V on decode for tolerance. Case-insensitive.
const CROCKFORD_DECODE: Record<string, number> = (() => {
    const table: Record<string, number> = {};
    for (let i = 0; i < CROCKFORD_ALPHABET.length; i++) {
        const ch = CROCKFORD_ALPHABET[i];
        table[ch] = i;
        table[ch.toLowerCase()] = i;
    }
    table['I'] = 1; table['i'] = 1;
    table['L'] = 1; table['l'] = 1;
    table['O'] = 0; table['o'] = 0;
    table['U'] = table['V']; table['u'] = table['V'];
    return table;
})();

function numericToBytes(input: string): Uint8Array | null {
    const digits = input.replace(/\D/g, '');
    if (digits.length === 0 || digits.length > 20) return null;
    let n: bigint;
    try {
        n = BigInt(digits);
    } catch {
        return null;
    }
    const max = (1n << 64n) - 1n;
    if (n > max || n < 0n) return null;
    const out = new Uint8Array(8);
    for (let i = 7; i >= 0; i--) {
        out[i] = Number(n & 0xffn);
        n >>= 8n;
    }
    return out;
}

function alphaToBytes(input: string): Uint8Array | null {
    const cleaned = input.replace(/[^0-9A-Za-z]/g, '');
    if (cleaned.length !== 16) return null;
    let bitBuffer = 0;
    let bitCount = 0;
    const out = new Uint8Array(10);
    let written = 0;
    for (const ch of cleaned) {
        const v = CROCKFORD_DECODE[ch];
        if (v === undefined) return null;
        bitBuffer = ((bitBuffer << 5) | v) >>> 0;
        bitCount += 5;
        if (bitCount >= 8) {
            bitCount -= 8;
            if (written >= out.length) return null;
            out[written++] = (bitBuffer >>> bitCount) & 0xff;
        }
    }
    if (written !== out.length) return null;
    return out;
}

// Reverses `formatFingerprint`. Returns the raw bytes a sender's fingerprint
// would have at the given format, or `null` if the input is malformed/wrong
// length. Whitespace, dashes, and (for alpha) Crockford-equivalent characters
// are all tolerated so the user can transcribe by ear.
export function parseFingerprint(input: string, format: FingerprintFormat): Uint8Array | null {
    const trimmed = input.trim();
    if (!trimmed) return null;
    switch (format) {
        case 'compact':
            try {
                const bytes = fromBase64Url(trimmed);
                return bytes.length === 16 ? bytes : null;
            } catch {
                return null;
            }
        case 'numeric':
            return numericToBytes(trimmed);
        case 'alpha':
            return alphaToBytes(trimmed);
    }
}

// Compare an identity's full fingerprint against an expected prefix. The
// expected bytes can be a partial prefix (8 bytes for numeric, 10 for alpha,
// 16 for compact) — the comparison is over the leading bytes only, since the
// shorter forms are deliberate truncations of the same digest.
async function identityMatchesFingerprintPrefix(signers: SignerPublicKey[], expected: Uint8Array): Promise<boolean> {
    const full = await fingerprintBytesForIdentity(signers);
    if (expected.length === 0 || expected.length > full.length) return false;
    for (let i = 0; i < expected.length; i++) {
        if (full[i] !== expected[i]) return false;
    }
    return true;
}

// Persists the sender's signing keys and chosen authentication tier for the
// current room into `sessionStorage`. Without this, every page reload mints
// new keypairs (and therefore a new fingerprint), invalidating any URL the
// user already shared. Keys for every scheme ever selected are kept, so
// switching the tier back restores the earlier fingerprint.
const SIGNING_IDENTITY_PREFIX = 'safe-file-share:signing-identity:';

export type SignerKeyCache = { tier: EncryptionDuration | null; keys: SignerKey[] };

export function loadSignerKeyCache(roomId: string): SignerKeyCache {
    const empty: SignerKeyCache = { tier: null, keys: [] };
    if (typeof sessionStorage === 'undefined') return empty;
    try {
        const raw = sessionStorage.getItem(SIGNING_IDENTITY_PREFIX + roomId);
        if (!raw) return empty;
        const parsed = JSON.parse(raw) as { tier?: number; keys?: { type: number; publicKey: string; privateKey: string }[] };
        const keys = (parsed.keys ?? [])
            .filter((k) => isSignatureAlgorithm(k.type))
            .map((k) => ({ type: k.type as SignatureAlgorithm, publicKey: fromBase64(k.publicKey), privateKey: fromBase64(k.privateKey) }));
        return { tier: typeof parsed.tier === 'number' ? (parsed.tier as EncryptionDuration) : null, keys };
    } catch {
        return empty;
    }
}

export function saveSignerKeyCache(roomId: string, cache: SignerKeyCache): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
        sessionStorage.setItem(
            SIGNING_IDENTITY_PREFIX + roomId,
            JSON.stringify({
                tier: cache.tier,
                keys: cache.keys.map((k) => ({ type: k.type, publicKey: toBase64(k.publicKey), privateKey: toBase64(k.privateKey) })),
            }),
        );
    } catch {
        /* quota or private-mode — fall back to ephemeral identity */
    }
}

// Outer envelope written to the wire. Every transfer is signed by every key
// in the sender's identity (detached signatures over the same `message`
// bytes). The receiver checks that the signer set hashes to the fingerprint
// from the room URL or the out-of-band code and that every signature verifies.
// Unsigned transfers are not supported — without a signature the signalling
// server, which relays the receiver's public keys, could forge a transfer.
type SignedWireEnvelope = {
    signed: true;
    v: 2;
    signers: SignerPublicKey[];
    message: Uint8Array;
    signatures: Uint8Array[];
};

// What a transfer is bound to. Signed together with the payload so a valid
// signature cannot be replayed into another room or onto another receiver.
export type WireContext = { roomId: string; keysDigest: string };
type ContextualInner = { v: 1; roomId: string; keysDigest: string; payload: string };

function wrapInner(payload: WirePayload, context: WireContext): string {
    return JSON.stringify({
        v: 1,
        roomId: context.roomId,
        keysDigest: context.keysDigest,
        payload: serializePayload(payload),
    } satisfies ContextualInner);
}

export async function packForWire(
    payload: WirePayload,
    identity: SigningIdentity,
    context: WireContext,
    onSign?: (type: SignatureAlgorithm, index: number, total: number) => void,
): Promise<string> {
    const message = new TextEncoder().encode(wrapInner(payload, context));
    const signatures: Uint8Array[] = [];
    for (let i = 0; i < identity.length; i++) {
        onSign?.(identity[i].type, i, identity.length);
        const signature = await signDetached(identity[i], message);
        // Fail before anything is sent rather than have the receiver reject it.
        if (!(await signatureBehaves(identity[i].type, signature, message, identity[i].publicKey))) {
            throw new Error(`${getTextForEncriptionType(identity[i].type)} failed its signing self-test; nothing was sent`);
        }
        signatures.push(signature);
    }
    const envelope: SignedWireEnvelope = {
        signed: true,
        v: 2,
        signers: identity.map((k) => ({ type: k.type, publicKey: k.publicKey })),
        message,
        signatures,
    };
    return JSON.stringify(envelope, (_key, value) => {
        if (value instanceof Uint8Array) return { __bin: toBase64(value) };
        return value;
    });
}

export type UnpackedWire =
    | { ok: true; payload: WirePayload; signers: SignatureAlgorithm[] }
    | {
          ok: false;
          reason:
              | 'downgrade'
              | 'fingerprint-mismatch'
              | 'signature-invalid'
              | 'verifier-self-test-failed'
              | 'malformed'
              | 'wrong-room'
              | 'wrong-recipient';
      };

function unwrapInner(inner: string, expected: WireContext): { ok: true; payload: WirePayload } | Extract<UnpackedWire, { ok: false }> {
    let parsed: Partial<ContextualInner>;
    try {
        parsed = JSON.parse(inner);
    } catch {
        return { ok: false, reason: 'malformed' };
    }
    if (!parsed || parsed.v !== 1 || typeof parsed.payload !== 'string') return { ok: false, reason: 'malformed' };
    if (parsed.roomId !== expected.roomId) return { ok: false, reason: 'wrong-room' };
    if (parsed.keysDigest !== expected.keysDigest) return { ok: false, reason: 'wrong-recipient' };
    try {
        return { ok: true, payload: deserializePayload(parsed.payload) };
    } catch {
        return { ok: false, reason: 'malformed' };
    }
}

// Signer list from the wire: known signature schemes only, no duplicates, and
// always including Dilithium (the base signature the sender always adds).
function parseSigners(raw: unknown): SignerPublicKey[] | null {
    if (!Array.isArray(raw) || raw.length === 0) return null;
    const seen = new Set<SignatureAlgorithm>();
    const signers: SignerPublicKey[] = [];
    for (const entry of raw as unknown[]) {
        if (!entry || typeof entry !== 'object') return null;
        const { type, publicKey } = entry as { type?: unknown; publicKey?: unknown };
        if (!isSignatureAlgorithm(type) || seen.has(type) || !(publicKey instanceof Uint8Array)) return null;
        seen.add(type);
        signers.push({ type, publicKey });
    }
    return seen.has(EncryptionTypes.dilithiumCrystals) ? signers : null;
}

// Reverses `packForWire`. The wire data MUST be signed, the signer set's
// fingerprint MUST start with `expectedFingerprint`, and EVERY signer's
// signature must verify — that's what defeats an active MITM, and since the
// fingerprint covers the whole set a signer can't be stripped to downgrade.
// The expected bytes can be the full 16-byte prefix (URL form) or a shorter
// prefix (numeric / alpha forms read out-of-band by the user). `expected` is
// the room id and digest of the public keys this receiver handed out; a
// payload bound to anything else is rejected.
export async function unpackFromWire(
    serialized: string,
    expectedFingerprint: Uint8Array,
    expected: WireContext,
): Promise<UnpackedWire> {
    let outer: any;
    try {
        outer = JSON.parse(serialized, (_key, value) => {
            if (value && typeof value === 'object' && typeof (value as { __bin?: unknown }).__bin === 'string') {
                return fromBase64((value as { __bin: string }).__bin);
            }
            return value;
        });
    } catch {
        return { ok: false, reason: 'malformed' };
    }

    if (!outer || typeof outer !== 'object') return { ok: false, reason: 'malformed' };

    if (!outer.signed) return { ok: false, reason: 'downgrade' };

    const signers = parseSigners(outer.signers);
    const message = outer.message as Uint8Array | undefined;
    const signatures = outer.signatures as unknown;
    if (
        outer.v !== 2 ||
        !signers ||
        !(message instanceof Uint8Array) ||
        !Array.isArray(signatures) ||
        signatures.length !== signers.length ||
        !signatures.every((s) => s instanceof Uint8Array)
    ) {
        return { ok: false, reason: 'malformed' };
    }

    if (!(await identityMatchesFingerprintPrefix(signers, expectedFingerprint))) {
        return { ok: false, reason: 'fingerprint-mismatch' };
    }

    for (let i = 0; i < signers.length; i++) {
        const signature = signatures[i] as Uint8Array;
        if (!(await verifyDetached(signers[i].type, signature, message, signers[i].publicKey))) {
            return { ok: false, reason: 'signature-invalid' };
        }
        // A verifier that also accepts an altered message would accept forgeries.
        if (!(await verifierRejectsAlteredMessage(signers[i].type, signature, message, signers[i].publicKey))) {
            return { ok: false, reason: 'verifier-self-test-failed' };
        }
    }

    const unwrapped = unwrapInner(new TextDecoder().decode(message), expected);
    if (!unwrapped.ok) return unwrapped;
    return { ok: true, payload: unwrapped.payload, signers: signers.map((s) => s.type) };
}

// =====================================================================
// Multiplexing envelope for the WebRTC data channel.
// The same channel now carries text payloads, file metadata, and (as raw
// ArrayBuffers, not JSON) file chunks. JSON envelopes get a `kind` tag so
// the receiver can dispatch.
// =====================================================================

// Transport metadata for a file, sent in the signed `file-meta` envelope. It
// is signed but not encrypted, so it holds only what the receiver needs before
// decrypting. The file's name and type travel inside the cascade instead
// (see `encodeFileHeader`).
export type FileMeta = {
    ciphertextBytes: number;
    totalChunks: number;
    // Hex SHA-256 of the cascade ciphertext. The receiver concatenates the
    // chunks it sees and recomputes this digest before decrypting — catches
    // both reassembly bugs and an attacker who swaps individual chunks.
    ciphertextSha256: string;
    // Layer descriptors from `encryptMultipleTimes`, exactly the same shape
    // the text path stores under `WirePayload.layers`.
    layers: Array<Record<string, unknown>>;
};

export type FileHeader = { name: string; mime: string };

const MAX_FILE_NAME_LENGTH = 200;
const MAX_MIME_LENGTH = 100;
const FILE_HEADER_VERSION = 1;
const FILE_HEADER_MAX_BYTES = 4096;

// Strips path separators and control characters so the sender cannot steer
// where or under what odd name the browser saves the file.
function sanitizeFileName(name: unknown): string {
    const cleaned = String(typeof name === 'string' ? name : '')
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, '_')
        .replace(/^[.\s]+/, '')
        .trim()
        .slice(0, MAX_FILE_NAME_LENGTH);
    return cleaned || 'download.bin';
}

// Plaintext prefix that carries the file's name and type through the cascade:
// u32 big-endian length ‖ UTF-8 JSON `{ v, name, mime }`. The file bytes follow.
export function encodeFileHeader(header: FileHeader): Uint8Array {
    const json = new TextEncoder().encode(
        JSON.stringify({
            v: FILE_HEADER_VERSION,
            name: header.name.slice(0, MAX_FILE_NAME_LENGTH),
            mime: header.mime.slice(0, MAX_MIME_LENGTH),
        }),
    );
    const out = new Uint8Array(4 + json.length);
    new DataView(out.buffer).setUint32(0, json.length, false);
    out.set(json, 4);
    return out;
}

// Reverses `encodeFileHeader` on the decrypted plaintext. `data` is a view
// into `plaintext`, not a copy.
export function decodeFilePlaintext(plaintext: Uint8Array): (FileHeader & { data: Uint8Array }) | null {
    if (plaintext.length < 4) return null;
    const length = new DataView(plaintext.buffer, plaintext.byteOffset, plaintext.byteLength).getUint32(0, false);
    if (length > FILE_HEADER_MAX_BYTES || 4 + length > plaintext.length) return null;
    let parsed: unknown;
    try {
        parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plaintext.subarray(4, 4 + length)));
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== 'object') return null;
    const { v, name, mime } = parsed as { v?: unknown; name?: unknown; mime?: unknown };
    if (v !== FILE_HEADER_VERSION) return null;
    return {
        name: sanitizeFileName(name),
        mime: typeof mime === 'string' ? mime.slice(0, MAX_MIME_LENGTH) : 'application/octet-stream',
        data: plaintext.subarray(4 + length),
    };
}

// Validates sender-supplied metadata before any memory is allocated for the
// transfer. The ciphertext size, chunk count and chunk size must agree so a
// malicious sender cannot force huge allocations or overflow reassembly.
export function validateFileMeta(raw: unknown): FileMeta | null {
    if (!raw || typeof raw !== 'object') return null;
    const { ciphertextBytes, totalChunks, ciphertextSha256, layers } = raw as Partial<FileMeta>;
    if (typeof ciphertextBytes !== 'number' || !Number.isSafeInteger(ciphertextBytes)) return null;
    if (ciphertextBytes <= 0 || ciphertextBytes > FILE_MAX_CIPHERTEXT_BYTES) return null;
    if (totalChunks !== Math.ceil(ciphertextBytes / FILE_CHUNK_BYTES)) return null;
    if (typeof ciphertextSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(ciphertextSha256)) return null;
    if (!Array.isArray(layers)) return null;
    return { ciphertextBytes, totalChunks, ciphertextSha256, layers };
}

// Every chunk is exactly FILE_CHUNK_BYTES except the last, which carries the remainder.
export function expectedChunkLength(meta: Pick<FileMeta, 'ciphertextBytes' | 'totalChunks'>, index: number): number {
    if (index < meta.totalChunks - 1) return FILE_CHUNK_BYTES;
    return meta.ciphertextBytes - FILE_CHUNK_BYTES * (meta.totalChunks - 1);
}

type TextEnvelopeJson = { kind: 'text'; wire: string };
type FileMetaEnvelopeJson = { kind: 'file-meta'; wire: string };
type FileEndEnvelopeJson = { kind: 'file-end'; wire: string };
type AnyEnvelopeJson = TextEnvelopeJson | FileMetaEnvelopeJson | FileEndEnvelopeJson;

export type ParsedEnvelope =
    | { kind: 'text'; wire: string }
    | { kind: 'file-meta'; wire: string }
    | { kind: 'file-end'; wire: string };

export function packTextEnvelope(wire: string): string {
    return JSON.stringify({ kind: 'text', wire } satisfies TextEnvelopeJson);
}

export function packFileMetaEnvelope(wire: string): string {
    return JSON.stringify({ kind: 'file-meta', wire } satisfies FileMetaEnvelopeJson);
}

export function packFileEndEnvelope(wire: string): string {
    return JSON.stringify({ kind: 'file-end', wire } satisfies FileEndEnvelopeJson);
}

export function parseEnvelope(raw: string): ParsedEnvelope | null {
    let parsed: AnyEnvelopeJson | null = null;
    try {
        parsed = JSON.parse(raw) as AnyEnvelopeJson;
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof parsed.wire !== 'string') return null;
    if (parsed.kind === 'text' || parsed.kind === 'file-meta' || parsed.kind === 'file-end') {
        return { kind: parsed.kind, wire: parsed.wire };
    }
    return null;
}

// Helper for the receiver: convert hex digest from `file-meta` and the bytes
// it just reassembled into a comparable digest. Returns lowercase hex.
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
    const view = new Uint8Array(digest);
    let out = '';
    for (let i = 0; i < view.length; i++) out += view[i].toString(16).padStart(2, '0');
    return out;
}

// Treat a `WirePayload`-like JSON object as the inner payload for `packForWire`.
// Used by the file-meta and file-end envelopes — they piggyback on the same
// signing path the text payload uses so one signing identity signs every
// frame in a transfer (sender identity is one fingerprint per room URL).
export function packMetadataAsPayload(meta: Record<string, unknown>): WirePayload {
    return { encryptedData: new Uint8Array(0), layers: [meta] };
}

export function unpackMetadataFromPayload<T extends Record<string, unknown>>(payload: WirePayload): T | null {
    const layer = payload.layers?.[0];
    if (!layer || typeof layer !== 'object') return null;
    return layer as T;
}
