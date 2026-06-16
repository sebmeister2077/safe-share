/**
 * Static Site Generator entry — used by `qwik build` via the static adapter
 * to pre-render every route to plain HTML files in `dist/`.
 */
import { renderToString, type RenderToStringOptions } from '@builder.io/qwik/server';
import { manifest } from '@qwik-client-manifest';
import Root from './root';

export default function (opts: RenderToStringOptions) {
    return renderToString(<Root />, {
        manifest,
        ...opts,
        containerAttributes: {
            lang: 'en-us',
            ...opts.containerAttributes,
        },
    });
}
