import { $, component$, useStylesScoped$, type QRL } from '@builder.io/qwik';
import QrCode from '~/components/qr-code';
import { notifyError, notifySuccess } from '~/utils/notify';
import styles from './index.css?inline';

type Props = {
    /** Full share URL the QR encodes. */
    url: string;
    /** Optional human-readable fingerprint to display alongside the QR (numeric / alphanumeric formats). */
    fingerprintCode?: string;
    fingerprintLabel?: string;
    onClose$?: QRL<() => void>;
};

export default component$<Props>(({ url, fingerprintCode, fingerprintLabel, onClose$ }) => {
    useStylesScoped$(styles);

    const handleCopyUrl$ = $(async () => {
        try {
            await navigator.clipboard.writeText(url);
            notifySuccess('Link copied to clipboard');
        } catch {
            notifyError('Could not copy link');
        }
    });

    return (
        <div class="card" role="region" aria-label="QR code handoff">
            <div class="card__head">
                <span class="card__title">QR handoff</span>
                {onClose$ && (
                    <button type="button" class="card__close" onClick$={onClose$} aria-label="Hide QR code">
                        Hide
                    </button>
                )}
            </div>
            <div class="card__body">
                <QrCode value={url} ariaLabel="Share link QR code" />
                <div class="card__meta">
                    <p class="card__hint">
                        Hold the receiver's phone camera up to this code — it will open the room link directly. Best used for in-person
                        handoff, where no attacker can substitute a different code on the way.
                    </p>
                    {fingerprintCode && (
                        <div class="card__fp">
                            <span class="card__fp-label">{fingerprintLabel ?? 'Verify code'}</span>
                            <code class="card__fp-value">{fingerprintCode}</code>
                            <span class="card__fp-note">
                                Read this aloud to the receiver after they scan — it confirms the QR carried the genuine signing key.
                            </span>
                        </div>
                    )}
                    <button type="button" class="card__copy" onClick$={handleCopyUrl$}>
                        Copy link instead
                    </button>
                </div>
            </div>
        </div>
    );
});
