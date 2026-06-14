import { $, type QRL, component$, useSignal, useStylesScoped$ } from '@builder.io/qwik';
import { type FingerprintFormat, formatFingerprint } from '~/utils/transport/payload';
import { notifyError, notifySuccess } from '~/utils/notify';
import styles from './FingerprintDisplay.css?inline';

type Props = {
    bytes: Uint8Array | null;
    label?: string;
    /** Default format. `compact` is base64url (URL-safe), `numeric` is digit groups, `alpha` is Crockford base32. */
    defaultFormat?: FingerprintFormat;
    /** When provided, the component is controlled — `format` is the source of truth and the parent is notified on every tab click. */
    format?: FingerprintFormat;
    onFormatChange$?: QRL<(format: FingerprintFormat) => void>;
    /** Hide the format tabs and lock to the active format. Useful after OOB verification, where switching tabs would show a different (and confusingly truncated) value. */
    lockFormat?: boolean;
};

const formatOptions: { id: FingerprintFormat; label: string; hint: string }[] = [
    { id: 'compact', label: 'URL', hint: 'Same form baked into the share link.' },
    { id: 'numeric', label: 'Numeric', hint: 'Digits only — easy to read aloud over the phone.' },
    { id: 'alpha', label: 'Alphanumeric', hint: 'Letters + digits, case-insensitive (Crockford base32).' },
];

export default component$<Props>(
    ({ bytes, label = 'Fingerprint', defaultFormat = 'compact', format, onFormatChange$, lockFormat = false }) => {
        useStylesScoped$(styles);
        const internal = useSignal<FingerprintFormat>(defaultFormat);
        const active: FingerprintFormat = format ?? internal.value;
        const value = bytes ? formatFingerprint(bytes, active) : '';
        const activeHint = formatOptions.find((o) => o.id === active)?.hint ?? '';
        // Ref to the rendered <code>. Reading `textContent` at click time
        // guarantees we copy exactly the string the user is looking at,
        // regardless of how Qwik captures / serializes closure state.
        const valueRef = useSignal<HTMLElement>();

        const handleSelect$ = $((next: FingerprintFormat) => {
            if (format === undefined) internal.value = next;
            if (onFormatChange$) onFormatChange$(next);
        });

        const handleCopy$ = $(async (event: Event) => {
            event.stopPropagation();
            const text = valueRef.value?.textContent?.trim() ?? '';
            if (!text || text === 'generating…') return;
            try {
                await navigator.clipboard.writeText(text);
                notifySuccess(`${label} copied`);
            } catch {
                notifyError(`Could not copy ${label.toLowerCase()}`);
            }
        });

        return (
            <div class="wrap">
                <div class="head">
                    <span class="head__label">{label}</span>
                    {!lockFormat && (
                        <div class="tabs" role="tablist" aria-label="Fingerprint format">
                            {formatOptions.map((opt) => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={active === opt.id}
                                    class={`tab${active === opt.id ? ' tab--active' : ''}`}
                                    onClick$={() => handleSelect$(opt.id)}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    )}
                </div>
                <div class="body">
                    <code class="value" ref={valueRef}>
                        {value || 'generating…'}
                    </code>
                    {value && (
                        <button type="button" onClick$={handleCopy$} class="copy">
                            Copy
                        </button>
                    )}
                </div>
                {!lockFormat && <p class="hint">{activeHint}</p>}
            </div>
        );
    },
);
