const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const WINDS = ['東', '南', '西', '北'];
const TILE_NAMES = Array.from({ length: 9 }, (_, i) => (i + 1) + '萬')
  .concat(Array.from({ length: 9 }, (_, i) => (i + 1) + '筒'))
  .concat(Array.from({ length: 9 }, (_, i) => (i + 1) + '索'))
  .concat(['東風', '南風', '西風', '北風', '紅中', '發財', '白板']);

const rooms = new Map(); // roomId -> RoomState

// ==================== 麻將核心規則與算番引擎 ====================
function getCounts(arr) {
  const c = Array(34).fill(0);
  for (const t of arr) c[t]++;
  return c;
}

function canFormMelds(c) {
  const i = c.findIndex(x => x > 0);
  if (i === -1) return true;
  if (c[i] >= 3) {
    c[i] -= 3;
    if (canFormMelds(c)) { c[i] += 3; return true; }
    c[i] += 3;
  }
  if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--; c[i + 1]--; c[i + 2]--;
    if (canFormMelds(c)) { c[i]++; c[i + 1]++; c[i + 2]++; return true; }
    c[i]++; c[i + 1]++; c[i + 2]++;
  }
  return false;
}

function checkWin(handArr, meldsArr) {
  if (handArr.length + meldsArr.length * 3 !== 14) return false;
  const c = getCounts(handArr);
  if (meldsArr.length === 0 && c.filter(x => x === 2).length === 7) return true;
  for (let i = 0; i < 34; i++) {
    if (c[i] >= 2) {
      c[i] -= 2;
      if (canFormMelds(c)) { c[i] += 2; return true; }
      c[i] += 2;
    }
  }
  return false;
}

function getChiCombinations(hand, tile) {
  if (tile >= 27) return [];
  const base = Math.floor(tile / 9) * 9, r = tile % 9, c = getCounts(hand);
  const combos = [];
  if (r >= 2 && c[base + r - 2] > 0 && c[base + r - 1] > 0) combos.push([base + r - 2, base + r - 1]);
  if (r >= 1 && r <= 7 && c[base + r - 1] > 0 && c[base + r + 1] > 0) combos.push([base + r - 1, base + r + 1]);
  if (r <= 6 && c[base + r + 1] > 0 && c[base + r + 2] > 0) combos.push([base + r + 1, base + r + 2]);
  return combos;
}

function evaluateYaku(room, seat, winTile, isTsumo, isRinshan = false) {
  const hand = [...room.hands[seat]];
  if (!isTsumo) hand.push(winTile);
  const melds = room.melds[seat];
  const allTiles = [...hand, ...melds.flatMap(m => m.tiles)];
  const isMenzen = melds.every(m => m.type === 'ankan');
  const yaku = [];

  if (isMenzen && isTsumo) yaku.push({ name: '門前清自摸和', fan: 1 });
  else if (isTsumo) yaku.push({ name: '自摸', fan: 1 });
  if (isRinshan) yaku.push({ name: '嶺上開花', fan: 1 });
  if (room.wall.length === 0) yaku.push({ name: isTsumo ? '海底摸月' : '河底撈魚', fan: 1 });

  const cHand = getCounts(hand);
  const isSevenPairs = melds.length === 0 && cHand.filter(x => x === 2).length === 7;
  if (isSevenPairs) yaku.push({ name: '七對子', fan: 2 });
  if (!allTiles.some(t => t >= 27 || t % 9 === 0 || t % 9 === 8)) yaku.push({ name: '斷么九', fan: 1 });

  const cAll = getCounts(allTiles);
  if (cAll[31] >= 3) yaku.push({ name: '役牌：紅中', fan: 1 });
  if (cAll[32] >= 3) yaku.push({ name: '役牌：發財', fan: 1 });
  if (cAll[33] >= 3) yaku.push({ name: '役牌：白板', fan: 1 });

  const seatWind = (seat - room.dealer + 4) % 4;
  if (cAll[27 + room.roundWind] >= 3) yaku.push({ name: `場風：${WINDS[room.roundWind]}`, fan: 1 });
  if (cAll[27 + seatWind] >= 3) yaku.push({ name: `自風：${WINDS[seatWind]}`, fan: 1 });

  const suits = new Set(allTiles.filter(t => t < 27).map(t => Math.floor(t / 9)));
  const hasHonors = allTiles.some(t => t >= 27);
  if (suits.size === 1) yaku.push({ name: hasHonors ? '混一色' : '清一色', fan: hasHonors ? (isMenzen ? 3 : 2) : (isMenzen ? 6 : 5) });

  if (yaku.length === 0) yaku.push({ name: '平胡 / 底番', fan: 1 });
  const totalFan = yaku.reduce((s, x) => s + x.fan, 0);
  const basePts = Math.min(32000, 1000 * Math.pow(2, Math.min(totalFan, 5)));
  const finalPts = seat === room.dealer ? Math.round(basePts * 1.5 / 100) * 100 : basePts;
  return { yaku, totalFan, finalPts };
}

