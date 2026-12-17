import { component$, Slot, useStyles$ } from '@builder.io/qwik';
import { LEGAL_LAST_UPDATED } from '~/constants/links';
import styles from './legal.css?inline';

type Props = { title: string };

export default component$<Props>(({ title }) => {
    useStyles$(styles);
    return (
        <article class="legal">
            <header>
                <h1>{title}</h1>
                <p class="legal__updated">Last updated: {LEGAL_LAST_UPDATED}</p>
            </header>
            <Slot />
        </article>
    );
});
