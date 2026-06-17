import { type QRL, component$, Slot, useStyles$, QwikIntrinsicElements } from '@builder.io/qwik';
import styles from './index.css?inline';
type Props = {
    onClick$?: QRL<() => void>;
    type?: QwikIntrinsicElements['button']['type'];
    disabled?: boolean;
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
};
export default component$<Props>(({ onClick$, type = 'button', disabled = false, variant = 'primary' }) => {
    useStyles$(styles);
    return (
        <button onClick$={onClick$} class={`button button--${variant}`} type={type} disabled={disabled}>
            <Slot />
        </button>
    );
});
