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
  .concat(['東風', '南風', '西風', '北風', '紅中', '發財', '白板'])
  .concat(['1春', '2夏', '3秋', '4冬', '1梅', '2蘭', '3菊', '4竹']);

// 港式雀館虛擬人物庫
const AI_PERSONAS = [
  { id: 'uncle_three', name: '雀神三叔', title: '深藏不露', quoteDiscard: '打呢隻試下水溫！', quoteCall: '好牌！碰落先講！', quoteWin: '承讓啦後生仔！' },
  { id: 'sister_13', name: '旺角十三妹', title: '快狠準', quoteDiscard: '唔使諗，去馬！', quoteCall: '等你好耐啦，碰！', quoteWin: '呢鋪贏到開巷！' },
  { id: 'barrister_chan', name: '中環大狀', title: '精算大師', quoteDiscard: '根據機率，打呢張最安全。', quoteCall: '計算之內，槓！', quoteWin: '完美勝訴，食胡！' },
  { id: 'landlady_lau', name: '九龍包租婆', title: '氣場全開', quoteDiscard: '快啲出牌啦，趕時間收租呀！', quoteCall: '呢隻我都要，碰！', quoteWin: '下個月加租定係食呢鋪好呢？' },
  { id: 'young_master', name: '尖沙咀少爺', title: '大牌專家', quoteDiscard: '濕濕碎，呢隻唔要。', quoteCall: '做大牌最緊要氣勢！', quoteWin: '哈哈，靚牌食出！' },
  { id: 'uncle_po', name: '深水埗阿伯', title: '穩陣老手', quoteDiscard: '慢慢打，唔心急。', quoteCall: '執番隻先，吃！', quoteWin: '薑係老嘅辣！' }
];

const rooms = new Map();

// ==================== 香港麻將核心規則與算番引擎 ====================
function isFlower(t) {
  return t >= 34 && t <= 41;
}

function getCounts(arr) {
  const c = Array(34).fill(0);
  for (const t of arr) if (t < 34) c[t]++;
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

function findDecompositions(handArr, meldsArr) {
  const results = [];
  if (handArr.length + meldsArr.length * 3 !== 14) return results;
  const c = getCounts(handArr);

  function backtrack(handMelds, pairTile) {
    const i = c.findIndex(x => x > 0);
    if (i === -1) {
      results.push({ melds: [...meldsArr, ...handMelds], pair: pairTile });
      return;
    }
    if (c[i] >= 3) {
      c[i] -= 3;
      backtrack([...handMelds, { type: 'pon', tiles: [i, i, i] }], pairTile);
      c[i] += 3;
    }
    if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--;
      backtrack([...handMelds, { type: 'chi', tiles: [i, i + 1, i + 2] }], pairTile);
      c[i]++; c[i + 1]++; c[i + 2]++;
    }
  }

  for (let i = 0; i < 34; i++) {
    if (c[i] >= 2) {
      c[i] -= 2;
      backtrack([], i);
      c[i] += 2;
    }
  }
  return results;
}

