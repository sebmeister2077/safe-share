import { EncryptionTypes } from "~/enums/encryptionTypes";
import { encryptionsThatRequireInput, EncryptionTypesThatRequireInputs } from "./handlePrepareEncription";
import { ArrayValues } from "~/models/UtilityTypes";
import { $ } from "@builder.io/qwik";
import { getHpkeSuite, getKyber1024, getLiboqs, getMceliece, getNtru } from "./cryptoLazy";

export const algorithmLabel: Record<EncryptionTypesThatRequireInputs, string> = {
    [EncryptionTypes.crystalsKyber]: 'CRYSTALS-Kyber',
    [EncryptionTypes.hpkeJs]: 'HPKE',
    [EncryptionTypes.ntru]: 'NTRU',
    [EncryptionTypes.mceliece]: 'Classic McEliece',
    [EncryptionTypes.hqc]: 'HQC-256',
    [EncryptionTypes.frodokem]: 'FrodoKEM-976',
};

export type KeygenProgressEvent =
    | { phase: 'start'; type: EncryptionTypesThatRequireInputs; label: string; index: number; total: number }
    | { phase: 'done'; type: EncryptionTypesThatRequireInputs; label: string; index: number; total: number; tookMs: number };

// Wraps a keypair-generating promise so we can log how long the module load
// vs. the actual keygen takes. McEliece on modern browsers is dramatically
// slower than the 3-year-old benchmarks suggest — these timings make the
// regression visible without needing the devtools profiler.
function timedKeygen<T>(
    type: EncryptionTypesThatRequireInputs,
    index: number,
    total: number,
    moduleLoadStart: number,
    work: () => Promise<T>,
    onProgress?: (e: KeygenProgressEvent) => void,
): Promise<T> {
    const moduleReady = performance.now();
    const label = algorithmLabel[type];
    console.log(`[keygen:${label}] module ready in ${Math.round(moduleReady - moduleLoadStart)} ms — generating keypair…`);
    onProgress?.({ phase: 'start', type, label, index, total });
    const keygenStart = performance.now();
    return work().then(
        (val) => {
            const took = Math.round(performance.now() - keygenStart);
            console.log(`[keygen:${label}] keypair generated in ${took} ms`);
            onProgress?.({ phase: 'done', type, label, index, total, tookMs: took });
            return val;
        },
        (err) => {
            const took = Math.round(performance.now() - keygenStart);
            console.warn(`[keygen:${label}] failed after ${took} ms`, err);
            throw err;
        },
    );
}

export const prepareKeygens = $(async function <Arr extends EncryptionTypesThatRequireInputs[]>(
    signal: AbortSignal,
    encryptionTypes: Arr,
    onProgress?: (e: KeygenProgressEvent) => void,
) {
    const overallStart = performance.now();
    console.log(`[keygen] preparing keypairs for: ${encryptionTypes.map((t) => algorithmLabel[t] ?? t).join(', ')}`);

    const total = encryptionTypes.length;
    const promises: { type: EncryptionTypesThatRequireInputs, keys: Promise<any> }[] = []
    for (let index = 0; index < encryptionTypes.length; index++) {
        const type = encryptionTypes[index];
        const moduleLoadStart = performance.now();
        switch (type) {
            // https://www.npmjs.com/package/crystals-kyber-js
            case EncryptionTypes.crystalsKyber: {
                const Kyber1024 = await getKyber1024();
                const recipient = new Kyber1024();
                promises.push({
                    type, keys: getPromiseValueOrNull(timedKeygen(type, index, total, moduleLoadStart, () =>
                        recipient.generateKeyPair().then((arr: any) => ({
                            "publicKey": arr[0],
                            "privateKey": arr[1]
                        })), onProgress
                    ))
                })
                break;
            }
            // https://www.npmjs.com/package/hpke-js/v/1.2.3
            case EncryptionTypes.hpkeJs: {
                const suite = await getHpkeSuite();
                promises.push({ type, keys: getPromiseValueOrNull(timedKeygen(type, index, total, moduleLoadStart, () => suite.kem.generateKeyPair(), onProgress)) })
                break;
            }
            // https://www.npmjs.com/package/ntru
            case EncryptionTypes.ntru: {
                const ntru = await getNtru();
                promises.push({ type, keys: getPromiseValueOrNull(timedKeygen(type, index, total, moduleLoadStart, () => ntru.keyPair(), onProgress)) })
                break;
            }
            // https://www.npmjs.com/package/mceliece
            case EncryptionTypes.mceliece: {
                const mceliece = await getMceliece();
                promises.push({ type, keys: getPromiseValueOrNull(timedKeygen(type, index, total, moduleLoadStart, () => mceliece.keyPair(), onProgress)) })
                break;
            }
            // https://www.npmjs.com/package/@oqs/liboqs-js
            case EncryptionTypes.hqc: {
                const oqs = await getLiboqs();
                promises.push({
                    type, keys: getPromiseValueOrNull(timedKeygen(type, index, total, moduleLoadStart, async () => {
                        const inst = await oqs.createHQC256();
                        try {
                            const { publicKey, secretKey } = inst.generateKeyPair();
                            // Detach from the WASM-managed buffers so destroy()
                            // doesn't free memory still referenced by the caller.
                            return { publicKey: new Uint8Array(publicKey), privateKey: new Uint8Array(secretKey) };
                        } finally {
                            inst.destroy();
                        }
                    }, onProgress))
                })
                break;
            }
            case EncryptionTypes.frodokem: {
                const oqs = await getLiboqs();
                promises.push({
                    type, keys: getPromiseValueOrNull(timedKeygen(type, index, total, moduleLoadStart, async () => {
                        const inst = await oqs.createFrodoKEM976AES();
                        try {
                            const { publicKey, secretKey } = inst.generateKeyPair();
                            return { publicKey: new Uint8Array(publicKey), privateKey: new Uint8Array(secretKey) };
                        } finally {
                            inst.destroy();
                        }
                    }, onProgress))
                })
                break;
            }

            default:
                continue;
        }

    }

    function getPromiseValueOrNull<Val>(p: Promise<Val>): Promise<Val | null> {
        return new Promise((resolve, reject) =>
            p
                .catch(() => reject(null))
                .then((val) => resolve(val ?? null))
        )
    }

    await Promise.race([
        Promise.allSettled(promises.map(p => p.keys)),
        // The WASM keygens themselves can't be interrupted, but the caller
        // stops waiting (and reports a failure) once the signal fires.
        new Promise<never>((_, reject) => {
            const onAbort = () => reject(new Error('Key generation timed out'));
            if (signal.aborted) onAbort();
            else signal.addEventListener('abort', onAbort, { once: true });
        }),
    ])

    const results = [];
    for (let i = 0; i < promises.length; i++) {
        const promise = promises[i];
        results.push({
            type: promise.type,
            keys: await promise.keys
        })

    }

    console.log(`[keygen] all keypairs ready in ${Math.round(performance.now() - overallStart)} ms`);
    return results

})