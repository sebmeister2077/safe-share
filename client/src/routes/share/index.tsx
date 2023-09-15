import { component$ } from '@builder.io/qwik';
import { DocumentHead } from '@builder.io/qwik-city';

export default component$(() => {
    return <div>This is share page</div>;
});

export const head: DocumentHead = {
    title: 'Share files and text',
};
