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
        a: "The server only ever sees ciphertext. The payload is encrypted with a cascade of post-quantum key-encapsulation algorithms from different mathematical families (lattice and code-based), with all their secrets combined, so an attacker has to break every one of them. Every transfer is also signed by each of the sender's signature algorithms (Dilithium, Falcon and MAYO, optionally hash-based SPHINCS+), and the fingerprint in the link covers all of those keys — so a malicious server can't swap in its own keys or forge a transfer without breaking every signature scheme too. TLS being broken in the future doesn't help an attacker either: that's exactly the harvest-now-decrypt-later scenario this is built for. The realistic weak link is your device or browser, not the crypto.",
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
        q: 'Why are High and Ultra High authentication so slow?',
        a: 'They add SPHINCS+ and superSPHINCS, hash-based signatures that rely only on hash functions — the most conservative assumption available, but each signature takes around 14 seconds. Signatures cannot encrypt anything, so they only make the sender harder to impersonate; encryption strength is chosen separately.',
    },
    {
        q: 'Why is HPKE disabled?',
        a: "HPKE here uses P-256 elliptic-curve Diffie-Hellman, which Shor's algorithm breaks on a large enough quantum computer. Every remaining encryption algorithm is post-quantum.",
    },

    {
        q: 'Why do I need a fingerprint AND a code?',
        a: "The code matches the two tabs in the room. The fingerprint binds the transfer to the sender's signing keys so a malicious server cannot swap in its own.",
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
