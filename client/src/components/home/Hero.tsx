import { component$ } from '@builder.io/qwik';
import { useNavigate } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';
import Button from '~/components/button';
import OpenLinkForm from './OpenLinkForm';

export default component$(() => {
    const nav = useNavigate();

    return (
        <section class="flex flex-col gap-6">
            <div class="flex flex-col gap-3">
                <h1 class="text-3xl font-semibold sm:text-4xl">Safe file share</h1>
                <p class="text-base opacity-80 sm:text-lg">
                    A browser-only tool for sharing secrets that even a quantum computer (probably) can&apos;t crack. Pick a strength, send
                    the link, the recipient decrypts in their own tab.
                </p>
            </div>

            <div class="grid gap-4 sm:grid-cols-2">
                <article class="flex flex-col gap-3 rounded-lg border border-white/10 bg-white/5 p-5">
                    <h2 class="text-xl font-medium">Send a secret</h2>
                    <p class="text-sm opacity-70">
                        Create a private room, write your message, and copy the link. Everything is encrypted before it leaves your browser.
                    </p>
                    <Button type="button" onClick$={() => nav('/share/' + nanoid())}>
                        Create room
                    </Button>
                </article>

                <article class="flex flex-col gap-3 rounded-lg border border-white/10 bg-white/5 p-5">
                    <h2 class="text-xl font-medium">Got a link?</h2>
                    <p class="text-sm opacity-70">
                        Paste the full link the sender shared with you. The room id, code, and fingerprint all travel inside it.
                    </p>
                    <OpenLinkForm />
                </article>
            </div>
        </section>
    );
});
