import { $ } from "@builder.io/qwik"
import { Socket } from "socket.io-client"
import { EncryptionDuration, encryptionMappings } from "~/enums/encryptionDuration"
import { EncryptionTypes } from "~/enums/encryptionTypes"
import { SocketEventTypes } from "~/enums/SocketEventTypes"



const encryptionsThatRequireInput = [
    EncryptionTypes.ntru, EncryptionTypes.crystalsKyber, EncryptionTypes.mceliece, EncryptionTypes.hpkeJs
]
export const handlePrepareEncryption = $(async (encryptionDuration: EncryptionDuration, socket: Socket) => {
    const typesToBeFetched: EncryptionTypes[] = [];
    encryptionsThatRequireInput.forEach(encryptionType => {
        for (let i = 1; i < encryptionDuration; i++) {
            if (encryptionMappings[i as EncryptionDuration].includes(encryptionType)) {
                typesToBeFetched.push(encryptionType);
                break;
            }

        }
    })

    const response = await handleRequestPublicKey(typesToBeFetched)
    console.log("🚀 ~ handlePrepareEncryption ~ response:", response)

    async function handleRequestPublicKey(encryptionTypes: EncryptionTypes[]): Promise<any> {
        return socket.emitWithAck(SocketEventTypes.RequestPublicRequestKey, { encryptionTypes })
    }
})