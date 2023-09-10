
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