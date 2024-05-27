import { PickFromConditionalType } from "./UtilityTypes";

export type Room = {
    roomId: string;
    useOneTimeCodes: boolean;
};

export type CreateRoomDto = (Pick<Room, "roomId"> & { useOneTimeCodes: true, code: string })
    | (Pick<Room, "roomId"> & { useOneTimeCodes: false, code?: never })