function chooseAiDiscard(hand) {
  const c = getCounts(hand);
  let lowest = Infinity, bestIdx = 0;
  for (let i = 0; i < hand.length; i++) {
    const id = hand[i];
    let score = c[id] >= 2 ? (c[id] - 1) * 3.2 : 0;
    if (id < 27) {
      const base = Math.floor(id / 9) * 9, r = id % 9;
      for (const d of [-2, -1, 1, 2]) {
        if (r + d >= 0 && r + d < 9 && c[base + r + d] > 0) score += Math.abs(d) === 1 ? 1.8 : 0.7;
      }
    } else if (c[id] === 1) score -= 1.2;
    score += Math.random() * 0.2;
    if (score < lowest) { lowest = score; bestIdx = i; }
  }
  return bestIdx;
}

// ==================== 房間與資訊隔離（防偷看） ====================
function createRoom(roomId) {
  return {
    id: roomId,
    seats: [null, null, null, null], // { playerId, socketId, name, isAI, connected }
    scores: [25000, 25000, 25000, 25000],
    dealer: 0,
    roundWind: 0,
    honba: 0,
    wall: [],
    hands: [[], [], [], []],
    melds: [[], [], [], []],
    rivers: [[], [], [], []],
    turn: 0,
    phase: 'lobby', // 'lobby' | 'discard' | 'claim' | 'over'
    drawnTile: null,
    lastDiscard: null,
    pendingClaims: null, // { fromSeat, tile, optionsBySeat: Map, responses: Map }
    result: null,
    logs: [],
    timer: null,
    deadline: 0
  };
}

function addLog(room, msg) {
  room.logs.unshift(msg);
  if (room.logs.length > 25) room.logs.pop();
}

function sanitizeStateForSeat(room, mySeat) {
  const isOver = room.phase === 'over';
  return {
    roomId: room.id,
    mySeat,
    seats: room.seats.map((s, idx) => s ? {
      seat: idx,
      name: s.name,
      isAI: s.isAI,
      connected: s.connected
    } : null),
    scores: room.scores,
    dealer: room.dealer,
    roundWind: room.roundWind,
    honba: room.honba,
    wallCount: room.wall.length,
    myHand: mySeat >= 0 ? room.hands[mySeat] : [],
    revealedHands: isOver ? room.hands : null,
    handCounts: room.hands.map(h => h.length),
    melds: room.melds,
    rivers: room.rivers,
    turn: room.turn,
    phase: room.phase,
    drawnTile: (room.turn === mySeat) ? room.drawnTile : null,
    // 只有真正符合胡牌牌型時才為 true
    canTsumo: (room.phase === 'discard' && room.turn === mySeat && mySeat >= 0)
      ? checkWin(room.hands[mySeat], room.melds[mySeat])
      : false,
    lastDiscard: room.lastDiscard,
    myClaimOptions: (room.phase === 'claim' && room.pendingClaims && room.pendingClaims.optionsBySeat.has(mySeat))
      ? room.pendingClaims.optionsBySeat.get(mySeat)
      : null,
    result: room.result,
    logs: room.logs,
    deadline: room.deadline
  };
}

