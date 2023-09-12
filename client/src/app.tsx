import { component$, useSignal, useVisibleTask$, useStore, noSerialize, NoSerialize, useTask$ } from '@builder.io/qwik';

import './app.css';
import { Socket, io } from 'socket.io-client';

//symmetric keys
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
import { AeadId, CipherSuite, KdfId, KemId } from 'hpke-js';
import { Layout } from './layout';

export const App = component$(() => {
    const inputSignal = useSignal<HTMLInputElement>();
    const socketStore = useStore<{ socket: NoSerialize<Socket> | null }>({
        socket: null,
    });
    const name = sessionStorage.getItem('name');

    useTask$(() => {
        console.log(name);
        if (name && inputSignal.value) inputSignal.value.value = name;
    });

    useVisibleTask$(async () => {
        //* GOOD TO KNOW
        //this sends out 'connection' event throught the event loop or something,
        //because if code runs in this function it will block the event
        const socket = io('http://localhost:3000');

        socket.on('res', (r) => {
            console.log(r);
        });
        socket.emit('test', `hellloooo from ${name}`);
        socketStore.socket = noSerialize(socket);
    });

    return (
        <Layout>
            <input ref={inputSignal} />
            <button
                onClick$={() => {
                    if (inputSignal.value) sessionStorage.setItem('name', inputSignal.value.value);
                }}
            >
                Save name
            </button>
            <button
                onClick$={() => {
                    if (socketStore.socket) socketStore.socket.emit('salut', `Salut from ${name}`);
                }}
            >
                Salut
            </button>
            <div>hi</div>
        </Layout>
    );
});
