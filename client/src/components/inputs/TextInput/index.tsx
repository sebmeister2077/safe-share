import { component$, useId, useStyles$, useStylesScoped$ } from '@builder.io/qwik';
import styles from './index.css?inline';

type Props = { name: string; label: string };
export default component$<Props>(({ name, label }) => {
    useStylesScoped$(styles);

    const inputId = useId();

    return (
        <label for={inputId}>
            <span>{label}</span>
            <input id={inputId} type="text" name={name} />
        </label>
    );
});
