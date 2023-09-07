type BitCount = 512 | 768 | 1024
type FunctionNames = 'KeyGen' | 'Encrypt' | 'Decrypt' | 'Test'

export type Kyber = {
    [FunctionName in FunctionNames as `${FunctionName}${BitCount}`]: (
        ...params: FunctionParameters<FunctionName>
    ) => FunctionReturn<FunctionName>
}

type FunctionParameters<Name extends FunctionNames> = Name extends 'KeyGen'
    ? []
    : Name extends 'Test'
    ? []
    : Name extends 'Encrypt'
    ? [publicKey: number[]]
    : [encapsulation: number[], secretKey: number[]]

type FunctionReturn<Name extends FunctionNames> = Name extends 'KeyGen'
    ? [publicKey: number[], secretKey: number[]]
    : Name extends 'Encrypt'
    ? [encapsulation: number[], symmetricKey: Buffer]
    : Name extends 'Decrypt'
    ? string
    : void
