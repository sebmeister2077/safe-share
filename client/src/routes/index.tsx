import { component$ } from '@builder.io/qwik';
import type { DocumentHead } from '@builder.io/qwik-city';

export default component$(() => {
    return <>Home page</>;
});

export const head: DocumentHead = {
    title: 'Safe file share',
    meta: [
        {
            name: 'description',
            content: 'Qwik site description',
        },
    ],
};
