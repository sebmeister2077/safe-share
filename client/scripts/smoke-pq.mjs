// Smoke-test the new HQC / FrodoKEM / MAYO wrappers end-to-end (encap+decap
// for KEMs; sign+verify for MAYO including the [u32 sigLen][sig][msg] envelope
// format that decryptData uses). Pure liboqs-js — does not exercise the Qwik
// `$()` wrappers, but covers everything that could realistically break in
// the browser path.
//
// Usage: node scripts/smoke-pq.mjs

import { createHQC256, createFrodoKEM976AES, createMAYO5 } from '@oqs/liboqs-js';
import { webcrypto } from 'node:crypto';

const subtle = webcrypto.subtle;

async function aesRoundTrip(sharedSecret, plaintext) {
    const iv = webcrypto.getRandomValues(new Uint8Array(24));
    const algorithm = { name: 'AES-GCM', iv };
    // Match the wrapper: SHA-256 the KEM secret to get a 32 B AES-256 key.
    const aesKeyBytes = await subtle.digest('SHA-256', sharedSecret);
    const key = await subtle.importKey('raw', aesKeyBytes, algorithm, false, ['encrypt', 'decrypt']);
    const ct = new Uint8Array(await subtle.encrypt(algorithm, key, plaintext));
    const recovered = new Uint8Array(await subtle.decrypt(algorithm, key, ct));
    return { iv, ct, recovered };
}

async function testKEM(name, factory) {
    const receiver = await factory();
    const sender = await factory();
    try {
        const { publicKey, secretKey } = receiver.generateKeyPair();
        // Detach from WASM-managed buffers like the real wrapper does.
        const pkCopy = new Uint8Array(publicKey);
        const skCopy = new Uint8Array(secretKey);

        const { ciphertext, sharedSecret } = sender.encapsulate(pkCopy);
        const ctCopy = new Uint8Array(ciphertext);
        const ssSenderCopy = new Uint8Array(sharedSecret);

        const ssReceiver = receiver.decapsulate(ctCopy, skCopy);
        if (Buffer.compare(Buffer.from(ssSenderCopy), Buffer.from(ssReceiver)) !== 0) {
            throw new Error(`${name}: shared secret mismatch`);
        }

        // AES wrap/unwrap to mirror the encryptData/decryptData pattern.
        const plaintext = new TextEncoder().encode('the quick brown fox ' + name);
        const { recovered } = await aesRoundTrip(ssSenderCopy, plaintext);
        if (Buffer.compare(Buffer.from(recovered), Buffer.from(plaintext)) !== 0) {
            throw new Error(`${name}: AES round-trip mismatch`);
        }
        console.log(`PASS ${name}: KEM + AES-GCM round-trip ok (pk=${pkCopy.length} ct=${ctCopy.length})`);
    } finally {
        receiver.destroy();
        sender.destroy();
    }
}

async function testMAYO() {
    const inst = await createMAYO5();
    try {
        const { publicKey, secretKey } = inst.generateKeyPair();
        const pkCopy = new Uint8Array(publicKey);

        const data = new TextEncoder().encode('signed payload for MAYO-5 envelope test');
        const sig = inst.sign(data, secretKey);

        // Pack envelope exactly like encryptData does.
        const envelope = new Uint8Array(4 + sig.length + data.length);
        new DataView(envelope.buffer).setUint32(0, sig.length, true);
        envelope.set(sig, 4);
        envelope.set(data, 4 + sig.length);

        // Unpack envelope exactly like decryptData does.
        const sigLen = new DataView(envelope.buffer, envelope.byteOffset, envelope.byteLength).getUint32(0, true);
        const recoveredSig = envelope.subarray(4, 4 + sigLen);
        const recoveredMsg = envelope.subarray(4 + sigLen);
        if (!inst.verify(recoveredMsg, recoveredSig, pkCopy)) throw new Error('MAYO-5: verify failed');
        if (Buffer.compare(Buffer.from(recoveredMsg), Buffer.from(data)) !== 0) {
            throw new Error('MAYO-5: recovered message mismatch');
        }

        // Tampering with the message should make verify fail.
        const tampered = new Uint8Array(envelope);
        tampered[envelope.length - 1] ^= 0x01;
        const tSigLen = new DataView(tampered.buffer, tampered.byteOffset, tampered.byteLength).getUint32(0, true);
        const tSig = tampered.subarray(4, 4 + tSigLen);
        const tMsg = tampered.subarray(4 + tSigLen);
        if (inst.verify(tMsg, tSig, pkCopy)) throw new Error('MAYO-5: tampered message should not verify');

        console.log(`PASS MAYO-5: envelope round-trip ok (sigLen=${sigLen} pk=${pkCopy.length}); tamper rejected`);
    } finally {
        inst.destroy();
    }
}

await testKEM('HQC-256', createHQC256);
await testKEM('FrodoKEM-976-AES', createFrodoKEM976AES);
await testMAYO();

console.log('\nAll smoke tests passed.');
