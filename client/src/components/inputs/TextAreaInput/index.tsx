import { component$, useId, useStyles$, useStylesScoped$ } from '@builder.io/qwik';
import styles from './index.css?inline';

type Props = { name: string; label: string; rows?: number; defaultValue?: string };
export default component$<Props>(({ name, label, rows = 6, defaultValue }) => {
    useStylesScoped$(styles);

    const inputId = useId();

    return (
        <label for={inputId}>
            {label}
            <textarea id={inputId} name={name} rows={rows} value={defaultValue} />
        </label>
    );
});
