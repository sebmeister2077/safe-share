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
import SectionHeading from './SectionHeading';

// Cumulative algorithm list per tier so each row shows the *total* set, not
// just what that tier adds.
function algorithmsFor(mappings: Record<EncryptionDuration, readonly EncryptionTypes[]>, target: EncryptionDuration): string[] {
    return allDurations.filter((tier) => tier <= target).flatMap((tier) => mappings[tier].map(getTextForEncriptionType));
}

const tierDot = ['bg-success', 'bg-info', 'bg-warn', 'bg-danger'];

export default component$(() => {
    return (
        <section id="strength" class="flex scroll-mt-24 flex-col gap-8">
            <SectionHeading
                eyebrow="Strength tiers"
                title="Pick how paranoid you want to be"
                description="Encryption and sender authentication are chosen separately. Encryption keeps the contents secret; signatures prove who sent them."
            />
            <div class="overflow-x-auto rounded-lg border border-line bg-bg-card">
                <table class="w-full min-w-[720px] border-collapse text-left text-sm">
                    <thead class="border-b border-line text-xs text-fg-muted">
                        <tr>
                            <th class="px-4 py-3 font-medium">Tier</th>
                            <th class="px-4 py-3 font-medium">Encryption</th>
                            <th class="px-4 py-3 font-medium">Wall clock</th>
                            <th class="px-4 py-3 font-medium">Sender signatures</th>
                            <th class="px-4 py-3 font-medium">Signing per send</th>
                        </tr>
                    </thead>
                    <tbody>
                        {allDurations.map((tier, i) => {
                            const addsEncryption = encryptionDurationMappings[tier].length > 0;
                            return (
                                <tr key={tier} class="border-t border-line align-top first:border-t-0">
                                    <td class="whitespace-nowrap px-4 py-3 font-medium">
                                        <span class="inline-flex items-center gap-2">
                                            <span class={`h-1.5 w-1.5 rounded-full ${tierDot[i] ?? 'bg-fg-muted'}`} aria-hidden="true" />
                                            {durationLabels[tier]}
                                        </span>
                                    </td>
                                    <td class="px-4 py-3 text-fg-secondary">
                                        {addsEncryption ? (
                                            algorithmsFor(encryptionDurationMappings, tier).join(' · ')
                                        ) : (
                                            <span class="text-fg-muted">Not offered</span>
                                        )}
                                    </td>
                                    <td class="whitespace-nowrap px-4 py-3 font-mono text-xs text-fg-secondary">
                                        {addsEncryption ? encryptionDurationEstimates[tier] : '—'}
                                    </td>
                                    <td class="px-4 py-3 text-fg-secondary">{algorithmsFor(authenticationDurationMappings, tier).join(' · ')}</td>
                                    <td class="whitespace-nowrap px-4 py-3 font-mono text-xs text-fg-secondary">
                                        {formatSigningCost(signingCostMs(tier))}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            <p class="text-sm text-fg-muted">
                Encryption times include the receiver&apos;s keygen; Classic McEliece dominates High. SPHINCS+ signing dominates High and
                Ultra High authentication. HPKE (P-256) is disabled because a quantum computer breaks it.
            </p>
        </section>
    );
});