function checkThirteenOrphans(handArr, meldsArr) {
  if (meldsArr.length > 0 || handArr.length !== 14) return false;
  const orphans = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  const c = getCounts(handArr);
  let hasPair = false;
  for (const t of orphans) {
    if (c[t] === 0) return false;
    if (c[t] === 2) hasPair = true;
  }
  return hasPair;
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

function evaluateHongKongYaku(room, seat, winTile, isTsumo, isRinshan = false) {
  const hand = [...room.hands[seat]];
  if (!isTsumo) hand.push(winTile);
  const melds = room.melds[seat];
  const flowers = room.flowers[seat];

  const decomps = findDecompositions(hand, melds);
  const is13Orphans = checkThirteenOrphans(hand, melds);
  if (decomps.length === 0 && !is13Orphans) return null;

  const isMenzen = melds.every(m => m.type === 'ankan');
  const allTiles = [...hand, ...melds.flatMap(m => m.tiles)];
  const cAll = getCounts(allTiles);

  const seatWind = (seat - room.dealer + 4) % 4;
  const flowerYaku = [];
  if (flowers.length === 0) {
    flowerYaku.push({ name: '無花', fan: 1 });
  } else {
    const seasons = flowers.filter(f => f >= 34 && f <= 37);
    const plants = flowers.filter(f => f >= 38 && f <= 41);
    if (seasons.length === 4) flowerYaku.push({ name: '一台花（春夏秋冬）', fan: 2 });
    else seasons.forEach(f => {
      if ((f - 34) === seatWind) flowerYaku.push({ name: `正花（${TILE_NAMES[f]}）`, fan: 1 });
    });
    if (plants.length === 4) flowerYaku.push({ name: '一台花（梅蘭菊竹）', fan: 2 });
    else plants.forEach(f => {
      if ((f - 38) === seatWind) flowerYaku.push({ name: `正花（${TILE_NAMES[f]}）`, fan: 1 });
    });
  }

  if (is13Orphans) {
    const yaku = [...flowerYaku, { name: '十三么', fan: 13 }];
    return finalizeHkScore(room, seat, yaku);
  }

  let bestYakuList = null;
  let bestFan = -1;

  for (const dec of decomps) {
    const yaku = [...flowerYaku];

    if (isMenzen) yaku.push({ name: '門前清', fan: 1 });
    if (isTsumo) yaku.push({ name: '自摸', fan: 1 });
    if (isRinshan) yaku.push({ name: '槓上開花', fan: 1 });
    if (room.wall.length === 0) yaku.push({ name: isTsumo ? '海底撈月' : '河底撈魚', fan: 1 });

    if (cAll[31] >= 3) yaku.push({ name: '紅中', fan: 1 });
    if (cAll[32] >= 3) yaku.push({ name: '發財', fan: 1 });
    if (cAll[33] >= 3) yaku.push({ name: '白板', fan: 1 });
    if (cAll[27 + room.roundWind] >= 3) yaku.push({ name: `圈風：${WINDS[room.roundWind]}`, fan: 1 });
    if (cAll[27 + seatWind] >= 3) yaku.push({ name: `門風：${WINDS[seatWind]}`, fan: 1 });

    const dragonSets = [31, 32, 33].filter(d => cAll[d] >= 3).length;
    const dragonPair = [31, 32, 33].includes(dec.pair);
    if (dragonSets === 3) yaku.push({ name: '大三元', fan: 8 });
    else if (dragonSets === 2 && dragonPair) yaku.push({ name: '小三元', fan: 5 });

    const windSets = [27, 28, 29, 30].filter(w => cAll[w] >= 3).length;
    const windPair = [27, 28, 29, 30].includes(dec.pair);
    if (windSets === 4) yaku.push({ name: '大四喜', fan: 13 });
    else if (windSets === 3 && windPair) yaku.push({ name: '小四喜', fan: 6 });

    const allChi = dec.melds.every(m => m.type === 'chi');
    const allPung = dec.melds.every(m => m.type !== 'chi');
    if (allChi && dec.pair < 27) yaku.push({ name: '平胡', fan: 1 });
    if (allPung) {
      yaku.push({ name: '對對胡', fan: 3 });
      if (isMenzen && isTsumo) yaku.push({ name: '坎坎胡', fan: 8 });
    }

    const suits = new Set(allTiles.filter(t => t < 27).map(t => Math.floor(t / 9)));
    const hasHonors = allTiles.some(t => t >= 27);
    if (suits.size === 0 && hasHonors) {
      yaku.push({ name: '字一色', fan: 10 });
    } else if (suits.size === 1) {
      if (hasHonors) yaku.push({ name: '混一色', fan: 3 });
      else yaku.push({ name: '清一色', fan: 7 });
    }

    const isTerminalOrHonor = t => t >= 27 || t % 9 === 0 || t % 9 === 8;
    if (allTiles.every(isTerminalOrHonor)) {
      if (!hasHonors) yaku.push({ name: '清么九', fan: 10 });
      else if (allPung) yaku.push({ name: '花么九（混老頭）', fan: 4 });
    }

    const totalFan = yaku.reduce((s, x) => s + x.fan, 0);
    if (totalFan > bestFan) {
      bestFan = totalFan;
      bestYakuList = yaku;
    }
  }

  return finalizeHkScore(room, seat, bestYakuList);
}

function finalizeHkScore(room, seat, yaku) {
  let rawFan = yaku.reduce((s, x) => s + x.fan, 0);
  if (rawFan === 0) yaku.push({ name: '雞胡', fan: 0 });
  const cappedFan = Math.min(rawFan, room.maxFan);
  const table = [500, 1000, 2000, 4000, 8000, 12000, 16000, 24000, 32000, 48000, 64000, 96000, 128000, 192000];
  const basePts = table[Math.min(cappedFan, table.length - 1)];
  const finalPts = seat === room.dealer ? Math.round(basePts * 1.5 / 100) * 100 : basePts;
  return { yaku, rawFan, cappedFan, finalPts };
}

function canHuWithMinFan(room, seat, winTile, isTsumo, isRinshan = false) {
  const res = evaluateHongKongYaku(room, seat, winTile, isTsumo, isRinshan);
  if (!res) return false;
  return res.rawFan >= room.minFan;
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

// ==================== 房間與虛擬角色分配管理 ====================
function clearRoomTimer(room) {
  if (room && room.timer) { clearTimeout(room.timer); room.timer = null; }
}

function isSeatAutoControlled(seatObj) {
  if (!seatObj) return true;
  return seatObj.isAI || !seatObj.connected || Boolean(seatObj.isAuto);
}

function destroyRoomIfEmpty(room) {
  if (!room) return true;
  const activeHumans = room.seats.filter(s => s && !s.isAI && s.connected);
  if (activeHumans.length === 0) {
    clearRoomTimer(room);
    room.seats.forEach(s => {
      if (s && s.disconnectTimer) clearTimeout(s.disconnectTimer);
    });
    rooms.delete(room.id);
    broadcastRoomList();
    return true;
  }
  return false;
}

function pickUnusedPersona(room) {
  const usedIds = new Set(room.seats.filter(Boolean).map(s => s.avatarId));
  const pool = AI_PERSONAS.filter(p => !usedIds.has(p.id));
  const list = pool.length > 0 ? pool : AI_PERSONAS;
  return list[Math.floor(Math.random() * list.length)];
}

function setSeatBubble(room, seat, text) {
  if (!text) return;
  room.bubbles[seat] = { text, id: Date.now() + Math.random() };
}

function createRoom(roomId, password, isPrivate, hostPlayerId) {
  return {
    id: roomId,
    password: password || '',
    isPrivate: Boolean(isPrivate),
    hostPlayerId,
    minFan: 3,
    maxFan: 10,
    seats: [null, null, null, null],
    bubbles: [null, null, null, null],
    scores: [25000, 25000, 25000, 25000],
    dealer: 0,
    roundWind: 0,
    honba: 0,
    wall: [],
    hands: [[], [], [], []],
    melds: [[], [], [], []],
    flowers: [[], [], [], []],
    rivers: [[], [], [], []],
    turn: 0,
    phase: 'lobby',
    drawnTile: null,
    lastDiscard: null,
    pendingClaims: null,
    result: null,
    logs: [],
    timer: null,
    deadline: 0
  };
}

function getPublicRoomList() {
  const list = [];
  for (const [id, r] of rooms.entries()) {
    if (destroyRoomIfEmpty(r)) continue;
    if (r.isPrivate) continue;

    const humanSeats = r.seats.filter(s => s && !s.isAI && s.connected);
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
      minFan: r.minFan,
      maxFan: r.maxFan
    });
  }
  return list;
}

