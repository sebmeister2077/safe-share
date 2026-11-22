import { component$ } from '@builder.io/qwik';
import {
    allDurations,
    authenticationDurationMappings,
    durationLabels,
    type EncryptionDuration,
    encryptionDurationEstimates,
    encryptionDurationMappings,
    formatSigningCost,
    signingCostMs,
} from '~/enums/encryptionDuration';
import { type EncryptionTypes, getTextForEncriptionType } from '~/enums/encryptionTypes';

// Cumulative algorithm list per tier so each row shows the *total* set, not
// just what that tier adds.
function algorithmsFor(mappings: Record<EncryptionDuration, readonly EncryptionTypes[]>, target: EncryptionDuration): string[] {
    return allDurations.filter((tier) => tier <= target).flatMap((tier) => mappings[tier].map(getTextForEncriptionType));
}

export default component$(() => {
    return (
        <section class="flex flex-col gap-3">
            <h2 class="text-base font-medium">Strength tiers</h2>
            <p class="text-sm opacity-70">
                Encryption and sender authentication are picked separately. Encryption keeps the contents secret; signatures prove who sent
                them.
            </p>
            <div class="overflow-x-auto rounded-lg border border-white/10 bg-white/5">
                <table class="w-full border-collapse text-left text-sm">
                    <thead class="bg-white/5 text-xs uppercase tracking-wide opacity-70">
                        <tr>
                            <th class="px-4 py-3 font-medium">Tier</th>
                            <th class="px-4 py-3 font-medium">Encryption</th>
                            <th class="px-4 py-3 font-medium">Wall clock</th>
                            <th class="px-4 py-3 font-medium">Sender signatures</th>
                            <th class="px-4 py-3 font-medium">Signing per send</th>
                        </tr>
                    </thead>
                    <tbody>
                        {allDurations.map((tier) => {
                            const addsEncryption = encryptionDurationMappings[tier].length > 0;
                            return (
                                <tr key={tier} class="border-t border-white/10 align-top">
                                    <td class="px-4 py-3 font-medium">{durationLabels[tier]}</td>
                                    <td class="px-4 py-3 opacity-80">
                                        {addsEncryption ? algorithmsFor(encryptionDurationMappings, tier).join(' · ') : '— (not offered)'}
                                    </td>
                                    <td class="px-4 py-3 opacity-80">{addsEncryption ? encryptionDurationEstimates[tier] : '—'}</td>
                                    <td class="px-4 py-3 opacity-80">{algorithmsFor(authenticationDurationMappings, tier).join(' · ')}</td>
                                    <td class="px-4 py-3 opacity-80">{formatSigningCost(signingCostMs(tier))}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            <p class="text-xs opacity-60">
                Encryption times include the receiver&apos;s keygen; Classic McEliece dominates High. SPHINCS+ signing dominates High and
                Ultra High authentication. HPKE (P-256) is disabled because a quantum computer breaks it.
            </p>
        </section>
    );
});
