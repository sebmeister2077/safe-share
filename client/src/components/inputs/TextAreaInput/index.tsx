import { component$, type QRL, useId, useStylesScoped$ } from '@builder.io/qwik';
import styles from './index.css?inline';

type Props = {
    name: string;
    label: string;
    rows?: number;
    defaultValue?: string;
    onInput$?: QRL<(e: Event, el: HTMLTextAreaElement) => void>;
};
export default component$<Props>(({ name, label, rows = 6, defaultValue, onInput$ }) => {
    useStylesScoped$(styles);

    const inputId = useId();

    return (
        <label for={inputId}>
            {label}
            <textarea id={inputId} name={name} rows={rows} value={defaultValue} onInput$={onInput$} />
        </label>
    );
});
