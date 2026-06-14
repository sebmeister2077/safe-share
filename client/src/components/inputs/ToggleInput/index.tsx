import { type PropFunction, component$, useId, useStylesScoped$, Slot } from '@builder.io/qwik';
import styles from './index.css?inline';

type Props = {
    checked: boolean;
    onChange$: PropFunction<(checked: boolean) => void>;
    label?: string;
    description?: string;
    name?: string;
    disabled?: boolean;
};

export default component$<Props>(({ checked, onChange$, label, description, name, disabled }) => {
    useStylesScoped$(styles);
    const id = useId();
    return (
        <label for={id} class="toggle">
            <input
                id={id}
                class="toggle__input"
                type="checkbox"
                role="switch"
                name={name}
                checked={checked}
                disabled={disabled}
                aria-checked={checked}
                onChange$={(_, el) => onChange$(el.checked)}
            />
            <span class="toggle__track" aria-hidden="true">
                <span class="toggle__thumb" />
            </span>
            <span class="toggle__body">
                {label && <span class="toggle__label">{label}</span>}
                {description && <span class="toggle__desc">{description}</span>}
                <Slot />
            </span>
        </label>
    );
});
