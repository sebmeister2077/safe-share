import { component$ } from '@builder.io/qwik';
import SectionHeading from './SectionHeading';

const points = [
    { label: 'No accounts', body: 'No login, no email, nothing tied to your identity.' },
    { label: 'No plaintext storage', body: 'The server only ever sees opaque ciphertext for the seconds the room is open.' },
    { label: 'No persistent room', body: 'Rooms live only in server memory and vanish when the sender leaves. No transfer data is written to disk.' },
    { label: 'Out-of-band trust', body: 'The fingerprint in the link lets the receiver detect a swapped sender key.' },
];

export default component$(() => {
    return (
        <section class="flex flex-col gap-8">
            <SectionHeading eyebrow="Privacy" title="What we don't see" />
            <div class="rounded-lg border border-line bg-bg-card p-6">
                <ul class="grid gap-5 sm:grid-cols-2">
                    {points.map((p) => (
                        <li key={p.label} class="flex gap-3">
                            <svg
                                width="18"
                                height="18"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                class="mt-0.5 flex-none text-accent-text"
                                aria-hidden="true"
                            >
                                <path d="M20 6 9 17l-5-5" />
                            </svg>
                            <div class="flex flex-col gap-0.5 text-sm">
                                <span class="font-semibold">{p.label}</span>
                                <span class="leading-relaxed text-fg-secondary">{p.body}</span>
                            </div>
                        </li>
                    ))}
                </ul>
                <p class="mt-6 border-t border-line pt-4 text-sm text-fg-muted">
                    Caveat: like any website, our hosting providers and the relay server see your IP address while you're connected (the
                    relay keeps it in memory only, for rate limiting). Peer-to-peer links also show the sender's and receiver's IP addresses
                    to each other. No cookies and no visitor tracking; we only count anonymous usage totals.{' '}
                    <a href="/privacy/" class="text-accent-text underline underline-offset-2">
                        Read the privacy policy
                    </a>
                    .
                </p>
            </div>
        </section>
    );
});