function broadcastRoomList() {
  io.emit('room_list_update', getPublicRoomList());
}

function addLog(room, msg) {
  room.logs.unshift(msg);
  if (room.logs.length > 30) room.logs.pop();
}

function getSelfKanOptions(room, seat) {
  if (room.wall.length === 0) return [];
  const opts = [];
  const c = getCounts(room.hands[seat]);
  for (let t = 0; t < 34; t++) {
    if (c[t] === 4) opts.push({ type: 'ankan', tile: t });
  }
  for (const m of room.melds[seat]) {
    if (m.type === 'pon' && c[m.tiles[0]] >= 1) {
      opts.push({ type: 'kakan', tile: m.tiles[0] });
    }
  }
  return opts;
}

function sanitizeStateForSeat(room, mySeat) {
  const mySeatObj = mySeat >= 0 ? room.seats[mySeat] : null;
  const isHost = Boolean(mySeatObj && mySeatObj.playerId === room.hostPlayerId);

  const maskedMelds = room.melds.map((seatMelds, sIdx) =>
    seatMelds.map(m => {
      if (m.type === 'ankan' && sIdx !== mySeat && room.phase !== 'over') {
        return { type: 'ankan', tiles: [-1, -1, -1, -1] };
      }
      return m;
    })
  );

  return {
    roomId: room.id,
    hasPassword: Boolean(room.password),
    minFan: room.minFan,
    maxFan: room.maxFan,
    mySeat,
    isHost,
    myIsAuto: Boolean(mySeatObj && mySeatObj.isAuto),
    seats: room.seats.map((s, idx) => s ? {
      seat: idx,
      name: s.name,
      title: s.title || '',
      avatarId: s.avatarId || 'uncle_three',
      isAI: s.isAI,
      isAuto: Boolean(s.isAuto),
      connected: s.connected,
      isHost: s.playerId === room.hostPlayerId
    } : null),
    bubbles: room.bubbles,
    scores: room.scores,
    dealer: room.dealer,
    roundWind: room.roundWind,
    honba: room.honba,
    wallCount: room.wall.length,
    myHand: mySeat >= 0 ? room.hands[mySeat] : [],
    handCounts: room.hands.map(h => h.length),
    melds: maskedMelds,
    flowers: room.flowers,
    rivers: room.rivers,
    turn: room.turn,
    phase: room.phase,
    drawnTile: (room.turn === mySeat) ? room.drawnTile : null,
    canTsumo: (room.phase === 'discard' && room.turn === mySeat && mySeat >= 0 && !mySeatObj?.isAuto)
      ? canHuWithMinFan(room, mySeat, room.drawnTile, true)
      : false,
    selfKanOptions: (room.phase === 'discard' && room.turn === mySeat && mySeat >= 0 && !mySeatObj?.isAuto)
      ? getSelfKanOptions(room, mySeat)
      : [],
    lastDiscard: room.lastDiscard,
    myClaimOptions: (room.phase === 'claim' && room.pendingClaims && room.pendingClaims.optionsBySeat.has(mySeat) && !mySeatObj?.isAuto)
      ? room.pendingClaims.optionsBySeat.get(mySeat)
      : null,
    result: room.result,
    logs: room.logs,
    deadline: room.deadline
  };
}

