import type { RequestHandler } from '@builder.io/qwik-city';
import { nanoid } from 'nanoid';

// Links point here instead of at a random /share/<id>: an id baked into
// server-rendered HTML hands crawlers an endless supply of new room URLs (each
// rendered visit opens a room) and, with cached pages, gives several visitors
// the same room. The redirect must never be cached for the same reason.
export const onGet: RequestHandler = ({ cacheControl, redirect }) => {
    cacheControl({ noStore: true });
    throw redirect(302, '/share/' + nanoid());
};
