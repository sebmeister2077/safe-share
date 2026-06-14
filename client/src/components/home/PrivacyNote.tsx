import { component$ } from '@builder.io/qwik';

const points = [
    { label: 'No accounts', body: 'No login, no email, nothing tied to your identity.' },
    { label: 'No plaintext storage', body: 'Server only ever sees opaque ciphertext for the seconds the room is open.' },
    { label: 'No persistent room', body: 'Rooms vanish when both peers leave. Nothing is written to disk.' },
    { label: 'Out-of-band trust', body: 'The fingerprint in the link lets the receiver detect a swapped sender key.' },
];

export default component$(() => {
    return (
        <section class="flex flex-col gap-3 rounded-lg border border-white/10 bg-white/5 p-5">
            <h2 class="text-base font-medium">What we do not see</h2>
            <ul class="grid gap-2 sm:grid-cols-2">
                {points.map((p) => (
                    <li key={p.label} class="flex flex-col gap-0.5 text-sm">
                        <span class="font-medium">{p.label}</span>
                        <span class="opacity-70">{p.body}</span>
                    </li>
                ))}
            </ul>
            <p class="text-xs opacity-60">
                Caveat: the host serving these static files still sees your IP and TLS metadata, like any web app. Self-host the client if
                that matters.
            </p>
        </section>
    );
});
