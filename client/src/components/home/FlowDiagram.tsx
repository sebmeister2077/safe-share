import { component$ } from '@builder.io/qwik';

const steps = [
    {
        title: 'Sender',
        body: 'Picks a strength tier and writes a message. The browser holds it locally.',
    },
    {
        title: 'Room',
        body: 'A short-lived signaling channel pairs the two browsers and exchanges public keys.',
    },
    {
        title: 'Receiver',
        body: 'Generates fresh keypairs locally, returns public keys, decrypts in the tab.',
    },
];

export default component$(() => {
    return (
        <section class="flex flex-col gap-4 rounded-lg border border-white/10 bg-white/5 p-5">
            <h2 class="text-base font-medium">The flow</h2>
            <ol class="grid gap-3 sm:grid-cols-3">
                {steps.map((step, i) => (
                    <li
                        key={step.title}
                        class="relative flex flex-col gap-1 rounded-md border border-white/10 bg-black/20 p-4 text-sm"
                    >
                        <span class="text-xs font-mono opacity-50">step {i + 1}</span>
                        <span class="text-base font-medium">{step.title}</span>
                        <span class="opacity-70">{step.body}</span>
                        {i < steps.length - 1 && (
                            <span aria-hidden="true" class="hidden text-2xl opacity-40 sm:absolute sm:-right-3 sm:top-1/2 sm:block sm:-translate-y-1/2">
                                →
                            </span>
                        )}
                    </li>
                ))}
            </ol>
            <p class="text-xs opacity-60">
                Connection is peer-to-peer over WebRTC when NAT allows; otherwise the encrypted payload is relayed. Either way, the server
                only ever sees ciphertext.
            </p>
        </section>
    );
});
