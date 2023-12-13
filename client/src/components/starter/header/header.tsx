import { component$ } from '@builder.io/qwik';
import styles from './header.module.css';
import { Link } from '@builder.io/qwik-city';

export default component$(() => {
    return (
        <header class={[styles.header, 'flex items-center justify-between p-8']}>
            <ul class="flex gap-7">
                <li>
                    <Link href="/">Home</Link>
                </li>
                <li>
                    <Link href="/share/">Share</Link>
                </li>
                <li>
                    <Link href="/receive/">Receive</Link>
                </li>
                <li>
                    <a href="https://qwik.builder.io/docs/components/overview/" target="_blank">
                        Docs
                    </a>
                </li>
            </ul>
        </header>
    );
});
