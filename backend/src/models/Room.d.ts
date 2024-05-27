export type Room = {
    id: string;
    senderId: string;
    receiverIds: Set<string>;
    useOneTimeCodes: boolean;
    validCodes: Set<string>;
    codeCleanupTime: number;
};