function broadcastRoom(room) {
  if (destroyRoomIfEmpty(room)) return;
  room.seats.forEach((seatObj, idx) => {
    if (seatObj && !seatObj.isAI && seatObj.connected && seatObj.socketId) {
      io.to(seatObj.socketId).emit('state_update', sanitizeStateForSeat(room, idx));
    }
  });
  broadcastRoomList();
}

function transferHostIfNeeded(room) {
  const currentHost = room.seats.find(s => s && !s.isAI && s.playerId === room.hostPlayerId);
  if (currentHost && currentHost.connected) return;
  const nextHuman = room.seats.find(s => s && !s.isAI && s.connected);
  if (nextHuman) {
    room.hostPlayerId = nextHuman.playerId;
    addLog(room, `系統已將房主權限移交給【${nextHuman.name}】。`);
  }
}

function convertSeatToAI(room, seatIdx, reasonText) {
  const target = room.seats[seatIdx];
  if (!target) return;
  if (target.disconnectTimer) clearTimeout(target.disconnectTimer);

  const oldName = target.name;
  if (target.socketId) io.to(target.socketId).emit('kicked', reasonText || '你已被請離房間');

  if (room.phase === 'lobby') {
    room.seats[seatIdx] = null;
    addLog(room, `${oldName} 已離開牌桌。`);
  } else {
    const persona = pickUnusedPersona(room);
    room.seats[seatIdx] = {
      playerId: `ai_${seatIdx}_${Date.now()}`,
      socketId: null,
      name: persona.name,
      title: persona.title,
      avatarId: persona.id,
      persona,
      isAI: true,
      isAuto: false,
      connected: true
    };
    setSeatBubble(room, seatIdx, '我來頂上呢個位！');
    addLog(room, `${oldName} 已離線，由【${persona.name}】接管牌局。`);
  }

  if (destroyRoomIfEmpty(room)) return;

  transferHostIfNeeded(room);

  if (room.phase === 'discard' && room.turn === seatIdx) {
    clearRoomTimer(room);
    room.deadline = 0;
    room.timer = setTimeout(() => {
      if (canHuWithMinFan(room, seatIdx, room.drawnTile, true)) {
        finishWin(room, seatIdx, seatIdx, room.drawnTile, true);
        return;
      }
      handleDiscard(room, seatIdx, chooseAiDiscard(room.hands[seatIdx]));
    }, 550);
  } else if (room.phase === 'claim' && room.pendingClaims && room.pendingClaims.optionsBySeat.has(seatIdx)) {
    room.pendingClaims.responses.set(seatIdx, { action: 'pass' });
    resolvePendingClaims(room);
    return;
  }
  broadcastRoom(room);
}

// ==================== 144 張香港麻將開局與自動補花 ====================
function drawPlayableTileForSeat(room, seat) {
  while (room.wall.length > 0) {
    const t = room.wall.pop();
    if (isFlower(t)) {
      room.flowers[seat].push(t);
      room.flowers[seat].sort((a, b) => a - b);
      setSeatBubble(room, seat, `補花！摸到${TILE_NAMES[t]}🌸`);
      addLog(room, `🌸 ${room.seats[seat].name} 摸到花牌【${TILE_NAMES[t]}】，自動補花！`);
    } else {
      return t;
    }
  }
  return null;
}

