// Lazy loaders for the post-quantum crypto libraries.
//
// Two reasons these are dynamic instead of top-level imports:
// 1. Most of these packages are CommonJS, so Vite's named-export interop
//    fails ("Named export 'sphincs' not found"); a default-import via
//    `await import(...)` works in every interop mode.
// 2. Several of them load libsodium / WASM at import time. Doing that lazily
//    keeps the share/receive routes navigating instantly instead of stalling
//    while heavy crypto initializes in the SSR pass.

import { Aes128Gcm, CipherSuite, DhkemP256HkdfSha256, HkdfSha256 } from '@hpke/core';

type AnyMod = any;

// Resolves a CommonJS module loaded via dynamic import to its actual exports
// object, regardless of whether the bundler chose to wrap it in `.default`.
async function loadCjs(loader: () => Promise<AnyMod>): Promise<AnyMod> {
    const mod = await loader();
    return mod.default ?? mod;
}

let sphincsPromise: Promise<AnyMod> | undefined;
export const getSphincs = (): Promise<AnyMod> =>
    (sphincsPromise ??= loadCjs(() => import('sphincs')));

let superSphincsPromise: Promise<AnyMod> | undefined;
export const getSuperSphincs = (): Promise<AnyMod> =>
    (superSphincsPromise ??= loadCjs(() => import('supersphincs')));

let superDilithiumPromise: Promise<AnyMod> | undefined;
export const getSuperDilithium = (): Promise<AnyMod> =>
    (superDilithiumPromise ??= loadCjs(() => import('superdilithium')));

let falconPromise: Promise<AnyMod> | undefined;
export const getFalcon = (): Promise<AnyMod> =>
    (falconPromise ??= loadCjs(() => import('falcon-crypto')));

let dilithiumPromise: Promise<AnyMod> | undefined;
export const getDilithium = (): Promise<AnyMod> =>
    (dilithiumPromise ??= loadCjs(() => import('dilithium-crystals')));

let ntruPromise: Promise<AnyMod> | undefined;
export const getNtru = (): Promise<AnyMod> =>
    (ntruPromise ??= loadCjs(() => import('ntru')));

let mceliecePromise: Promise<AnyMod> | undefined;
export const getMceliece = (): Promise<AnyMod> =>
    (mceliecePromise ??= loadCjs(() => import('mceliece')));

let kyberPromise: Promise<AnyMod> | undefined;
export const getKyber1024 = async () => {
    if (!kyberPromise) kyberPromise = import('crystals-kyber-js');
    const mod = await kyberPromise;
    return mod.Kyber1024;
};

// liboqs-js gives us HQC, FrodoKEM and MAYO via per-algorithm WASM modules.
// We cache the top-level module import; the factory functions internally cache
// their own WASM instantiation, so each create*() after the first is cheap.
type LiboqsMod = typeof import('@oqs/liboqs-js');
let liboqsPromise: Promise<LiboqsMod> | undefined;
export const getLiboqs = (): Promise<LiboqsMod> =>
    (liboqsPromise ??= import('@oqs/liboqs-js'));

// HPKE suite is small but kept lazy so route navigation never has to evaluate it.
let hpkeSuitePromise: Promise<CipherSuite> | undefined;
export const getHpkeSuite = (): Promise<CipherSuite> => {
    if (!hpkeSuitePromise) {
        // @hpke/core requires class instances (the KemId/KdfId/AeadId enums are
        // only honoured by the legacy `hpke-js` package and throw "cannot be used").
        hpkeSuitePromise = Promise.resolve(
            new CipherSuite({
                kem: new DhkemP256HkdfSha256(),
                kdf: new HkdfSha256(),
                aead: new Aes128Gcm(),
            }),
        );
    }
    return hpkeSuitePromise;
};