function broadcastRoom(room) {
  room.seats.forEach((seatObj, idx) => {
    if (seatObj && !seatObj.isAI && seatObj.socketId) {
      io.to(seatObj.socketId).emit('state_update', sanitizeStateForSeat(room, idx));
    }
  });
}

function clearRoomTimer(room) {
  if (room.timer) { clearTimeout(room.timer); room.timer = null; }
}

// ==================== 伺服器端遊戲流程 ====================
function startRound(room) {
  clearRoomTimer(room);
  const deck = [];
  for (let i = 0; i < 34; i++) for (let j = 0; j < 4; j++) deck.push(i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  room.hands = [[], [], [], []];
  room.melds = [[], [], [], []];
  room.rivers = [[], [], [], []];
  for (let r = 0; r < 13; r++) {
    for (let p = 0; p < 4; p++) room.hands[p].push(deck.pop());
  }
  room.hands.forEach(h => h.sort((a, b) => a - b));
  room.wall = deck;
  room.lastDiscard = null;
  room.pendingClaims = null;
  room.result = null;
  addLog(room, `【${WINDS[room.roundWind]}風${WINDS[room.dealer]}局】開局！`);
  beginTurn(room, room.dealer);
}

function beginTurn(room, seat, isRinshan = false) {
  clearRoomTimer(room);
  if (room.wall.length === 0) {
    room.phase = 'over';
    room.honba++;
    room.result = { headline: '荒牌流局', sub: '牌牆已摸完，無人胡牌。', yaku: [], totalPts: 0 };
    addLog(room, '牌牆已摸完，本局流局！');
    broadcastRoom(room);
    return;
  }

  room.turn = seat;
  room.phase = 'discard';
  room.pendingClaims = null;
  const tile = room.wall.pop();
  room.hands[seat].push(tile);
  room.drawnTile = tile;

  const player = room.seats[seat];
  const isAiOrOffline = player.isAI || !player.connected;

  if (isAiOrOffline) {
    room.deadline = 0;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
      if (checkWin(room.hands[seat], room.melds[seat])) {
        finishWin(room, seat, seat, tile, true, isRinshan);
        return;
      }
      const idx = chooseAiDiscard(room.hands[seat]);
      handleDiscard(room, seat, idx);
    }, 550);
  } else {
    room.deadline = Date.now() + 15000;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
      handleDiscard(room, seat, room.hands[seat].length - 1);
    }, 15000);
  }
}

function handleDiscard(room, seat, index) {
  if (room.phase !== 'discard' || room.turn !== seat) return;
  clearRoomTimer(room);

  const safeIdx = (index >= 0 && index < room.hands[seat].length) ? index : room.hands[seat].length - 1;
  const tile = room.hands[seat].splice(safeIdx, 1)[0];
  room.hands[seat].sort((a, b) => a - b);
  room.drawnTile = null;
  room.rivers[seat].push(tile);
  room.lastDiscard = { seat, tile };
  addLog(room, `${room.seats[seat].name} 打出【${TILE_NAMES[tile]}】`);

  evaluateClaims(room, seat, tile);
}

