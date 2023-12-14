import { component$, useId } from '@builder.io/qwik';

type Props = {
    checked?: boolean;
    name: string;
    label?: string;
};
export default component$(({ name, label = name.at(0)?.toLowerCase() + name.slice(1), checked }: Props) => {
    const id = useId();
    return (
        <label for={id}>
            {label}
            <input id={id} hidden name={name} checked={checked} type="radio" />
        </label>
    );
});
