import { EncryptionTypes } from "~/enums/encryptionTypes";
import { encryptionsThatRequireInput, EncryptionTypesThatRequireInputs } from "./handlePrepareEncription";
import { ArrayValues } from "~/models/UtilityTypes";
import { Kyber1024 } from 'crystals-kyber-js'
import { CipherSuite, KemId, KdfId, AeadId } from 'hpke-js'
import { ntru } from 'ntru'
import { mceliece } from "mceliece";
import { $ } from "@builder.io/qwik";
import { hpkeJsSuite } from "./encryptData";


export const prepareKeygens = $(async function <Arr extends EncryptionTypesThatRequireInputs[]>(signal: AbortSignal, encryptionTypes: Arr) {
    const promises: { type: EncryptionTypesThatRequireInputs, keys: Promise<any> }[] = []
    encryptionTypes.forEach(type => {

        switch (type) {
            // https://www.npmjs.com/package/crystals-kyber-js
            case EncryptionTypes.crystalsKyber: {
                const recipient = new Kyber1024();
                promises.push({
                    type, keys: getPromiseValueOrNull(recipient.generateKeyPair().then((arr) => ({
                        "publicKey": arr[0],
                        "privateKey": arr[1]
                    })))
                })
                break;
            }
            // https://www.npmjs.com/package/hpke-js/v/1.2.3
            case EncryptionTypes.hpkeJs: {


                promises.push({ type, keys: getPromiseValueOrNull(hpkeJsSuite!.kem.generateKeyPair()) })
                break;
            }
            // https://www.npmjs.com/package/ntru
            case EncryptionTypes.ntru: {
                promises.push({ type, keys: getPromiseValueOrNull(ntru.keyPair()) })
                break;
            }
            // https://www.npmjs.com/package/mceliece
            case EncryptionTypes.mceliece: {
                promises.push({ type, keys: getPromiseValueOrNull(mceliece.keyPair()) })
                break;
            }

            default:
                return;
        }

    })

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