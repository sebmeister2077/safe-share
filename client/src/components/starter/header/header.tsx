import { component$ } from '@builder.io/qwik';
import { QwikLogo } from '../icons/qwik';
import styles from './header.module.css';
import { Link } from '@builder.io/qwik-city';

export default component$(() => {
    return (
        <header class={[styles.header, 'p-8 flex justify-between items-center']}>
            <div class={styles.logo}>
                <a href="/" title="qwik">
                    <QwikLogo height={50} width={143} />
                </a>
            </div>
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
