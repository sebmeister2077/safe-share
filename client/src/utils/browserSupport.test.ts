import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkBrowserSupport } from './browserSupport';

describe('checkBrowserSupport', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('flags blocked storage and missing WebAssembly, and reports WebRTC separately', () => {
        vi.stubGlobal('sessionStorage', {
            setItem: () => {
                throw new DOMException('denied', 'SecurityError');
            },
            removeItem: () => undefined,
        });
        vi.stubGlobal('WebAssembly', undefined);
        vi.stubGlobal('RTCPeerConnection', undefined);

        expect(checkBrowserSupport()).toEqual({ missing: ['WebAssembly', 'session storage'], webRtc: false });
    });

    it('passes a capable browser', () => {
        const store = new Map<string, string>();
        vi.stubGlobal('sessionStorage', { setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
        vi.stubGlobal('RTCPeerConnection', function RTCPeerConnection() {});

        expect(checkBrowserSupport()).toEqual({ missing: [], webRtc: true });
    });
});
