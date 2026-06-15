// Mirror of `client/src/constants/transportLimits.ts` for server-side
// enforcement. Kept in sync by hand — there is no shared package.
// Engine.io `maxHttpBufferSize` (gateway @WebSocketGateway decorator) is the
// hard ceiling at 16 MB; this cap fences the relay path well below it.

export const RELAY_WIRE_MAX_BYTES = 3 * 1024 * 1024;
