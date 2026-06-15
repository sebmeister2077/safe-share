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
// Numbers come from a Node WASM benchmark on an i7-9750H × ~2 to approximate
// browser cold-start; see /memories/repo/perf-notes if rerun.
export const algorithmSenderCostMs: Record<EncryptionTypes, number> = {
    [EncryptionTypes.superdilithium]: 110,
    [EncryptionTypes.hpkeJs]: 10,
    [EncryptionTypes.falcon]: 200,
    [EncryptionTypes.ntru]: 30,
    [EncryptionTypes.crystalsKyber]: 270,
    [EncryptionTypes.dilithiumCrystals]: 3000,
    [EncryptionTypes.mceliece]: 200,      // sender encrypt only; receiver keygen is the slow part (4–19 s)
    [EncryptionTypes.sphincs]: 14000,     // measured 6–7 s sign in Node WASM; ~12–15 s in-browser cold
    [EncryptionTypes.supersphincs]: 14000, // same SPHINCS+ cost + negligible Ed25519/SHA-512 wrap
    // liboqs-js WASM, Node bench × ~2 for browser cold start. See scripts/bench-pq.mjs.
    [EncryptionTypes.mayo]: 70,           // 14 ms keygen + 19 ms sign (Node) → ~70 ms in browser
    [EncryptionTypes.hqc]: 200,           // 91 ms encap (Node) → ~180 ms in browser + ~20 ms AES wrap
    [EncryptionTypes.frodokem]: 60,       // 26 ms encap (Node) → ~50 ms in browser + ~10 ms AES wrap
};

// Cost paid before the cascade starts: the receiver has to generate keypairs
// for every KEM in the tier and ship public keys back. Dominated by McEliece
// on High and above. UltraHigh adds SPHINCS+/SuperSPHINCS, which are signature
// schemes run on the SENDER — the receiver does not generate extra keys for
// those, so UltraHigh receiver cost equals High.
export const receiverKeygenCostMs: Record<EncryptionDuration, number> = {
    [EncryptionDuration.Fast]: 4400,      // + ~50 ms FrodoKEM-976 keygen on top of existing 3 KEMs
    [EncryptionDuration.Medium]: 6500,    // + ~100 ms HQC-256 keygen on top of Fast tier
    [EncryptionDuration.High]: 24150,     // McEliece dominates; HQC/Frodo deltas are negligible here
    [EncryptionDuration.UltraHigh]: 24150,
};

// Rough per-tier wall-clock estimates surfaced in the picker.
export const encryptionDurationEstimates: Record<EncryptionDuration, string> = {
    [EncryptionDuration.Fast]: "~5 sec",
    [EncryptionDuration.Medium]: "~7-10 sec",
    [EncryptionDuration.High]: "~24-40 sec",
    [EncryptionDuration.UltraHigh]: "~50-90 sec",
};

export const encryptionDurationDescriptions: Record<EncryptionDuration, string> = {
    [EncryptionDuration.Fast]: "Lattice + multivariate + hybrid PKE (Kyber, NTRU, FrodoKEM, HPKE, Falcon, MAYO, SuperDilithium).",
    [EncryptionDuration.Medium]: "Adds Dilithium Crystals and HQC (code-based KEM) on top of the Fast cascade.",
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
    // < 500 ms — lattice/multivariate KEMs and signatures with cheap keygen/encrypt
    [EncryptionDuration.Fast]: [
        EncryptionTypes.superdilithium, // 100ms keygen, 2-10ms enc/dec
        EncryptionTypes.hpkeJs,         // 8ms keygen, 0.01ms enc
        EncryptionTypes.falcon,         // ~100ms keygen, ~100ms enc/dec
        EncryptionTypes.ntru,           // 200ms keygen, ~20ms enc/dec
        EncryptionTypes.crystalsKyber,  // 20ms keygen, 500ms enc/dec
        EncryptionTypes.frodokem,       // ~25ms keygen + encap; plain-LWE diversifier
        EncryptionTypes.mayo,           // ~14ms keygen + 19ms sign; multivariate
    ] as const,
    // < 5s — adds Dilithium Crystals (~3s keygen, 6ms enc/dec) and HQC (code-based KEM)
    [EncryptionDuration.Medium]: [
        EncryptionTypes.dilithiumCrystals,
        EncryptionTypes.hqc,            // ~50ms keygen + 90ms encap; quasi-cyclic codes
    ] as const,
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
    if (ms < 1500) return `${Math.max(1, Math.round(ms / 100) / 10)} sec`;
    if (ms < 60_000) return `${Math.round(ms / 1000)} sec`;
    return `${Math.round(ms / 6000) / 10} min`;
}
