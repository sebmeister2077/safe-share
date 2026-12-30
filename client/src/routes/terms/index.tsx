import { component$ } from '@builder.io/qwik';
import { type DocumentHead } from '@builder.io/qwik-city';
import LegalPage from '~/components/legal/LegalPage';
import { CONTACT_EMAIL, REPORT_VULNERABILITY_URL, TERMS_LAST_UPDATED } from '~/constants/links';

export default component$(() => {
    const mail = `mailto:${CONTACT_EMAIL}`;
    return (
        <LegalPage title="Terms of use" lastUpdated={TERMS_LAST_UPDATED}>
            <section>
                <h2>The service</h2>
                <p>
                    safeshare is a free, open-source tool, run by an individual developer in Romania, that sends text and files between two
                    browsers with end-to-end encryption. By using it you agree to these terms. How we handle data is described in the{' '}
                    <a href="/privacy/">privacy policy</a>.
                </p>
            </section>

            <section>
                <h2>Acceptable use</h2>
                <p>You must not use safeshare to:</p>
                <ul>
                    <li>
                        send anything illegal, including child sexual abuse material, malware, or content that infringes someone else's rights;
                    </li>
                    <li>harass, threaten or defraud anyone;</li>
                    <li>
                        overload, disrupt or attack the service, or get around its rate limits. Security research is welcome: report findings
                        privately{' '}
                        <a href={REPORT_VULNERABILITY_URL} target="_blank" rel="noopener noreferrer">
                            through GitHub
                        </a>
                        .
                    </li>
                </ul>
            </section>

            <section>
                <h2>Your responsibility</h2>
                <p>
                    You are responsible for what you send and who you send it to. Anyone holding a valid share link can join the room and
                    receive what you send, so share links only with the intended person, over a channel you trust, and check the fingerprint.
                </p>
            </section>

            <section>
                <h2>No warranty</h2>
                <p>
                    safeshare is provided "as is", without warranties of any kind. Its cryptography has not been independently audited, and
                    the service may be unavailable, change or stop at any time. Don't make it the only protection for information whose
                    exposure would put someone in danger.
                </p>
            </section>

            <section>
                <h2>Liability</h2>
                <p>
                    To the extent the law allows, the operator is not liable for indirect or consequential damage, lost data or lost profit
                    arising from use of the service. Nothing in these terms limits liability that cannot be limited by law, such as for
                    intent or gross negligence, or your rights as a consumer.
                </p>
            </section>

            <section>
                <h2>Reporting abuse</h2>
                <p>
                    Write to <a href={mail}>{CONTACT_EMAIL}</a>. Transfers are end-to-end encrypted and nothing is stored, so we cannot see,
                    review or remove content, and rooms delete themselves when the sender leaves. Never send us a full share link: the
                    part after <code>#</code> is a secret.
                </p>
            </section>

            <section>
                <h2>Governing law and changes</h2>
                <p>
                    These terms are governed by Romanian law, without removing the protection given to consumers by the law of the country
                    where they live. We may update these terms; the date at the top shows the latest version.
                </p>
            </section>
        </LegalPage>
    );
});

export const head: DocumentHead = {
    title: 'Terms of use · safeshare',
    meta: [{ name: 'description', content: 'Acceptable use, warranty and liability terms for safeshare.' }],
};
