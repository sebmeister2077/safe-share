import { $ } from '@builder.io/qwik';
import { Socket } from 'socket.io-client';
import { EncryptionDuration, encryptionDurationMappings } from '~/enums/encryptionDuration';
import { EncryptionTypes } from '~/enums/encryptionTypes';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import { ArrayValues, Equals } from '~/models/UtilityTypes';

export type EncryptionTypesThatRequireInputs = ArrayValues<typeof encryptionsThatRequireInput>;

export const encryptionsThatRequireInput = [
    EncryptionTypes.ntru,
    EncryptionTypes.crystalsKyber,
    EncryptionTypes.mceliece,
    EncryptionTypes.hpkeJs,
    EncryptionTypes.hqc,
    EncryptionTypes.frodokem,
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

export const handlePrepareEncryption = $(async function (signal: AbortSignal, encryptionDuration: EncryptionDuration, socket: Socket, roomId: string) {
    const typesToBeFetched = computeKemFetchList(encryptionDuration) as TypesToBeFetched<typeof encryptionDuration>;

    const startedAt = performance.now();
    console.log(`[prepare] requesting ${typesToBeFetched.length} public keys from receiver…`);
    const response = await handleRequestPublicKey(typesToBeFetched);
    console.log(`[prepare] receiver responded with public keys in ${Math.round(performance.now() - startedAt)} ms`);
    return response;
    async function handleRequestPublicKey<T extends EncryptionTypesThatRequireInputs, Arr extends readonly T[]>(
        encryptionTypes: Arr,
    ): Promise<GetOutputForTuple<Arr>> {
        // Subscribe before emitting: the receiver may respond before this promise body runs again,
        // and the backend doesn't ack RequestPublicRequestKey, so emitWithAck would hang forever.
        return await new Promise((res, rej) => {
            const cleanup = () => {
                signal.removeEventListener('abort', onAbort);
                socket.off(SocketEventTypes.SendPublicRequestKey, onResponse);
            };
            const onResponse = (data: any) => {
                cleanup();
                res(data);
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
            socket.once(SocketEventTypes.SendPublicRequestKey, onResponse);

            socket.emit(SocketEventTypes.RequestPublicRequestKey, { encryptionTypes, roomId });
        });
    }
});

type TypesToBeFetched<Duration extends EncryptionDuration> = Duration extends EncryptionDuration.Fast
    ? WhereRequiresInput<EncryptionDuration.Fast>
    : Duration extends EncryptionDuration.Medium
    ? [...WhereRequiresInput<EncryptionDuration.Fast>, ...WhereRequiresInput<EncryptionDuration.Medium>]
    : Duration extends EncryptionDuration.High
    ? [
        ...WhereRequiresInput<EncryptionDuration.Fast>,
        ...WhereRequiresInput<EncryptionDuration.Medium>,
        ...WhereRequiresInput<EncryptionDuration.High>,
    ]
    : [
        ...WhereRequiresInput<EncryptionDuration.Fast>,
        ...WhereRequiresInput<EncryptionDuration.Medium>,
        ...WhereRequiresInput<EncryptionDuration.High>,
        ...WhereRequiresInput<EncryptionDuration.UltraHigh>,
    ];

type WhereRequiresInput<
    Duration extends EncryptionDuration,
    It extends number[] = [],
> = It['length'] extends (typeof encryptionDurationMappings)[Duration]['length']
    ? []
    : (typeof encryptionDurationMappings)[Duration][It['length']] extends EncryptionTypesThatRequireInputs
    ? [(typeof encryptionDurationMappings)[Duration][It['length']], ...WhereRequiresInput<Duration, [...It, It['length']]>]
    : WhereRequiresInput<Duration, [...It, It['length']]>;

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
type GetOutputForTuple<
    Tuple extends readonly EncryptionTypesThatRequireInputs[],
    Iterator extends number[] = [],
> = Iterator['length'] extends Tuple['length']
    ? [{ type: Tuple[Iterator['length']]; keys: OutputMapping[Tuple[Iterator['length']]] }]
    : [
        { type: Tuple[Iterator['length']]; keys: OutputMapping[Tuple[Iterator['length']]] },
        ...GetOutputForTuple<Tuple, [...Iterator, Iterator['length']]>,
    ];

export type KeygenResultObject = Record<'publicKey' | 'privateKey', Uint8Array>;
type KeygenResultArray = [Uint8Array, Uint8Array];
type OutputMapping = {
    [EncryptionTypes.crystalsKyber]: KeygenResultObject; // KeygenResultArray;
    [EncryptionTypes.hpkeJs]: CryptoKey;
    [EncryptionTypes.ntru]: KeygenResultObject;
    [EncryptionTypes.mceliece]: KeygenResultObject;
    [EncryptionTypes.hqc]: KeygenResultObject;
    [EncryptionTypes.frodokem]: KeygenResultObject;
};
