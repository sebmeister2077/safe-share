import { component$, useVisibleTask$ } from '@builder.io/qwik';
import styles from './header.module.css';
import { Link, useLocation, useNavigate } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';
import { io } from 'socket.io-client';
import { SocketEventTypes } from '~/enums/SocketEventTypes';
import { CreateRoomDto } from '~/models/Room';

export default component$(() => {
    const loc = useLocation();
    const roomId = nanoid();
    const newUrl = loc.url.origin + '/share/' + roomId;

    return (
        <header class={styles.header}>
            <ul>
                {/* <li>
                    <Link href="/">Home</Link>
                </li> */}
                <li>
                    <Link href={newUrl}>Share</Link>
                </li>
                <li>
                    <Link href="/receive/">Receive</Link>
                </li>
            </ul>
        </header>
    );
});
