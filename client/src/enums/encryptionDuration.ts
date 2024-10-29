import { SelectValue } from "~/components/inputs/SelectInput";
import { EncryptionTypes } from "./encryptionTypes";

export enum EncryptionDuration {
    Fast = 1,
    Medium = 2,
    High = 3,
    UltraHigh = 4
}

export const encryptionDurationsList: SelectValue<EncryptionDuration>[] = [
    {
        id: EncryptionDuration.Fast,
        name: "Fast"
    },
    {
        id: EncryptionDuration.Medium,
        name: "Medium",
    },
    {
        id: EncryptionDuration.High,
        name: "High"
    },
    {
        id: EncryptionDuration.UltraHigh,
        name: "Ultra High"
    }
]

export const encryptionMappings: Record<EncryptionDuration, EncryptionTypes[]> = {
    // < 500 ms
    [EncryptionDuration.Fast]: [
        EncryptionTypes.superdilithium,
        EncryptionTypes.hpkeJs,
        EncryptionTypes.falcon,
        EncryptionTypes.ntru,
        EncryptionTypes.crystalsKyber
    ],
    // < 5s
    [EncryptionDuration.Medium]: [EncryptionTypes.dilithiumCrystals],
    [EncryptionDuration.High]: [EncryptionTypes.mceliece],
    // > 20s
    [EncryptionDuration.UltraHigh]: [EncryptionTypes.sphincs, EncryptionTypes.supersphincs]
}