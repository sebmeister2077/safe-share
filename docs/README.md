# safe-file-share — flow documentation

End-user goal: send arbitrary data from one browser tab to another, end-to-end encrypted, with the server never seeing plaintext.

AI agents: the entry point is [../AGENTS.md](../AGENTS.md) (verified commands, invariants, conventions); this folder has the detail.

This folder collects the architectural docs:

- [security-model.md](security-model.md) — threat model, the share-link parts, every security control (where enforced, which test), lifetimes, what holds despite the gaps, known gaps, audit history.
- [development.md](development.md) — setup, env vars, running locally, production-like preview/E2E testing, tests/lint, CI and deployment, common tasks (new socket event, new algorithm), troubleshooting.
- [transport.md](transport.md) — the two transports (WebRTC data channel + WebSocket relay), how the sender picks one, and how the message multiplex works on the channel.
- [size-limits.md](size-limits.md) — every hard cap, who enforces it, and why each number was chosen.
- [text-flow.md](text-flow.md) — sequence diagram and step-by-step of the text path.
- [file-flow.md](file-flow.md) — sequence diagram and step-by-step of the file path.
- [encryption-cascade.md](encryption-cascade.md) — what `encryptMultipleTimes` actually does, layer ordering, and which library backs each layer.
- [signing-and-fingerprint.md](signing-and-fingerprint.md) — multi-algorithm signing identity (Dilithium, Falcon, MAYO, SPHINCS+, …), fingerprint formats, and how the receiver pins the sender out-of-band.
- [room-lifecycle.md](room-lifecycle.md) — server-side room state, signaling events, and disconnect cleanup.

If you only have time for one doc, read [transport.md](transport.md) — everything else hangs off it.