function startRound(room) {
  clearRoomTimer(room);
  const deck = [];
  for (let i = 0; i < 34; i++) for (let j = 0; j < 4; j++) deck.push(i);
  for (let f = 34; f <= 41; f++) deck.push(f);

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  room.wall = deck;
  room.hands = [[], [], [], []];
  room.melds = [[], [], [], []];
  room.flowers = [[], [], [], []];
  room.rivers = [[], [], [], []];
  room.bubbles = [null, null, null, null];

  for (let r = 0; r < 13; r++) {
    for (let p = 0; p < 4; p++) {
      const tile = drawPlayableTileForSeat(room, p);
      if (tile !== null) room.hands[p].push(tile);
    }
  }
  room.hands.forEach(h => h.sort((a, b) => a - b));
  room.lastDiscard = null;
  room.pendingClaims = null;
  room.result = null;
  addLog(room, `【${WINDS[room.roundWind]}圈${WINDS[room.dealer]}局】開局（${room.minFan}番起胡 / ${room.maxFan}番封頂）！`);
  beginTurn(room, room.dealer);
}

function beginTurn(room, seat, isRinshan = false) {
  clearRoomTimer(room);
  const tile = drawPlayableTileForSeat(room, seat);
  if (tile === null) {
    room.phase = 'over';
    room.honba++;
    room.result = { headline: '荒牌流局', sub: '144張牌牆已摸完，無人食胡。', yaku: [], totalPts: 0 };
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
  if (isSeatAutoControlled(player)) {
    room.deadline = 0;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
      if (!isSeatAutoControlled(room.seats[seat])) return;
      if (canHuWithMinFan(room, seat, tile, true, isRinshan)) {
        finishWin(room, seat, seat, tile, true, isRinshan);
        return;
      }
      handleDiscard(room, seat, chooseAiDiscard(room.hands[seat]));
    }, 600);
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

  const actor = room.seats[seat];
  if (actor && actor.isAI && actor.persona && Math.random() < 0.38) {
    setSeatBubble(room, seat, actor.persona.quoteDiscard);
  }
  addLog(room, `${actor.name}${actor.isAuto ? '(託管)' : ''} 打出【${TILE_NAMES[tile]}】`);

  evaluateClaims(room, seat, tile);
}

function evaluateClaims(room, fromSeat, tile) {
  const optionsBySeat = new Map();

  for (let offset = 1; offset <= 3; offset++) {
    const s = (fromSeat + offset) % 4;
    const c = getCounts(room.hands[s]);
    const ron = canHuWithMinFan(room, s, tile, false);
    const pon = c[tile] >= 2;
    const kan = c[tile] === 3 && room.wall.length > 0;
    const chiCombos = (offset === 1) ? getChiCombinations(room.hands[s], tile) : [];

    if (ron || pon || kan || chiCombos.length > 0) {
      const p = room.seats[s];
      if (isSeatAutoControlled(p)) {
        if (ron) { finishWin(room, s, fromSeat, tile, false); return; }
        if (pon && (tile >= 31 || Math.random() < 0.45)) {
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
  room.pendingClaims = { fromSeat, tile, optionsBySeat, responses: new Map() };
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
  if (!pc || pc.responses.size < pc.optionsBySeat.size) return;
  clearRoomTimer(room);

  for (let offset = 1; offset <= 3; offset++) {
    const s = (pc.fromSeat + offset) % 4;
    const resp = pc.responses.get(s);
    if (resp && resp.action === 'ron') {
      finishWin(room, s, pc.fromSeat, pc.tile, false);
      return;
    }
  }
  for (let offset = 1; offset <= 3; offset++) {
    const s = (pc.fromSeat + offset) % 4;
    const resp = pc.responses.get(s);
    if (resp && (resp.action === 'pon' || resp.action === 'minkan')) {
      const need = resp.action === 'pon' ? [pc.tile, pc.tile] : [pc.tile, pc.tile, pc.tile];
      executeCall(room, s, resp.action, need);
      return;
    }
  }
  const nextSeat = (pc.fromSeat + 1) % 4;
  const nextResp = pc.responses.get(nextSeat);
  if (nextResp && nextResp.action === 'chi' && Array.isArray(nextResp.combo)) {
    executeCall(room, nextSeat, 'chi', nextResp.combo);
    return;
  }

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

  const actor = room.seats[seat];
  if (actor && actor.isAI && actor.persona) {
    setSeatBubble(room, seat, actor.persona.quoteCall);
  }
  addLog(room, `${actor.name}${actor.isAuto ? '(託管)' : ''} 喊【${type === 'pon' ? '碰' : type === 'minkan' ? '明槓' : '吃'}】！`);

  if (type === 'minkan') {
    beginTurn(room, seat, true);
    return;
  }

  room.turn = seat;
  room.phase = 'discard';
  room.drawnTile = null;

  if (isSeatAutoControlled(actor)) {
    room.deadline = 0;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
      if (!isSeatAutoControlled(room.seats[seat])) return;
      handleDiscard(room, seat, chooseAiDiscard(room.hands[seat]));
    }, 550);
  } else {
    room.deadline = Date.now() + 15000;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
      handleDiscard(room, seat, room.hands[seat].length - 1);
    }, 15000);
  }
}