function evaluateClaims(room, fromSeat, tile) {
  const optionsBySeat = new Map();

  for (let offset = 1; offset <= 3; offset++) {
    const s = (fromSeat + offset) % 4;
    const c = getCounts(room.hands[s]);
    const ron = checkWin([...room.hands[s], tile], room.melds[s]);
    const pon = c[tile] >= 2;
    const kan = c[tile] === 3 && room.wall.length > 0;
    const chiCombos = (offset === 1) ? getChiCombinations(room.hands[s], tile) : [];

    if (ron || pon || kan || chiCombos.length > 0) {
      const p = room.seats[s];
      if (p.isAI || !p.connected) {
        if (ron) { finishWin(room, s, fromSeat, tile, false); return; }
        if (pon && (tile >= 31 || Math.random() < 0.5)) {
          executeCall(room, s, 'pon', [tile, tile]);
          return;
        }
      } else {
        optionsBySeat.set(s, { fromSeat, tile, ron, pon, kan, chiCombos });
      }
    }
  }

  if (optionsBySeat.size === 0) {
    beginTurn(room, (fromSeat + 1) % 4);
    return;
  }

  room.phase = 'claim';
  room.pendingClaims = {
    fromSeat,
    tile,
    optionsBySeat,
    responses: new Map()
  };
  room.deadline = Date.now() + 10000;
  broadcastRoom(room);

  room.timer = setTimeout(() => {
    for (const s of optionsBySeat.keys()) {
      if (!room.pendingClaims.responses.has(s)) {
        room.pendingClaims.responses.set(s, { action: 'pass' });
      }
    }
    resolvePendingClaims(room);
  }, 10000);
}

function resolvePendingClaims(room) {
  const pc = room.pendingClaims;
  if (!pc) return;
  if (pc.responses.size < pc.optionsBySeat.size) return;

  clearRoomTimer(room);

  // 1. 榮胡優先
  for (let offset = 1; offset <= 3; offset++) {
    const s = (pc.fromSeat + offset) % 4;
    const resp = pc.responses.get(s);
    if (resp && resp.action === 'ron') {
      finishWin(room, s, pc.fromSeat, pc.tile, false);
      return;
    }
  }

  // 2. 碰 / 明槓次之
  for (let offset = 1; offset <= 3; offset++) {
    const s = (pc.fromSeat + offset) % 4;
    const resp = pc.responses.get(s);
    if (resp && (resp.action === 'pon' || resp.action === 'minkan')) {
      const need = resp.action === 'pon' ? [pc.tile, pc.tile] : [pc.tile, pc.tile, pc.tile];
      executeCall(room, s, resp.action, need);
      return;
    }
  }

  // 3. 吃牌最後
  const nextSeat = (pc.fromSeat + 1) % 4;
  const nextResp = pc.responses.get(nextSeat);
  if (nextResp && nextResp.action === 'chi' && Array.isArray(nextResp.combo)) {
    executeCall(room, nextSeat, 'chi', nextResp.combo);
    return;
  }

  // 4. 全員過牌
  beginTurn(room, nextSeat);
}

function executeCall(room, seat, type, handTilesToRemove) {
  clearRoomTimer(room);
  const { seat: fromSeat, tile } = room.lastDiscard;
  room.rivers[fromSeat].pop();
  room.lastDiscard = null;
  room.pendingClaims = null;

  for (const t of handTilesToRemove) {
    const idx = room.hands[seat].indexOf(t);
    if (idx !== -1) room.hands[seat].splice(idx, 1);
  }
  const meldTiles = [...handTilesToRemove, tile].sort((a, b) => a - b);
  room.melds[seat].push({ type, tiles: meldTiles });
  addLog(room, `${room.seats[seat].name} 喊【${type === 'pon' ? '碰' : type === 'minkan' ? '明槓' : '吃'}】！`);

  if (type === 'minkan') {
    beginTurn(room, seat, true);
    return;
  }

  room.turn = seat;
  room.phase = 'discard';
  room.drawnTile = null;

  const player = room.seats[seat];
  const isAiOrOffline = player.isAI || !player.connected;

  if (isAiOrOffline) {
    // AI 碰／吃牌後 0.55 秒內快速出牌
    room.deadline = 0;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
      const idx = chooseAiDiscard(room.hands[seat]);
      handleDiscard(room, seat, idx);
    }, 550);
  } else {
    // 真人玩家 15 秒出牌倒數
    room.deadline = Date.now() + 15000;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
      handleDiscard(room, seat, room.hands[seat].length - 1);
    }, 15000);
  }
}

