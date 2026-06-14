import { component$ } from '@builder.io/qwik';
import styles from './header.module.css';
import { Link, useLocation } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';

export default component$(() => {
    const loc = useLocation();
    const roomId = nanoid();
    const newUrl = '/share/' + roomId;
    const path = loc.url.pathname;

    const isActive = (prefix: string) => path === prefix || path.startsWith(prefix);

    return (
        <header class={styles.header}>
            <Link href="/" class={styles.brand}>
                <span class={styles.brandIcon} aria-hidden="true">
                    ⌬
                </span>
                <span class={styles.brandText}>safeshare</span>
            </Link>
            <nav>
                <ul>
                    <li>
                        <Link href="/" class={isActive('/') && path === '/' ? styles.active : ''}>
                            Home
                        </Link>
                    </li>
                    <li>
                        <Link href={newUrl} class={isActive('/share') ? styles.active : ''}>
                            Share
                        </Link>
                    </li>
                    <li>
                        <Link href="/receive/" class={isActive('/receive') ? styles.active : ''}>
                            Receive
                        </Link>
                    </li>
                </ul>
            </nav>
        </header>
    );
});
