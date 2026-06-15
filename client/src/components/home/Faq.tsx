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
        a: 'No hard cap when using peer-to-peer, 1MB limit when using the relay, but everything runs in the browser, so multi-hundred-MB transfers will spike CPU and memory. Stick to documents, secrets, and small files.',
    },
    {
        q: 'What about security?',
        a: "The server only ever sees ciphertext, and the fingerprint in the URL lets the receiver confirm they got the right sender key. The payload is wrapped in a cascade of post-quantum algorithms from different mathematical families (lattice, code-based, hash-based, hybrid), so an attacker has to break every layer independently — and the whole thing is signed with Dilithium, so a malicious server can't swap in its own keys. TLS being broken in the future doesn't help an attacker either: that's exactly the harvest-now-decrypt-later scenario this is built for. The realistic weak link is your device or browser, not the crypto.",
    },
    {
        q: 'What if I want to share with myself across devices?',
        a: 'This is not really designed for that, but it should work if you open the same link on both devices at the same time. Just make sure to copy the link from one device to the other before opening it anywhere.',
    },
    {
        q: 'What if i want to share a huge file?',
        a: 'This tool is really meant for small secrets. For larger files you might want to encrypt the whole file using whatever tool you like, then share the decryption key with this.',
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
