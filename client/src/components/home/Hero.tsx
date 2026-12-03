import { component$, useSignal, useVisibleTask$ } from '@builder.io/qwik';
import { useNavigate } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';
import Button from '~/components/button';
import { resolveApiUrl } from '~/utils/transport/socketUrl';
import OpenLinkForm from './OpenLinkForm';

const statusText = { checking: 'Checking relay…', ok: 'Relay online', error: 'Relay unreachable' } as const;
const statusDot = { checking: 'bg-info animate-pulse', ok: 'bg-success', error: 'bg-danger' } as const;

export default component$(() => {
    const nav = useNavigate();
    const healthStatus = useSignal<'checking' | 'ok' | 'error'>('checking');
    const healthDetail = useSignal('');

    useVisibleTask$(async ({ cleanup }) => {
        const endpoint = `${resolveApiUrl().replace(/\/$/, '')}/health`;
        const controller = new AbortController();
        cleanup(() => controller.abort());

        try {
            const response = await fetch(endpoint, { signal: controller.signal });
            if (!response.ok) {
                healthStatus.value = 'error';
                healthDetail.value = `HTTP ${response.status}`;
                return;
            }
            const payload = (await response.json()) as { status?: string };
            healthStatus.value = payload.status === 'ok' ? 'ok' : 'error';
            healthDetail.value = payload.status === 'ok' ? '' : 'Unexpected response';
        } catch (error) {
            if (controller.signal.aborted) return;
            healthStatus.value = 'error';
            healthDetail.value = error instanceof Error ? error.message : 'Request failed';
        }
    });

    return (
        <section class="flex flex-col gap-10">
            <div class="flex max-w-3xl flex-col gap-5">
                <div class="flex flex-wrap items-center gap-2 text-xs font-medium text-fg-secondary">
                    <span class="inline-flex items-center gap-2 rounded-md border border-line bg-bg-card px-2.5 py-1" title={healthDetail.value}>
                        <span class={`h-1.5 w-1.5 rounded-full ${statusDot[healthStatus.value]}`} aria-hidden="true" />
                        {statusText[healthStatus.value]}
                    </span>
                    <span class="rounded-md border border-accent-border bg-accent-soft px-2.5 py-1 text-accent-text">
                        Post-quantum · End-to-end encrypted
                    </span>
                </div>
                <h1 class="text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">Share secrets only the recipient can read.</h1>
                <p class="max-w-2xl text-base leading-relaxed text-fg-secondary sm:text-lg">
                    Text and files are encrypted in your browser with a cascade of post-quantum algorithms and signed by you. The server
                    never sees your plaintext or private keys, and it can&apos;t forge a transfer.
                </p>
            </div>

            <div class="grid gap-4 md:grid-cols-2">
                <article class="flex flex-col gap-4 rounded-lg border border-line bg-bg-card p-5 sm:p-6">
                    <div class="flex flex-col gap-1.5">
                        <h2 class="text-lg font-semibold">Send a secret</h2>
                        <p class="text-sm leading-relaxed text-fg-secondary">
                            Open a private room, write your message or pick a file, and share the link with one person.
                        </p>
                    </div>
                    <div class="mt-auto">
                        <Button type="button" onClick$={() => nav('/share/' + nanoid())}>
                            Create a room
                        </Button>
                    </div>
                </article>

                <article class="flex flex-col gap-4 rounded-lg border border-line bg-bg-card p-5 sm:p-6">
                    <div class="flex flex-col gap-1.5">
                        <h2 class="text-lg font-semibold">Received a link?</h2>
                        <p class="text-sm leading-relaxed text-fg-secondary">
                            Paste the full link. The room, join code and sender fingerprint all travel inside it.
                        </p>
                    </div>
                    <div class="mt-auto">
                        <OpenLinkForm />
                    </div>
                </article>
            </div>

            <ul class="flex flex-wrap gap-x-6 gap-y-2 text-sm text-fg-secondary">
                {['No accounts', 'Nothing stored on the server', 'Keys generated on your device'].map((item) => (
                    <li key={item} class="inline-flex items-center gap-2">
                        <svg
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            stroke-width="2"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                            class="text-accent-text"
                            aria-hidden="true"
                        >
                            <path d="M20 6 9 17l-5-5" />
                        </svg>
                        {item}
                    </li>
                ))}
            </ul>
        </section>
    );
});
