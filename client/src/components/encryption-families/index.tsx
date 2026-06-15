import { component$, useSignal, useStylesScoped$, $ } from '@builder.io/qwik';
import { EncryptionDuration } from '~/enums/encryptionDuration';
import { getFamilyCoverageForDuration } from '~/enums/encryptionFamilies';
import styles from './index.css?inline';

interface Props {
    duration: EncryptionDuration;
    defaultOpen?: boolean;
}

export default component$<Props>(({ duration, defaultOpen = false }) => {
    useStylesScoped$(styles);
    const open = useSignal(defaultOpen);
    const coverage = getFamilyCoverageForDuration(duration);
    const coveredCount = coverage.filter((e) => e.algorithms.length > 0).length;
    const missingCount = coverage.length - coveredCount;

    return (
        <div class="families">
            <button type="button" class="families__toggle" aria-expanded={open.value} onClick$={$(() => (open.value = !open.value))}>
                <span class="families__title">
                    <span class="families__label">Algorithm families in this cascade</span>
                    <span class="families__sub">
                        {coveredCount} covered · {missingCount} not implemented
                    </span>
                </span>
                <span class={`families__chev ${open.value ? 'families__chev--open' : ''}`} aria-hidden="true" />
            </button>
            {open.value && (
                <div class="families__body">
                    <ul class="families__list">
                        {coverage.map((entry) => {
                            const covered = entry.algorithms.length > 0;
                            return (
                                <li key={entry.family} class={`family ${covered ? 'family--on' : 'family--off'}`}>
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
                                                wiki↗
                                            </a>
                                        </span>
                                        {covered ? (
                                            <span class="family__count">
                                                {entry.algorithms.length} algorithm{entry.algorithms.length === 1 ? '' : 's'}
                                            </span>
                                        ) : (
                                            <span class="family__missing">not implemented</span>
                                        )}
                                    </div>
                                    <p class="family__blurb">{entry.meta.blurb}</p>
                                    {covered && (
                                        <ul class="family__algos">
                                            {entry.algorithms.map((a) => (
                                                <li key={a.type} class="family__algo">
                                                    <span class="family__algo-name">{a.label}</span>
                                                    <span class="family__algo-role">{a.role}</span>
                                                    {a.detail && <span class="family__algo-detail">{a.detail}</span>}
                                                </li>
                                            ))}
                                        </ul>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
        </div>
    );
});
