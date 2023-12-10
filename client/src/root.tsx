import { component$ } from '@builder.io/qwik';
import { QwikCityProvider, RouterOutlet, ServiceWorkerRegister } from '@builder.io/qwik-city';
import { RouterHead } from './components/router-head/router-head';

import './global.css';
import FirebaseProvider from './components/providers/firebase-provider';

export default component$(() => {
    /**
     * The root of a QwikCity site always start with the <QwikCityProvider> component,
     * immediately followed by the document's <head> and <body>.
     *
     * Don't remove the `<head>` and `<body>` elements.
     */

    return (
        <QwikCityProvider>
            <FirebaseProvider>
                <head>
                    <meta charSet="utf-8" />
                    <link rel="manifest" href="/manifest.json" />
                    <RouterHead />
                    <ServiceWorkerRegister />
                </head>
                <body lang="en" class="bg-gray-800 text-gray-50">
                    <RouterOutlet />
                </body>
            </FirebaseProvider>
        </QwikCityProvider>
    );
});

declare global {
    interface ImportMeta {
        //https://qwik.builder.io/docs/env-variables/#environment-variables
        env: Record<string, string>;
    }
}
