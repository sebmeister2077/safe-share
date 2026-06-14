export enum SocketEventTypes {
    LeaveRoom = 'leave-room',
    JoinRoom = 'join-room',
    SendRoom = 'send-room',
    CreateRoom = 'create-room',
    UserConnected = 'user-connected',
    CreateRoomCode = 'create-room-code',
    RequestPublicRequestKey = 'request-public-request-key',
    SendPublicRequestKey = 'send-public-request-key',
    WebRtcOffer = 'webrtc-offer',
    WebRtcAnswer = 'webrtc-answer',
    WebRtcIceCandidate = 'webrtc-ice-candidate',
}
