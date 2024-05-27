import { component$ } from '@builder.io/qwik';
import { type DocumentHead, Link, useLocation, useNavigate } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';
import Button from '~/components/button';

// export default component$(() => {
//     const loc = useLocation();
//     const nav = useNavigate();
//     return (
//         <div>
//             <Button onClick$={() => nav(loc.url + '/' + nanoid())}>Create Room</Button>
//         </div>
//     );
// });

// export const head: DocumentHead = {
//     title: 'Share files and text',
// };
