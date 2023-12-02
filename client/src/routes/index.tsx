import { $, component$, useVisibleTask$ } from '@builder.io/qwik';
import type { DocumentHead } from '@builder.io/qwik-city';
import { useFirebaseContext } from '~/components/providers/firebase-provider';
import { getFirebase } from '~/utils/firebaseLoginOptions';

export default component$(() => {
    const ctx = useFirebaseContext();

    useVisibleTask$(() => {
        console.log(ctx?.auth);
    });
    const handleClick = $(async () => {
        const firebase = await getFirebase();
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
