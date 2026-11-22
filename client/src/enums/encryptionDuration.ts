import { SelectValue } from "~/components/inputs/SelectInput";
import { EncryptionTypes, type SignatureAlgorithm } from "./encryptionTypes";

export enum EncryptionDuration {
    Fast = 1,
    Medium = 2,
    High = 3,
    UltraHigh = 4
}

export const allDurations = [
    EncryptionDuration.Fast,
    EncryptionDuration.Medium,
    EncryptionDuration.High,
    EncryptionDuration.UltraHigh,
] as const;

export const durationLabels: Record<EncryptionDuration, string> = {
    [EncryptionDuration.Fast]: 'Fast',
    [EncryptionDuration.Medium]: 'Medium',
    [EncryptionDuration.High]: 'High',
    [EncryptionDuration.UltraHigh]: 'Ultra High',
};

// Per-algorithm sender-side cost in ms on a typical laptop: encapsulate + AES
// wrap for KEMs, one detached signature for signature schemes (their keypairs
// are generated once per room, not per send). Used to weight the progress bar
// and the estimates. Numbers come from a Node WASM benchmark on an i7-9750H
// × ~2 to approximate browser cold-start; see scripts/bench-pq.mjs.
export const algorithmSenderCostMs: Record<EncryptionTypes, number> = {
    [EncryptionTypes.hpkeJs]: 10,         // disabled (quantum-breakable), kept for reference
    [EncryptionTypes.ntru]: 30,
    [EncryptionTypes.crystalsKyber]: 270,
    [EncryptionTypes.mceliece]: 200,      // sender encrypt only; receiver keygen is the slow part (4–19 s)
    [EncryptionTypes.hqc]: 200,           // 91 ms encap (Node) → ~180 ms in browser + ~20 ms AES wrap
    [EncryptionTypes.frodokem]: 60,       // 26 ms encap (Node) → ~50 ms in browser + ~10 ms AES wrap
    [EncryptionTypes.ntruHps]: 15,        // 0.6 ms encap (Node); module load + AES wrap dominate
    [EncryptionTypes.mlKem]: 15,          // 0.4 ms encap (Node); module load + AES wrap dominate
    [EncryptionTypes.dilithiumCrystals]: 60,
    [EncryptionTypes.falcon]: 100,
    [EncryptionTypes.mayo]: 40,           // 19 ms sign (Node)
    [EncryptionTypes.superdilithium]: 30,
    [EncryptionTypes.sphincs]: 14000,     // measured 6–7 s sign in Node WASM; ~12–15 s in-browser cold
    [EncryptionTypes.supersphincs]: 14000, // same SPHINCS+ cost + negligible Ed25519/SHA-512 wrap
};

// Short "is it worth it" cost hint shown next to each algorithm in the picker.
export const algorithmCostHint: Record<EncryptionTypes, string> = {
    [EncryptionTypes.hpkeJs]: '~10 ms',
    [EncryptionTypes.ntru]: '~0.2 s receiver keygen',
    [EncryptionTypes.crystalsKyber]: '~0.3 s',
    [EncryptionTypes.frodokem]: '~0.1 s',
    [EncryptionTypes.ntruHps]: '~0.1 s receiver keygen',
    [EncryptionTypes.mlKem]: '<10 ms',
    [EncryptionTypes.hqc]: '~0.3 s',
    [EncryptionTypes.mceliece]: '4–19 s receiver keygen',
    [EncryptionTypes.dilithiumCrystals]: '~60 ms per signature',
    [EncryptionTypes.falcon]: '~0.1 s per signature',
    [EncryptionTypes.mayo]: '~40 ms per signature',
    [EncryptionTypes.superdilithium]: '~30 ms per signature',
    [EncryptionTypes.sphincs]: '~14 s per signature',
    [EncryptionTypes.supersphincs]: '~14 s per signature',
};

// Cost paid before the cascade starts: the receiver has to generate keypairs
// for every KEM in the tier and ship public keys back. Dominated by McEliece
// on High. UltraHigh adds no KEM, so its cost equals High.
export const receiverKeygenCostMs: Record<EncryptionDuration, number> = {
    [EncryptionDuration.Fast]: 4500,      // + ~80 ms NTRU-HPS and ~1 ms ML-KEM keygen (browser) on top of the original three
    [EncryptionDuration.Medium]: 6600,    // + ~100 ms HQC-256 keygen on top of Fast tier
    [EncryptionDuration.High]: 24250,     // McEliece dominates; HQC/Frodo/NTRU deltas are negligible here
    [EncryptionDuration.UltraHigh]: 24250,
};

// Rough per-tier wall-clock estimates surfaced in the picker.
export const encryptionDurationEstimates: Record<EncryptionDuration, string> = {
    [EncryptionDuration.Fast]: "~5 sec",
    [EncryptionDuration.Medium]: "~7 sec",
    [EncryptionDuration.High]: "~25-40 sec",
    [EncryptionDuration.UltraHigh]: "~25-40 sec",
};

export const encryptionDurationDescriptions: Record<EncryptionDuration, string> = {
    [EncryptionDuration.Fast]: "Five lattice KEMs over four different lattice problems: ML-KEM and Kyber (module-LWE), NTRU, NTRU Prime and FrodoKEM (plain LWE).",
    [EncryptionDuration.Medium]: "Adds HQC, a code-based KEM, so even a break of every lattice problem is not enough.",
    [EncryptionDuration.High]: "Adds Classic McEliece — the most conservative code-based KEM, with slow receiver keygen.",
    [EncryptionDuration.UltraHigh]: "Same as High: there is no further encryption algorithm worth adding.",
};

