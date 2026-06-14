import { SelectValue } from "~/components/inputs/SelectInput";
import { EncryptionTypes } from "./encryptionTypes";

export enum EncryptionDuration {
    Fast = 1,
    Medium = 2,
    High = 3,
    UltraHigh = 4
}

// Rough wall-clock estimates per duration tier on a modern laptop. They sum
// the keygen + encrypt + decrypt costs of every algorithm cascaded for the
// tier (see the inline benchmarks under encryptionDurationMappings below).
export const encryptionDurationEstimates: Record<EncryptionDuration, string> = {
    [EncryptionDuration.Fast]: "~1 sec",
    [EncryptionDuration.Medium]: "~3-5 sec",
    [EncryptionDuration.High]: "~10-25 sec",
    [EncryptionDuration.UltraHigh]: "~60-90 sec",
};

export const encryptionDurationDescriptions: Record<EncryptionDuration, string> = {
    [EncryptionDuration.Fast]: "Lattice + hybrid public-key (Kyber, NTRU, HPKE, Falcon, SuperDilithium).",
    [EncryptionDuration.Medium]: "Adds Dilithium Crystals on top of the Fast cascade.",
    [EncryptionDuration.High]: "Adds Classic McEliece — slow keygen, very strong KEM.",
    [EncryptionDuration.UltraHigh]: "Adds SPHINCS+ and SuperSPHINCS — hash-based, very slow.",
};

export const encryptionDurationsList: SelectValue<EncryptionDuration>[] = [
    {
        id: EncryptionDuration.Fast,
        name: `Fast (${encryptionDurationEstimates[EncryptionDuration.Fast]})`,
        description: encryptionDurationDescriptions[EncryptionDuration.Fast],
    },
    {
        id: EncryptionDuration.Medium,
        name: `Medium (${encryptionDurationEstimates[EncryptionDuration.Medium]})`,
        description: encryptionDurationDescriptions[EncryptionDuration.Medium],
    },
    {
        id: EncryptionDuration.High,
        name: `High (${encryptionDurationEstimates[EncryptionDuration.High]})`,
        description: encryptionDurationDescriptions[EncryptionDuration.High],
    },
    {
        id: EncryptionDuration.UltraHigh,
        name: `Ultra High (${encryptionDurationEstimates[EncryptionDuration.UltraHigh]})`,
        description: encryptionDurationDescriptions[EncryptionDuration.UltraHigh],
    },
];

export const encryptionDurationMappings = {
    // < 500 ms — lattice KEMs and signatures with cheap keygen/encrypt
    [EncryptionDuration.Fast]: [
        EncryptionTypes.superdilithium, // 100ms keygen, 2-10ms enc/dec
        EncryptionTypes.hpkeJs,         // 8ms keygen, 0.01ms enc
        EncryptionTypes.falcon,         // ~100ms keygen, ~100ms enc/dec
        EncryptionTypes.ntru,           // 200ms keygen, ~20ms enc/dec
        EncryptionTypes.crystalsKyber,  // 20ms keygen, 500ms enc/dec
    ] as const,
    // < 5s — adds Dilithium Crystals (~3s keygen, 6ms enc/dec)
    [EncryptionDuration.Medium]: [EncryptionTypes.dilithiumCrystals] as const,
    // adds Classic McEliece — keygen 4-19s, enc/dec ~200ms
    [EncryptionDuration.High]: [EncryptionTypes.mceliece] as const,
    // > 20s — adds SPHINCS+ and SuperSPHINCS — keygen 2-3s, enc/dec ~30s each
    [EncryptionDuration.UltraHigh]: [EncryptionTypes.sphincs, EncryptionTypes.supersphincs] as const,
} satisfies Record<EncryptionDuration, EncryptionTypes[]>;
