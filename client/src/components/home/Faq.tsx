import { component$ } from '@builder.io/qwik';

const items: { q: string; a: string }[] = [
    {
        q: 'Which browsers work?',
        a: 'Anything modern with WebCrypto and WebRTC: recent Chrome, Edge, Firefox, Safari. Mobile Safari and Chrome on Android are tested.',
    },
    {
        q: 'How long does a link stay valid?',
        a: 'Only while both peers have the page open. Close the sender tab and the room is gone — there is nothing on the server to expire.',
    },
    {
        q: 'Is there a size limit?',
        a: 'No hard cap, but everything runs in the browser, so multi-hundred-MB transfers will spike CPU and memory. Stick to documents, secrets, and small files.',
    },
    {
        q: 'Why does Ultra High take so long?',
        a: 'It adds SPHINCS+ and SuperSPHINCS, which are hash-based signatures with deliberately heavy signing. The receiver does the same keygen as High; the sender does much more work.',
    },
    {
        q: 'Why do I need a fingerprint AND a code?',
        a: "The code matches the two tabs in the room. The fingerprint binds the cascade to the sender's signing key so a malicious server cannot swap in its own.",
    },
];

export default component$(() => {
    return (
        <section class="flex flex-col gap-3">
            <h2 class="text-base font-medium">FAQ</h2>
            <div class="flex flex-col gap-2">
                {items.map((item) => (
                    <details key={item.q} class="group rounded-md border border-white/10 bg-white/5 p-4 text-sm">
                        <summary class="cursor-pointer list-none font-medium marker:hidden">
                            <span class="mr-2 inline-block w-3 text-xs opacity-50 group-open:rotate-90">▶</span>
                            {item.q}
                        </summary>
                        <p class="mt-2 opacity-75">{item.a}</p>
                    </details>
                ))}
            </div>
        </section>
    );
});
