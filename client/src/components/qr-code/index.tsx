import { component$, useSignal, useStylesScoped$, useVisibleTask$ } from '@builder.io/qwik';
import styles from './index.css?inline';

type Props = {
    value: string;
    size?: number;
    ariaLabel?: string;
};

export default component$<Props>(({ value, size = 232, ariaLabel = 'QR code' }) => {
    useStylesScoped$(styles);
    const canvasRef = useSignal<HTMLCanvasElement>();
    const errorMsg = useSignal<string>('');

    useVisibleTask$(async ({ track }) => {
        track(() => value);
        track(() => size);
        const canvas = canvasRef.value;
        if (!canvas || !value) return;
        try {
            // Lazy-import keeps the QR encoder out of the SSR bundle and off
            // the critical path until the user actually opens the QR card.
            const { toCanvas } = await import('qrcode');
            await toCanvas(canvas, value, {
                width: size,
                margin: 1,
                errorCorrectionLevel: 'M',
                color: { dark: '#0a0a0a', light: '#ffffff' },
            });
            errorMsg.value = '';
        } catch (err) {
            errorMsg.value = err instanceof Error ? err.message : 'Failed to render QR';
        }
    });

    return (
        <div class="qr">
            <canvas ref={canvasRef} aria-label={ariaLabel} role="img" />
            {errorMsg.value && <p class="qr__error">{errorMsg.value}</p>}
        </div>
    );
});
