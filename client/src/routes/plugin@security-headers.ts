import type { RequestHandler } from '@builder.io/qwik-city';
import { isDev } from '@builder.io/qwik/build';
import { createNonce, securityHeaders } from '~/utils/securityHeaders';

// Route middleware: runs for every SSR request on any host (Vercel, Cloudflare,
// preview). Static-file header configs don't reach SSR responses, so the CSP
// and HSTS headers for HTML pages have to come from here.
export const onRequest: RequestHandler = (event) => {
    // Vite's dev client injects scripts without a nonce.
    if (isDev) return;
    const nonce = createNonce();
    // Qwik City forwards this to the renderer, which stamps it on Qwik's own inline scripts.
    event.sharedMap.set('@nonce', nonce);
    for (const [name, value] of Object.entries(securityHeaders(nonce, import.meta.env.PUBLIC_API_URL))) {
        event.headers.set(name, value);
    }
};
