import { component$, useSignal, useVisibleTask$ } from '@builder.io/qwik'

import qwikLogo from './assets/qwik.svg'
import viteLogo from '/vite.svg'
import './app.css'
import { io } from 'socket.io-client'

//symmetric keys
//no custom message
import { Kyber512 } from 'crystals-kyber-js'
//This is slow ~ 4-19 seconds to generate keypairs
// encryption and decryption 200ms
// NO custom message
import { mceliece } from 'mceliece'
//fast keypair generation. 200ms, asymetric
//encryption & dec ~20ms
//NO custom message
import { ntru } from 'ntru'

// around 2-3 seconds keygen
// encryption and decryption 30s (Very slow!!)
//custom message
import { sphincs } from 'sphincs'
//3s keygen
// encryption and decryption 30s (Very slow!!)
// custom message
import { superSphincs } from 'supersphincs'
//100ms keygen asymetric keys
// encryption & decryption 2-10 ms
//custom message
import { superDilithium } from 'superdilithium'
//~100ms keygen
//~100ms encryption & dec
//custom message
import { falcon } from 'falcon-crypto'
//~3s keygen
//6ms encryption & dec
//custom message
import { dilithium } from 'dilithium-crystals'
//max 8ms keygen
//0.01ms encryption
//custom message
import { AeadId, CipherSuite, KdfId, KemId } from 'hpke-js'

export const App = component$(() => {
    const count = useSignal(0)

    useVisibleTask$(async () => {
        //* GOOD TO KNOW
        //this sends out 'connection' event throught the event loop or something,
        //because if code runs in this function it will block the event
        const socket = io('http://localhost:3000')
    })

    return (
        <>
            <div>
                <a href="https://vitejs.dev" target="_blank">
                    <img src={viteLogo} class="logo" alt="Vite logo" />
                </a>
                <a href="https://qwik.builder.io" target="_blank">
                    <img src={qwikLogo} class="logo qwik" alt="Qwik logo" />
                </a>
            </div>
            <h1>Vite + Qwik</h1>
            <div class="card">
                <button onClick$={() => count.value++}>count is {count.value}</button>
            </div>
            <p class="read-the-docs">Click on the Vite and Qwik logos to learn more</p>
        </>
    )
})
