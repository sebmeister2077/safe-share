// Receiver authentication for the public-key handshake.
//
// The share link carries a random secret in its `#fragment`. Browsers never
// send the fragment to any server, so neither the signalling server nor
// anyone who merely learns the room id can compute it. The receiver MACs its
// KEM public-key bundle (plus the room id and a per-request nonce from the
// sender) with that secret, and the sender refuses to encrypt to any bundle
// whose MAC does not verify.

import { fromBase64Url, toBase64Url } from '~/utils/transport/payload';

export type PublicKeyBundle = { type: number; publicKey: Uint8Array };

export const SHARE_LINK_SECRET_PARAM = 'k';
export const ROOM_CODE_TTL_MS = 5 * 60 * 1000;

const MAC_LABEL = 'safe-file-share/receiver-keys/v1';
const textEncoder = new TextEncoder();

export function randomToken(byteLength = 32): string {
    return toBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

function concat(parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
    let offset = 0;
    for (const p of parts) {
        out.set(p, offset);
        offset += p.byteLength;
    }
    return out;
}

function u32(value: number): Uint8Array {
    const out = new Uint8Array(4);
    new DataView(out.buffer).setUint32(0, value >>> 0, false);
    return out;
}

function lengthPrefixed(bytes: Uint8Array): Uint8Array {
    return concat([u32(bytes.byteLength), bytes]);
}

// Unambiguous byte encoding of the ordered bundle list.
function encodeBundles(bundles: PublicKeyBundle[]): Uint8Array {
    return concat([u32(bundles.length), ...bundles.flatMap((b) => [u32(b.type), lengthPrefixed(b.publicKey)])]);
}

function macInput(roomId: string, nonce: string, bundles: PublicKeyBundle[]): Uint8Array {
    return concat([
        lengthPrefixed(textEncoder.encode(MAC_LABEL)),
        lengthPrefixed(textEncoder.encode(roomId)),
        lengthPrefixed(textEncoder.encode(nonce)),
        encodeBundles(bundles),
    ]);
}

async function importMacKey(secret: string, usage: 'sign' | 'verify'): Promise<CryptoKey> {
    const raw = fromBase64Url(secret);
    if (raw.byteLength < 16) throw new Error('Share link secret is too short');
    return crypto.subtle.importKey('raw', raw as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, [usage]);
}

export async function macKeyBundles(secret: string, roomId: string, nonce: string, bundles: PublicKeyBundle[]): Promise<string> {
    const key = await importMacKey(secret, 'sign');
    const mac = await crypto.subtle.sign('HMAC', key, macInput(roomId, nonce, bundles) as BufferSource);
    return toBase64Url(new Uint8Array(mac));
}

export async function verifyKeyBundles(
    secret: string,
    roomId: string,
    nonce: string,
    bundles: PublicKeyBundle[],
    mac: string,
): Promise<boolean> {
    try {
        const key = await importMacKey(secret, 'verify');
        return await crypto.subtle.verify('HMAC', key, fromBase64Url(mac) as BufferSource, macInput(roomId, nonce, bundles) as BufferSource);
    } catch {
        return false;
    }
}

// Hex SHA-256 of the bundle list. The sender signs it into every transfer so
// the receiver can confirm the payload was encrypted to *its* keys.
export async function keyBundlesDigest(bundles: PublicKeyBundle[]): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encodeBundles(bundles) as BufferSource));
    return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

// socket.io delivers binary fields as ArrayBuffer; normalise and validate the
// untrusted bundle list before it is MAC-checked or used.
export function normalizeBundles(raw: unknown): PublicKeyBundle[] | null {
    if (!Array.isArray(raw)) return null;
    const out: PublicKeyBundle[] = [];
    for (const entry of raw) {
        if (!entry || typeof entry !== 'object') return null;
        const { type, publicKey } = entry as { type: unknown; publicKey: unknown };
        if (typeof type !== 'number' || !Number.isInteger(type) || type < 0) return null;
        let bytes: Uint8Array;
        if (publicKey instanceof Uint8Array) bytes = new Uint8Array(publicKey);
        else if (publicKey instanceof ArrayBuffer) bytes = new Uint8Array(publicKey);
        else if (ArrayBuffer.isView(publicKey)) bytes = new Uint8Array(publicKey.buffer, publicKey.byteOffset, publicKey.byteLength).slice();
        else return null;
        out.push({ type, publicKey: bytes });
    }
    return out;
}

export function readShareLinkSecret(hash: string): string | null {
    const value = new URLSearchParams(hash.replace(/^#/, '')).get(SHARE_LINK_SECRET_PARAM);
    if (!value) return null;
    try {
        return fromBase64Url(value).byteLength >= 16 ? value : null;
    } catch {
        return null;
    }
}

// Per-room sender state persisted across reloads so links already handed out
// keep working (until the room code itself expires).
export type ShareSession = { code: string; codeIssuedAt: number; linkSecret: string };

const SHARE_SESSION_PREFIX = 'safe-file-share:share-session:';

export function loadOrCreateShareSession(roomId: string): ShareSession {
    try {
        const raw = sessionStorage.getItem(SHARE_SESSION_PREFIX + roomId);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<ShareSession>;
            if (typeof parsed.code === 'string' && typeof parsed.codeIssuedAt === 'number' && typeof parsed.linkSecret === 'string') {
                return parsed as ShareSession;
            }
        }
    } catch {
        /* fall through to a fresh session */
    }
    const session: ShareSession = { code: randomToken(16), codeIssuedAt: Date.now(), linkSecret: randomToken(32) };
    saveShareSession(roomId, session);
    return session;
}

export function saveShareSession(roomId: string, session: ShareSession): void {
    try {
        sessionStorage.setItem(SHARE_SESSION_PREFIX + roomId, JSON.stringify(session));
    } catch {
        /* quota or private mode — session stays in memory only */
    }
}

// Receiver side: the join code and link secret are moved out of the address
// bar (so they don't linger in history, sync or screenshots) into this tab's
// sessionStorage, which keeps a reload working.
export type ReceiveLink = { code: string; linkSecret: string };

const RECEIVE_LINK_PREFIX = 'safe-file-share:receive-link:';

export function rememberReceiveLink(roomId: string, link: ReceiveLink): void {
    try {
        sessionStorage.setItem(RECEIVE_LINK_PREFIX + roomId, JSON.stringify(link));
    } catch {
        /* private mode — a reload will need the original link */
    }
}

export function recallReceiveLink(roomId: string): ReceiveLink | null {
    try {
        const parsed = JSON.parse(sessionStorage.getItem(RECEIVE_LINK_PREFIX + roomId) ?? 'null') as Partial<ReceiveLink> | null;
        if (parsed && typeof parsed.code === 'string' && typeof parsed.linkSecret === 'string') return parsed as ReceiveLink;
    } catch {
        /* corrupt entry — treat as absent */
    }
    return null;
}
