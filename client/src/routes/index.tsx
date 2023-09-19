import { $, component$ } from '@builder.io/qwik';
import type { DocumentHead } from '@builder.io/qwik-city';
import { getFirebase } from '~/utils/firebaseLoginOptions';

export default component$(() => {
    const handleClick = $(() => {
        getFirebase().then(console.log);
    });
    return (
        <>
            Home page
            <button onClick$={handleClick}>Click test</button>
        </>
    );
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
