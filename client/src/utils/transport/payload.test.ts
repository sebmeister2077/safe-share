import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FILE_CHUNK_BYTES, FILE_MAX_CIPHERTEXT_BYTES } from '~/constants/transportLimits';
import { EncryptionTypes } from '~/enums/encryptionTypes';
import type * as Signatures from '~/utils/encryption/signatures';
import { generateSignerKey } from '~/utils/encryption/signatures';
import {
    decodeFilePlaintext,
    encodeFileHeader,
    expectedChunkLength,
    fingerprintBytesForIdentity,
    packForWire,
    type SigningIdentity,
    unpackFromWire,
    validateFileMeta,
} from './payload';

// Simulates broken signature libraries on top of the real ones.
const sabotage = vi.hoisted(() => ({ garbageSignatures: false, verifierAcceptsAnything: false }));

vi.mock('~/utils/encryption/signatures', async (importOriginal) => {
    const real = await importOriginal<typeof Signatures>();
    return {
        ...real,
        signDetached: async (...args: Parameters<typeof real.signDetached>) =>
            sabotage.garbageSignatures ? new Uint8Array(64) : real.signDetached(...args),
        verifierRejectsAlteredMessage: async (...args: Parameters<typeof real.verifierRejectsAlteredMessage>) =>
            sabotage.verifierAcceptsAnything ? false : real.verifierRejectsAlteredMessage(...args),
    };
});

afterEach(() => {
    sabotage.garbageSignatures = false;
    sabotage.verifierAcceptsAnything = false;
});

const payload = { encryptedData: new Uint8Array([1, 2, 3]), layers: [{ type: 1 }] };
const context = { roomId: 'room', keysDigest: 'digest' };

// Edits the JSON envelope the way an attacker relaying it could.
function tamper(wire: string, edit: (envelope: { signers: unknown[]; signatures: unknown[] }) => void): string {
    const envelope = JSON.parse(wire);
    edit(envelope);
    return JSON.stringify(envelope);
}

describe('signed wire format', () => {
    let identity: SigningIdentity;
    let fingerprint: Uint8Array;

    beforeAll(async () => {
        identity = await Promise.all(
            ([EncryptionTypes.dilithiumCrystals, EncryptionTypes.falcon, EncryptionTypes.mayo] as const).map((t) => generateSignerKey(t)),
        );
        fingerprint = await fingerprintBytesForIdentity(identity);
    }, 60_000);

    it('accepts a payload signed by every key of the pinned identity and bound to this room and these keys', async () => {
        const wire = await packForWire(payload, identity, context);
        const result = await unpackFromWire(wire, fingerprint, context);
        expect(result.ok && result.payload.encryptedData).toEqual(payload.encryptedData);
        expect(result.ok && result.signers).toEqual([EncryptionTypes.dilithiumCrystals, EncryptionTypes.falcon, EncryptionTypes.mayo]);
    });

    it('rejects a payload made for another room or another receiver', async () => {
        const wire = await packForWire(payload, identity, context);
        expect(await unpackFromWire(wire, fingerprint, { ...context, roomId: 'other' })).toEqual({ ok: false, reason: 'wrong-room' });
        expect(await unpackFromWire(wire, fingerprint, { ...context, keysDigest: 'other' })).toEqual({ ok: false, reason: 'wrong-recipient' });
    });

    it('rejects a payload signed by an identity other than the pinned one', async () => {
        const wire = await packForWire(payload, identity, context);
        const otherFingerprint = fingerprint.map((b) => b ^ 0xff);
        expect(await unpackFromWire(wire, otherFingerprint, context)).toEqual({ ok: false, reason: 'fingerprint-mismatch' });
    });

    it('rejects a payload with a signer stripped, so the identity cannot be downgraded', async () => {
        const wire = await packForWire(payload, identity, context);
        const stripped = tamper(wire, (envelope) => {
            envelope.signers.splice(1, 1);
            envelope.signatures.splice(1, 1);
        });
        expect(await unpackFromWire(stripped, fingerprint, context)).toEqual({ ok: false, reason: 'fingerprint-mismatch' });
    });

    it('rejects a payload where any one signature does not verify', async () => {
        const wire = await packForWire(payload, identity, context);
        const forged = tamper(wire, (envelope) => {
            envelope.signatures[2] = envelope.signatures[1];
        });
        expect(await unpackFromWire(forged, fingerprint, context)).toEqual({ ok: false, reason: 'signature-invalid' });
    });

    it('rejects unsigned payloads, which the server could otherwise forge', async () => {
        const forged = JSON.stringify({ signed: false, inner: JSON.stringify({ v: 1, ...context, payload: '{}' }) });
        expect(await unpackFromWire(forged, fingerprint, context)).toEqual({ ok: false, reason: 'downgrade' });
    });

    it('refuses to send when a signing library produces signatures that do not verify', async () => {
        sabotage.garbageSignatures = true;
        await expect(packForWire(payload, identity, context)).rejects.toThrow(/self-test/);
    });

    it('rejects a transfer when the local verifier also accepts an altered message', async () => {
        const wire = await packForWire(payload, identity, context);
        sabotage.verifierAcceptsAnything = true;
        expect(await unpackFromWire(wire, fingerprint, context)).toEqual({ ok: false, reason: 'verifier-self-test-failed' });
    });
});

