import { component$ } from '@builder.io/qwik';
import { EncryptionDuration, encryptionDurationEstimates, encryptionDurationMappings } from '~/enums/encryptionDuration';
import { getTextForEncriptionType } from '~/enums/encryptionTypes';

const tiers: { id: EncryptionDuration; label: string }[] = [
    { id: EncryptionDuration.Fast, label: 'Fast' },
    { id: EncryptionDuration.Medium, label: 'Medium' },
    { id: EncryptionDuration.High, label: 'High' },
    { id: EncryptionDuration.UltraHigh, label: 'Ultra High' },
];

// Cumulative algorithm list per tier so each row shows the *total* cascade,
// not just what that tier adds.
function algorithmsFor(target: EncryptionDuration): string[] {
    const out: string[] = [];
    for (const tier of [EncryptionDuration.Fast, EncryptionDuration.Medium, EncryptionDuration.High, EncryptionDuration.UltraHigh]) {
        if (tier > target) break;
        for (const t of encryptionDurationMappings[tier]) out.push(getTextForEncriptionType(t));
    }
    return out;
}

export default component$(() => {
    return (
        <section class="flex flex-col gap-3">
            <h2 class="text-base font-medium">Strength tiers</h2>
            <div class="overflow-x-auto rounded-lg border border-white/10 bg-white/5">
                <table class="w-full border-collapse text-left text-sm">
                    <thead class="bg-white/5 text-xs uppercase tracking-wide opacity-70">
                        <tr>
                            <th class="px-4 py-3 font-medium">Tier</th>
                            <th class="px-4 py-3 font-medium">Wall clock</th>
                            <th class="px-4 py-3 font-medium">Cascade</th>
                        </tr>
                    </thead>
                    <tbody>
                        {tiers.map((tier) => (
                            <tr key={tier.id} class="border-t border-white/10 align-top">
                                <td class="px-4 py-3 font-medium">{tier.label}</td>
                                <td class="px-4 py-3 opacity-80">{encryptionDurationEstimates[tier.id]}</td>
                                <td class="px-4 py-3 opacity-80">{algorithmsFor(tier.id).join(' · ')}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <p class="text-xs opacity-60">
                Times include the receiver&apos;s keygen plus the sender&apos;s cascade. Classic McEliece dominates High, SPHINCS+ dominates
                Ultra High.
            </p>
        </section>
    );
});
