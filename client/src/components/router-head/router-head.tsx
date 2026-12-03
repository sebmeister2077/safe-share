import { useDocumentHead, useLocation } from '@builder.io/qwik-city';
import 'toastr/build/toastr.min.css';
import { component$ } from '@builder.io/qwik';
// Qwik's automatic font preloading is disabled in vite.config.ts (it preloaded every subset);
// only the Latin body font is needed for the first paint.
import interLatinUrl from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url';
import { canonicalUrl, socialMeta, themeColor } from '~/utils/seo';

/**
 * The RouterHead component is placed inside of the document `<head>` element.
 */
export const RouterHead = component$(() => {
    const head = useDocumentHead();
    const loc = useLocation();

    return (
        <>
            <title>{head.title}</title>

            <link rel="canonical" href={canonicalUrl(loc.url)} />
            <meta name="viewport" content="width=device-width, initial-scale=1.0" />
            <meta name="theme-color" content={themeColor} />
            <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
            <link rel="preload" href={interLatinUrl} as="font" type="font/woff2" crossOrigin="anonymous" />

            {head.meta.map((m) => (
                <meta key={m.key} {...m} />
            ))}

            {socialMeta(head.title, head.meta, loc.url).map((m) => (
                <meta key={m.property ?? m.name} {...m} />
            ))}

            {head.links.map((l) => (
                <link key={l.key} {...l} />
            ))}

            {head.styles.map((s) => (
                <style key={s.key} {...s.props} dangerouslySetInnerHTML={s.style} />
            ))}

            {head.scripts.map((s) => (
                <script key={s.key} {...s.props} dangerouslySetInnerHTML={s.script} />
            ))}
        </>
    );
});
