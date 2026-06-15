export type Room = {
    id: string;
    senderId: string;
    receiverIds: Set<string>;
    useOneTimeCodes: boolean;
    validCodes: Set<string>;
    codeCleanupTime: number;
    /** IP the sender connected from when the room was created — used to roll
     *  back the per-IP room counter when the room is destroyed. */
    creatorIp: string;
    /** Wallclock ms at room creation; bounds total lifetime regardless of activity. */
    createdAt: number;
    /** Wallclock ms of the last in-room event from any participant; drives idle-TTL. */
    lastActivityAt: number;
};
