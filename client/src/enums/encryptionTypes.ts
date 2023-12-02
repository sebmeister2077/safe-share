export enum EncryptionTypes {
    'crystals-kyber-js',
    'falcon-crypto',
    'dilithium-crystals',
    'hpke-js',
    mceliece,
    ntru,
    sphincs,
    supersphincs,
    superdilithium,
}

export function getTextForEncriptionType(type: EncryptionTypes): string {
    switch (type) {
        case EncryptionTypes['crystals-kyber-js']:
            return 'Crystals Kyber';
        case EncryptionTypes['dilithium-crystals']:
            return 'Dilithium Crystals';
        case EncryptionTypes['falcon-crypto']:
            return 'Falcon Crypto';
        case EncryptionTypes['hpke-js']:
            return 'HPKE';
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
