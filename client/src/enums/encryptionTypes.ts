export enum EncryptionTypes {
    crystalsKyber,
    dilithiumCrystals,
    hpkeJs,
    falcon,
    mceliece,
    ntru,
    sphincs,
    supersphincs,
    superdilithium,
    hqc,
    frodokem,
    mayo,
    // BIKE intentionally not yet wired: liboqs-js does not ship a BIKE WASM
    // module (BIKE's reference impl needs AVX2 and is not constant-time in the
    // portable build), and no audited browser-grade BIKE port currently exists
    // on npm. Reserve the slot here so it shows up as "planned" in the picker.
    // bike,
    // Numeric values travel on the wire (key requests, layer descriptors, the
    // combiner transcript): only ever append, never reorder.
    ntruHps,
    mlKem,
}

// Signature schemes cannot encrypt. They only ever sign the transfer
// envelope as part of the sender's identity — never as cascade layers.
export const signatureAlgorithms = [
    EncryptionTypes.dilithiumCrystals,
    EncryptionTypes.falcon,
    EncryptionTypes.mayo,
    EncryptionTypes.superdilithium,
    EncryptionTypes.sphincs,
    EncryptionTypes.supersphincs,
] as const;
export type SignatureAlgorithm = (typeof signatureAlgorithms)[number];

const signatureAlgorithmSet = new Set<unknown>(signatureAlgorithms);
export function isSignatureAlgorithm(value: unknown): value is SignatureAlgorithm {
    return signatureAlgorithmSet.has(value);
}

export function getTextForEncriptionType(type: EncryptionTypes): string {
    switch (type) {
        case EncryptionTypes.crystalsKyber:
            return 'Crystals Kyber';
        case EncryptionTypes.dilithiumCrystals:
            return 'Dilithium Crystals';
        case EncryptionTypes.hpkeJs:
            return 'HPKE';
        case EncryptionTypes.falcon:
            return 'Falcon Crypto';
        case EncryptionTypes.mceliece:
            return 'McEliece';
        case EncryptionTypes.ntru:
            return 'NTRU Prime';
        case EncryptionTypes.sphincs:
            return 'Sphincs';
        case EncryptionTypes.supersphincs:
            return 'Super Sphincs';
        case EncryptionTypes.superdilithium:
            return 'Superdilithium';
        case EncryptionTypes.hqc:
            return 'HQC-256';
        case EncryptionTypes.frodokem:
            return 'FrodoKEM-976';
        case EncryptionTypes.mayo:
            return 'MAYO-5';
        case EncryptionTypes.ntruHps:
            return 'NTRU-HPS-4096-1229';
        case EncryptionTypes.mlKem:
            return 'ML-KEM-1024';
    }
}
