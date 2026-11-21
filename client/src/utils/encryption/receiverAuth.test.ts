import { describe, expect, it } from 'vitest';
import { macKeyBundles, normalizeBundles, randomToken, readShareLinkSecret, verifyKeyBundles } from './receiverAuth';

const bundles = [
    { type: 2, publicKey: new Uint8Array([1, 2, 3]) },
    { type: 5, publicKey: new Uint8Array([4, 5, 6, 7]) },
];

describe('receiver key-bundle MAC', () => {
    const secret = randomToken(32);

    it('verifies a bundle MACed with the link secret', async () => {
        const mac = await macKeyBundles(secret, 'room', 'nonce', bundles);
        expect(await verifyKeyBundles(secret, 'room', 'nonce', bundles, mac)).toBe(true);
    });

    it('rejects a bundle forged without the link secret', async () => {
        const forged = await macKeyBundles(randomToken(32), 'room', 'nonce', bundles);
        expect(await verifyKeyBundles(secret, 'room', 'nonce', bundles, forged)).toBe(false);
    });

    it('rejects a valid MAC replayed for another room, request or key set', async () => {
        const mac = await macKeyBundles(secret, 'room', 'nonce', bundles);
        const swappedKeys = [{ ...bundles[0], publicKey: new Uint8Array([9, 9, 9]) }, bundles[1]];
        expect(await verifyKeyBundles(secret, 'other-room', 'nonce', bundles, mac)).toBe(false);
        expect(await verifyKeyBundles(secret, 'room', 'other-nonce', bundles, mac)).toBe(false);
        expect(await verifyKeyBundles(secret, 'room', 'nonce', swappedKeys, mac)).toBe(false);
    });
});

describe('normalizeBundles', () => {
    it('accepts the ArrayBuffer form socket.io delivers', () => {
        const out = normalizeBundles([{ type: 2, publicKey: new Uint8Array([1, 2]).buffer }]);
        expect(out).toEqual([{ type: 2, publicKey: new Uint8Array([1, 2]) }]);
    });

    it('rejects malformed entries', () => {
        expect(normalizeBundles({})).toBeNull();
        expect(normalizeBundles([{ type: '2', publicKey: new Uint8Array(1) }])).toBeNull();
        expect(normalizeBundles([{ type: 2, publicKey: 'not-bytes' }])).toBeNull();
    });
});

describe('readShareLinkSecret', () => {
    it('reads a sufficiently long secret from the fragment and ignores short ones', () => {
        const secret = randomToken(32);
        expect(readShareLinkSecret(`#k=${secret}`)).toBe(secret);
        expect(readShareLinkSecret('#k=abc')).toBeNull();
        expect(readShareLinkSecret('')).toBeNull();
    });
});
