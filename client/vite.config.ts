import { defineConfig } from 'vite';
import { qwikVite } from '@builder.io/qwik/optimizer';
import { qwikCity } from '@builder.io/qwik-city/vite';
import tsconfigPaths from 'vite-tsconfig-paths';
import { vanillaExtractPlugin } from 'styled-vanilla-extract/vite';

export default defineConfig(() => {
    return {
        plugins: [qwikCity(), qwikVite(), tsconfigPaths(), vanillaExtractPlugin()],
        preview: {
            headers: {
                'Cache-Control': 'public, max-age=600',
            },
        },
        // @oqs/liboqs-js wrappers do `import('../../../../dist/<algo>.min.js')` at
        // runtime. Vite's dep pre-bundler flattens those wrappers into
        // node_modules/.vite/deps and the relative path no longer resolves to
        // the package's real `dist/`. Excluding it keeps the source files served
        // from their original location so the dynamic imports work.
        optimizeDeps: {
            exclude: ['@oqs/liboqs-js'],
        },
        ssr: {
            // These crypto libs pull in Node built-ins (libsodium, fs, crypto)
            // and are only ever loaded client-side via dynamic imports. Keep
            // them out of the SSR bundle so the Vercel Edge build doesn't try
            // to resolve `node:fs` etc.
            external: [
                'sphincs',
                'supersphincs',
                'superdilithium',
                'falcon-crypto',
                'dilithium-crystals',
                'ntru',
                'mceliece',
                'crystals-kyber-js',
                '@oqs/liboqs-js',
                'libsodium-sumo',
                'libsodium-wrappers-sumo',
                'hpke-js',
                '@hpke/core',
                '@hpke/common',
                '@hpke/chacha20poly1305',
                '@hpke/dhkem-x25519',
                '@hpke/dhkem-x448',
            ],
        },
    };
});
