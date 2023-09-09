import { component$, useSignal, useVisibleTask$ } from '@builder.io/qwik'

import qwikLogo from './assets/qwik.svg'
import viteLogo from '/vite.svg'
import './app.css'
import { io } from 'socket.io-client'
import { Kyber1024 } from 'crystals-kyber-js'

declare var ss1: Uint8Array, ss2: Uint8Array
export const App = component$(() => {
    const count = useSignal(0)

    useVisibleTask$(() => {
        const socket = io('http://localhost:3000')
        socket.on('pk', async function (pk) {
            console.log(pk)
            const sender = new Kyber1024()
            const [encapsulation, symmetricKey] = await sender.encap(new Uint8Array(pk))

            socket.emit('c', encapsulation)
            window.ss1 = symmetricKey
            console.log('client secret: ', symmetricKey)
        })
        socket.on('serversecret', (s: ArrayBuffer) => {
            console.log(s)
            const arr = [...new Uint8Array(s)]

            window.ss2 = arr
            console.log('server secret: ', arr)
            let equal = ss2.length === ss1.length
            for (let i = 0; i < ss1.length && equal; i++) {
                equal = ss1[i] === ss2[i]
            }
            console.log(equal)
        })
        console.log('🚀 ~ file: app.tsx:35 ~ socket.on ~ s:', s)
        console.log('🚀 ~ file: app.tsx:34 ~ socket.on ~ s:', s)
        console.log('🚀 ~ file: app.tsx:34 ~ socket.on ~ s:', s)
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
