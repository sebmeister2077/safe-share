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
            return 'Ntru';
        case EncryptionTypes.sphincs:
            return 'Sphincs';
        case EncryptionTypes.supersphincs:
            return 'Super Sphincs';
        case EncryptionTypes.superdilithium:
            return 'Superdilithium';
    }
}