function finishWin(room, winnerSeat, fromSeat, winTile, isTsumo, isRinshan = false) {
  clearRoomTimer(room);
  room.phase = 'over';
  room.pendingClaims = null;

  const { yaku, totalFan, finalPts } = evaluateYaku(room, winnerSeat, winTile, isTsumo, isRinshan);
  const totalWin = finalPts + room.honba * 300;

  if (isTsumo) {
    const each = Math.ceil(totalWin / 3 / 100) * 100;
    room.scores = room.scores.map((sc, i) => i === winnerSeat ? sc + each * 3 : sc - each);
  } else {
    room.scores[winnerSeat] += totalWin;
    room.scores[fromSeat] -= totalWin;
  }

  const headline = `🎉 ${room.seats[winnerSeat].name} ${isTsumo ? '自摸胡牌！' : '榮胡！'}`;
  const sub = `${isTsumo ? '自摸' : `${room.seats[fromSeat].name}放槍`} · 和了牌【${TILE_NAMES[winTile]}】 · ${totalFan} 番 (+${totalWin} 點)`;
  room.result = { headline, sub, winnerSeat, winTile, yaku, totalPts: totalWin };
  addLog(room, `${headline} ${sub}`);

  if (winnerSeat === room.dealer) room.honba++;
  else {
    room.dealer = (room.dealer + 1) % 4;
    if (room.dealer === 0) room.roundWind = (room.roundWind + 1) % 4;
    room.honba = 0;
  }
  broadcastRoom(room);
}

// ==================== Socket.io 事件監聽 ====================
io.on('connection', (socket) => {
  socket.on('join_room', ({ roomId, playerId, playerName }) => {
    const cleanRoomId = String(roomId || '8888').trim();
    if (!rooms.has(cleanRoomId)) rooms.set(cleanRoomId, createRoom(cleanRoomId));
    const room = rooms.get(cleanRoomId);

    let seatIdx = room.seats.findIndex(s => s && s.playerId === playerId);
    if (seatIdx !== -1) {
      room.seats[seatIdx].socketId = socket.id;
      room.seats[seatIdx].connected = true;
      addLog(room, `${room.seats[seatIdx].name} 重新連線回到牌桌。`);
    } else {
      seatIdx = room.seats.findIndex(s => s === null);
      if (seatIdx === -1) {
        socket.emit('error_msg', '此房間已滿（4人）！');
        return;
      }
      room.seats[seatIdx] = {
        playerId,
        socketId: socket.id,
        name: playerName || `玩家${seatIdx + 1}`,
        isAI: false,
        connected: true
      };
      addLog(room, `${room.seats[seatIdx].name} 加入了牌桌（${WINDS[seatIdx]}位）。`);
    }

    socket.data = { roomId: cleanRoomId, seatIdx };
    broadcastRoom(room);
  });

  socket.on('fill_ai_and_start', () => {
    const { roomId } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    for (let i = 0; i < 4; i++) {
      if (!room.seats[i]) {
        room.seats[i] = { playerId: `ai_${i}`, socketId: null, name: `電腦${WINDS[i]}家`, isAI: true, connected: true };
      }
    }
    startRound(room);
  });

  socket.on('discard_tile', ({ index }) => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (room) handleDiscard(room, seatIdx, index);
  });

  socket.on('declare_tsumo', () => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (room && room.phase === 'discard' && room.turn === seatIdx) {
      if (checkWin(room.hands[seatIdx], room.melds[seatIdx])) {
        finishWin(room, seatIdx, seatIdx, room.drawnTile, true);
      }
    }
  });

  socket.on('claim_response', ({ action, combo }) => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || room.phase !== 'claim' || !room.pendingClaims) return;
    if (!room.pendingClaims.optionsBySeat.has(seatIdx)) return;

    room.pendingClaims.responses.set(seatIdx, { action, combo });
    resolvePendingClaims(room);
  });

  socket.on('disconnect', () => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (room && room.seats[seatIdx]) {
      room.seats[seatIdx].connected = false;
      addLog(room, `${room.seats[seatIdx].name} 暫時斷線（將由系統代打）。`);
      broadcastRoom(room);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🀄 多人麻將伺服器已啟動，Port: ${PORT}`);
});