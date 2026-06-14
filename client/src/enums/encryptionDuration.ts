import { SelectValue } from "~/components/inputs/SelectInput";
import { EncryptionTypes } from "./encryptionTypes";

export enum EncryptionDuration {
    Fast = 1,
    Medium = 2,
    High = 3,
    UltraHigh = 4
}

// Per-algorithm sender-side cost (keygen + encrypt/sign) in ms on a typical
// laptop. Used to weight the progress bar so each cascade step bumps the bar
// proportionally to the time it actually takes, not just 1/N.
// Values are deliberately rough — they sum to the tier estimates surfaced in
// the UI, see encryptionDurationEstimates.
export const algorithmSenderCostMs: Record<EncryptionTypes, number> = {
    [EncryptionTypes.superdilithium]: 110,
    [EncryptionTypes.hpkeJs]: 10,
    [EncryptionTypes.falcon]: 200,
    [EncryptionTypes.ntru]: 30,
    [EncryptionTypes.crystalsKyber]: 270,
    [EncryptionTypes.dilithiumCrystals]: 3000,
    [EncryptionTypes.mceliece]: 200,      // sender encrypt only; receiver keygen is the slow part (4–19 s)
    [EncryptionTypes.sphincs]: 32000,
    [EncryptionTypes.supersphincs]: 32000,
};

// Cost paid before the cascade starts: the receiver has to generate keypairs
// for every KEM in the tier and ship public keys back. Dominated by McEliece
// on High and above.
export const receiverKeygenCostMs: Record<EncryptionDuration, number> = {
    [EncryptionDuration.Fast]: 350,
    [EncryptionDuration.Medium]: 350,
    [EncryptionDuration.High]: 8000,
    [EncryptionDuration.UltraHigh]: 8000,
};

// Rough per-tier wall-clock estimates surfaced in the picker.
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

/**
 * Estimate total wall-clock for an encrypt-and-send round given the tier and
 * the message size. Most of the cost is keygen + per-block crypto; payload size
 * adds a small linear factor (rough rule of thumb: ~5 ms per KB).
 */
export function estimateEncryptionDurationMs(duration: EncryptionDuration, contentBytes: number): number {
    const tiers: EncryptionDuration[] = [
        EncryptionDuration.Fast,
        EncryptionDuration.Medium,
        EncryptionDuration.High,
        EncryptionDuration.UltraHigh,
    ];
    let cascadeCost = 0;
    for (const tier of tiers) {
        if (tier > duration) break;
        for (const type of encryptionDurationMappings[tier]) {
            cascadeCost += algorithmSenderCostMs[type];
        }
    }
    const sizeFactor = Math.max(0, contentBytes - 256) * 0.005; // ~5 ms / KB above 256 B
    return Math.round(receiverKeygenCostMs[duration] + cascadeCost + sizeFactor);
}

export function formatDurationMs(ms: number): string {
    if (ms < 1500) return `~${Math.max(1, Math.round(ms / 100) / 10)} sec`;
    if (ms < 60_000) return `~${Math.round(ms / 1000)} sec`;
    return `~${Math.round(ms / 6000) / 10} min`;
}
