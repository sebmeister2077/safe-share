export const siteName = 'safeshare';
export const siteDescription =
    'Send text and files end-to-end encrypted with a cascade of post-quantum algorithms. Runs in your browser, no accounts.';
export const themeColor = '#09090b';

type Meta = { name?: string; property?: string; content?: string };

// Query strings and fragments are dropped: tracking params would split ranking, and on the
// receive page the query carries the join code and the fragment carries the link secret.
export function canonicalUrl(url: URL): string {
    return url.origin + url.pathname;
}

export function socialMeta(title: string, pageMeta: readonly Meta[], url: URL): Meta[] {
    const description = pageMeta.find((m) => m.name === 'description')?.content ?? siteDescription;
    const pageTitle = title || siteName;
    return [
        { property: 'og:type', content: 'website' },
        { property: 'og:site_name', content: siteName },
        { property: 'og:title', content: pageTitle },
        { property: 'og:description', content: description },
        { property: 'og:url', content: canonicalUrl(url) },
        { name: 'twitter:card', content: 'summary' },
        { name: 'twitter:title', content: pageTitle },
        { name: 'twitter:description', content: description },
    ];
}
