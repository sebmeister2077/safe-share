import { component$ } from '@builder.io/qwik';
import { type DocumentHead, useLocation, useNavigate } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';
import Button from '~/components/button';

export default component$(() => {
    const loc = useLocation();
    const nav = useNavigate();
    return (
        <div class="flex flex-col gap-6 p-8 text-white">
            <h2>Share a secret</h2>
            <p>Create a private room, then send the link to the person you want to share with.</p>
            <Button onClick$={() => nav(loc.url.pathname.replace(/\/$/, '') + '/' + nanoid())}>Create Room</Button>
        </div>
    );
});

export const head: DocumentHead = { title: 'Share files and text' };
