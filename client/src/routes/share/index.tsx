import { component$ } from '@builder.io/qwik';
import { type DocumentHead, useLocation, useNavigate } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';
import Button from '~/components/button';

export default component$(() => {
    const loc = useLocation();
    const nav = useNavigate();
    return (
        <div class="mx-auto flex max-w-xl flex-col gap-6 p-6 text-white sm:p-8">
            <header class="flex flex-col gap-1">
                <h1 class="text-2xl font-semibold">Share a secret</h1>
                <p class="text-sm opacity-70">
                    Create a private room, then send the link to the person you want to share with. Encryption happens in your browser
                    before anything leaves your device.
                </p>
            </header>
            <ul class="flex flex-col gap-1 text-sm opacity-80">
                <li>• End-to-end encrypted with a cascade of post-quantum algorithms.</li>
                <li>• Direct peer-to-peer transfer when possible (server never sees the ciphertext).</li>
                <li>• Optional Dilithium signature pinned to the room URL for active-MITM protection.</li>
            </ul>
            <Button type="button" onClick$={() => nav(loc.url.pathname.replace(/\/$/, '') + '/' + nanoid())}>
                Create room
            </Button>
        </div>
    );
});

export const head: DocumentHead = { title: 'Share files and text' };
