import { component$ } from '@builder.io/qwik';
import SectionHeading from './SectionHeading';

const features = [
    {
        title: 'Post-quantum cascade',
        body: 'ML-KEM, Kyber, NTRU, NTRU Prime and FrodoKEM encrypt every send, with their secrets combined. Higher tiers add HQC and Classic McEliece from the code-based family.',
        icon: ['M12 3 3 8l9 5 9-5-9-5Z', 'm3 13 9 5 9-5'],
    },
    {
        title: 'Multi-signature sender identity',
        body: 'Each transfer is signed with Dilithium, Falcon and MAYO (optionally SPHINCS+); the fingerprint of all keys travels in the URL so the receiver can confirm the sender end-to-end.',
        icon: ['M12 3 4.5 6v5.5c0 4.3 3 8 7.5 9.5 4.5-1.5 7.5-5.2 7.5-9.5V6L12 3Z', 'm9 12 2 2 4-4'],
    },
    {
        title: 'Browser-only crypto',
        body: 'Keypairs are generated in the receiver tab. Private keys never touch the network or the server.',
        icon: ['M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z', 'M3 9h18'],
    },
    {
        title: 'Peer-to-peer transport',
        body: 'Ciphertext is streamed over WebRTC when possible. The signaling server only matches rooms and forwards opaque blobs.',
        icon: ['M6 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z', 'M18 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z', 'M8.5 12h7'],
    },
];

export default component$(() => {
    return (
        <section class="flex flex-col gap-8">
            <SectionHeading
                eyebrow="Security by design"
                title="Built so the server can't read or forge a transfer"
                description="Several independent layers have to fail before anything you send is exposed."
            />
            <div class="grid gap-4 sm:grid-cols-2">
                {features.map((f) => (
                    <article key={f.title} class="flex gap-4 rounded-lg border border-line bg-bg-card p-5">
                        <span class="flex h-9 w-9 flex-none items-center justify-center rounded-md border border-accent-border bg-accent-soft text-accent-text">
                            <svg
                                width="18"
                                height="18"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="1.8"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                aria-hidden="true"
                            >
                                {f.icon.map((d) => (
                                    <path key={d} d={d} />
                                ))}
                            </svg>
                        </span>
                        <div class="flex flex-col gap-1">
                            <h3 class="font-semibold">{f.title}</h3>
                            <p class="text-sm leading-relaxed text-fg-secondary">{f.body}</p>
                        </div>
                    </article>
                ))}
            </div>
        </section>
    );
});
