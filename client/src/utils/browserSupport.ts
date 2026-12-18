// Feature checks for the share/receive pages. Missing `required` features make
// the app unusable; without WebRTC only the encrypted relay (text) works.

export interface BrowserSupport {
    missing: string[];
    webRtc: boolean;
}

function storageWorks(): boolean {
    try {
        const key = '__safeshare_probe__';
        sessionStorage.setItem(key, '1');
        sessionStorage.removeItem(key);
        return true;
    } catch {
        return false;
    }
}

export function checkBrowserSupport(): BrowserSupport {
    const missing: string[] = [];
    // crypto.subtle only exists in secure contexts (HTTPS or localhost), whatever the DOM typings say.
    const c = (globalThis as { crypto?: Crypto }).crypto;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (!c || typeof c.getRandomValues !== 'function' || !c.subtle) missing.push('Web Crypto');
    if (typeof WebAssembly !== 'object' || typeof WebAssembly.instantiate !== 'function') missing.push('WebAssembly');
    if (typeof TextEncoder !== 'function' || typeof TextDecoder !== 'function') missing.push('text encoding');
    if (!storageWorks()) missing.push('session storage');
    return { missing, webRtc: typeof RTCPeerConnection === 'function' };
}

export function unsupportedBrowserMessage(missing: string[]): string {
    return (
        `This browser is missing ${missing.join(', ')}, which safeshare needs to encrypt in your browser. ` +
        'Open the link in an up-to-date Firefox, Chrome, Edge or Safari over HTTPS, and allow site storage for this site ' +
        '(some private-browsing modes and in-app browsers block it).'
    );
}

export const NO_WEBRTC_MESSAGE =
    'WebRTC is turned off in this browser, so files cannot be transferred. Text still works through the encrypted server relay.';
