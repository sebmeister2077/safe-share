import { component$ } from '@builder.io/qwik';
import { Link, useLocation } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';
import LogoMark from './LogoMark';
import styles from './header.module.css';

export default component$(() => {
    const loc = useLocation();
    const newUrl = '/share/' + nanoid();
    const onShare = loc.url.pathname.startsWith('/share');

    return (
        <header class={styles.header}>
            <div class={styles.inner}>
                <Link href="/" class={styles.brand} aria-label="safeshare home">
                    <span class={styles.mark}>
                        <LogoMark />
                    </span>
                    <span>safeshare</span>
                </Link>
                <nav class={styles.nav} aria-label="Main">
                    <a href="/#how-it-works" class={styles.navLink}>
                        How it works
                    </a>
                    <a href="/#faq" class={styles.navLink}>
                        FAQ
                    </a>
                    <Link href={newUrl} class={`${styles.cta} ${onShare ? styles.ctaActive : ''}`}>
                        {onShare ? 'New room' : 'Share a secret'}
                    </Link>
                </nav>
            </div>
        </header>
    );
});
