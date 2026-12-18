import { component$ } from '@builder.io/qwik';
import SectionHeading from './SectionHeading';

const items: { q: string; a: string }[] = [
    {
        q: 'Which browsers work?',
        a: 'Anything modern with WebCrypto and WebRTC: recent Chrome, Edge, Firefox, Safari. Mobile Safari and Chrome on Android are tested.',
    },
    {
        q: 'How long does a link stay valid?',
        a: "A link admits new receivers for 5 minutes; after that the sender's page automatically generates a fresh one. The room itself only exists while the sender's tab is open — close it and the room is gone. Nothing is kept on the server.",
    },
    {
        q: 'Is there a size limit?',
        a: "Text sent through the server relay is limited to 1 MB; over a peer-to-peer link there is no relay limit. Files always go peer-to-peer and are capped at 100 MB. Everything runs in the browser, so large files use noticeable CPU and memory — stick to documents, secrets and small files.",
    },
    {
        q: 'Why not just paste it into WhatsApp, Discord or Teams?',
        a: "You can, but then the secret lives on: in both chat histories, on every linked device, in notification previews and often in cloud backups. Discord and Teams chats aren't even end-to-end encrypted, so the provider can read and keep them. safeshare adds: no account or app to install; nothing stored anywhere, since the secret only exists in the two open tabs, the room disappears when the sender closes theirs and the receiver's keys are deleted after decrypting; encryption with several post-quantum algorithms from different mathematical families plus several post-quantum signatures, so recorded traffic stays safe even against a future quantum computer; a link that is the only thing passing through your chat app and stops admitting new receivers after 5 minutes, so an old message is useless to whoever reads it later; a live count of receivers in the room before you press Send; and fully open-source code. The trade-off: both of you have to be online at the same time, and you still need a channel you trust to send the link.",
    },
    {
        q: 'What about security?',
        a: "The server only ever sees ciphertext. The payload is encrypted with a cascade of post-quantum key-encapsulation algorithms from different mathematical families (lattice and code-based), with all their secrets combined, so an attacker has to break every one of them. Every transfer is also signed by each of the sender's signature algorithms (Dilithium, Falcon and MAYO, optionally hash-based SPHINCS+), and the fingerprint in the link covers all of those keys — so a malicious server can't swap in its own keys or forge a transfer without breaking every signature scheme too. TLS being broken in the future doesn't help an attacker either: that's exactly the harvest-now-decrypt-later scenario this is built for. The realistic weak link is your device or browser, not the crypto.",
    },
            {
                q: 'Do I have to trust safeshare.live?',
                a: "Partly. The server that relays your transfer can't read or forge it, but the encryption itself runs in JavaScript that safeshare.live sends to your browser on every visit. If this site or its hosting were compromised, it could serve code that leaks your secret before it is encrypted, and no fingerprint check would catch that. If that's a risk you can't accept, host your own copy: the code is open source (see \"Source code\" at the bottom of the page), and the repository explains how to run both the web app and the signalling server. Share links you create there point at your own instance.",
            },
    {
        q: 'What if someone else sees the link?',
        a: "An old link is useless: it admits new receivers for only 5 minutes, and nothing in it can decrypt a transfer, so even someone who recorded the traffic and finds the link later can't read it. Someone who opens it in time shows up in the room: both pages show how many people are present, and the sender is warned before sending if anyone beyond one receiver is there. Neither the server nor the network can swap in their own keys or alter the transfer without it being rejected. What it can't catch yet: an eavesdropper who joins before your receiver looks like your receiver, so make sure the person in the room is the one you expect, and if in doubt, send a fresh link through a better channel.",
    },
    {
        q: 'What if I want to share with myself across devices?',
        a: 'This is not really designed for that, but it should work if you open the same link on both devices at the same time. Just make sure to copy the link from one device to the other before opening it anywhere.',
    },
    {
        q: 'What if I want to share a huge file?',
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
        <section id="faq" class="flex scroll-mt-24 flex-col gap-8">
            <SectionHeading eyebrow="FAQ" title="Questions people ask" />
            <div class="divide-y divide-line overflow-hidden rounded-lg border border-line bg-bg-card">
                {items.map((item) => (
                    <details key={item.q} class="group">
                        <summary class="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 font-medium transition-colors hover:bg-bg-hover [&::-webkit-details-marker]:hidden">
                            {item.q}
                            <svg
                                width="16"
                                height="16"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                stroke-width="2"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                class="flex-none text-fg-muted transition-transform group-open:rotate-180"
                                aria-hidden="true"
                            >
                                <path d="m6 9 6 6 6-6" />
                            </svg>
                        </summary>
                        <p class="px-5 pb-5 text-sm leading-relaxed text-fg-secondary">{item.a}</p>
                    </details>
                ))}
            </div>
        </section>
    );
});