function handleSelfKan(room, seat, type, tile) {
  if (room.phase !== 'discard' || room.turn !== seat || room.wall.length === 0) return;
  if (type === 'ankan') {
    const c = getCounts(room.hands[seat]);
    if (c[tile] < 4) return;
    for (let i = 0; i < 4; i++) {
      room.hands[seat].splice(room.hands[seat].indexOf(tile), 1);
    }
    room.melds[seat].push({ type: 'ankan', tiles: [tile, tile, tile, tile] });
    addLog(room, `${room.seats[seat].name} 宣布【暗槓】！`);
    beginTurn(room, seat, true);
  } else if (type === 'kakan') {
    const meld = room.melds[seat].find(m => m.type === 'pon' && m.tiles[0] === tile);
    const idx = room.hands[seat].indexOf(tile);
    if (!meld || idx === -1) return;
    room.hands[seat].splice(idx, 1);
    meld.type = 'kakan';
    meld.tiles.push(tile);
    addLog(room, `${room.seats[seat].name} 宣布【加槓 ${TILE_NAMES[tile]}】！`);
    beginTurn(room, seat, true);
  }
}

function finishWin(room, winnerSeat, fromSeat, winTile, isTsumo, isRinshan = false) {
  clearRoomTimer(room);
  room.phase = 'over';
  room.pendingClaims = null;

  const evalRes = evaluateHongKongYaku(room, winnerSeat, winTile, isTsumo, isRinshan)
    || { yaku: [{ name: '食胡', fan: room.minFan }], rawFan: room.minFan, cappedFan: room.minFan, finalPts: 4000 };
  const { yaku, rawFan, cappedFan, finalPts } = evalRes;

  if (isTsumo) {
    const each = Math.round(finalPts / 2 / 100) * 100;
    room.scores = room.scores.map((sc, i) => i === winnerSeat ? sc + each * 3 : sc - each);
  } else {
    room.scores[winnerSeat] += finalPts;
    room.scores[fromSeat] -= finalPts;
  }

  const winner = room.seats[winnerSeat];
  if (winner && winner.isAI && winner.persona) {
    setSeatBubble(room, winnerSeat, winner.persona.quoteWin);
  }

  const fanLabel = rawFan > cappedFan ? `${rawFan}番（封頂${cappedFan}番）` : `${rawFan}番`;
  const headline = `🎉 ${winner.name}${winner.isAuto ? '(託管)' : ''} ${isTsumo ? '自摸食胡！' : '食胡！'}`;
  const sub = `${isTsumo ? '三家分付' : `${room.seats[fromSeat].name}出銃`} · 和了牌【${TILE_NAMES[winTile]}】 · ${fanLabel} (+${finalPts} 點)`;
  room.result = { headline, sub, winnerSeat, winTile, yaku, totalPts: finalPts };
  addLog(room, `${headline} ${sub}`);

  if (winnerSeat === room.dealer) room.honba++;
  else {
    room.dealer = (room.dealer + 1) % 4;
    if (room.dealer === 0) room.roundWind = (room.roundWind + 1) % 4;
    room.honba = 0;
  }
  broadcastRoom(room);
}

