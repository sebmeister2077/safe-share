import { component$ } from '@builder.io/qwik';
import { type DocumentHead, useNavigate } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';
import Button from '~/components/button';

export default component$(() => {
    const nav = useNavigate();

    return (
        <div class="mx-auto flex max-w-3xl flex-col gap-10 p-6 text-white sm:p-10">
            <section class="flex flex-col gap-3">
                <h1 class="text-3xl font-semibold sm:text-4xl">Safe file share</h1>
                <p class="text-base opacity-80 sm:text-lg">
                    A browser-only tool for sharing secrets that even a quantum computer (probably) can&apos;t crack. Pick a strength, send
                    the link, the recipient decrypts in their own tab.
                </p>
            </section>

            <section class="grid gap-4 sm:grid-cols-2">
                <article class="flex flex-col gap-3 rounded-lg border border-white/10 bg-white/5 p-5">
                    <h2 class="text-xl font-medium">Send a secret</h2>
                    <p class="text-sm opacity-70">
                        Create a private room, write your message, and copy the link. Everything is encrypted before it leaves your browser.
                    </p>
                    <Button onClick$={() => nav('/share/' + nanoid())}>Create room</Button>
                </article>

                <article class="flex flex-col gap-3 rounded-lg border border-white/10 bg-white/5 p-5">
                    <h2 class="text-xl font-medium">Receive a secret</h2>
                    <p class="text-sm opacity-70">Got a link? Open it directly. Or paste the room id if that&apos;s all you have.</p>
                    <Button onClick$={() => nav('/receive/')} variant="secondary">
                        Open receiver
                    </Button>
                </article>
            </section>

            <section class="flex flex-col gap-2 rounded-lg border border-white/10 bg-white/5 p-5 text-sm">
                <h2 class="text-base font-medium">How it works</h2>
                <ul class="flex flex-col gap-1 opacity-80">
                    <li>1. The sender picks an encryption strength (Fast → Ultra High).</li>
                    <li>2. The receiver&apos;s browser generates fresh keypairs locally. Private keys never leave that device.</li>
                    <li>
                        3. Public keys travel back, the message is encrypted in cascade, signed with Dilithium, and sent over WebRTC (or
                        relayed if the NAT is hostile).
                    </li>
                    <li>4. The recipient&apos;s browser unwraps each layer in reverse.</li>
                </ul>
            </section>
        </div>
    );
});

export const head: DocumentHead = {
    title: 'Safe file share',
    meta: [
        {
            name: 'description',
            content: 'Browser-only post-quantum encrypted text and file sharing.',
        },
    ],
};
