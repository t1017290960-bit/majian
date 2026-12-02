function beginTurn(room, seat, isRinshan = false) {
  clearRoomTimer(room);
  room.passedTiles[seat].clear();

  const tile = drawPlayableTileForSeat(room, seat);
  if (tile === null) {
    room.phase = 'over';
    room.honba++;
    room.result = {
      headline: '🀄 荒牌流局',
      sub: '144張牌牆已摸完，無人食胡（連莊繼續）。',
      yaku: [],
      totalPts: 0
    };
    addLog(room, '牌牆已摸完，本局流局！');
    broadcastRoom(room);
    return;
  }

  room.turn = seat;
  room.phase = 'discard';
  room.pendingClaims = null;
  room.hands[seat].push(tile);
  room.drawnTile = tile;

  const player = room.seats[seat];

  if (player && !player.isAI && player.autoWin && canHuWithMinFan(room, seat, tile, true, isRinshan)) {
    finishWin(room, seat, seat, tile, true, isRinshan);
    return;
  }

  if (isSeatAutoControlled(player)) {
    room.deadline = 0;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
      if (room.phase !== 'discard' || room.turn !== seat) return;
      if (canHuWithMinFan(room, seat, tile, true, isRinshan)) {
        finishWin(room, seat, seat, tile, true, isRinshan);
        return;
      }
      handleDiscard(room, seat, chooseAiDiscard(room, seat));
    }, 600);
  } else {
    room.deadline = Date.now() + 15000;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
      if (room.phase === 'discard' && room.turn === seat) {
        handleDiscard(room, seat, room.hands[seat].length - 1);
      }
    }, 15000);
  }
}
