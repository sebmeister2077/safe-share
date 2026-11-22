import { $, component$, QRL, QwikChangeEvent, useId, useSignal, useStylesScoped$ } from '@builder.io/qwik';
import styles from './index.css?inline';

export type SelectValue<Id extends string | number = string> = {
    id: Id;
    name: string;
    /** Optional secondary text. Rendered next to the select for the active option. */
    description?: string;
};
type Props<Id extends string | number = string> = {
    values: SelectValue<Id>[];
    name: string;
    label?: string;
    multiple?: boolean;
    defaultValue?: Id;
    /** Controlled value; overrides the internal selection when set. */
    value?: Id;
    disabled?: boolean;
    onChange$?: QRL<(e: QwikChangeEvent<HTMLSelectElement>) => void>;
};
export default component$(<Id extends string | number = string>({ name, label = name
        .at(0)
        ?.toLowerCase() + name.slice(1), values, multiple, defaultValue, value, disabled, onChange$ }: Props<Id>) => {
    const id = useId();
    useStylesScoped$(styles);
    const selected = useSignal<Id | undefined>(defaultValue ?? values[0]?.id);
    const current = value ?? selected.value;
    const activeDescription = values.find((v) => v.id === current)?.description;

    const handleChange$ = $((e: QwikChangeEvent<HTMLSelectElement>) => {
        const raw = (e.target as HTMLSelectElement).value;
        // Preserve numeric ids (the union allows numbers).
        const next = (typeof values[0]?.id === 'number' ? Number(raw) : raw) as Id;
        selected.value = next;
        if (onChange$) onChange$(e);
    });

    return (
        <label for={id} class="flex flex-col gap-1">
            <span>{label}</span>
            <select
                name={name}
                id={id}
                multiple={multiple}
                disabled={disabled}
                onChange$={handleChange$}
                value={current as string | number | undefined}
                class="rounded px-2 py-1"
                style={{ backgroundColor: '#1f2937' }}
            >
                {values.map((val) => (
                    <option key={val.id} value={val.id}>
                        {val.name}
                    </option>
                ))}
            </select>
            {activeDescription && <span class="text-sm opacity-70">{activeDescription}</span>}
        </label>
    );
});
