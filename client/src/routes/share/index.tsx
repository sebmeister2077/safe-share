import { component$ } from '@builder.io/qwik';
import { type DocumentHead, Link, useLocation } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';

export default component$(() => {
    const loc = useLocation();
    const newRoomId = nanoid();
    return (
        <div>
            <h2>This is share page</h2>
            <Link href={loc.url.pathname + '/' + newRoomId} class="text-lg">
                Create Room
            </Link>
        </div>
    );
});

export const head: DocumentHead = {
    title: 'Share files and text',
};
