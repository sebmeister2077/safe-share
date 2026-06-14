// A serializable, transport-agnostic representation of an encrypted transfer.
// The same string can be sent over a WebRTC data channel or relayed through the
// WebSocket server, so the receiver only needs a single parsing path.

import { getDilithium } from '~/utils/encryption/cryptoLazy';

export type WirePayload = {
    encryptedData: Uint8Array;
    layers: Array<Record<string, unknown>>;
};

export type SignerKeys = {
    publicKey: Uint8Array;
    privateKey: Uint8Array;
};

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

function toBase64Url(bytes: Uint8Array): string {
    return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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

// 16-byte SHA-256 prefix is enough to uniquely identify a public key for OOB
// comparison while keeping the URL short.
export async function fingerprintForPublicKey(publicKey: Uint8Array): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', publicKey as BufferSource);
    return toBase64Url(new Uint8Array(digest).slice(0, 16));
}

// Persists the sender's Dilithium signing identity for the current room into
// `sessionStorage`. Without this, every page reload mints a new keypair (and
// therefore a new fingerprint), invalidating any URL the user already shared
// and triggering "fingerprint-mismatch" on the receiver.
const SIGNING_KEY_PREFIX = 'safe-file-share:signing-key:';

export function loadSigningKeys(roomId: string): SignerKeys | null {
    if (typeof sessionStorage === 'undefined') return null;
    try {
        const raw = sessionStorage.getItem(SIGNING_KEY_PREFIX + roomId);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { publicKey: string; privateKey: string };
        return {
            publicKey: fromBase64(parsed.publicKey),
            privateKey: fromBase64(parsed.privateKey),
        };
    } catch {
        return null;
    }
}

export function saveSigningKeys(roomId: string, keys: SignerKeys): void {
    if (typeof sessionStorage === 'undefined') return;
    try {
        sessionStorage.setItem(
            SIGNING_KEY_PREFIX + roomId,
            JSON.stringify({ publicKey: toBase64(keys.publicKey), privateKey: toBase64(keys.privateKey) }),
        );
    } catch {
        /* quota or private-mode — fall back to ephemeral identity */
    }
}

// Outer envelope written to the wire. When signed, the inner serialized payload
// is wrapped by a Dilithium signed-message and the receiver can both verify
// authenticity (matching the fingerprint baked into the room URL) and recover
// the original bytes from `dilithium.open`.
type SignedWireEnvelope = { signed: true; publicKey: Uint8Array; signedMessage: Uint8Array };
type UnsignedWireEnvelope = { signed: false; inner: string };

export async function packForWire(payload: WirePayload, signer: SignerKeys | null): Promise<string> {
    const inner = serializePayload(payload);
    if (!signer) {
        return JSON.stringify({ signed: false, inner } satisfies UnsignedWireEnvelope);
    }
    const dilithium = await getDilithium();
    const innerBytes = new TextEncoder().encode(inner);
    const signedMessage: Uint8Array = await dilithium.sign(innerBytes, signer.privateKey);
    const envelope: SignedWireEnvelope = { signed: true, publicKey: signer.publicKey, signedMessage };
    return JSON.stringify(envelope, (_key, value) => {
        if (value instanceof Uint8Array) return { __bin: toBase64(value) };
        return value;
    });
}

export type UnpackedWire =
    | { ok: true; payload: WirePayload; verified: boolean }
    | { ok: false; reason: 'downgrade' | 'fingerprint-mismatch' | 'signature-invalid' | 'malformed' };

// Reverses `packForWire`. If `expectedFingerprint` is provided, the wire data
// MUST be signed and the public key MUST match — that's what defeats an active
// MITM, since the fingerprint travelled out of band via the room URL.
export async function unpackFromWire(serialized: string, expectedFingerprint: string | null): Promise<UnpackedWire> {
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

    if (!outer.signed) {
        if (expectedFingerprint) return { ok: false, reason: 'downgrade' };
        if (typeof outer.inner !== 'string') return { ok: false, reason: 'malformed' };
        try {
            return { ok: true, payload: deserializePayload(outer.inner), verified: false };
        } catch {
            return { ok: false, reason: 'malformed' };
        }
    }

    const publicKey = outer.publicKey as Uint8Array | undefined;
    const signedMessage = outer.signedMessage as Uint8Array | undefined;
    if (!(publicKey instanceof Uint8Array) || !(signedMessage instanceof Uint8Array)) {
        return { ok: false, reason: 'malformed' };
    }

    if (expectedFingerprint) {
        const actual = await fingerprintForPublicKey(publicKey);
        if (actual !== expectedFingerprint) return { ok: false, reason: 'fingerprint-mismatch' };
    }

    const dilithium = await getDilithium();
    let opened: Uint8Array;
    try {
        opened = await dilithium.open(signedMessage, publicKey);
    } catch {
        return { ok: false, reason: 'signature-invalid' };
    }
    if (!opened) return { ok: false, reason: 'signature-invalid' };

    const inner = new TextDecoder().decode(opened);
    try {
        return { ok: true, payload: deserializePayload(inner), verified: true };
    } catch {
        return { ok: false, reason: 'malformed' };
    }
}
