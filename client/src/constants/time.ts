export const SECONDS_IN_MINUTE = 60;
export const MINUTES_IN_HOUR = 60;

export const SECOND = 1;
export const SECOND_MS = 1000;

export const MINUTE = SECONDS_IN_MINUTE * SECOND;
export const MINUTE_MS = SECONDS_IN_MINUTE * SECOND_MS;

// Budget for the receiver's keypair generation, shared by both sides so the
// sender never gives up earlier (or later) than the receiver. UltraHigh on a
// slow box can legitimately take minutes, and cold module loads add tens of
// seconds, hence a 3-minute floor and 5× the estimate as headroom.
export function keyExchangeTimeoutMs(estimatedMs: number): number {
    return Math.max(3 * MINUTE_MS, (Number.isFinite(estimatedMs) ? estimatedMs : 0) * 5);
}
