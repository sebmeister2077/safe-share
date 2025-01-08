import { $ } from '@builder.io/qwik';
import { Socket } from 'socket.io-client';
import { SECOND_MS } from '~/constants/time';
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
] as const;
export const handlePrepareEncryption = $(async function (signal: AbortSignal, encryptionDuration: EncryptionDuration, socket: Socket, roomId: string) {
    // please make this be ok
    // const typesToBeFetched: [EncryptionTypes.hpkeJs, EncryptionTypes.crystalsKyber, EncryptionTypes.ntru] | [EncryptionTypes.hpkeJs, EncryptionTypes.crystalsKyber, EncryptionTypes.ntru, EncryptionTypes.mceliece] = [
    //     EncryptionTypes.hpkeJs, EncryptionTypes.crystalsKyber, EncryptionTypes.ntru
    // ];
    const typesToBeFetched: TypesToBeFetched<typeof encryptionDuration> =
        encryptionDuration >= EncryptionDuration.High
            ? ([EncryptionTypes.hpkeJs, EncryptionTypes.ntru, EncryptionTypes.crystalsKyber, EncryptionTypes.mceliece] as const)
            : ([EncryptionTypes.hpkeJs, EncryptionTypes.ntru, EncryptionTypes.crystalsKyber] as const);

    console.log("preparing encryption")
    const response = await handleRequestPublicKey(typesToBeFetched);

    console.log("requested public keys succesfully");
    return response;
    async function handleRequestPublicKey<T extends EncryptionTypesThatRequireInputs, Arr extends readonly T[]>(
        encryptionTypes: Arr,
    ): Promise<GetOutputForTuple<Arr>> {
        console.log("Emmiting socket request public keys event")
        await socket.emitWithAck(SocketEventTypes.RequestPublicRequestKey, { encryptionTypes, roomId });

        return await new Promise((res, rej) => {
            const timeout = setTimeout(() => {
                rej("TIMEOUT");
            }, 10 * SECOND_MS);
            socket.once(SocketEventTypes.SendPublicRequestKey, (data) => {
                clearTimeout(timeout);
                res(data);
            })
        })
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
    switch (duration) {
        case EncryptionDuration.UltraHigh:
            result.unshift(...encryptionDurationMappings[duration])
        case EncryptionDuration.High:
            result.unshift(...encryptionDurationMappings[duration])

        case EncryptionDuration.Medium:
            result.unshift(...encryptionDurationMappings[duration])
        case EncryptionDuration.Fast:
            result.unshift(...encryptionDurationMappings[duration])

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
};
