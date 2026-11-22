import { EncryptionTypes, getTextForEncriptionType } from './encryptionTypes';
import { type EncryptionDuration, algorithmCostHint, authenticationDurationMappings, encryptionDurationMappings, allDurations } from './encryptionDuration';

// Post-quantum (and adjacent) cryptographic families. Surfaced on the share
// page so the sender can see which sectors each section spans and which ones
// have no usable algorithm.
export enum EncryptionFamily {
    Lattice = 'lattice',
    HashBased = 'hash-based',
    CodeBased = 'code-based',
    Multivariate = 'multivariate',
    IsogenyBased = 'isogeny-based',
    Classical = 'classical',
}

export type EncryptionRole = 'KEM' | 'Signature' | 'Hybrid PKE';

// What an algorithm can actually do. KEMs/PKE keep the contents secret;
// signature schemes can only prove who sent them.
export type AlgorithmPurpose = 'encryption' | 'authentication';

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
        blurb: "ECDH / Ed25519. Broken by Shor's algorithm on a large quantum computer; only useful paired with a PQ scheme.",
        wiki: 'https://en.wikipedia.org/wiki/Public-key_cryptography',
    },
};

export interface AlgorithmClassification {
    families: EncryptionFamily[];
    role: EncryptionRole;
    purpose: AlgorithmPurpose;
    detail?: string;
    // Set when the algorithm must not be used; shown instead of `detail`.
    disabledReason?: string;
    // Cannot be switched off (the base signature every receiver checks).
    alwaysOn?: boolean;
}

export const algorithmFamilies: Record<EncryptionTypes, AlgorithmClassification> = {
    [EncryptionTypes.crystalsKyber]: {
        families: [EncryptionFamily.Lattice],
        role: 'KEM',
        purpose: 'encryption',
        detail: 'Kyber1024, the round-3 module-LWE submission that became ML-KEM.',
    },
    [EncryptionTypes.mlKem]: {
        families: [EncryptionFamily.Lattice],
        role: 'KEM',
        purpose: 'encryption',
        detail: 'ML-KEM-1024 (FIPS 203) — the standardized Kyber, from liboqs; an implementation independent of the Kyber layer.',
    },
    [EncryptionTypes.ntru]: {
        families: [EncryptionFamily.Lattice],
        role: 'KEM',
        purpose: 'encryption',
        detail: 'Streamlined NTRU Prime (sntrup1277) — prime-degree ring with no cyclotomic structure.',
    },
    [EncryptionTypes.ntruHps]: {
        families: [EncryptionFamily.Lattice],
        role: 'KEM',
        purpose: 'encryption',
        detail: 'NTRU-HPS-4096-1229 — classic NTRU over the cyclotomic-style ring x^n − 1; NIST round-3 finalist.',
    },
    [EncryptionTypes.frodokem]: {
        families: [EncryptionFamily.Lattice],
        role: 'KEM',
        purpose: 'encryption',
        detail: 'FrodoKEM-976-AES — plain LWE (no ring/module structure); ISO standard.',
    },
    [EncryptionTypes.hqc]: {
        families: [EncryptionFamily.CodeBased],
        role: 'KEM',
        purpose: 'encryption',
        detail: 'HQC-256 — quasi-cyclic codes; NIST round-4 backup KEM (selected 2025).',
    },
    [EncryptionTypes.mceliece]: {
        families: [EncryptionFamily.CodeBased],
        role: 'KEM',
        purpose: 'encryption',
        detail: 'Classic McEliece, binary Goppa codes.',
    },
    [EncryptionTypes.hpkeJs]: {
        families: [EncryptionFamily.Classical],
        role: 'Hybrid PKE',
        purpose: 'encryption',
        detail: 'HPKE (RFC 9180) — P-256 ECDH + HKDF + AES-GCM.',
        disabledReason: "Disabled: P-256 ECDH is broken by Shor's algorithm on a large quantum computer.",
    },
    [EncryptionTypes.dilithiumCrystals]: {
        families: [EncryptionFamily.Lattice],
        role: 'Signature',
        purpose: 'authentication',
        detail: 'Module-LWE / Module-SIS (ML-DSA / FIPS 204). Always on.',
        alwaysOn: true,
    },
    [EncryptionTypes.falcon]: {
        families: [EncryptionFamily.Lattice],
        role: 'Signature',
        purpose: 'authentication',
        detail: 'NTRU lattice, fast-Fourier sampling (FN-DSA / FIPS 206 draft).',
    },
    [EncryptionTypes.mayo]: {
        families: [EncryptionFamily.Multivariate],
        role: 'Signature',
        purpose: 'authentication',
        detail: 'MAYO-5 — UOV-based multivariate signature; NIST additional-signatures round.',
    },
    [EncryptionTypes.superdilithium]: {
        families: [EncryptionFamily.Lattice, EncryptionFamily.Classical],
        role: 'Signature',
        purpose: 'authentication',
        detail: 'Dilithium + Ed25519 in one signature. The Ed25519 half is quantum-breakable; the Dilithium half is not.',
    },
    [EncryptionTypes.sphincs]: {
        families: [EncryptionFamily.HashBased],
        role: 'Signature',
        purpose: 'authentication',
        detail: 'SPHINCS+ (SLH-DSA / FIPS 205). Relies only on hash functions.',
    },
    [EncryptionTypes.supersphincs]: {
        families: [EncryptionFamily.HashBased, EncryptionFamily.Classical],
        role: 'Signature',
        purpose: 'authentication',
        detail: 'SPHINCS+ + Ed25519 in one signature. The Ed25519 half is quantum-breakable; the SPHINCS+ half is not.',
    },
};

