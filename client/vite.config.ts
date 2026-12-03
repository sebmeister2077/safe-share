import { defineConfig, type Plugin } from 'vite';
import { qwikVite } from '@builder.io/qwik/optimizer';
import { qwikCity } from '@builder.io/qwik-city/vite';
import tsconfigPaths from 'vite-tsconfig-paths';
import { vanillaExtractPlugin } from 'styled-vanilla-extract/vite';

// Every @oqs/liboqs-js algorithm wrapper picks its WASM-factory `.min.js`
// with a ternary inside `import(...)`:
//
//   const modulePath = isDeno ? `…/dist/<algo>.deno.js` : `…/dist/<algo>.min.js`;
//   const module = await import(modulePath);
//
// Rollup will not statically follow a dynamic import whose argument is a
// ternary — so in production the `.min.js` files are never emitted as chunks
// and the literal `"../../../../dist/<algo>.min.js"` ends up as a runtime
// 404 against the deployed origin. The receiver's keygen rejects, the
// `SendPublicRequestKey` ack never fires, and the sender sits forever on
// "Receiver: FrodoKEM-976…". Rewriting the body to a single string literal
// makes Rollup bundle the file as a regular chunk.
const liboqsStaticImports = (): Plugin => ({
    name: 'liboqs-js-static-imports',
    enforce: 'pre',
    transform(code, id) {
        if (!id.includes('@oqs/liboqs-js/src/algorithms/')) return;
        if (!code.includes('async function loadModule')) return;
        return code.replace(
            /async function loadModule\(\)\s*\{[\s\S]*?\n\}/,
            (match) => {
                const m = match.match(/dist\/([\w-]+)\.min\.js/);
                if (!m) return match;
                const name = m[1];
                return (
                    'async function loadModule() {\n' +
                    `  return (await import('../../../../dist/${name}.min.js')).default;\n` +
                    '}'
                );
            },
        );
    },
});

export default defineConfig(() => {
    return {
        plugins: [liboqsStaticImports(), qwikCity(), qwikVite({ disableFontPreload: true }), tsconfigPaths(), vanillaExtractPlugin()],
        build: {
            // Vite inlines small assets as data: URIs, but the CSP only allows `font-src 'self'`,
            // so fonts must always be emitted as files. Returning undefined keeps the default for everything else.
            assetsInlineLimit: (filePath: string) => (/\.(woff2?|ttf|otf)$/.test(filePath) ? false : undefined),
        },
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
