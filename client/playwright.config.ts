import { defineConfig, devices } from '@playwright/test';

const CLIENT_PORT = 4173;
const API_PORT = 3000;
const CLIENT_URL = `http://localhost:${CLIENT_PORT}`;
const API_URL = `http://localhost:${API_PORT}`;
const isCI = Boolean(process.env.CI);

// Runs against the preview build: it is the only local build where the CSP nonce plugin is active.
// PQC keygen and WASM loading are slow on shared CI runners, hence the generous timeouts.
export default defineConfig({
    testDir: './e2e',
    timeout: 10 * 60_000,
    expect: { timeout: 30_000 },
    fullyParallel: false,
    workers: 1,
    forbidOnly: isCI,
    retries: 0,
    reporter: 'list',
    use: {
        baseURL: CLIENT_URL,
        trace: 'retain-on-failure',
    },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
    webServer: [
        {
            // CI builds the backend in its own step; locally, rebuild so the test never runs a stale dist/.
            command: isCI ? 'node dist/main.js' : 'npm run build && node dist/main.js',
            cwd: '../backend',
            port: API_PORT,
            env: { CLIENT_URL, PORT: String(API_PORT) },
            reuseExistingServer: !isCI,
            timeout: 3 * 60_000,
            stdout: 'ignore',
            stderr: 'pipe',
        },
        {
            // `--logLevel error` hides the build's chunk/externalization warnings but keeps real errors visible.
            command: `npm run build.client -- --logLevel error && npm run build.preview -- --logLevel error && npx vite preview --port ${CLIENT_PORT} --strictPort`,
            url: CLIENT_URL,
            // PUBLIC_API_URL is inlined at build time (client bundle and the CSP connect-src of the SSR build).
            env: { PUBLIC_API_URL: API_URL },
            reuseExistingServer: !isCI,
            timeout: 10 * 60_000,
            stdout: 'ignore',
            stderr: 'pipe',
        },
    ],
});