// UltraHigh is not offered for encryption: it would add nothing over High.
export const encryptionDurationsList: SelectValue<EncryptionDuration>[] = [
    EncryptionDuration.Fast,
    EncryptionDuration.Medium,
    EncryptionDuration.High,
].map((id) => ({
    id,
    name: `${durationLabels[id]} (${encryptionDurationEstimates[id]})`,
    description: encryptionDurationDescriptions[id],
}));

// Encryption cascade: KEMs only. HPKE (P-256 ECDH) is disabled — Shor's
// algorithm breaks it — so it is in no tier.
export const encryptionDurationMappings = {
    [EncryptionDuration.Fast]: [
        EncryptionTypes.ntru,           // NTRU Prime sntrup1277: 200ms keygen, ~20ms enc/dec
        EncryptionTypes.crystalsKyber,  // round-3 Kyber: 20ms keygen, 500ms enc/dec
        EncryptionTypes.frodokem,       // ~25ms keygen + encap; plain-LWE diversifier
        EncryptionTypes.ntruHps,        // ~40ms keygen, <1ms encap; classic NTRU over x^n - 1
        EncryptionTypes.mlKem,          // <1ms keygen + encap; FIPS 203, independent implementation from the Kyber layer
    ] as const,
    [EncryptionDuration.Medium]: [
        EncryptionTypes.hqc,            // ~50ms keygen + 90ms encap; quasi-cyclic codes
    ] as const,
    // adds Classic McEliece — keygen 4-19s, enc/dec ~200ms
    [EncryptionDuration.High]: [EncryptionTypes.mceliece] as const,
    [EncryptionDuration.UltraHigh]: [] as const,
} satisfies Record<EncryptionDuration, EncryptionTypes[]>;

// Sender authentication: every selected scheme signs every frame and all of
// them must verify. Dilithium (Fast) is always on.
export const authenticationDurationMappings = {
    [EncryptionDuration.Fast]: [EncryptionTypes.dilithiumCrystals, EncryptionTypes.falcon, EncryptionTypes.mayo] as const,
    [EncryptionDuration.Medium]: [EncryptionTypes.superdilithium] as const,
    [EncryptionDuration.High]: [EncryptionTypes.sphincs] as const,
    [EncryptionDuration.UltraHigh]: [EncryptionTypes.supersphincs] as const,
} satisfies Record<EncryptionDuration, SignatureAlgorithm[]>;

export function getAuthenticationTypesForDuration(duration: EncryptionDuration): SignatureAlgorithm[] {
    return allDurations.filter((tier) => tier <= duration).flatMap((tier) => authenticationDurationMappings[tier]);
}

// Sender-side signing cost for one transfer. Text sends sign one frame; file
// sends sign two (file-meta and file-end).
export function signingCostMs(authDuration: EncryptionDuration, signedFrames = 1): number {
    return getAuthenticationTypesForDuration(authDuration).reduce((sum, type) => sum + algorithmSenderCostMs[type], 0) * signedFrames;
}

export const authenticationDurationDescriptions: Record<EncryptionDuration, string> = {
    [EncryptionDuration.Fast]: "Dilithium (ML-DSA), Falcon and MAYO: lattice and multivariate signatures, all fast.",
    [EncryptionDuration.Medium]: "Adds superDilithium, a Dilithium + Ed25519 hybrid.",
    [EncryptionDuration.High]: "Adds SPHINCS+, which relies only on hash functions — the most conservative assumption, but slow to sign.",
    [EncryptionDuration.UltraHigh]: "Adds superSPHINCS, a SPHINCS+ + Ed25519 hybrid. Doubles the slow signing time.",
};

// `formatDurationMs` rounds sub-second values up to "1 sec", which would make
// the fast signers look as slow as each other.
export function formatSigningCost(ms: number): string {
    return ms < 1000 ? '<1 sec' : formatDurationMs(ms);
}

export const authenticationDurationsList: SelectValue<EncryptionDuration>[] = allDurations.map((id) => ({
    id,
    name: `${durationLabels[id]} (+${formatSigningCost(signingCostMs(id))} per send)`,
    description: authenticationDurationDescriptions[id],
}));

/**
 * Estimate total wall-clock for an encrypt-and-send round given the tiers and
 * the message size. Most of the cost is keygen + per-block crypto + signing;
 * payload size adds a small linear factor (rough rule of thumb: ~5 ms per KB).
 */
export function estimateEncryptionDurationMs(
    duration: EncryptionDuration,
    contentBytes: number,
    authDuration: EncryptionDuration = EncryptionDuration.Fast,
    signedFrames = 1,
): number {
    let cascadeCost = 0;
    for (const tier of allDurations) {
        if (tier > duration) break;
        for (const type of encryptionDurationMappings[tier]) {
            cascadeCost += algorithmSenderCostMs[type];
        }
    }
    const sizeFactor = Math.max(0, contentBytes - 256) * 0.005; // ~5 ms / KB above 256 B
    return Math.round(receiverKeygenCostMs[duration] + cascadeCost + signingCostMs(authDuration, signedFrames) + sizeFactor);
}

export function formatDurationMs(ms: number): string {
    if (ms < 1500) return `${Math.max(1, Math.round(ms / 100) / 10)} sec`;
    if (ms < 60_000) return `${Math.round(ms / 1000)} sec`;
    return `${Math.round(ms / 6000) / 10} min`;
}
