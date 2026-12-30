- ability to permanently mark another user as a trusted contact (investigation).


## Security / cryptography

-✅ HKDF KEM combiner. Replace naive cascade chaining with an HKDF-based combiner over all KEM shared secrets (already called out as "recommended hardening" in the README).


-Ciphertext integrity envelope. Wrap each cascade layer with an explicit AEAD header (alg id, version, nonce, MAC) so a future broken layer can be detected and skipped instead of corrupting the entire stream silently.


## Transport / UX

-Multi-recipient rooms. Today each Send encrypts to one authenticated receiver's keys (the sender keeps one WebRTC peer per receiver and warns when 3+ people are in the room). Support N receivers explicitly: sender encrypts once per receiver public key (or uses a group KEM combiner) and the gateway fans out.

-Short authentication string (SAS). Derive a short code from the authenticated receiver key bundle, show it on both screens and let the users compare it before Send — closes the "anyone holding the full link can act as the receiver" gap (see docs/security-model.md#known-gaps).

-✅ Pre-send algorithm self-test: each KEM is round-tripped with throwaway keys before first use per tab. Failing ones are dropped only with the sender's confirmation and never below 3 KEMs over 2 hardness problems (receiver enforces it too). Every signature must verify and must fail on an altered message (sender and receiver).

-✅ Encrypt file name and MIME type inside the cascade (they used to travel in the signed-but-unencrypted `file-meta`).

-Pad file ciphertext to size buckets so the server can't see the exact file size.

-✅ Remove the signature-scheme "layers" from the cascade (they signed with throwaway keys and added no security). They now form the sender's multi-algorithm signing identity; HPKE (P-256) is disabled as quantum-breakable.

-Optional "relay only" mode for users who must not reveal their IP to the other peer (deferred).

-TURN server (future). Without it, file transfers fail where WebRTC can't connect directly (symmetric NAT, UDP-blocking firewalls); text already falls back to the relay. Plan: Cloudflare Realtime TURN with short-lived credentials issued by the backend to admitted room members — see [docs/transport.md#planned-turn-relay](docs/transport.md#planned-turn-relay). Also unlocks the "relay only" mode above.

-"Drop box" mode (asynchronous send). Sender uploads ciphertext + receiver public key while receiver is offline; receiver pulls when they show up. Server still can't read it. Solves the "both online at once" UX limitation.

-✅ QR code handoff. Render the room link + one-time code as a QR for in-person sharing, which is the most realistic "trusted out-of-band channel."

  Implemented: the sender's share view has a "Show QR" toggle next to the link. The QR encodes the current share URL (so `compact` is fully self-contained; `numeric` / `alpha` show the spoken verify code beside the QR). See [docs/signing-and-fingerprint.md#qr-handoff](docs/signing-and-fingerprint.md#qr-handoff).


## Reliability & ops
-✅ fix rate limintting & abuse control. The relay is currently vulnerable to a simple DoS: an attacker can open many rooms and never close them, which will eventually exhaust the server's memory. We need a more robust rate-limiting and abuse-control strategy.

-Observability without leaking content. Hourly totals for connections, rooms, joins and sends (tier, text/file, p2p/relay, cancelled) go to PostHog (docs/development.md#usage-analytics). Still missing: handshake failures, alg self-test fails — never payload bytes.


-E2E + property tests for the cascade: round-trip fuzzing, signature tamper detection, downgrade-attack tests (attacker swaps algorithm list mid-handshake).


## Product polish


-Accessibility + i18n pass on the home + share/receive routes (single-flow app, low cost, high polish payoff).
