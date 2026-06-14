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
        <form preventdefault:submit class="flex flex-col gap-2" onSubmit$={handleSubmit$}>
            <input
                type="text"
                name="link"
                placeholder="https://…/receive/…?code=…"
                class="rounded-md border border-white/15 bg-black/30 px-3 py-2 text-sm text-white placeholder:opacity-40 focus:border-white/40 focus:outline-none"
                autoComplete="off"
                spellcheck={false}
            />
            <Button type="submit" variant="secondary">
                Open link
            </Button>
        </form>
    );
});
