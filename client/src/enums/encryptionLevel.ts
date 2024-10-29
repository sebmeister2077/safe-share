import { SelectValue } from "~/components/inputs/SelectInput";

export enum EncryptionLevels {
    Low,
    Medium,
    High,
    UltraHigh
}

export const encryptionLevelsList: SelectValue<EncryptionLevels>[] = [
    {
        id: EncryptionLevels.Low,
        name: "Low"
    },
    {
        id: EncryptionLevels.Medium,
        name: "Medium",
    },
    {
        id: EncryptionLevels.High,
        name: "High"
    },
    {
        id: EncryptionLevels.UltraHigh,
        name: "Ultra High"
    }
]