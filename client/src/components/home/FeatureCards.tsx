import { component$ } from '@builder.io/qwik';

const features = [
    {
        title: 'Post-quantum cascade',
        body: 'ML-KEM, Kyber, NTRU, NTRU Prime and FrodoKEM encrypt every send, with their secrets combined. Higher tiers add HQC and Classic McEliece from the code-based family.',
    },
    {
        title: 'Multi-signature sender identity',
        body: 'Each transfer is signed with Dilithium, Falcon and MAYO (optionally SPHINCS+); the fingerprint of all keys travels in the URL so the receiver can confirm the sender end-to-end.',
    },
    {
        title: 'Browser-only crypto',
        body: 'Keypairs are generated in the receiver tab. Private keys never touch the network or the server.',
    },
    {
        title: 'WebRTC transport',
        body: 'Ciphertext is streamed peer-to-peer when possible. The signaling server only matches rooms and forwards opaque blobs.',
    },
];

export default component$(() => {
    return (
        <section class="flex flex-col gap-3">
            <h2 class="text-base font-medium">What you get</h2>
            <div class="grid gap-3 sm:grid-cols-2">
                {features.map((f) => (
                    <article key={f.title} class="flex flex-col gap-1 rounded-md border border-white/10 bg-white/5 p-4 text-sm">
                        <span class="text-base font-medium">{f.title}</span>
                        <span class="opacity-70">{f.body}</span>
                    </article>
                ))}
            </div>
        </section>
    );
});
