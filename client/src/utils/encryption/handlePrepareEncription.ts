import { $ } from '@builder.io/qwik';
import { Socket } from 'socket.io-client';
import { EncryptionDuration, encryptionDurationMappings } from '~/enums/encryptionDuration';
import { EncryptionTypes } from '~/enums/encryptionTypes';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import { ArrayValues } from '~/models/UtilityTypes';
import {
    keyBundlesDigest,
    normalizeBundles,
    type PublicKeyBundle,
    randomToken,
    verifyKeyBundles,
} from './receiverAuth';

export type EncryptionTypesThatRequireInputs = ArrayValues<typeof encryptionsThatRequireInput>;

export const encryptionsThatRequireInput = [
    EncryptionTypes.ntru,
    EncryptionTypes.crystalsKyber,
    EncryptionTypes.mceliece,
    EncryptionTypes.hpkeJs,
    EncryptionTypes.hqc,
    EncryptionTypes.frodokem,
    EncryptionTypes.ntruHps,
    EncryptionTypes.mlKem,
] as const;

const requireInputSet = new Set<EncryptionTypes>(encryptionsThatRequireInput);

// Walk the cumulative tier mappings and keep only the KEM-style algorithms
// (the ones that need a receiver-supplied public key). Order is preserved so
// the receiver returns its public keys in the same sequence the sender asked.
function computeKemFetchList(duration: EncryptionDuration): EncryptionTypesThatRequireInputs[] {
    const out: EncryptionTypesThatRequireInputs[] = [];
    for (const tier of [
        EncryptionDuration.Fast,
        EncryptionDuration.Medium,
        EncryptionDuration.High,
        EncryptionDuration.UltraHigh,
    ]) {
        if (tier > duration) break;
        for (const t of encryptionDurationMappings[tier]) {
            if (requireInputSet.has(t)) out.push(t as EncryptionTypesThatRequireInputs);
        }
    }
    return out;
}

// `from` is the receiver socket that answered, as reported by the server.
export type AuthenticatedKeyBundles = { bundles: PublicKeyBundle[]; keysDigest: string; from: string };

export const handlePrepareEncryption = $(async function (
    signal: AbortSignal,
    encryptionDuration: EncryptionDuration,
    socket: Socket,
    roomId: string,
    linkSecret: string,
    onRejectedResponse?: () => void,
    onRequested?: () => void,
): Promise<AuthenticatedKeyBundles> {
    const typesToBeFetched = computeKemFetchList(encryptionDuration);
    const nonce = randomToken(16);

    const startedAt = performance.now();
    console.log(`[prepare] requesting ${typesToBeFetched.length} public keys from receiver…`);
    // Subscribe before emitting: the receiver may respond before this promise body runs again,
    // and the backend doesn't ack RequestPublicRequestKey, so emitWithAck would hang forever.
    const { bundles, from } = await new Promise<{ bundles: PublicKeyBundle[]; from: string }>((res, rej) => {
        let settled = false;
        const cleanup = () => {
            settled = true;
            signal.removeEventListener('abort', onAbort);
            socket.off(SocketEventTypes.SendPublicRequestKey, onResponse);
        };
        // Keep listening until a response authenticates: anything that fails
        // the MAC (forged by the server or by someone who only knows the room
        // id) is dropped instead of being used as an encryption key.
        const onResponse = async (data: { keys?: unknown; mac?: unknown; from?: unknown } | null) => {
            const candidate = normalizeBundles(data?.keys);
            const matchesRequest =
                candidate !== null &&
                candidate.length === typesToBeFetched.length &&
                candidate.every((b, i) => b.type === typesToBeFetched[i]);
            const authentic =
                matchesRequest &&
                typeof data?.mac === 'string' &&
                (await verifyKeyBundles(linkSecret, roomId, nonce, candidate, data.mac));
            if (settled) return;
            if (!authentic) {
                console.warn('[prepare] ignored a public-key response that failed authentication');
                onRejectedResponse?.();
                return;
            }
            cleanup();
            res({ bundles: candidate, from: typeof data?.from === 'string' ? data.from : '' });
        };
        const onAbort = () => {
            cleanup();
            rej(new Error(`Timed out waiting for receiver public keys (after ${Math.round(performance.now() - startedAt)} ms)`));
        };
        if (signal.aborted) {
            onAbort();
            return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
        socket.on(SocketEventTypes.SendPublicRequestKey, onResponse);

        socket.emit(SocketEventTypes.RequestPublicRequestKey, { encryptionTypes: typesToBeFetched, roomId, nonce });
        onRequested?.();
    });
    console.log(`[prepare] receiver responded with authenticated public keys in ${Math.round(performance.now() - startedAt)} ms`);
    return { bundles, keysDigest: await keyBundlesDigest(bundles), from };
});

export type CascadingTypesForDuration<Duration extends EncryptionDuration> = Duration extends EncryptionDuration.Fast
    ? EncryptionTypesForDuration<EncryptionDuration.Fast>
    : Duration extends EncryptionDuration.Medium
    ? [...EncryptionTypesForDuration<EncryptionDuration.Fast>, ...EncryptionTypesForDuration<EncryptionDuration.Medium>]
    : Duration extends EncryptionDuration.High
    ? [
        ...EncryptionTypesForDuration<EncryptionDuration.Fast>,
        ...EncryptionTypesForDuration<EncryptionDuration.Medium>,
        ...EncryptionTypesForDuration<EncryptionDuration.High>,
    ]
    : [
        ...EncryptionTypesForDuration<EncryptionDuration.Fast>,
        ...EncryptionTypesForDuration<EncryptionDuration.Medium>,
        ...EncryptionTypesForDuration<EncryptionDuration.High>,
        ...EncryptionTypesForDuration<EncryptionDuration.UltraHigh>,
    ];
type EncryptionTypesForDuration<Duration extends EncryptionDuration,
    It extends number[] = []> = It['length'] extends (typeof encryptionDurationMappings)[Duration]['length']
    ? []
    : [(typeof encryptionDurationMappings)[Duration][It['length']], ...EncryptionTypesForDuration<Duration, [...It, It['length']]>]

export function getCascadingEncryptionTypesForDuration<D extends EncryptionDuration>(duration: D): CascadingTypesForDuration<D> {
    const result: EncryptionTypes[] = [];
    // Intentional fallthrough: each tier prepends its own algorithms so the final
    // order is Fast → Medium → High → UltraHigh up to the selected duration.
    switch (duration) {
        case EncryptionDuration.UltraHigh:
            result.unshift(...encryptionDurationMappings[EncryptionDuration.UltraHigh])
        // falls through
        case EncryptionDuration.High:
            result.unshift(...encryptionDurationMappings[EncryptionDuration.High])
        // falls through
        case EncryptionDuration.Medium:
            result.unshift(...encryptionDurationMappings[EncryptionDuration.Medium])
        // falls through
        case EncryptionDuration.Fast:
            result.unshift(...encryptionDurationMappings[EncryptionDuration.Fast])
    }
    return result as CascadingTypesForDuration<D>
}
export type KeygenResultObject = Record<'publicKey' | 'privateKey', Uint8Array>;
