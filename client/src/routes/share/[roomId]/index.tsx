import { component$ } from '@builder.io/qwik';
import { useLocation } from '@builder.io/qwik-city';
import toastr from 'toastr';

export default component$(() => {
    const loc = useLocation();
    return (
        <div>
            This is roomid
            {loc.params.roomId}
            <button
                onClick$={() => {
                    navigator.clipboard.writeText(loc.url.href.replace('share', 'receive')).then(() => {
                        toastr.success('Copied to clipboard');
                    });
                }}
            >
                Copy to clipboard
            </button>
        </div>
    );
});
