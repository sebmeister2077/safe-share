import { Slot, component$ } from '@builder.io/qwik'

export const Layout = component$(() => {
    return (
        <div>
            <nav></nav>
            <main>
                <Slot />
            </main>
        </div>
    )
})
