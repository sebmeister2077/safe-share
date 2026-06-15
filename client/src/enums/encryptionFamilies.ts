import { EncryptionTypes, getTextForEncriptionType } from './encryptionTypes';
import { EncryptionDuration, encryptionDurationMappings } from './encryptionDuration';

// Post-quantum (and adjacent) cryptographic families. Surfaced on the share
// page so the operator can see which sectors the cascade currently spans and,
// just as importantly, which ones are still missing from the implementation.
export enum EncryptionFamily {
    Lattice = 'lattice',
    HashBased = 'hash-based',
    CodeBased = 'code-based',
    Multivariate = 'multivariate',
    IsogenyBased = 'isogeny-based',
    Classical = 'classical',
}

export type EncryptionRole = 'KEM' | 'Signature' | 'Hybrid PKE';

export interface FamilyMeta {
    label: string;
    blurb: string;
    wiki: string;
}

export const encryptionFamilyMeta: Record<EncryptionFamily, FamilyMeta> = {
    [EncryptionFamily.Lattice]: {
        label: 'Lattice-based',
        blurb: 'Hard problems over module/NTRU lattices (LWE, SIS). NIST PQC primary track.',
        wiki: 'https://en.wikipedia.org/wiki/Post-quantum_cryptography#Lattice-based_cryptography',
    },
    [EncryptionFamily.HashBased]: {
        label: 'Hash-based',
        blurb: 'Security reduces to a collision-resistant hash. Conservative, large signatures.',
        wiki: 'https://en.wikipedia.org/wiki/Post-quantum_cryptography#Hash-based_cryptography',
    },
    [EncryptionFamily.CodeBased]: {
        label: 'Code-based',
        blurb: 'Decoding random linear codes (McEliece). Decades of cryptanalysis, large keys.',
        wiki: 'https://en.wikipedia.org/wiki/Post-quantum_cryptography#Code-based_cryptography',
    },
    [EncryptionFamily.Multivariate]: {
        label: 'Multivariate',
        blurb: 'Solving systems of multivariate quadratic equations over finite fields.',
        wiki: 'https://en.wikipedia.org/wiki/Post-quantum_cryptography#Multivariate_cryptography',
    },
    [EncryptionFamily.IsogenyBased]: {
        label: 'Isogeny-based',
        blurb: 'Walks on supersingular isogeny graphs. Compact keys; SIDH/SIKE were broken in 2022.',
        wiki: 'https://en.wikipedia.org/wiki/Post-quantum_cryptography#Isogeny-based_cryptography',
    },
    [EncryptionFamily.Classical]: {
        label: 'Classical (pre-quantum)',
        blurb: 'ECDH / Ed25519 / AES-GCM. Hybrid layer, broken by a CRQC alone.',
        wiki: 'https://en.wikipedia.org/wiki/Public-key_cryptography',
    },
};

export interface AlgorithmClassification {
    families: EncryptionFamily[];
    role: EncryptionRole;
    detail?: string;
}

export const algorithmFamilies: Record<EncryptionTypes, AlgorithmClassification> = {
    [EncryptionTypes.crystalsKyber]: {
        families: [EncryptionFamily.Lattice],
        role: 'KEM',
        detail: 'Module-LWE (ML-KEM / FIPS 203).',
    },
    [EncryptionTypes.dilithiumCrystals]: {
        families: [EncryptionFamily.Lattice],
        role: 'Signature',
        detail: 'Module-LWE / Module-SIS (ML-DSA / FIPS 204).',
    },
    [EncryptionTypes.falcon]: {
        families: [EncryptionFamily.Lattice],
        role: 'Signature',
        detail: 'NTRU lattice, fast-Fourier sampling (FN-DSA / FIPS 206 draft).',
    },
    [EncryptionTypes.ntru]: {
        families: [EncryptionFamily.Lattice],
        role: 'KEM',
        detail: 'NTRU ring-LWE.',
    },
    [EncryptionTypes.mceliece]: {
        families: [EncryptionFamily.CodeBased],
        role: 'KEM',
        detail: 'Classic McEliece, binary Goppa codes.',
    },
    [EncryptionTypes.sphincs]: {
        families: [EncryptionFamily.HashBased],
        role: 'Signature',
        detail: 'SPHINCS+ (SLH-DSA / FIPS 205).',
    },
    [EncryptionTypes.supersphincs]: {
        families: [EncryptionFamily.HashBased, EncryptionFamily.Classical],
        role: 'Signature',
        detail: 'SPHINCS+ wrapped with Ed25519 / SHA-512.',
    },
    [EncryptionTypes.superdilithium]: {
        families: [EncryptionFamily.Lattice, EncryptionFamily.Classical],
        role: 'Signature',
        detail: 'Dilithium wrapped with Ed25519.',
    },
    [EncryptionTypes.hpkeJs]: {
        families: [EncryptionFamily.Classical],
        role: 'Hybrid PKE',
        detail: 'HPKE (RFC 9180) — X25519 + HKDF + AES-GCM.',
    },
    [EncryptionTypes.hqc]: {
        families: [EncryptionFamily.CodeBased],
        role: 'KEM',
        detail: 'HQC-256 — quasi-cyclic codes; NIST round-4 backup KEM (selected 2025).',
    },
    [EncryptionTypes.frodokem]: {
        families: [EncryptionFamily.Lattice],
        role: 'KEM',
        detail: 'FrodoKEM-976-AES — plain LWE (no ring/module structure); ISO standard.',
    },
    [EncryptionTypes.mayo]: {
        families: [EncryptionFamily.Multivariate],
        role: 'Signature',
        detail: 'MAYO-5 — UOV-based multivariate signature; NIST additional-signatures round.',
    },
};

// Full ordered list used to render the families panel — including ones the
// project does not yet implement, so missing sectors are visible at a glance.
export const allEncryptionFamilies: EncryptionFamily[] = [
    EncryptionFamily.Lattice,
    EncryptionFamily.Multivariate,
    EncryptionFamily.HashBased,
    EncryptionFamily.CodeBased,
    EncryptionFamily.IsogenyBased,
    EncryptionFamily.Classical,
];

export interface FamilyCoverageEntry {
    family: EncryptionFamily;
    meta: FamilyMeta;
    algorithms: { type: EncryptionTypes; label: string; role: EncryptionRole; detail?: string }[];
}

/**
 * Compute, for the chosen duration tier, which families the cascade hits and
 * which ones are not represented at all. Tiers are cumulative (Medium = Fast +
 * Medium, etc.) — same shape as `encryptionDurationMappings`.
 */
export function getFamilyCoverageForDuration(duration: EncryptionDuration): FamilyCoverageEntry[] {
    const types: EncryptionTypes[] = [];
    for (const tier of [
        EncryptionDuration.Fast,
        EncryptionDuration.Medium,
        EncryptionDuration.High,
        EncryptionDuration.UltraHigh,
    ]) {
        if (tier > duration) break;
        types.push(...encryptionDurationMappings[tier]);
    }

    return allEncryptionFamilies.map((family) => {
        const algorithms = types
            .filter((t) => algorithmFamilies[t].families.includes(family))
            .map((t) => ({
                type: t,
                label: getTextForEncriptionType(t),
                role: algorithmFamilies[t].role,
                detail: algorithmFamilies[t].detail,
            }));
        return { family, meta: encryptionFamilyMeta[family], algorithms };
    });
}
