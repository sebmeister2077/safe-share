import { component$ } from '@builder.io/qwik';

type Props = { eyebrow: string; title: string; description?: string };

export default component$<Props>(({ eyebrow, title, description }) => {
    return (
        <div class="flex max-w-2xl flex-col gap-2">
            <span class="text-sm font-medium text-accent-text">{eyebrow}</span>
            <h2 class="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h2>
            {description && <p class="text-[0.9375rem] leading-relaxed text-fg-secondary">{description}</p>}
        </div>
    );
});
