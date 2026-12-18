import { expect, test, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';

// Slow steps: signing-key generation on the sender, KEM keygen on the receiver and
// the first WASM load of every PQC library.
const SLOW_STEP_MS = 4 * 60_000;

function collectBrowserProblems(page: Page, label: string, problems: string[]): void {
    page.on('pageerror', (err) => problems.push(`[${label}] pageerror: ${err.message}`));
    page.on('console', (msg) => {
        const text = msg.text();
        if (/Content Security Policy|securitypolicyviolation/i.test(text)) problems.push(`[${label}] console ${msg.type()}: ${text}`);
    });
}

test('sender transfers a text secret to a receiver in another browser context', async ({ browser }) => {
    const problems: string[] = [];
    const secret = `e2e secret ${randomBytes(6).toString('hex')}`;
    const roomId = randomBytes(12).toString('hex');

    const senderContext = await browser.newContext();
    const receiverContext = await browser.newContext();
    for (const context of [senderContext, receiverContext]) {
        // Not every violation reaches the console (e.g. report-only), so surface the DOM event too.
        await context.addInitScript(() => {
            document.addEventListener('securitypolicyviolation', (e) => {
                console.error(`securitypolicyviolation: ${e.violatedDirective} blocked ${e.blockedURI}`);
            });
        });
    }

    try {
        const sender = await senderContext.newPage();
        const receiver = await receiverContext.newPage();
        collectBrowserProblems(sender, 'sender', problems);
        collectBrowserProblems(receiver, 'receiver', problems);

        const response = await sender.goto(`/share/${roomId}`);
        expect(response?.headers()['content-security-policy'], 'preview build must serve the nonce CSP').toContain("'nonce-");

        const shareLink = sender.getByLabel('Share link');
        await expect(shareLink).toHaveValue(/\/receive\/[^?]+\?code=[^&]+&fp=[^#]+#k=.+/, { timeout: SLOW_STEP_MS });
        const receiveUrl = await shareLink.inputValue();

        await receiver.goto(receiveUrl);
        await expect(sender.getByText('1 receiver online')).toBeVisible({ timeout: SLOW_STEP_MS });
        await expect(receiver.getByText('Sender online')).toBeVisible({ timeout: SLOW_STEP_MS });

        await sender.getByLabel('Secret text').fill(secret);
        const sendButton = sender.getByRole('button', { name: 'Send securely' });
        await expect(sendButton).toBeEnabled({ timeout: SLOW_STEP_MS });
        await sendButton.click();

        const receivedHeading = receiver.getByRole('heading', { name: 'Received secret' });
        await expect(receivedHeading).toBeVisible({ timeout: SLOW_STEP_MS });
        await expect(receiver.locator('section').filter({ has: receivedHeading }).locator('pre')).toHaveText(secret);
        await expect(receiver.getByText(/Signatures verified/)).toBeVisible();

        expect(problems, 'CSP violations or uncaught page errors').toEqual([]);
    } finally {
        await senderContext.close();
        await receiverContext.close();
    }
});
