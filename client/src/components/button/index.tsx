import { type QRL, component$, Slot, useStyles$ } from '@builder.io/qwik';
import styles from './index.css?inline';
type Props = {
    onClick$?: QRL<() => void>;
};
export default component$<Props>(({ onClick$ }) => {
    useStyles$(styles);
    return (
        <button onClick$={onClick$} class="button">
            <Slot />
        </button>
    );
});
