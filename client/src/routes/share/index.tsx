import { component$ } from '@builder.io/qwik';
import { type DocumentHead, useNavigate } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';

export default component$(() => {
    const nav = useNavigate();
    return (
        <div>
            This is share page
            <button
                onClick$={() => {
                    const id = nanoid();
                    nav(`/share/${id}`);
                }}
            >
                Create Room
            </button>
        </div>
    );
});

export const head: DocumentHead = {
    title: 'Share files and text',
};
