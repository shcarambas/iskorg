import { apiRequest, appState, notify } from '../../state.js';

export async function loadMeetRooms() {
  appState.meetLoading = true;
  try {
    const res = await apiRequest('GET', '/api/meet/rooms');
    appState.meetRooms = res.rooms || [];
    appState.meetJitsiDomain = res.jitsiDomain || 'meet.jit.si';
    if (!appState.activeMeetId && appState.meetRooms.length > 0) {
      appState.activeMeetId = appState.meetRooms[0].id;
    }
    notify();
    return appState.meetRooms;
  } finally {
    appState.meetLoading = false;
  }
}

export async function createMeetRoom(payload) {
  const res = await apiRequest('POST', '/api/meet/rooms', payload);
  appState.activeMeetId = res.room.id;
  appState.activeMeetRoom = res.room;
  appState.meetInCall = true;
  await loadMeetRooms();
  return res.room;
}

export async function joinMeetRoom(idOrCode) {
  const res = await apiRequest('POST', `/api/meet/rooms/${encodeURIComponent(idOrCode)}/join`, {});
  appState.activeMeetId = res.room.id;
  appState.activeMeetRoom = res.room;
  appState.meetInCall = true;
  await loadMeetRooms();
  return res.room;
}

export async function sendMeetChat(roomId, body) {
  const res = await apiRequest('POST', `/api/meet/rooms/${encodeURIComponent(roomId)}/chat`, { body });
  const pushMsg = (room) => {
    if (!room) return;
    room.messages = room.messages || [];
    if (!room.messages.some((m) => m.id === res.message.id)) {
      room.messages.push(res.message);
    }
  };
  if (appState.activeMeetRoom && appState.activeMeetRoom.id === roomId) {
    pushMsg(appState.activeMeetRoom);
  }
  const listMatch = (appState.meetRooms || []).find((r) => r.id === roomId);
  pushMsg(listMatch);
  notify();
  return res.message;
}

export async function endMeetRoom(roomId) {
  const res = await apiRequest('POST', `/api/meet/rooms/${encodeURIComponent(roomId)}/end`, {});
  appState.activeMeetRoom = res.room;
  appState.meetInCall = false;
  await loadMeetRooms();
  return res.room;
}
