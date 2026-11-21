import { component$ } from '@builder.io/qwik';
import { type DocumentHead } from '@builder.io/qwik-city';
import { Faq, FeatureCards, FlowDiagram, Hero, LinksSection, PrivacyNote, StrengthTable } from '~/components/home';

export default component$(() => {
    return (
        <div class="mx-auto flex max-w-3xl flex-col gap-10 p-6 text-white sm:p-10">
            <Hero />
            {/* <FlowDiagram /> */}
            <FeatureCards />
            <StrengthTable />
            <PrivacyNote />
            <Faq />
            {/* <LinksSection /> */}
        </div>
    );
});

export const head: DocumentHead = {
    title: 'Safe file share',
    meta: [
        {
            name: 'description',
            content: 'Browser-only post-quantum encrypted text and file sharing.',
        },
    ],
};
