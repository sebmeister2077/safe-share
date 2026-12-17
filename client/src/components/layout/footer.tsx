import { component$ } from '@builder.io/qwik';
import { CONTACT_EMAIL, DOCS_URL, REPO_URL, REPORT_VULNERABILITY_URL, SECURITY_MODEL_URL } from '~/constants/links';
import { useServerTimeLoader } from '~/routes/layout';
import LogoMark from './LogoMark';
import styles from './footer.module.css';

const projectLinks = [
    { label: 'Source code', href: REPO_URL },
    { label: 'Security model', href: SECURITY_MODEL_URL },
    { label: 'Architecture docs', href: DOCS_URL },
    { label: 'Report a vulnerability', href: REPORT_VULNERABILITY_URL },
];

export default component$(() => {
    const serverTime = useServerTimeLoader();
    const year = new Date(serverTime.value.date).getFullYear();

    return (
        <footer class={styles.footer}>
            <div class={styles.inner}>
                <div class={styles.about}>
                    <div class={styles.brand}>
                        <span class={styles.mark}>
                            <LogoMark size={16} />
                        </span>
                        safeshare
                    </div>
                    <p class={styles.tagline}>
                        End-to-end, post-quantum encrypted sharing that runs entirely in your browser. No accounts, no cookies, no stored
                        transfers.
                    </p>
                </div>
                <nav class={styles.links} aria-label="Project">
                    <span class={styles.heading}>Project</span>
                    {projectLinks.map((link) => (
                        <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer">
                            {link.label}
                        </a>
                    ))}
                </nav>
                <nav class={styles.links} aria-label="Help">
                    <span class={styles.heading}>Help</span>
                    <a href="/#how-it-works">How it works</a>
                    <a href="/#strength">Strength tiers</a>
                    <a href="/#faq">FAQ</a>
                </nav>
                <nav class={styles.links} aria-label="Legal">
                    <span class={styles.heading}>Legal</span>
                    <a href="/privacy/">Privacy policy</a>
                    <a href="/terms/">Terms of use</a>
                    <a href={`mailto:${CONTACT_EMAIL}`}>Contact</a>
                </nav>
            </div>
            <div class={styles.bottom}>
                <span>© {year} safeshare</span>
                <span>Encryption happens on your device. The server never sees your plaintext or private keys.</span>
            </div>
        </footer>
    );
});
