import { describe, expect, it } from 'vitest';
import { canonicalUrl, siteDescription, socialMeta } from './seo';

describe('canonicalUrl', () => {
    it('drops query parameters and the fragment', () => {
        const url = new URL('https://safeshare.live/receive/room123?code=ABCD&fp=xyz&fp-mode=alpha#k=secret');
        expect(canonicalUrl(url)).toBe('https://safeshare.live/receive/room123');
        expect(canonicalUrl(new URL('https://safeshare.live/?utm_source=x'))).toBe('https://safeshare.live/');
    });
});

describe('socialMeta', () => {
    const content = (meta: ReturnType<typeof socialMeta>, key: string) => meta.find((m) => m.property === key || m.name === key)?.content;

    it("uses the page's title and description", () => {
        const meta = socialMeta(
            'Home · safeshare',
            [{ name: 'description', content: 'Page description' }],
            new URL('https://safeshare.live/?a=1'),
        );
        expect(content(meta, 'og:title')).toBe('Home · safeshare');
        expect(content(meta, 'og:description')).toBe('Page description');
        expect(content(meta, 'twitter:description')).toBe('Page description');
        expect(content(meta, 'og:url')).toBe('https://safeshare.live/');
    });

    it('falls back to the site description and never exposes the join code', () => {
        const meta = socialMeta(
            'Receive a secret · safeshare',
            [{ name: 'robots', content: 'noindex' }],
            new URL('https://safeshare.live/receive/r?code=SECRET'),
        );
        expect(content(meta, 'og:description')).toBe(siteDescription);
        expect(JSON.stringify(meta)).not.toContain('SECRET');
    });
});
