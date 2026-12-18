//@ts-nocheck
import { component$, useServerData } from '@builder.io/qwik';
import { QwikCityProvider, RouterOutlet, ServiceWorkerRegister } from '@builder.io/qwik-city';
import { RouterHead } from './components/router-head/router-head';

import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import './global.css';

export default component$(() => {
    /**
     * The root of a QwikCity site always start with the <QwikCityProvider> component,
     * immediately followed by the document's <head> and <body>.
     *
     * Don't remove the `<head>` and `<body>` elements.
     */
    // Set per request by routes/plugin@security-headers.ts; the service-worker
    // registration is an inline script, so it needs the CSP nonce too.
    const nonce = useServerData<string | undefined>('nonce');

    return (
        <QwikCityProvider>
            <head>
                <meta charSet="utf-8" />
                <link rel="manifest" href="/manifest.json" />
                <RouterHead />
                <ServiceWorkerRegister nonce={nonce} />
            </head>
            <body lang="en">
                <noscript>
                    <p class="noscript-notice">
                        safeshare encrypts and decrypts in your browser, so it needs JavaScript. Turn JavaScript on for this site to send or
                        receive a secret.
                    </p>
                </noscript>
                <RouterOutlet />
            </body>
        </QwikCityProvider>
    );
});

declare global {
    interface ImportMeta {
        //https://qwik.builder.io/docs/env-variables/#environment-variables
        env: Record<string, string>;
    }
}
