import { component$ } from '@builder.io/qwik';

type LinkItem = { label: string; href: string; description: string };

// Placeholder hrefs — point them at the real repo / license once published.
const links: LinkItem[] = [
    { label: 'GitHub', href: '#', description: 'Star, file issues, send pull requests.' },
    { label: 'Source', href: '#', description: 'Browse the client and signaling server code.' },
    { label: 'License', href: '#', description: 'Released under an open-source license.' },
];

export default component$(() => {
    return (
        <section class="flex flex-col gap-3">
            <h2 class="text-base font-medium">Project</h2>
            <div class="grid gap-3 sm:grid-cols-3">
                {links.map((link) => (
                    <a
                        key={link.label}
                        href={link.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        class="flex flex-col gap-1 rounded-md border border-white/10 bg-white/5 p-4 text-sm transition-colors hover:border-white/30 hover:bg-white/10"
                    >
                        <span class="font-medium">{link.label}</span>
                        <span class="opacity-70">{link.description}</span>
                    </a>
                ))}
            </div>
        </section>
    );
});
