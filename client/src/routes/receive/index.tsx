import { $, component$ } from '@builder.io/qwik';
import { type DocumentHead, useNavigate } from '@builder.io/qwik-city';
import Button from '~/components/button';
import TextInput from '~/components/inputs/TextInput';
import { notifyError } from '~/utils/notify';

export default component$(() => {
    const nav = useNavigate();

    const handleSubmit$ = $((e: Event) => {
        const form = e.target as HTMLFormElement;
        const formData = new FormData(form);
        const roomId = String(formData.get('roomId') ?? '').trim();
        if (!roomId) {
            notifyError('Enter the room id from the share link');
            return;
        }
        nav(`/receive/${roomId}`);
    });

    return (
        <div class="mx-auto flex max-w-xl flex-col gap-6 p-6 text-white sm:p-8">
            <header class="flex flex-col gap-1">
                <h1 class="text-2xl font-semibold">Receive a secret</h1>
                <p class="text-sm opacity-70">
                    Open the link the sender shared with you, or paste the room id below if you only have that.
                </p>
            </header>
            <form preventdefault:submit class="flex flex-col gap-4" onSubmit$={handleSubmit$}>
                <TextInput name="roomId" label="Room id" />
                <Button type="submit">Open room</Button>
            </form>
        </div>
    );
});

export const head: DocumentHead = { title: 'Receive a secret' };