describe('validateFileMeta', () => {
    const valid = {
        ciphertextBytes: 150_000,
        totalChunks: Math.ceil(150_000 / FILE_CHUNK_BYTES),
        ciphertextSha256: 'a'.repeat(64),
        layers: [],
    };

    it('accepts consistent metadata and keeps only the transport fields', () => {
        expect(validateFileMeta({ ...valid, name: 'leaked.pdf', mime: 'application/pdf' })).toEqual(valid);
    });

    it('rejects sizes that would force huge allocations or mismatched chunk counts', () => {
        const huge = FILE_MAX_CIPHERTEXT_BYTES + 1;
        expect(validateFileMeta({ ...valid, ciphertextBytes: huge, totalChunks: Math.ceil(huge / FILE_CHUNK_BYTES) })).toBeNull();
        expect(validateFileMeta({ ...valid, totalChunks: 1_000_000 })).toBeNull();
        expect(validateFileMeta({ ...valid, ciphertextBytes: -1 })).toBeNull();
    });
});

describe('encrypted file header', () => {
    const withHeader = (header: Uint8Array, data: Uint8Array) => {
        const out = new Uint8Array(header.length + data.length);
        out.set(header);
        out.set(data, header.length);
        return out;
    };

    it('round-trips the name and type in front of the file bytes', () => {
        const data = new Uint8Array([1, 2, 3, 4]);
        const decoded = decodeFilePlaintext(withHeader(encodeFileHeader({ name: 'report.pdf', mime: 'application/pdf' }), data));
        expect(decoded).toMatchObject({ name: 'report.pdf', mime: 'application/pdf' });
        expect(decoded?.data).toEqual(data);
    });

    it('strips path components and control characters from the file name', () => {
        const decode = (name: string) => decodeFilePlaintext(encodeFileHeader({ name, mime: '' }))?.name;
        expect(decode('../../etc/pass\u0000wd')).toBe('_.._etc_pass_wd');
        expect(decode('')).toBe('download.bin');
    });

    it('rejects plaintext without a valid header, such as a raw file from an older sender', () => {
        expect(decodeFilePlaintext(new TextEncoder().encode('%PDF-1.7 raw file bytes'))).toBeNull();
        expect(decodeFilePlaintext(new Uint8Array([0, 0, 0, 50, 1, 2]))).toBeNull();
        expect(decodeFilePlaintext(withHeader(new Uint8Array([0, 0, 0, 2]), new TextEncoder().encode('{}')))).toBeNull();
    });
});

describe('expectedChunkLength', () => {
    it('expects full chunks and a remainder-sized last chunk', () => {
        const meta = { ciphertextBytes: FILE_CHUNK_BYTES * 2 + 10, totalChunks: 3 };
        expect(expectedChunkLength(meta, 0)).toBe(FILE_CHUNK_BYTES);
        expect(expectedChunkLength(meta, 2)).toBe(10);
    });
});