// Why a family has nothing in a section, so an empty card explains itself.
const emptyFamilyNotes: Record<AlgorithmPurpose, Partial<Record<EncryptionFamily, string>>> = {
    encryption: {
        [EncryptionFamily.IsogenyBased]: 'SIKE, the isogeny KEM, was broken classically in 2022. Nothing safe to add.',
    },
    authentication: {
        [EncryptionFamily.CodeBased]: 'Code-based signatures (CROSS, LESS) are still NIST candidates; not implemented.',
        [EncryptionFamily.IsogenyBased]: 'SQIsign is still a NIST candidate; not implemented.',
    },
};

// Families that can provide each purpose at all. Hash-based crypto can only
// build signatures and no multivariate encryption scheme has survived
// cryptanalysis, so neither appears in the encryption section.
export const familiesByPurpose: Record<AlgorithmPurpose, readonly EncryptionFamily[]> = {
    encryption: [EncryptionFamily.Lattice, EncryptionFamily.CodeBased, EncryptionFamily.IsogenyBased, EncryptionFamily.Classical],
    authentication: [
        EncryptionFamily.Lattice,
        EncryptionFamily.CodeBased,
        EncryptionFamily.HashBased,
        EncryptionFamily.Multivariate,
        EncryptionFamily.IsogenyBased,
        EncryptionFamily.Classical,
    ],
};

export type AlgorithmStatus = 'active' | 'inactive' | 'disabled';

export interface AlgorithmEntry {
    type: EncryptionTypes;
    label: string;
    role: EncryptionRole;
    detail?: string;
    costHint: string;
    // Tier that first includes the algorithm; null when it is in no tier (disabled).
    tier: EncryptionDuration | null;
    status: AlgorithmStatus;
    alwaysOn: boolean;
}

export interface FamilyCoverageEntry {
    family: EncryptionFamily;
    meta: FamilyMeta;
    algorithms: AlgorithmEntry[];
    activeCount: number;
    emptyNote?: string;
}

function tierOf(purpose: AlgorithmPurpose, type: EncryptionTypes): EncryptionDuration | null {
    const mappings: Record<EncryptionDuration, readonly EncryptionTypes[]> =
        purpose === 'encryption' ? encryptionDurationMappings : authenticationDurationMappings;
    return allDurations.find((tier) => mappings[tier].includes(type)) ?? null;
}

/**
 * Every family applicable to the purpose with every algorithm of that purpose,
 * marked active when the chosen tier includes it. Tiers are cumulative
 * (Medium = Fast + Medium …).
 */
export function getFamilyCoverage(purpose: AlgorithmPurpose, duration: EncryptionDuration): FamilyCoverageEntry[] {
    const types = (Object.keys(algorithmFamilies).map(Number) as EncryptionTypes[]).filter((t) => algorithmFamilies[t].purpose === purpose);

    return familiesByPurpose[purpose].map((family) => {
        const algorithms = types
            .filter((t) => algorithmFamilies[t].families.includes(family))
            .map((t): AlgorithmEntry => {
                const info = algorithmFamilies[t];
                const tier = info.disabledReason ? null : tierOf(purpose, t);
                const status: AlgorithmStatus = tier === null ? 'disabled' : tier <= duration ? 'active' : 'inactive';
                return {
                    type: t,
                    label: getTextForEncriptionType(t),
                    role: info.role,
                    detail: info.disabledReason ?? info.detail,
                    costHint: algorithmCostHint[t],
                    tier,
                    status,
                    alwaysOn: Boolean(info.alwaysOn),
                };
            })
            .sort((a, b) => (a.tier ?? Infinity) - (b.tier ?? Infinity));
        return {
            family,
            meta: encryptionFamilyMeta[family],
            algorithms,
            activeCount: algorithms.filter((a) => a.status === 'active').length,
            emptyNote: algorithms.length === 0 ? emptyFamilyNotes[purpose][family] : undefined,
        };
    });
}
