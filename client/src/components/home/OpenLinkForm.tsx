import { $, component$ } from '@builder.io/qwik';
import { useNavigate } from '@builder.io/qwik-city';
import Button from '~/components/button';
import { notifyError } from '~/utils/notify';

export default component$(() => {
    const nav = useNavigate();

    const handleSubmit$ = $((e: Event) => {
        const form = e.target as HTMLFormElement;
        const raw = String(new FormData(form).get('link') ?? '').trim();
        if (!raw) {
            notifyError('Paste the share link first');
            return;
        }

        // Accept either a full URL or a bare /receive/<id>?... path.
        let path = '';
        try {
            const url = new URL(raw, window.location.origin);
            path = url.pathname + url.search + url.hash;
        } catch {
            path = raw.startsWith('/') ? raw : '';
        }

        const match = path.match(/\/receive\/[^/?#]+/);
        if (!match) {
            notifyError('That does not look like a share link');
            return;
        }

        nav(path);
    });

    return (
        <form preventdefault:submit class="flex flex-col gap-2 sm:flex-row" onSubmit$={handleSubmit$}>
            <input
                type="text"
                name="link"
                placeholder="https://…/receive/…?code=…"
                aria-label="Share link"
                class="w-full min-w-0 flex-1 rounded-md border border-line-strong bg-bg-inset px-3 py-2 font-mono text-sm text-fg placeholder:text-fg-muted focus:border-accent focus:outline-none focus:ring-[3px] focus:ring-accent-soft"
                autoComplete="off"
                spellcheck={false}
            />
            <Button type="submit" variant="secondary">
                Open link
            </Button>
        </form>
    );
});
