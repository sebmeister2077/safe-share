// A serializable, transport-agnostic representation of an encrypted transfer.
// The same string can be sent over a WebRTC data channel or relayed through the
// WebSocket server, so the receiver only needs a single parsing path.

export type WirePayload = {
    encryptedData: Uint8Array;
    layers: Array<Record<string, unknown>>;
};

function toBase64(bytes: Uint8Array): string {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

// Serializes a payload to a JSON string, encoding every binary value as base64
// so the format survives both transports unchanged.
export function serializePayload(payload: WirePayload): string {
    return JSON.stringify(payload, (_key, value) => {
        if (value instanceof Uint8Array) return { __bin: toBase64(value) };
        if (value instanceof ArrayBuffer) return { __bin: toBase64(new Uint8Array(value)) };
        return value;
    });
}

export function deserializePayload(serialized: string): WirePayload {
    return JSON.parse(serialized, (_key, value) => {
        if (value && typeof value === 'object' && typeof (value as { __bin?: unknown }).__bin === 'string') {
            return fromBase64((value as { __bin: string }).__bin);
        }
        return value;
    });
}
