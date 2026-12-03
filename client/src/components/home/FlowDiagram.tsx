import { component$ } from '@builder.io/qwik';
import SectionHeading from './SectionHeading';

const steps = [
    {
        title: 'Create a room',
        body: 'You get a share link carrying a short-lived join code, your signing fingerprint and a secret in the #fragment, which browsers never send to a server.',
    },
    {
        title: 'Recipient opens it',
        body: 'Their browser generates fresh post-quantum keypairs and returns only the public halves, authenticated with the link secret.',
    },
    {
        title: 'You send',
        body: 'Your browser encrypts with every algorithm in the cascade and signs the result with every key in your signing identity.',
    },
    {
        title: 'They verify and decrypt',
        body: 'Signatures are checked against the fingerprint from the link, then the data is decrypted locally and the private keys are discarded.',
    },
];

export default component$(() => {
    return (
        <section id="how-it-works" class="flex scroll-mt-24 flex-col gap-8">
            <SectionHeading
                eyebrow="How it works"
                title="Two browser tabs, one encrypted handoff"
                description="A small server pairs the two browsers and passes messages between them. Everything that matters happens on your devices."
            />
            <ol class="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {steps.map((step, i) => (
                    <li key={step.title} class="flex flex-col gap-2 rounded-lg border border-line bg-bg-card p-5">
                        <span class="font-mono text-xs font-medium text-accent-text">{String(i + 1).padStart(2, '0')}</span>
                        <span class="font-semibold">{step.title}</span>
                        <span class="text-sm leading-relaxed text-fg-secondary">{step.body}</span>
                    </li>
                ))}
            </ol>
            <p class="text-sm text-fg-muted">
                Data travels peer-to-peer over WebRTC when the network allows; otherwise text is relayed through the server, still
                encrypted. Either way the server only ever handles ciphertext.
            </p>
        </section>
    );
});
