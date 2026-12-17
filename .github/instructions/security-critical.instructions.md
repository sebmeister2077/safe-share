---
applyTo: "backend/src/gateway/**,backend/src/constants/**,backend/src/main.ts,client/src/utils/encryption/**,client/src/utils/transport/**,client/src/utils/securityHeaders.ts,client/src/routes/**,client/vercel.json,client/public/_headers,backend/fly.toml"
description: "Security-critical code: invariants that must hold"
---

# Security-critical code

You are editing code that enforces the security model described in `docs/security-model.md`. Before finishing, confirm none of these regressed (each has a test — keep it passing and extend it for new behaviour):

1. Server relays use the caller's own room and role, never a client-supplied `roomId` (`backend/src/gateway/gateway.spec.ts`).
2. Joining needs a currently valid code; rejected/parked sockets are kept out of the room channel (`gateway.spec.ts`).
3. Sender only encrypts to receiver key bundles whose HMAC (keyed by the `#k` link secret, over roomId + nonce + keys) verifies; the link secret never goes to the server (`client/src/utils/encryption/receiverAuth.test.ts`).
4. Every transfer is signed by every key in the sender's signing identity (Dilithium always) and bound to `{ roomId, keysDigest }`; the fingerprint covers the whole signer set; receivers reject unsigned, stripped-signer, any-bad-signature, wrong-room, wrong-recipient and fingerprint-mismatched payloads, and links with no `fp`/`fp-mode` (`client/src/utils/transport/payload.test.ts`).
5. Received files: `validateFileMeta` before allocating, exact chunk lengths, Blob type `application/octet-stream`.
6. CSP nonce + `'strict-dynamic'`, no `'unsafe-eval'`, HSTS (`client/src/utils/securityHeaders.test.ts`).
7. Origin allow-list from `CLIENT_URL` for CORS and WebSocket; client IP from `CLIENT_IP_HEADER` or right-most `X-Forwarded-For` (`backend/src/gateway/abuse-control.service.spec.ts`).
8. No secrets, plaintext, codes, link secrets, raw room ids or client IPs in logs or error messages.

Changing the wire format (envelope, MAC input, join/code payloads, socket event payloads) breaks a mixed deployment: ship backend and client together and say so. If you intentionally change an invariant, update `docs/security-model.md` and `AGENTS.md` in the same change.
