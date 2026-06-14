import { isBrowser } from '@builder.io/qwik/build';

// toastr depends on jQuery, which throws during server-side rendering because it
// requires a real `window`/`document`. Importing it lazily in the browser only
// keeps the SSR pass clean while still showing toasts on the client.
async function getToastr() {
    if (!isBrowser) return null;
    const mod = await import('toastr');
    return mod.default ?? mod;
}

export async function notifySuccess(message: string): Promise<void> {
    const toastr = await getToastr();
    toastr?.success(message);
}

export async function notifyError(message: string): Promise<void> {
    const toastr = await getToastr();
    toastr?.error(message);
}
