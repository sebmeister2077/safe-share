import { component$ } from '@builder.io/qwik';
import { type DocumentHead } from '@builder.io/qwik-city';
import LegalPage from '~/components/legal/LegalPage';
import { CONTACT_EMAIL, PRIVACY_LAST_UPDATED, REPO_URL, SECURITY_EMAIL } from '~/constants/links';

export default component$(() => {
    const mail = `mailto:${CONTACT_EMAIL}`;
    return (
        <LegalPage title="Privacy policy" lastUpdated={PRIVACY_LAST_UPDATED}>
            <section>
                <h2>Summary</h2>
                <ul>
                    <li>
                        What you send is encrypted in your browser. We can't read it, and we don't store it after it has been delivered.
                    </li>
                    <li>No accounts, no cookies, no advertising, no tracking of visitors.</li>
                    <li>
                        We count how often the service is used (for example, how many transfers were started per hour). These are totals only,
                        with nothing about who you are or what you send.
                    </li>
                    <li>
                        The relay server sees your IP address while you are connected. It keeps it in memory only, for rate limiting, and never
                        writes it to logs.
                    </li>
                    <li>Peer-to-peer transfers show the sender's and the receiver's IP addresses to each other.</li>
                </ul>
            </section>

            <section>
                <h2>Who is responsible</h2>
                <p>
                    safeshare (safeshare.live) is run by an individual developer based in Romania, who is the data controller for the
                    processing described here. Contact: <a href={mail}>{CONTACT_EMAIL}</a>. The source code is public on{' '}
                    <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                        GitHub
                    </a>
                    , so you can check every statement below.
                </p>
            </section>

            <section>
                <h2>What is processed, and why</h2>
                <ul>
                    <li>
                        <strong>The content you send.</strong> Text and files are encrypted on your device before they leave it. Files go
                        directly from the sender's browser to the receiver's. Text goes the same way, or through our relay server when no direct
                        connection is possible. The relay only ever handles encrypted data, holds it in memory while it is being passed on, and
                        cannot decrypt it.
                    </li>
                    <li>
                        <strong>IP address and connection data.</strong> The relay server (hosted by Fly.io in Frankfurt, Germany) needs your
                        IP address to talk to your browser. It also keeps it in memory to limit how many connections and rooms one address can
                        open, to protect the service from abuse. It is deleted when you disconnect. Server logs contain only random connection
                        ids, event names, times and shortened hashes of room ids — no IP addresses and no content.
                    </li>
                    <li>
                        <strong>Room data.</strong> A room id, the current join codes, the number of participants and timestamps are kept in
                        memory while the room exists. Everything is deleted when the room closes: when the sender leaves, after 30 minutes
                        without activity, or after 6 hours at most.
                    </li>
                    <li>
                        <strong>Website requests.</strong> Our hosting and network providers (Vercel and Cloudflare) receive your IP address,
                        browser details and the address of the page you open, so they can deliver the site and protect it from attacks. For a
                        receive link, that address includes the room id and the join code. The link secret after the <code>#</code> is never
                        sent to any server.
                    </li>
                    <li>
                        <strong>Peer-to-peer connections.</strong> To connect two browsers directly (WebRTC), each browser asks Cloudflare's
                        STUN server for its public IP address, and the sender and receiver learn each other's IP addresses. If you don't want
                        the other person to see yours, use a VPN.
                    </li>
                    <li>
                        <strong>Security error reports.</strong> If your browser blocks something on our pages under our Content Security
                        Policy (for example an injected script), it sends a short report to the relay server: the page address, what was
                        blocked, and your browser's details. The server removes query strings, room ids and the full user agent, keeping only
                        the browser's name. It uses your IP address in memory for at most an hour to limit how many reports one address can
                        send. Once an hour, a summary without personal data is emailed to {SECURITY_EMAIL}.
                    </li>
                    <li>
                        <strong>Usage totals.</strong> To see how much the service is used, the relay server counts connections, rooms created,
                        receivers who joined or were refused, and transfers started, completed or cancelled. For transfers it also counts the
                        encryption level, whether text or a file was sent, and whether it went directly or through the relay; the sender's
                        browser tells the relay server these. Once an hour the server sends only these totals to PostHog, an analytics
                        provider. They contain no IP addresses, room or connection ids, content, file names or sizes, or browser details, and
                        don't identify any person or transfer. No analytics code runs in your browser, and your browser never contacts
                        PostHog.
                    </li>
                </ul>
            </section>

            <section>
                <h2>Storage on your device</h2>
                <p>
                    safeshare sets no cookies. Your browser's <code>sessionStorage</code> holds the signing keys, link secret and join code
                    for the room you have open, so that reloading the page doesn't break the transfer; the browser deletes it when you close
                    the tab. A service worker caches the site's code to make it load faster. This storage is strictly necessary for the service
                    you ask for, so it does not need consent. Nothing is used to recognise you across visits.
                </p>
            </section>

            <section>
                <h2>Legal basis</h2>
                <p>
                    We process the data above on the basis of our legitimate interest (Art. 6(1)(f) GDPR) in delivering the transfer you
                    asked for, keeping the service secure and available, and counting how much it is used. We never use it for profiling,
                    marketing or automated decision-making.
                </p>
            </section>

            <section>
                <h2>Who receives data</h2>
                <ul>
                    <li>
                        <strong>Fly.io</strong> — runs the relay server (Frankfurt, Germany).
                    </li>
                    <li>
                        <strong>Vercel</strong> and <strong>Cloudflare</strong> — host and deliver the website; Cloudflare also runs the STUN
                        server.
                    </li>
                    <li>
                        <strong>Our email provider</strong> — delivers the hourly security-report summary, which contains no personal data.
                    </li>
                    <li>
                        <strong>PostHog</strong> — stores the hourly usage totals, which contain no personal data.
                    </li>
                    <li>The other participant in your room, who sees your IP address on a peer-to-peer connection.</li>
                </ul>
                <p>
                    These providers act on our behalf under their data processing terms. They are US companies, so some data may be
                    processed outside the EU; such transfers are covered by the EU–US Data Privacy Framework or by the European Commission's
                    Standard Contractual Clauses. We don't sell or share data with anyone else. If an authority lawfully demands data, there
                    is almost nothing we could hand over.
                </p>
            </section>

            <section>
                <h2>How long data is kept</h2>
                <p>
                    IP addresses and room data: in memory only, until you disconnect or the room closes. IP addresses used to rate-limit
                    security reports: in memory, for at most an hour. Server logs without personal data:
                    kept for a limited time by Fly.io. Website request logs: kept by Vercel and Cloudflare for short periods under their own
                    policies. Usage totals, which are not about any person: kept by PostHog with no fixed end date. Data in your browser: until
                    you close the tab.
                </p>
            </section>

            <section>
                <h2>Your rights</h2>
                <p>
                    Under the GDPR you have the right to access, correct and delete your data, to restrict or object to its processing, and
                    to data portability. Write to <a href={mail}>{CONTACT_EMAIL}</a>. Because we don't keep IP addresses or accounts, we
                    usually can't link any stored data to you. You can also complain to the Romanian data protection authority (ANSPDCP,{' '}
                    <a href="https://www.dataprotection.ro" target="_blank" rel="noopener noreferrer">
                        dataprotection.ro
                    </a>
                    ) or the authority in your own EU country.
                </p>
            </section>

            <section>
                <h2>Children</h2>
                <p>safeshare is not aimed at children under 16.</p>
            </section>

            <section>
                <h2>Changes</h2>
                <p>
                    If how we handle data changes, we'll update this page and the date at the top. The history of this page is public in the
                    source repository.
                </p>
            </section>
        </LegalPage>
    );
});

export const head: DocumentHead = {
    title: 'Privacy policy · safeshare',
    meta: [
        {
            name: 'description',
            content:
                'What safeshare processes: no accounts, no cookies, no visitor tracking. Encrypted content only, IP addresses in memory only.',
        },
    ],
};
