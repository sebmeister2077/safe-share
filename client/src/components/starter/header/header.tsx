import { component$ } from '@builder.io/qwik';
import styles from './header.module.css';
import { Link } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';

export default component$(() => {
    const roomId = nanoid();
    const newUrl = '/share/' + roomId;

    return (
        <header class={styles.header}>
            <ul>
                <li>
                    <Link href="/">Home</Link>
                </li>
                <li>
                    <Link href={newUrl}>Share</Link>
                </li>
                <li>
                    <Link href="/receive/">Receive</Link>
                </li>
            </ul>
        </header>
    );
});
