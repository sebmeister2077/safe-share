import { component$, Slot, useStyles$ } from '@builder.io/qwik';
import styles from './legal.css?inline';

type Props = { title: string; lastUpdated: string };

export default component$<Props>(({ title, lastUpdated }) => {
    useStyles$(styles);
    return (
        <article class="legal">
            <header>
                <h1>{title}</h1>
                <p class="legal__updated">Last updated: {lastUpdated}</p>
            </header>
            <Slot />
        </article>
    );
});
