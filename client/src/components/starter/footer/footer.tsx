import { component$ } from '@builder.io/qwik';
import { useServerTimeLoader } from '~/routes/layout';
import styles from './footer.module.css';
import moment from 'moment';

export default component$(() => {
    const serverTime = useServerTimeLoader();

    return (
        <footer class={styles.footer}>
            <div class={styles.container}>
                <a href="https://www.builder.io/" target="_blank" class={styles.anchor}>
                    <span>Made with ♡ by Builder.io</span>
                    <span class={styles.spacer}>|</span>
                    <span>All rights reserved @{moment(serverTime.value.date).format('YYYY')}</span>
                </a>
            </div>
        </footer>
    );
});
