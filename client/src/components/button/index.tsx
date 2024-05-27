import { type QRL, component$, Slot, useStyles$, QwikIntrinsicElements } from '@builder.io/qwik';
import styles from './index.css?inline';
type Props = {
    onClick$?: QRL<() => void>;
    type?: QwikIntrinsicElements['button']['type'];
};
export default component$<Props>(({ onClick$, type = 'button' }) => {
    useStyles$(styles);
    return (
        <button onClick$={onClick$} class="button" type={type}>
            <Slot />
        </button>
    );
});
