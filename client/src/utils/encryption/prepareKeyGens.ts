import { EncryptionTypes } from "~/enums/encryptionTypes";
import { encryptionsThatRequireInput, EncryptionTypesThatRequireInputs } from "./handlePrepareEncription";
import { ArrayValues } from "~/models/UtilityTypes";
import { $ } from "@builder.io/qwik";
import { getHpkeSuite, getKyber1024, getMceliece, getNtru } from "./cryptoLazy";


export const prepareKeygens = $(async function <Arr extends EncryptionTypesThatRequireInputs[]>(signal: AbortSignal, encryptionTypes: Arr) {
    const promises: { type: EncryptionTypesThatRequireInputs, keys: Promise<any> }[] = []
    for (const type of encryptionTypes) {

        switch (type) {
            // https://www.npmjs.com/package/crystals-kyber-js
            case EncryptionTypes.crystalsKyber: {
                const Kyber1024 = await getKyber1024();
                const recipient = new Kyber1024();
                promises.push({
                    type, keys: getPromiseValueOrNull(recipient.generateKeyPair().then((arr: any) => ({
                        "publicKey": arr[0],
                        "privateKey": arr[1]
                    })))
                })
                break;
            }
            // https://www.npmjs.com/package/hpke-js/v/1.2.3
            case EncryptionTypes.hpkeJs: {
                const suite = await getHpkeSuite();
                promises.push({ type, keys: getPromiseValueOrNull(suite.kem.generateKeyPair()) })
                break;
            }
            // https://www.npmjs.com/package/ntru
            case EncryptionTypes.ntru: {
                const ntru = await getNtru();
                promises.push({ type, keys: getPromiseValueOrNull(ntru.keyPair()) })
                break;
            }
            // https://www.npmjs.com/package/mceliece
            case EncryptionTypes.mceliece: {
                const mceliece = await getMceliece();
                promises.push({ type, keys: getPromiseValueOrNull(mceliece.keyPair()) })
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

    await Promise.allSettled(promises.map(p => p.keys))

    const results = [];
    for (let i = 0; i < promises.length; i++) {
        const promise = promises[i];
        results.push({
            type: promise.type,
            keys: await promise.keys
        })

    }

    return results

})