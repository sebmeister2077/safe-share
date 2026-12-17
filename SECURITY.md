# Security policy

safeshare is built so that the server can never read or forge a transfer. If you find a way to break that, or any other security problem, please tell us privately.

## Reporting a vulnerability

- **Preferred:** open a private advisory at <https://github.com/sebmeister2077/safe-file-share/security/advisories/new>.
- **Alternative:** email <security@safeshare.live> with "Security" in the subject.

Please **do not** open a public issue, pull request or discussion for a vulnerability.

Include what you can: affected page or component, steps to reproduce, impact, and a proof of concept if you have one. Never include real secrets, other people's links or data you obtained from other users.

We aim to acknowledge reports within 7 days, keep you updated while we fix the issue, and credit you in the advisory unless you prefer to stay anonymous.

## Supported versions

Only the live deployment at <https://safeshare.live> and the `main` branch are supported. Fixes are not backported.

## Scope

In scope, for example:

- Reading, altering or forging a transfer from the server or the network (breaking the encryption cascade, signatures, fingerprint pinning or the receiver-key MAC).
- Joining a room without a valid join code, or acting in a room with the wrong role.
- Script execution on `safeshare.live` (XSS, CSP bypass), or a received file that runs in the app's origin.
- Leaks of plaintext, keys, join codes, the `#k` link secret or room ids to the server, logs or third parties.
- Bypassing the origin allow-list or the per-IP abuse limits by spoofing client addresses.

Out of scope:

- The known, documented gaps in [docs/security-model.md](docs/security-model.md#known-gaps) (for example: anyone holding the full link can act as the receiver, file size and timing are visible, WebRTC reveals peers' IP addresses), unless you find a way to make them worse.
- Volumetric denial-of-service, spam and load testing against the live service.
- Social engineering, physical attacks, and attacks that need a compromised device or browser extension.
- Missing best-practice headers or settings without a demonstrated impact.

## Safe harbour

We won't pursue legal action against good-faith research that follows this policy: test only with rooms and data you own, don't degrade the service for others, don't access or keep other people's data, and give us reasonable time to fix the issue before disclosing it.

The machine-readable contact file is served at <https://safeshare.live/.well-known/security.txt> ([RFC 9116](https://www.rfc-editor.org/rfc/rfc9116)).
