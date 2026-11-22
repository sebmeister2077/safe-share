import { describe, expect, it } from 'vitest';
import { EncryptionDuration } from './encryptionDuration';
import { type AlgorithmPurpose, EncryptionFamily, algorithmFamilies, getFamilyCoverage } from './encryptionFamilies';

describe('getFamilyCoverage', () => {
    it('omits families that cannot provide encryption', () => {
        const families = getFamilyCoverage('encryption', EncryptionDuration.Fast).map((e) => e.family);
        expect(families).not.toContain(EncryptionFamily.HashBased);
        expect(families).not.toContain(EncryptionFamily.Multivariate);
    });

    it('lists every algorithm under at least one family of its purpose', () => {
        for (const purpose of ['encryption', 'authentication'] as AlgorithmPurpose[]) {
            const listed = new Set(getFamilyCoverage(purpose, EncryptionDuration.Fast).flatMap((e) => e.algorithms.map((a) => a.type)));
            const expected = Object.entries(algorithmFamilies)
                .filter(([, info]) => info.purpose === purpose)
                .map(([type]) => Number(type));
            expect([...listed].sort()).toEqual(expected.sort());
        }
    });
});
