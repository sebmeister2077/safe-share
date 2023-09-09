import '@builder.io/qwik/qwikloader.js'

import { render } from '@builder.io/qwik'
import { App } from './app.tsx'
import './index.css'
import { Kyber } from './kyber'

declare global {
    interface Window {
        kyber: Kyber
    }
}
render(document.getElementById('app') as HTMLElement, <App />)
