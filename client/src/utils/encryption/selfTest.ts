// Pre-send self-test for the KEM cascade.
//
// Each KEM is round-tripped with throwaway keys before its first real use in
// this tab. A library that cannot decrypt its own output, returns an empty or
// constant secret, ignores its randomness, or derives the real secret from a
// tampered ciphertext is dropped from the cascade instead of being trusted.
// Known-answer vectors would need seeded keygen, which these libraries don't
// expose, so the checks are behavioural.

import { EncryptionTypes } from '~/enums/encryptionTypes';
import { isCombinerKemType, kemDecapsulate, kemEncapsulate, kemGenerateKeyPair } from './kemCombiner';

// The hardness problem behind each cascade KEM. The minimum below counts
// problems, not families: the Fast-tier KEMs are all "lattice" but rest on
// four different lattice problems.
export const kemHardnessProblem: Partial<Record<EncryptionTypes, string>> = {
    [EncryptionTypes.crystalsKyber]: 'module-LWE',
    [EncryptionTypes.mlKem]: 'module-LWE',
    [EncryptionTypes.ntruHps]: 'NTRU',
    [EncryptionTypes.ntru]: 'NTRU Prime',
    [EncryptionTypes.frodokem]: 'plain LWE',
    [EncryptionTypes.hqc]: 'quasi-cyclic codes',
    [EncryptionTypes.mceliece]: 'Goppa codes',
};

// Dropping KEMs that fail the self-test must never shrink the cascade below
// this. Every tier meets it on its own (see selfTest.test.ts).
export const CASCADE_MIN_KEMS = 3;
export const CASCADE_MIN_PROBLEMS = 2;

export type CascadeStrength = { kems: EncryptionTypes[]; problems: string[]; meetsMinimum: boolean };

export function cascadeStrength(types: readonly unknown[]): CascadeStrength {
    const kems = [...new Set(types)].filter((t): t is EncryptionTypes => typeof t === 'number' && isCombinerKemType(t));
    const problems = [...new Set(kems.map((t) => kemHardnessProblem[t]).filter((p): p is string => Boolean(p)))];
    return { kems, problems, meetsMinimum: kems.length >= CASCADE_MIN_KEMS && problems.length >= CASCADE_MIN_PROBLEMS };
}

export type KemSelfTestResult = { type: EncryptionTypes; ok: true } | { type: EncryptionTypes; ok: false; reason: string };

const MIN_SHARED_SECRET_BYTES = 16;

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
}

export async function selfTestKem(type: EncryptionTypes): Promise<KemSelfTestResult> {
    const fail = (reason: string): KemSelfTestResult => ({ type, ok: false, reason });
    try {
        if (!isCombinerKemType(type)) return fail('not a cascade KEM');
        const { publicKey, privateKey } = await kemGenerateKeyPair(type);
        const first = await kemEncapsulate(type, publicKey);
        const second = await kemEncapsulate(type, publicKey);

        if (first.sharedSecret.length < MIN_SHARED_SECRET_BYTES) return fail('shared secret is too short');
        if (first.sharedSecret.every((b) => b === 0)) return fail('shared secret is all zeros');
        if (equalBytes(first.sharedSecret, second.sharedSecret) || equalBytes(first.cypherText, second.cypherText)) {
            return fail('encapsulation is not randomised');
        }

        const recovered = await kemDecapsulate(type, privateKey, first.cypherText);
        if (!equalBytes(recovered, first.sharedSecret)) return fail('decapsulation does not recover the shared secret');

        const tampered = new Uint8Array(first.cypherText);
        tampered[0] ^= 0x01;
        let fromTampered: Uint8Array | null = null;
        try {
            fromTampered = await kemDecapsulate(type, privateKey, tampered);
        } catch {
            // Rejecting the ciphertext outright is as good as implicit rejection.
        }
        if (fromTampered && equalBytes(fromTampered, first.sharedSecret)) return fail('accepts a tampered ciphertext');

        return { type, ok: true };
    } catch (err) {
        return fail(err instanceof Error ? err.message : 'threw an error');
    }
}

// Passing results are cached for the tab's lifetime; failures are retried on
// the next send, since a failed lazy WASM load can be transient.
const passed = new Map<EncryptionTypes, Promise<KemSelfTestResult>>();

export async function selfTestKems(types: readonly EncryptionTypes[]): Promise<KemSelfTestResult[]> {
    const results: KemSelfTestResult[] = [];
    for (const type of types) {
        let pending = passed.get(type);
        if (!pending) {
            pending = selfTestKem(type);
            passed.set(type, pending);
        }
        const result = await pending;
        if (!result.ok) passed.delete(type);
        results.push(result);
    }
    return results;
}
