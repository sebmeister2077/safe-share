import { component$, useSignal, useVisibleTask$ } from '@builder.io/qwik'

import qwikLogo from './assets/qwik.svg'
import viteLogo from '/vite.svg'
import './app.css'
import { io } from 'socket.io-client'

export const App = component$(() => {
    const count = useSignal(0)

    useVisibleTask$(() => {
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
