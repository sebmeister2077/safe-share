import { component$ } from '@builder.io/qwik';
import { type DocumentHead } from '@builder.io/qwik-city';
import { Faq, FeatureCards, FlowDiagram, Hero, PrivacyNote, StrengthTable } from '~/components/home';

export default component$(() => {
    return (
        <div class="mx-auto flex w-full max-w-5xl flex-col gap-20 px-5 pb-8 pt-14 sm:gap-24 sm:pt-20">
            <Hero />
            <FlowDiagram />
            <FeatureCards />
            <StrengthTable />
            <PrivacyNote />
            <Faq />
        </div>
    );
});

export const head: DocumentHead = {
    title: 'safeshare · Post-quantum encrypted sharing in your browser',
    meta: [
        {
            name: 'description',
            content: 'Send text and files end-to-end encrypted with a cascade of post-quantum algorithms. Runs in your browser, no accounts.',
        },
    ],
};
