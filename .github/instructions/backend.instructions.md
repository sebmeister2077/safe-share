---
applyTo: "backend/**"
description: "NestJS signalling/relay server rules"
---

# Backend (NestJS + Socket.IO)

- Every socket event handler in `src/gateway/gateway.ts` starts with `this.abuseControl.consume(client, SocketEventTypes.X)`, then resolves the caller's room **and role** with `requireSenderRoom(client)` / `requireReceiverRoom(client)`. Emit only to `room.id`, `room.senderId`, or an addressed receiver that is verified to be in `room.receiverIds`. Never use a `roomId` taken from the message body for relaying.
- New events: add the name to `src/enums/SocketEventTypes.ts` **and** `client/src/enums/SocketEventTypes.ts`, add a rate-limit entry in `src/constants/abuse.ts` if the default (30 burst / 10 per s) is wrong, and document it in `docs/room-lifecycle.md`.
- Validate untrusted input shapes (`isBoundedString`, `typeof`, `Array.isArray`) before use; sizes are capped by `RELAY_WIRE_MAX_BYTES` (keep in sync with `client/src/constants/transportLimits.ts`).
- Logging: never log payloads, codes, keys, client IPs or raw room ids — use `logId(roomId)`.
- Config via env only: `CLIENT_URL` (comma-separated origin allow-list, enforced for CORS and WebSocket upgrades in `src/constants/origins.ts`), `CLIENT_IP_HEADER` / `TRUST_PROXY` (client-IP resolution in `abuse-control.service.ts`), `PORT`, `NODE_ENV`, `POSTHOG_PROJECT_TOKEN` / `POSTHOG_HOST` (hourly usage totals, `src/analytics/`). Production values live in `fly.toml`.
- Imports use the `src/...` alias. Tests are Jest `*.spec.ts` next to the code; the gateway spec uses a hand-rolled fake `server`/socket harness — extend it rather than spinning up a real Socket.IO server.
- Verify with `npm run build` and `npx jest --runInBand`.
