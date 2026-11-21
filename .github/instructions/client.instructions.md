---
applyTo: "client/**"
description: "Qwik City client rules"
---

# Client (Qwik City, SSR)

- Pages: `src/routes/share/[roomId]/index.tsx` (sender) and `src/routes/receive/[roomId]/index.tsx` (receiver). Browser-only logic (sockets, crypto, WebRTC, `sessionStorage`, `window.location.hash`) belongs in `useVisibleTask$`. Store non-serializable values with `noSerialize`; wrap handlers/closures in `$()`.
- Register socket listeners **before** emitting. Handle `socket.io.on('reconnect')` (rebuild room state) and `disconnect` (disable actions) when adding socket-driven features.
- Load PQC libraries only through `src/utils/encryption/cryptoLazy.ts`; never import them at module top level (they break SSR and bloat the initial bundle). New CommonJS crypto deps must also go in `ssr.external` in `vite.config.ts`.
- CSP: scripts need the per-request nonce. Don't add inline `on*=` attributes, `eval`/`new Function`, or un-nonced `<script>`; read the nonce with `useServerData('nonce')`. New external origins (APIs, CDNs) must be added in `src/utils/securityHeaders.ts`. Test CSP only with the preview build (`npm run build.client && npm run build.preview && npx vite preview --port 4173`) — `npm run dev` has no CSP.
- `src/enums/SocketEventTypes.ts` and `src/constants/transportLimits.ts` mirror the backend; change both sides together.
- Tests: Vitest, `src/**/*.test.ts`, run `npm test`; config `vitest.config.mts` deliberately omits the Qwik plugins. Also run `npm run build.types` and `npx eslint "src/**/*.ts*"`.
- UI copy is user-facing security guidance — keep it accurate when behaviour changes (e.g. link expiry, verification codes).
