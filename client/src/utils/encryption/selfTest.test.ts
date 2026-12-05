import { afterEach, describe, expect, it, vi } from 'vitest';
import { allDurations, encryptionDurationMappings } from '~/enums/encryptionDuration';
import { EncryptionTypes } from '~/enums/encryptionTypes';
import type * as KemCombiner from './kemCombiner';
import { COMBINER_KEM_TYPES } from './kemCombiner';
import { cascadeStrength, selfTestKem, selfTestKems } from './selfTest';

const sabotage = vi.hoisted(() => ({
    mode: null as null | 'wrong-secret' | 'constant-secret' | 'accepts-tampered',
    firstSecret: null as Uint8Array | null,
}));

vi.mock('./kemCombiner', async (importOriginal) => {
    const real = await importOriginal<typeof KemCombiner>();
    return {
        ...real,
        kemEncapsulate: async (type: EncryptionTypes, publicKey: Uint8Array) => {
            const result = await real.kemEncapsulate(type, publicKey);
            sabotage.firstSecret ??= result.sharedSecret;
            if (sabotage.mode === 'constant-secret') return { ...result, sharedSecret: new Uint8Array(32).fill(7) };
            return result;
        },
        kemDecapsulate: async (type: EncryptionTypes, privateKey: Uint8Array, cypherText: Uint8Array) => {
            const secret = await real.kemDecapsulate(type, privateKey, cypherText);
            if (sabotage.mode === 'wrong-secret') secret[0] ^= 1;
            if (sabotage.mode === 'accepts-tampered' && sabotage.firstSecret) return sabotage.firstSecret;
            return secret;
        },
    };
});

afterEach(() => {
    sabotage.mode = null;
    sabotage.firstSecret = null;
});

describe('KEM self-test', () => {
    it.each(COMBINER_KEM_TYPES.map((type) => ({ name: EncryptionTypes[type], type })))(
        'passes the real $name implementation',
        async ({ type }) => {
            expect(await selfTestKem(type)).toEqual({ type, ok: true });
        },
        60_000,
    );

    it.each([
        { mode: 'wrong-secret' as const, reason: 'decapsulation does not recover the shared secret' },
        { mode: 'constant-secret' as const, reason: 'encapsulation is not randomised' },
        { mode: 'accepts-tampered' as const, reason: 'accepts a tampered ciphertext' },
    ])('fails a KEM whose library is broken: $mode', async ({ mode, reason }) => {
        sabotage.mode = mode;
        expect(await selfTestKem(EncryptionTypes.mlKem)).toEqual({ type: EncryptionTypes.mlKem, ok: false, reason });
    });

    it('fails anything that is not a cascade KEM', async () => {
        expect(await selfTestKem(EncryptionTypes.dilithiumCrystals)).toMatchObject({ ok: false });
    });

    it('retries a failed KEM on the next run instead of caching the failure', async () => {
        sabotage.mode = 'wrong-secret';
        expect((await selfTestKems([EncryptionTypes.frodokem]))[0].ok).toBe(false);
        sabotage.mode = null;
        expect((await selfTestKems([EncryptionTypes.frodokem]))[0].ok).toBe(true);
    });
});

describe('cascade minimum', () => {
    it.each(allDurations.map((tier) => ({ tier })))('is met by the full tier $tier, so an undegraded send never fails it', ({ tier }) => {
        const types = allDurations.filter((d) => d <= tier).flatMap((d) => [...encryptionDurationMappings[d]]);
        expect(cascadeStrength(types).meetsMinimum).toBe(true);
    });

    it('counts distinct hardness problems, not algorithms', () => {
        const { crystalsKyber, mlKem, ntruHps, frodokem } = EncryptionTypes;
        expect(cascadeStrength([crystalsKyber, mlKem, ntruHps]).meetsMinimum).toBe(true);
        expect(cascadeStrength([crystalsKyber, mlKem, frodokem]).problems).toEqual(['module-LWE', 'plain LWE']);
        expect(cascadeStrength([crystalsKyber, mlKem, crystalsKyber]).meetsMinimum).toBe(false);
    });

    it('ignores duplicates and anything that is not a cascade KEM', () => {
        const { crystalsKyber, ntruHps, dilithiumCrystals, hpkeJs } = EncryptionTypes;
        expect(cascadeStrength([crystalsKyber, ntruHps, ntruHps, dilithiumCrystals, hpkeJs, 'x', undefined]).kems).toEqual([crystalsKyber, ntruHps]);
    });
});
