import { component$ } from '@builder.io/qwik';

type Props = { size?: number };

export default component$<Props>(({ size = 18 }) => {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
        >
            <path d="M12 2.75 4.75 5.5v5.75c0 4.6 3.05 8.55 7.25 9.9 4.2-1.35 7.25-5.3 7.25-9.9V5.5L12 2.75Z" />
            <circle cx="12" cy="10.25" r="2" />
            <path d="M12 12.25v3.25" />
        </svg>
    );
});
