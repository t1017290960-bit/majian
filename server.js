// 1. 取得大廳公開房間清單
function getPublicRoomList() {
  const list = [];
  for (const [id, r] of rooms.entries()) {
    const humanSeats = r.seats.filter(s => s && !s.isAI);
    if (humanSeats.length === 0) {
      if (r.timer) clearTimeout(r.timer);
      rooms.delete(id);
      continue;
    }
    if (r.isPrivate) continue;

    const hostObj = r.seats.find(s => s && s.playerId === r.hostPlayerId) || humanSeats[0];
    const aiCount = r.seats.filter(s => s && s.isAI).length;
    const emptyCount = r.seats.filter(s => s === null).length;

    list.push({
      roomId: r.id,
      hostName: hostObj ? hostObj.name : '玩家',
      hasPassword: Boolean(r.password),
      phase: r.phase,
      humanCount: humanSeats.length,
      canJoinCount: r.phase === 'lobby' ? (emptyCount + aiCount) : aiCount,
      minFan: r.minFan ?? 3,
      maxFan: r.maxFan ?? 10
    });
  }
  return list;
}

function broadcastRoomList() {
  io.emit('room_list_update', getPublicRoomList());
}

// 2. 在 io.on('connection', (socket) => { ... }) 內加上：
socket.emit('room_list_update', getPublicRoomList());

socket.on('get_room_list', () => {
  socket.emit('room_list_update', getPublicRoomList());
});

// 3. 每次建立房間、玩家加入/離開、開局時，呼叫一次 broadcastRoomList();
