export type Room = {
    id: string;
    senderId: string;
    receiverIds: Set<string>;
    validCodes: Set<string>;
    codeCleanupTime: number;
};
