import { describe, expect, it } from 'vitest';
import { FILE_CHUNK_BYTES, FILE_MAX_CIPHERTEXT_BYTES } from '~/constants/transportLimits';
import { expectedChunkLength, packForWire, unpackFromWire, validateFileMeta } from './payload';

const payload = { encryptedData: new Uint8Array([1, 2, 3]), layers: [{ type: 1 }] };
const context = { roomId: 'room', keysDigest: 'digest' };

describe('wire context binding', () => {
    it('accepts a payload bound to this room and these keys', async () => {
        const wire = await packForWire(payload, null, context);
        const result = await unpackFromWire(wire, null, context);
        expect(result.ok && result.payload.encryptedData).toEqual(payload.encryptedData);
    });

    it('rejects a payload made for another room or another receiver', async () => {
        const wire = await packForWire(payload, null, context);
        expect(await unpackFromWire(wire, null, { ...context, roomId: 'other' })).toEqual({ ok: false, reason: 'wrong-room' });
        expect(await unpackFromWire(wire, null, { ...context, keysDigest: 'other' })).toEqual({ ok: false, reason: 'wrong-recipient' });
    });

    it('rejects an unsigned payload when a fingerprint is pinned', async () => {
        const wire = await packForWire(payload, null, context);
        expect(await unpackFromWire(wire, new Uint8Array(16), context)).toEqual({ ok: false, reason: 'downgrade' });
    });
});

describe('validateFileMeta', () => {
    const valid = {
        name: 'report.pdf',
        mime: 'application/pdf',
        plaintextBytes: 100_000,
        ciphertextBytes: 150_000,
        totalChunks: Math.ceil(150_000 / FILE_CHUNK_BYTES),
        ciphertextSha256: 'a'.repeat(64),
        layers: [],
    };

    it('accepts consistent metadata', () => {
        expect(validateFileMeta(valid)).toMatchObject({ name: 'report.pdf', totalChunks: valid.totalChunks });
    });

    it('rejects sizes that would force huge allocations or mismatched chunk counts', () => {
        const huge = FILE_MAX_CIPHERTEXT_BYTES + 1;
        expect(validateFileMeta({ ...valid, ciphertextBytes: huge, totalChunks: Math.ceil(huge / FILE_CHUNK_BYTES) })).toBeNull();
        expect(validateFileMeta({ ...valid, totalChunks: 1_000_000 })).toBeNull();
        expect(validateFileMeta({ ...valid, ciphertextBytes: -1 })).toBeNull();
    });

    it('strips path components and control characters from the file name', () => {
        expect(validateFileMeta({ ...valid, name: '../../etc/pass\u0000wd' })?.name).toBe('_.._etc_pass_wd');
        expect(validateFileMeta({ ...valid, name: '' })?.name).toBe('download.bin');
    });
});

describe('expectedChunkLength', () => {
    it('expects full chunks and a remainder-sized last chunk', () => {
        const meta = { ciphertextBytes: FILE_CHUNK_BYTES * 2 + 10, totalChunks: 3 };
        expect(expectedChunkLength(meta, 0)).toBe(FILE_CHUNK_BYTES);
        expect(expectedChunkLength(meta, 2)).toBe(10);
    });
});
