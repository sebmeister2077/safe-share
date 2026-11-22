// Detached signatures for the sender's multi-algorithm signing identity.
// Each scheme signs the same envelope bytes; the receiver requires all of them.

import { EncryptionTypes, type SignatureAlgorithm } from '~/enums/encryptionTypes';
import { getDilithium, getFalcon, getLiboqs, getSphincs, getSuperDilithium, getSuperSphincs } from './cryptoLazy';

export type SignerKey = { type: SignatureAlgorithm; publicKey: Uint8Array; privateKey: Uint8Array };

type CyphSignatureLib = {
    keyPair(): Promise<{ publicKey: Uint8Array; privateKey: Uint8Array }>;
    signDetached(message: Uint8Array, privateKey: Uint8Array): Promise<Uint8Array>;
    verifyDetached(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): Promise<boolean>;
};

function getCyphLib(type: Exclude<SignatureAlgorithm, EncryptionTypes.mayo>): Promise<CyphSignatureLib> {
    switch (type) {
        case EncryptionTypes.dilithiumCrystals:
            return getDilithium();
        case EncryptionTypes.falcon:
            return getFalcon();
        case EncryptionTypes.superdilithium:
            return getSuperDilithium();
        case EncryptionTypes.sphincs:
            return getSphincs();
        case EncryptionTypes.supersphincs:
            return getSuperSphincs();
    }
}

async function withMayo<T>(work: (inst: Awaited<ReturnType<Awaited<ReturnType<typeof getLiboqs>>['createMAYO5']>>) => T): Promise<T> {
    const oqs = await getLiboqs();
    const inst = await oqs.createMAYO5();
    try {
        return work(inst);
    } finally {
        inst.destroy();
    }
}

export async function generateSignerKey(type: SignatureAlgorithm): Promise<SignerKey> {
    if (type === EncryptionTypes.mayo) {
        return withMayo((inst) => {
            const { publicKey, secretKey } = inst.generateKeyPair();
            // Copy out of WASM memory before destroy() frees it.
            return { type, publicKey: new Uint8Array(publicKey), privateKey: new Uint8Array(secretKey) };
        });
    }
    const { publicKey, privateKey } = await (await getCyphLib(type)).keyPair();
    return { type, publicKey, privateKey };
}

export async function signDetached(key: SignerKey, message: Uint8Array): Promise<Uint8Array> {
    if (key.type === EncryptionTypes.mayo) {
        return withMayo((inst) => new Uint8Array(inst.sign(message, key.privateKey)));
    }
    return (await getCyphLib(key.type)).signDetached(message, key.privateKey);
}

// Never throws: malformed keys or signatures count as a failed verification.
export async function verifyDetached(
    type: SignatureAlgorithm,
    signature: Uint8Array,
    message: Uint8Array,
    publicKey: Uint8Array,
): Promise<boolean> {
    try {
        if (type === EncryptionTypes.mayo) {
            return await withMayo((inst) => inst.verify(message, signature, publicKey));
        }
        return (await (await getCyphLib(type)).verifyDetached(signature, message, publicKey)) === true;
    } catch {
        return false;
    }
}
