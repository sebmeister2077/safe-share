import { component$ } from '@builder.io/qwik';
import { useNavigate } from '@builder.io/qwik-city';

export default component$(() => {
    const nav = useNavigate();

    return (
        <div>
            <h2>Insert your room and code below</h2>
            <form
                onSubmit$={(e) => {
                    const formData = new FormData(e.target as HTMLFormElement);

                    const roomId = formData.get('roomId');
                    if (!roomId) return;

                    nav(`receive/${roomId}`);
                }}
            >
                <input type="text" name="roomId" />
            </form>
        </div>
    );
});