// ==================== Socket.io 連線與事件 ====================
io.on('connection', (socket) => {
  socket.emit('room_list_update', getPublicRoomList());

  socket.on('get_room_list', () => {
    socket.emit('room_list_update', getPublicRoomList());
  });

  socket.on('join_room', ({ roomId, password, isPrivate, playerId, playerName, avatarId, targetSeat }) => {
    const cleanRoomId = String(roomId || '').trim();
    const cleanPwd = String(password || '').trim();
    const cleanAvatar = String(avatarId || 'uncle_three');

    if (!/^\d{6}$/.test(cleanRoomId)) {
      socket.emit('error_msg', '請輸入 6 位數字房號（例如 948721）！');
      return;
    }

    const isNewlyCreated = !rooms.has(cleanRoomId);
    if (isNewlyCreated) {
      rooms.set(cleanRoomId, createRoom(cleanRoomId, cleanPwd, isPrivate, playerId));
    }
    const room = rooms.get(cleanRoomId);

    if (room.password && room.password !== cleanPwd) {
      if (isNewlyCreated) destroyRoomIfEmpty(room);
      socket.emit('error_msg', '房間密碼錯誤，無法進入此牌桌！');
      return;
    }

    let existingSeat = room.seats.findIndex(s => s && !s.isAI && s.playerId === playerId);
    if (existingSeat !== -1) {
      if (room.seats[existingSeat].disconnectTimer) clearTimeout(room.seats[existingSeat].disconnectTimer);
      room.seats[existingSeat].socketId = socket.id;
      room.seats[existingSeat].connected = true;
      room.seats[existingSeat].avatarId = cleanAvatar;
      socket.data = { roomId: cleanRoomId, seatIdx: existingSeat };
      addLog(room, `${room.seats[existingSeat].name} 重新連線回到牌桌！`);
      broadcastRoom(room);
      return;
    }

    if (room.phase === 'lobby') {
      let seatIdx = room.seats.findIndex(s => s === null);
      if (seatIdx === -1) seatIdx = room.seats.findIndex(s => s && s.isAI);
      if (seatIdx === -1) {
        if (isNewlyCreated) destroyRoomIfEmpty(room);
        socket.emit('error_msg', '此房間已滿 4 位真人玩家！');
        return;
      }
      room.seats[seatIdx] = {
        playerId,
        socketId: socket.id,
        name: String(playerName || `玩家${seatIdx + 1}`).slice(0, 12),
        title: '雀館玩家',
        avatarId: cleanAvatar,
        isAI: false,
        isAuto: false,
        connected: true,
        disconnectTimer: null
      };
      socket.data = { roomId: cleanRoomId, seatIdx };
      addLog(room, `${room.seats[seatIdx].name} 加入了牌桌（${WINDS[seatIdx]}位）。`);
      transferHostIfNeeded(room);
      broadcastRoom(room);
      return;
    }

    const availableAiSeats = room.seats
      .map((s, idx) => (s && s.isAI) ? { seat: idx, wind: WINDS[idx], name: s.name, avatarId: s.avatarId, score: room.scores[idx] } : null)
      .filter(Boolean);

    if (availableAiSeats.length === 0) {
      socket.emit('error_msg', '目前牌桌 4 個座位皆為真人玩家，沒有可接管的電腦座位！');
      return;
    }

    if (targetSeat === undefined || targetSeat === null || targetSeat === -1) {
      socket.emit('select_ai_seat', {
        roomId: cleanRoomId,
        roundText: `${WINDS[room.roundWind]}圈${WINDS[room.dealer]}局`,
        aiSeats: availableAiSeats
      });
      return;
    }

    const chosenIdx = Number(targetSeat);
    if (chosenIdx < 0 || chosenIdx > 3 || !room.seats[chosenIdx] || !room.seats[chosenIdx].isAI) {
      socket.emit('error_msg', '該座位剛剛已被其他玩家接管，請重新選擇！');
      return;
    }

    room.seats[chosenIdx] = {
      playerId,
      socketId: socket.id,
      name: String(playerName || `玩家${chosenIdx + 1}`).slice(0, 12),
      title: '雀館玩家',
      avatarId: cleanAvatar,
      isAI: false,
      isAuto: false,
      connected: true,
      disconnectTimer: null
    };
    socket.data = { roomId: cleanRoomId, seatIdx: chosenIdx };
    addLog(room, `✨ ${room.seats[chosenIdx].name} 中途加入並接管了【${WINDS[chosenIdx]}位】！`);
    transferHostIfNeeded(room);

    if (room.phase === 'discard' && room.turn === chosenIdx) {
      clearRoomTimer(room);
      room.deadline = Date.now() + 15000;
      room.timer = setTimeout(() => handleDiscard(room, chosenIdx, room.hands[chosenIdx].length - 1), 15000);
    }
    broadcastRoom(room);
  });

  // 玩家切換「託管（AI 代打）」模式
  socket.on('toggle_auto_play', () => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || seatIdx === undefined) return;
    const p = room.seats[seatIdx];
    if (!p || p.isAI) return;

    p.isAuto = !p.isAuto;
    setSeatBubble(room, seatIdx, p.isAuto ? '🤖 已開啟託管代打' : '🙋 已取消託管，親自出馬！');
    addLog(room, `🤖 ${p.name} ${p.isAuto ? '開啟了【智能託管】' : '取消了託管，恢復手動操作'}。`);

    // 若開啟託管時正好輪到自己出牌或鳴牌，立即觸發 AI 行動
    if (p.isAuto) {
      if (room.phase === 'discard' && room.turn === seatIdx) {
        clearRoomTimer(room);
        room.deadline = 0;
        broadcastRoom(room);
        room.timer = setTimeout(() => {
          if (!room.seats[seatIdx] || !room.seats[seatIdx].isAuto) return;
          if (canHuWithMinFan(room, seatIdx, room.drawnTile, true)) {
            finishWin(room, seatIdx, seatIdx, room.drawnTile, true);
            return;
          }
          handleDiscard(room, seatIdx, chooseAiDiscard(room.hands[seatIdx]));
        }, 450);
        return;
      } else if (room.phase === 'claim' && room.pendingClaims && room.pendingClaims.optionsBySeat.has(seatIdx)) {
        const opt = room.pendingClaims.optionsBySeat.get(seatIdx);
        if (opt.ron) {
          room.pendingClaims.responses.set(seatIdx, { action: 'ron' });
        } else if (opt.pon && (opt.tile >= 31 || Math.random() < 0.45)) {
          room.pendingClaims.responses.set(seatIdx, { action: 'pon' });
        } else {
          room.pendingClaims.responses.set(seatIdx, { action: 'pass' });
        }
        resolvePendingClaims(room);
        return;
      }
    } else {
      // 取消託管時若正好在自己回合，重新給予 15 秒操作時間
      if (room.phase === 'discard' && room.turn === seatIdx) {
        clearRoomTimer(room);
        room.deadline = Date.now() + 15000;
        room.timer = setTimeout(() => handleDiscard(room, seatIdx, room.hands[seatIdx].length - 1), 15000);
      }
    }

    broadcastRoom(room);
  });

  socket.on('update_rules', ({ minFan, maxFan }) => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    const me = room.seats[seatIdx];
    if (!me || me.playerId !== room.hostPlayerId) return;
    if ([0, 1, 3].includes(Number(minFan))) room.minFan = Number(minFan);
    if ([8, 10, 13].includes(Number(maxFan))) room.maxFan = Number(maxFan);
    addLog(room, `房主調整規矩為：【${room.minFan} 番起胡 · ${room.maxFan} 番封頂】`);
    broadcastRoom(room);
  });

  socket.on('fill_ai_and_start', (opts = {}) => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    const me = room.seats[seatIdx];
    if (!me || me.playerId !== room.hostPlayerId) {
      socket.emit('error_msg', '只有房主可以開始牌局！');
      return;
    }
    if ([0, 1, 3].includes(Number(opts.minFan))) room.minFan = Number(opts.minFan);
    if ([8, 10, 13].includes(Number(opts.maxFan))) room.maxFan = Number(opts.maxFan);

    for (let i = 0; i < 4; i++) {
      if (!room.seats[i]) {
        const persona = pickUnusedPersona(room);
        room.seats[i] = {
          playerId: `ai_${i}_${Date.now()}`,
          socketId: null,
          name: persona.name,
          title: persona.title,
          avatarId: persona.id,
          persona,
          isAI: true,
          isAuto: false,
          connected: true
        };
      }
    }
    startRound(room);
  });

  socket.on('discard_tile', ({ index }) => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (room && !room.seats[seatIdx]?.isAuto) handleDiscard(room, seatIdx, index);
  });

  socket.on('declare_self_kan', ({ type, tile }) => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (room && !room.seats[seatIdx]?.isAuto) handleSelfKan(room, seatIdx, type, Number(tile));
  });

  socket.on('declare_tsumo', () => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (room && room.phase === 'discard' && room.turn === seatIdx && !room.seats[seatIdx]?.isAuto) {
      if (canHuWithMinFan(room, seatIdx, room.drawnTile, true)) {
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

  socket.on('leave_room', () => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || seatIdx === undefined) return;
    socket.data = {};
    convertSeatToAI(room, seatIdx, '');
  });

  socket.on('disconnect', () => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || !room.seats[seatIdx] || room.seats[seatIdx].isAI) return;

    const p = room.seats[seatIdx];
    p.connected = false;

    if (destroyRoomIfEmpty(room)) return;

    addLog(room, `⚠️ ${p.name} 暫時斷線（系統暫時代打，60秒未歸將由電腦接管）。`);
    transferHostIfNeeded(room);
    broadcastRoom(room);

    if (room.phase === 'discard' && room.turn === seatIdx) {
      clearRoomTimer(room);
      room.timer = setTimeout(() => {
        if (!p.connected) handleDiscard(room, seatIdx, chooseAiDiscard(room.hands[seatIdx]));
      }, 800);
    } else if (room.phase === 'claim' && room.pendingClaims && room.pendingClaims.optionsBySeat.has(seatIdx)) {
      room.pendingClaims.responses.set(seatIdx, { action: 'pass' });
      resolvePendingClaims(room);
    }

    p.disconnectTimer = setTimeout(() => {
      if (room.seats[seatIdx] && !room.seats[seatIdx].connected) {
        convertSeatToAI(room, seatIdx, '');
      }
    }, 60000);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🀄 香港麻將伺服器已啟動，Port: ${PORT}`);
});
