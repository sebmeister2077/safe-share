
## Requirements
- The system should be able to simoultaneously implement a few post quantum algorithms to ensure the data is protected by multiple layers even in the future when one of these algorithms may fail
- The system should have a safety mechanism in place in case one of the post quantum packages behaviour is not correct. This can be easily achieved by testing the connection beforehand by the client/server 
- The system should allow the user to select how many levels of encryption is wanted.

- Authentication
- Payments 
- Save user settings 
## Nice to have
- Allow anonymous users? (probably allow it to be a user setting)
- Ideally the system should only pass data from one client to another
- Ideally the encryption and decryption should be done on service workers (Idea)
- Ideally the system should randomize the order of the applied algorithms
- Don't use all encryption packages from only 1 maintainer 😅

## Optional
- Optionally make the order of the encryption algorithms random

## Diagram of the flow

```mermaid
    sequenceDiagram
        participant SourceUser
        participant Server
        participant  RecipientUser
        SourceUser-->Server:Ws Connection

        loop PrivateRoomKeyCreation
            SourceUser->>SourceUser: Use simple key generator
        end
        SourceUser->>Server:Connect to Room 
        SourceUser->>RecipientUser:Send url
        RecipientUser-->Server:Ws Connection
        RecipientUser->>Server:Connect to Room
        Note over SourceUser, RecipientUser: Users connected!
        SourceUser->>RecipientUser:Choose files, encrypt them, and send to Recipient
```

## Notes
-Cyphertext can be used with the javascript encrypt() method
https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/encrypt

## Found Algorithms
```ts
//symmetric keys
// key gen 20ms
//message encrypt&decryption 500ms
//no custom message
import { Kyber512 } from 'crystals-kyber-js';
//This is slow ~ 4-19 seconds to generate keypairs
// encryption and decryption 200ms
// NO custom message
import { mceliece } from 'mceliece';
//fast keypair generation. 200ms, asymetric
//encryption & dec ~20ms
//NO custom message
import { ntru } from 'ntru';

// around 2-3 seconds keygen
// encryption and decryption 30s (Very slow!!)
//custom message
import { sphincs } from 'sphincs';
//3s keygen
// encryption and decryption 30s (Very slow!!)
// custom message
import { superSphincs } from 'supersphincs';
//100ms keygen asymetric keys
// encryption & decryption 2-10 ms
//custom message
import { superDilithium } from 'superdilithium';
//~100ms keygen
//~100ms encryption & dec
//custom message
import { falcon } from 'falcon-crypto';
//~3s keygen
//6ms encryption & dec
//custom message
import { dilithium } from 'dilithium-crystals';
//max 8ms keygen
//0.01ms encryption
//custom message
import { AeadId, CipherSuite, KdfId, KemId } from 'hpke-js';```
