// Benchmark for the PQ algorithms we are about to add. Runs in Node so that
// timings reflect the WASM modules independently of any browser variability;
// browser cold-start is typically ~1.5–2× slower, which is what the
// `algorithmSenderCostMs` / `receiverKeygenCostMs` tables already account for.
//
// Usage: node scripts/bench-pq.mjs

import { performance } from 'node:perf_hooks';
import { createHQC256, createFrodoKEM976AES, createMAYO5, createNTRUHps40961229, createMLKEM1024 } from '@oqs/liboqs-js';

const ITERATIONS = 8;
const WARMUP = 2;

function median(arr) {
    const s = [...arr].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

async function benchKEM(name, factory) {
    const samples = { keygen: [], encap: [], decap: [], moduleLoad: 0 };
    const t0 = performance.now();
    let inst = await factory();
    samples.moduleLoad = performance.now() - t0;

    for (let i = 0; i < WARMUP + ITERATIONS; i++) {
        let kg0 = performance.now();
        const { publicKey, secretKey } = inst.generateKeyPair();
        const kg = performance.now() - kg0;

        let en0 = performance.now();
        const { ciphertext, sharedSecret } = inst.encapsulate(publicKey);
        const en = performance.now() - en0;

        let de0 = performance.now();
        const recovered = inst.decapsulate(ciphertext, secretKey);
        const de = performance.now() - de0;

        if (Buffer.compare(Buffer.from(sharedSecret), Buffer.from(recovered)) !== 0) {
            throw new Error(`${name}: decapsulated secret mismatch`);
        }
        if (i >= WARMUP) {
            samples.keygen.push(kg);
            samples.encap.push(en);
            samples.decap.push(de);
        }
    }
    inst.destroy();
    return {
        name,
        moduleLoadMs: Math.round(samples.moduleLoad),
        keygenMs: Math.round(median(samples.keygen)),
        encapMs: Math.round(median(samples.encap) * 10) / 10,
        decapMs: Math.round(median(samples.decap) * 10) / 10,
    };
}

async function benchSig(name, factory) {
    const samples = { keygen: [], sign: [], verify: [], moduleLoad: 0 };
    const t0 = performance.now();
    let inst = await factory();
    samples.moduleLoad = performance.now() - t0;

    const message = new TextEncoder().encode('benchmark-message-' + 'x'.repeat(256));

    for (let i = 0; i < WARMUP + ITERATIONS; i++) {
        let kg0 = performance.now();
        const { publicKey, secretKey } = inst.generateKeyPair();
        const kg = performance.now() - kg0;

        let sg0 = performance.now();
        const signature = inst.sign(message, secretKey);
        const sg = performance.now() - sg0;

        let vf0 = performance.now();
        const ok = inst.verify(message, signature, publicKey);
        const vf = performance.now() - vf0;

        if (!ok) throw new Error(`${name}: verify failed`);
        if (i >= WARMUP) {
            samples.keygen.push(kg);
            samples.sign.push(sg);
            samples.verify.push(vf);
        }
    }
    inst.destroy();
    return {
        name,
        moduleLoadMs: Math.round(samples.moduleLoad),
        keygenMs: Math.round(median(samples.keygen)),
        signMs: Math.round(median(samples.sign) * 10) / 10,
        verifyMs: Math.round(median(samples.verify) * 10) / 10,
    };
}

const results = [];
results.push(await benchKEM('HQC-256', createHQC256));
results.push(await benchKEM('FrodoKEM-976-AES', createFrodoKEM976AES));
results.push(await benchKEM('NTRU-HPS-4096-1229', createNTRUHps40961229));
results.push(await benchKEM('ML-KEM-1024', createMLKEM1024));
results.push(await benchSig('MAYO-5', createMAYO5));

console.log('\n=== PQ benchmark results (Node WASM, median of ' + ITERATIONS + ') ===');
for (const r of results) console.log(JSON.stringify(r));
