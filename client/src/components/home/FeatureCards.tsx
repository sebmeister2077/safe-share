import { component$ } from '@builder.io/qwik';

const features = [
    {
        title: 'Post-quantum cascade',
        body: 'Kyber, NTRU, HPKE, Falcon and SuperDilithium layered on every send. Higher tiers add Dilithium, Classic McEliece, and SPHINCS+.',
    },
    {
        title: 'Signed at rest',
        body: 'Each transfer is signed; the public-key fingerprint travels in the URL so the receiver can confirm the sender end-to-end.',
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
