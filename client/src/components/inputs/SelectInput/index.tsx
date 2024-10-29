import { $, component$, QRL, QwikChangeEvent, useId, useSignal, useStylesScoped$ } from '@builder.io/qwik';
import styles from './index.css?inline';

export type SelectValue<Id extends string | number = string> = {
    id: Id;
    name: string;
};
type Props<Id extends string | number = string> = {
    values: SelectValue<Id>[];
    name: string;
    label?: string;
    multiple?: boolean;
    onChange$?: QRL<(e: QwikChangeEvent<HTMLSelectElement>) => void>;
};
export default component$(<Id extends string | number = string>({ name, label = name
        .at(0)
        ?.toLowerCase() + name.slice(1), values, multiple, onChange$ }: Props<Id>) => {
    const id = useId();
    useStylesScoped$(styles);
    // const selectedValue = useSignal<null | Id>(null);

    return (
        <label for={id}>
            <span>{label}</span>
            <select name={name} id={id} multiple={multiple} onChange$={onChange$} style={{ backgroundColor: '#1f2937' }}>
                {values.map((val) => (
                    <option
                        key={val.id}
                        value={val.id}
                        // selected={val.id == selectedValue.value}
                    >
                        {val.name}
                    </option>
                ))}
            </select>
        </label>
    );
});
