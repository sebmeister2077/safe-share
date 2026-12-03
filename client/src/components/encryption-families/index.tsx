import { component$, useSignal, useStylesScoped$, $ } from '@builder.io/qwik';
import { type EncryptionDuration, durationLabels } from '~/enums/encryptionDuration';
import { type AlgorithmEntry, type AlgorithmPurpose, getFamilyCoverage } from '~/enums/encryptionFamilies';
import styles from './index.css?inline';

interface Props {
    purpose: AlgorithmPurpose;
    duration: EncryptionDuration;
    title: string;
    defaultOpen?: boolean;
}

function statusLabel(algo: AlgorithmEntry): string {
    if (algo.status === 'disabled') return 'Disabled';
    if (algo.alwaysOn) return 'Always on';
    return algo.status === 'active' ? 'Active' : 'Not used';
}

export default component$<Props>(({ purpose, duration, title, defaultOpen = false }) => {
    useStylesScoped$(styles);
    const open = useSignal(defaultOpen);
    const coverage = getFamilyCoverage(purpose, duration);
    // Hybrids sit in two families, so count each algorithm once.
    const all = new Map(coverage.flatMap((e) => e.algorithms).map((a) => [a.type, a]));
    const total = all.size;
    const active = [...all.values()].filter((a) => a.status === 'active').length;
    const coveredFamilies = coverage.filter((e) => e.activeCount > 0).length;

    return (
        <div class="families">
            <button type="button" class="families__toggle" aria-expanded={open.value} onClick$={$(() => (open.value = !open.value))}>
                <span class="families__title">
                    <span class="families__label">{title}</span>
                    <span class="families__sub">
                        {active} of {total} algorithms active · {coveredFamilies} of {coverage.length} families covered
                    </span>
                </span>
                <span class={`families__chev ${open.value ? 'families__chev--open' : ''}`} aria-hidden="true" />
            </button>
            {open.value && (
                <div class="families__body">
                    <ul class="families__list">
                        {coverage.map((entry) => (
                            <li key={entry.family} class={`family ${entry.activeCount > 0 ? 'family--on' : 'family--off'}`}>
                                <div class="family__head">
                                    <span class="family__name">
                                        {entry.meta.label}
                                        <a
                                            class="family__wiki"
                                            href={entry.meta.wiki}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            aria-label={`${entry.meta.label} on Wikipedia`}
                                            onClick$={$((e: Event) => e.stopPropagation())}
                                        >
                                            wiki ↗
                                        </a>
                                    </span>
                                    {entry.algorithms.length > 0 ? (
                                        <span class="family__count">
                                            {entry.activeCount} / {entry.algorithms.length} active
                                        </span>
                                    ) : (
                                        <span class="family__missing">none available</span>
                                    )}
                                </div>
                                <p class="family__blurb">{entry.meta.blurb}</p>
                                {entry.emptyNote && <p class="family__note">{entry.emptyNote}</p>}
                                {entry.algorithms.length > 0 && (
                                    <ul class="family__algos">
                                        {entry.algorithms.map((a) => (
                                            <li key={a.type} class={`algo algo--${a.status}`} aria-disabled={a.status !== 'active'}>
                                                <span class="algo__name">{a.label}</span>
                                                {a.tier !== null ? (
                                                    <span class={`algo__tier algo__tier--${a.tier}`}>{durationLabels[a.tier]}</span>
                                                ) : (
                                                    <span class="algo__tier algo__tier--off">No tier</span>
                                                )}
                                                <span class="algo__role">{a.role}</span>
                                                <span class={`algo__state algo__state--${a.status}`}>{statusLabel(a)}</span>
                                                <span class="algo__cost">{a.costHint}</span>
                                                {a.detail && <span class="algo__detail">{a.detail}</span>}
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </div>
    );
});
