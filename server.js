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

const AI_PERSONAS = [
  { id: 'uncle_three', name: '雀神三叔', title: '深藏不露', quoteDiscard: '打呢隻試下水溫！', quoteCall: '好牌！碰落先講！', quoteWin: '承讓啦後生仔！' },
  { id: 'sister_13', name: '旺角十三妹', title: '快狠準', quoteDiscard: '唔使諗，去馬！', quoteCall: '等你好耐啦，碰！', quoteWin: '呢鋪贏到開巷！' },
  { id: 'barrister_chan', name: '中環大狀', title: '精算大師', quoteDiscard: '根據機率，打呢張最安全。', quoteCall: '計算之內，槓！', quoteWin: '完美勝訴，食胡！' },
  { id: 'landlady_lau', name: '九龍包租婆', title: '氣場全開', quoteDiscard: '快啲出牌啦，趕時間收租呀！', quoteCall: '呢隻我都要，碰！', quoteWin: '下個月加租定係食呢鋪好呢？' },
  { id: 'young_master', name: '尖沙咀少爺', title: '大牌專家', quoteDiscard: '濕濕碎，呢隻唔要。', quoteCall: '做大牌最緊要氣勢！', quoteWin: '哈哈，靚牌食出！' },
  { id: 'uncle_po', name: '深水埗阿伯', title: '穩陣老手', quoteDiscard: '慢慢打，唔心急。', quoteCall: '執番隻先，吃！', quoteWin: '薑係老嘅辣！' }
];

const rooms = new Map();

function isFlower(t) { return t >= 34 && t <= 41; }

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

function evaluateHongKongYaku(room, seat, winTile, isTsumo, isRinshan = false, isChankan = false) {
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

    if (room.isFirstTurn && isTsumo) {
      yaku.push({ name: seat === room.dealer ? '天胡' : '地胡', fan: 13 });
    }
    if (isMenzen) yaku.push({ name: '門前清', fan: 1 });
    if (isTsumo) yaku.push({ name: '自摸', fan: 1 });
    if (isRinshan) yaku.push({ name: '槓上開花', fan: 1 });
    if (isChankan) yaku.push({ name: '搶槓', fan: 1 });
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

  const halfSpicyTable = [500, 1000, 2000, 4000, 8000, 12000, 16000, 24000, 32000, 48000, 64000, 96000, 128000, 192000];
  const fullSpicyTable = [500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 128000, 256000, 512000, 1024000, 2048000, 4096000];
  const table = room.scoringMode === 'full' ? fullSpicyTable : halfSpicyTable;

  const basePts = table[Math.min(cappedFan, table.length - 1)];
  const finalPts = seat === room.dealer ? Math.round(basePts * 1.5 / 100) * 100 : basePts;
  return { yaku, rawFan, cappedFan, finalPts };
}

function canHuWithMinFan(room, seat, winTile, isTsumo, isRinshan = false, isChankan = false) {
  const res = evaluateHongKongYaku(room, seat, winTile, isTsumo, isRinshan, isChankan);
  if (!res) return false;
  return res.rawFan >= room.minFan;
}

function chooseAiDiscard(room, seat) {
  const hand = room.hands[seat];
  const seatObj = room.seats[seat];
  const mode = (seatObj && seatObj.autoMode) || 'balanced';
  const c = getCounts(hand);
  const riverCounts = getCounts(room.rivers.flat());

  let lowest = Infinity, bestIdx = 0;
  for (let i = 0; i < hand.length; i++) {
    const id = hand[i];
    let score = c[id] >= 2 ? (c[id] - 1) * 3.2 : 0;

    if (id < 27) {
      const base = Math.floor(id / 9) * 9, r = id % 9;
      for (const d of [-2, -1, 1, 2]) {
        if (r + d >= 0 && r + d < 9 && c[base + r + d] > 0) {
          score += Math.abs(d) === 1 ? 1.8 : 0.7;
        }
      }
    } else if (c[id] === 1) {
      score -= 1.2;
    }

    if (mode === 'defend') {
      score -= riverCounts[id] * 2.5;
      if (room.lastDiscard && room.lastDiscard.tile === id) score -= 4.0;
    } else if (mode === 'attack') {
      if (id >= 31 && c[id] >= 2) score += 2.5;
    }

    score += Math.random() * 0.2;
    if (score < lowest) { lowest = score; bestIdx = i; }
  }
  return bestIdx;
}

function getDangerAlerts(room) {
  const alerts = [];
  for (let s = 0; s < 4; s++) {
    const melds = room.melds[s];
    if (!melds || melds.length === 0) continue;
    const pName = room.seats[s] ? room.seats[s].name : `${WINDS[s]}家`;

    if (melds.length === 4) {
      alerts.push(`⚠️【包牌警戒】${pName} 已十二章落地單吊，打生張放銃或致其自摸需包賠！`);
      continue;
    }
    const dragonMelds = melds.filter(m => m.tiles[0] >= 31 && m.tiles[0] <= 33);
    if (dragonMelds.length >= 2) {
      alerts.push(`⚠️【大三元警戒】${pName} 已落地兩組三元牌，打出第三組三元牌被碰需包自摸！`);
    }
    const windMelds = melds.filter(m => m.tiles[0] >= 27 && m.tiles[0] <= 30);
    if (windMelds.length >= 3) {
      alerts.push(`⚠️【大四喜警戒】${pName} 已落地三組風牌，打出第四組風牌被碰需包自摸！`);
    }
    if (melds.length >= 3) {
      const suits = new Set(melds.map(m => m.tiles[0] < 27 ? Math.floor(m.tiles[0] / 9) : -1));
      if (suits.size === 1 && !suits.has(-1)) {
        const suitNames = ['萬子', '筒子', '索子'];
        const sIdx = [...suits][0];
        alerts.push(`⚠️【清一色警戒】${pName} 已落地三組${suitNames[sIdx]}，慎防打${suitNames[sIdx]}！`);
      }
    }
  }
  return alerts;
}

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
    scoringMode: 'half',
    enableLaZhuang: true,
    seats: [null, null, null, null],
    spectators: new Map(),
    bubbles: [null, null, null, null],
    scores: [25000, 25000, 25000, 25000],
    laZhuangPot: [0, 0, 0, 0],
    stats: Array.from({ length: 4 }, () => ({ wins: 0, tsumo: 0, dealIns: 0, maxFan: 0 })),
    dealer: 0,
    roundWind: 0,
    honba: 0,
    roundCount: 0,
    isFirstTurn: true,
    wall: [],
    hands: [[], [], [], []],
    melds: [[], [], [], []],
    flowers: [[], [], [], []],
    rivers: [[], [], [], []],
    paoTracker: [{}, {}, {}, {}],
    passedTiles: [new Set(), new Set(), new Set(), new Set()],
    turn: 0,
    phase: 'lobby',
    drawnTile: null,
    lastDiscard: null,
    pendingClaims: null,
    result: null,
    finalTournamentSummary: null,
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
      spectatorCount: r.spectators.size,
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
  if (room.logs.length > 35) room.logs.pop();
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

function sanitizeStateForSeat(room, mySeat, isSpectator = false) {
  const mySeatObj = (!isSpectator && mySeat >= 0) ? room.seats[mySeat] : null;
  const isHost = Boolean(mySeatObj && mySeatObj.playerId === room.hostPlayerId);

  const maskedMelds = room.melds.map((seatMelds, sIdx) =>
    seatMelds.map(m => {
      if (m.type === 'ankan' && !isSpectator && sIdx !== mySeat && room.phase !== 'over') {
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
    scoringMode: room.scoringMode,
    enableLaZhuang: room.enableLaZhuang,
    mySeat: isSpectator ? 0 : mySeat,
    isSpectator,
    spectatorCount: room.spectators.size,
    isHost,
    myIsAuto: Boolean(mySeatObj && mySeatObj.isAuto),
    myAutoMode: (mySeatObj && mySeatObj.autoMode) || 'balanced',
    myAutoWin: Boolean(mySeatObj && mySeatObj.autoWin),
    seats: room.seats.map((s, idx) => s ? {
      seat: idx,
      name: s.name,
      title: s.title || '',
      avatarId: s.avatarId || 'uncle_three',
      isAI: s.isAI,
      isAuto: Boolean(s.isAuto),
      autoMode: s.autoMode || 'balanced',
      connected: s.connected,
      isHost: s.playerId === room.hostPlayerId
    } : null),
    bubbles: room.bubbles,
    scores: room.scores,
    laZhuangPot: room.laZhuangPot,
    stats: room.stats,
    dealer: room.dealer,
    roundWind: room.roundWind,
    honba: room.honba,
    wallCount: room.wall.length,
    myHand: (!isSpectator && mySeat >= 0) ? room.hands[mySeat] : [],
    allHandsRevealed: (isSpectator || room.phase === 'over') ? room.hands : null,
    handCounts: room.hands.map(h => h.length),
    melds: maskedMelds,
    flowers: room.flowers,
    rivers: room.rivers,
    dangerAlerts: room.phase !== 'lobby' ? getDangerAlerts(room) : [],
    turn: room.turn,
    phase: room.phase,
    drawnTile: (!isSpectator && room.turn === mySeat) ? room.drawnTile : null,
    canTsumo: (!isSpectator && room.phase === 'discard' && room.turn === mySeat && mySeat >= 0 && !mySeatObj?.isAuto)
      ? canHuWithMinFan(room, mySeat, room.drawnTile, true)
      : false,
    selfKanOptions: (!isSpectator && room.phase === 'discard' && room.turn === mySeat && mySeat >= 0 && !mySeatObj?.isAuto)
      ? getSelfKanOptions(room, mySeat)
      : [],
    lastDiscard: room.lastDiscard,
    myClaimOptions: (!isSpectator && room.phase === 'claim' && room.pendingClaims && room.pendingClaims.optionsBySeat.has(mySeat) && !mySeatObj?.isAuto)
      ? room.pendingClaims.optionsBySeat.get(mySeat)
      : null,
    result: room.result,
    finalTournamentSummary: room.finalTournamentSummary,
    logs: room.logs,
    deadline: room.deadline
  };
}

function broadcastRoom(room) {
  if (destroyRoomIfEmpty(room)) return;
  room.seats.forEach((seatObj, idx) => {
    if (seatObj && !seatObj.isAI && seatObj.connected && seatObj.socketId) {
      io.to(seatObj.socketId).emit('state_update', sanitizeStateForSeat(room, idx, false));
    }
  });
  for (const [specSocketId] of room.spectators.entries()) {
    io.to(specSocketId).emit('state_update', sanitizeStateForSeat(room, 0, true));
  }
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
      autoMode: 'balanced',
      autoWin: false,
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
      handleDiscard(room, seatIdx, chooseAiDiscard(room, seatIdx));
    }, 550);
  } else if (room.phase === 'claim' && room.pendingClaims && room.pendingClaims.optionsBySeat.has(seatIdx)) {
    room.pendingClaims.responses.set(seatIdx, { action: 'pass' });
    resolvePendingClaims(room);
    return;
  }
  broadcastRoom(room);
}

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
  room.paoTracker = [{}, {}, {}, {}];
  room.passedTiles = [new Set(), new Set(), new Set(), new Set()];
  room.isFirstTurn = true;
  room.roundCount++;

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
  room.finalTournamentSummary = null;

  const spicyText = room.scoringMode === 'full' ? '辣辣上' : '半辣上';
  addLog(room, `【${WINDS[room.roundWind]}圈${WINDS[room.dealer]}局】開局（${room.minFan}番起胡 / ${room.maxFan}番封頂 / ${spicyText}）！`);
  beginTurn(room, room.dealer);
}

function beginTurn(room, seat, isRinshan = false) {
  clearRoomTimer(room);
  room.passedTiles[seat].clear();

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

  if (player && !player.isAI && player.autoWin && canHuWithMinFan(room, seat, tile, true, isRinshan)) {
    finishWin(room, seat, seat, tile, true, isRinshan);
    return;
  }

  if (isSeatAutoControlled(player)) {
    room.deadline = 0;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
      if (!isSeatAutoControlled(room.seats[seat])) return;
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
      handleDiscard(room, seat, room.hands[seat].length - 1);
    }, 15000);
  }
}

function handleDiscard(room, seat, index) {
  if (room.phase !== 'discard' || room.turn !== seat) return;
  clearRoomTimer(room);

  if (seat !== room.dealer) room.isFirstTurn = false;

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
  io.to(room.id).emit('voice_announce', { text: TILE_NAMES[tile], seat });

  evaluateClaims(room, seat, tile);
}

function evaluateClaims(room, fromSeat, tile) {
  const optionsBySeat = new Map();

  for (let offset = 1; offset <= 3; offset++) {
    const s = (fromSeat + offset) % 4;
    const isPassedSameTile = room.passedTiles[s].has(tile);

    const c = getCounts(room.hands[s]);
    const ron = !isPassedSameTile && canHuWithMinFan(room, s, tile, false);
    const pon = !isPassedSameTile && c[tile] >= 2;
    const kan = !isPassedSameTile && c[tile] === 3 && room.wall.length > 0;
    const chiCombos = (offset === 1) ? getChiCombinations(room.hands[s], tile) : [];

    if (ron || pon || kan || chiCombos.length > 0) {
      const p = room.seats[s];

      if (p && !p.isAI && p.connected && p.autoWin && ron) {
        finishWin(room, s, fromSeat, tile, false);
        return;
      }

      if (isSeatAutoControlled(p)) {
        if (ron) { finishWin(room, s, fromSeat, tile, false); return; }
        const wantPonProb = (p && p.autoMode === 'attack') ? 0.85 : (p && p.autoMode === 'defend') ? 0.2 : 0.45;
        if (pon && (tile >= 31 || Math.random() < wantPonProb)) {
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
        room.passedTiles[s].add(tile);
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
  room.isFirstTurn = false;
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

  const dragonMelds = room.melds[seat].filter(m => m.tiles[0] >= 31 && m.tiles[0] <= 33);
  if (dragonMelds.length === 3 && tile >= 31 && tile <= 33) {
    room.paoTracker[seat].dragonPao = fromSeat;
    addLog(room, `🚨 【大三元包牌成立】${room.seats[fromSeat].name} 打出第三組三元牌，若 ${room.seats[seat].name} 自摸大三元需全包！`);
  }
  const windMelds = room.melds[seat].filter(m => m.tiles[0] >= 27 && m.tiles[0] <= 30);
  if (windMelds.length === 4 && tile >= 27 && tile <= 30) {
    room.paoTracker[seat].windPao = fromSeat;
    addLog(room, `🚨 【大四喜包牌成立】${room.seats[fromSeat].name} 打出第四組風牌，若 ${room.seats[seat].name} 自摸大四喜需全包！`);
  }
  if (room.melds[seat].length === 4) {
    room.paoTracker[seat].twelveTilePao = fromSeat;
    addLog(room, `🚨 【十二章落地】${room.seats[seat].name} 已全副落地單吊！`);
  }

  const callWord = type === 'pon' ? '碰' : type === 'minkan' ? '槓' : '吃';
  const actor = room.seats[seat];
  if (actor && actor.isAI && actor.persona) {
    setSeatBubble(room, seat, actor.persona.quoteCall);
  }
  addLog(room, `${actor.name}${actor.isAuto ? '(託管)' : ''} 喊【${callWord}】！`);
  io.to(room.id).emit('voice_announce', { text: `${callWord}！`, seat });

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
      handleDiscard(room, seat, chooseAiDiscard(room, seat));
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

  if (type === 'kakan') {
    for (let offset = 1; offset <= 3; offset++) {
      const s = (seat + offset) % 4;
      if (canHuWithMinFan(room, s, tile, false, false, true)) {
        addLog(room, `⚡ ${room.seats[s].name} 搶槓食胡【${TILE_NAMES[tile]}】！`);
        finishWin(room, s, seat, tile, false, false, true);
        return;
      }
    }
  }

  if (type === 'ankan') {
    const c = getCounts(room.hands[seat]);
    if (c[tile] < 4) return;
    for (let i = 0; i < 4; i++) {
      room.hands[seat].splice(room.hands[seat].indexOf(tile), 1);
    }
    room.melds[seat].push({ type: 'ankan', tiles: [tile, tile, tile, tile] });
    addLog(room, `${room.seats[seat].name} 宣布【暗槓】！`);
    io.to(room.id).emit('voice_announce', { text: '暗槓！', seat });
    beginTurn(room, seat, true);
  } else if (type === 'kakan') {
    const meld = room.melds[seat].find(m => m.type === 'pon' && m.tiles[0] === tile);
    const idx = room.hands[seat].indexOf(tile);
    if (!meld || idx === -1) return;
    room.hands[seat].splice(idx, 1);
    meld.type = 'kakan';
    meld.tiles.push(tile);
    addLog(room, `${room.seats[seat].name} 宣布【加槓 ${TILE_NAMES[tile]}】！`);
    io.to(room.id).emit('voice_announce', { text: '加槓！', seat });
    beginTurn(room, seat, true);
  }
}

function finishWin(room, winnerSeat, fromSeat, winTile, isTsumo, isRinshan = false, isChankan = false) {
  clearRoomTimer(room);
  room.phase = 'over';
  room.pendingClaims = null;

  const evalRes = evaluateHongKongYaku(room, winnerSeat, winTile, isTsumo, isRinshan, isChankan)
    || { yaku: [{ name: '食胡', fan: room.minFan }], rawFan: room.minFan, cappedFan: room.minFan, finalPts: 4000 };
  const { yaku, rawFan, cappedFan, finalPts } = evalRes;

  room.stats[winnerSeat].wins++;
  if (isTsumo) room.stats[winnerSeat].tsumo++;
  else room.stats[fromSeat].dealIns++;
  if (rawFan > room.stats[winnerSeat].maxFan) room.stats[winnerSeat].maxFan = rawFan;

  let paoPayer = -1;
  let paoReason = '';
  if (isTsumo) {
    if (yaku.some(y => y.name === '大三元') && room.paoTracker[winnerSeat].dragonPao !== undefined) {
      paoPayer = room.paoTracker[winnerSeat].dragonPao;
      paoReason = '大三元包自摸';
    } else if (yaku.some(y => y.name === '大四喜') && room.paoTracker[winnerSeat].windPao !== undefined) {
      paoPayer = room.paoTracker[winnerSeat].windPao;
      paoReason = '大四喜包自摸';
    }
  }

  let extraNote = '';
  const eachTsumo = Math.round(finalPts / 2 / 100) * 100;
  const fullTsumoPts = eachTsumo * 3;

  if (room.enableLaZhuang && winnerSeat === room.dealer && room.honba > 0) {
    const addPot = isTsumo ? eachTsumo : Math.round(finalPts / 3 / 100) * 100;
    for (let i = 0; i < 4; i++) {
      if (i !== winnerSeat) room.laZhuangPot[i] += addPot;
    }
    extraNote = ` · 🔥 連莊拉莊累積中（閒家累積待結算彩池）`;
  }

  if (paoPayer >= 0 && paoPayer !== winnerSeat) {
    room.scores[winnerSeat] += fullTsumoPts;
    room.scores[paoPayer] -= fullTsumoPts;
    extraNote += ` · 🚨 ${room.seats[paoPayer].name}【${paoReason}】獨賠 ${fullTsumoPts} 點`;
  } else if (isTsumo) {
    room.scores = room.scores.map((sc, i) => i === winnerSeat ? sc + fullTsumoPts : sc - eachTsumo);
  } else {
    room.scores[winnerSeat] += finalPts;
    room.scores[fromSeat] -= finalPts;
  }

  if (room.enableLaZhuang && winnerSeat !== room.dealer && room.laZhuangPot[winnerSeat] > 0) {
    const kickBack = room.laZhuangPot[winnerSeat];
    room.scores[winnerSeat] += kickBack;
    room.scores[room.dealer] -= kickBack;
    room.laZhuangPot[winnerSeat] = 0;
    extraNote += ` · 💥 成功「踢莊」討回 ${kickBack} 點！`;
  }

  // 整理食胡者的完整暗牌（若是自摸，先把最後一張和了牌抽出來單獨標記，其餘排序）
  const winnerStandingHand = [...room.hands[winnerSeat]];
  if (isTsumo) {
    const idx = winnerStandingHand.lastIndexOf(winTile);
    if (idx !== -1) winnerStandingHand.splice(idx, 1);
  }
  winnerStandingHand.sort((a, b) => a - b);

  const winner = room.seats[winnerSeat];
  if (winner && winner.isAI && winner.persona) {
    setSeatBubble(room, winnerSeat, winner.persona.quoteWin);
  }

  const fanLabel = rawFan > cappedFan ? `${rawFan}番（封頂${cappedFan}番）` : `${rawFan}番`;
  const headline = `🎉 ${winner.name}${winner.isAuto ? '(託管)' : ''} ${isTsumo ? '自摸食胡！' : '食胡！'}`;
  const sub = `${isTsumo ? '三家分付' : `${room.seats[fromSeat].name}出銃`} · 和了牌【${TILE_NAMES[winTile]}】 · ${fanLabel} (+${isTsumo ? fullTsumoPts : finalPts} 點)${extraNote}`;

  room.result = {
    headline,
    sub,
    winnerSeat,
    winTile,
    isTsumo,
    winnerMelds: room.melds[winnerSeat],
    winnerStandingHand,
    winnerFlowers: room.flowers[winnerSeat],
    yaku,
    totalPts: isTsumo ? fullTsumoPts : finalPts
  };

  addLog(room, `${headline} ${sub}`);
  io.to(room.id).emit('voice_announce', { text: isTsumo ? '自摸食胡！' : '食胡！', seat: winnerSeat });

  if (winnerSeat === room.dealer) {
    room.honba++;
  } else {
    room.dealer = (room.dealer + 1) % 4;
    room.honba = 0;
    if (room.dealer === 0) {
      room.roundWind++;
      if (room.roundWind >= 4) {
        room.roundWind = 0;
        room.finalTournamentSummary = buildTournamentAwards(room);
        addLog(room, '🏆 東南西北四圈「一雀」圓滿結束！已頒發本場雀神獎狀！');
      }
    }
  }
  broadcastRoom(room);
}

function buildTournamentAwards(room) {
  const ranked = room.seats.map((s, idx) => ({
    seat: idx,
    name: s ? s.name : `${WINDS[idx]}家`,
    avatarId: s ? s.avatarId : 'uncle_three',
    score: room.scores[idx],
    ...room.stats[idx]
  })).sort((a, b) => b.score - a.score);

  const topWinner = ranked[0];
  const topTsumo = [...ranked].sort((a, b) => b.tsumo - a.tsumo)[0];
  const topDealIn = [...ranked].sort((a, b) => b.dealIns - a.dealIns)[0];
  const topFan = [...ranked].sort((a, b) => b.maxFan - a.maxFan)[0];

  return {
    ranked,
    awards: [
      { badge: '🏆 雀聖總冠軍', name: topWinner.name, detail: `總積分 ${topWinner.score.toLocaleString()} 點` },
      { badge: '⚡ 自摸王', name: topTsumo.name, detail: `累計自摸 ${topTsumo.tsumo} 次` },
      { badge: '🔥 最大番王', name: topFan.name, detail: `單局最高 ${topFan.maxFan} 番` },
      { badge: '🔫 慈善王', name: topDealIn.name, detail: `累計出銃 ${topDealIn.dealIns} 次` }
    ]
  };
}

io.on('connection', (socket) => {
  socket.emit('room_list_update', getPublicRoomList());

  socket.on('get_room_list', () => {
    socket.emit('room_list_update', getPublicRoomList());
  });

  socket.on('join_room', ({ roomId, password, isPrivate, playerId, playerName, avatarId, targetSeat, asSpectator }) => {
    const cleanRoomId = String(roomId || '').trim();
    const cleanPwd = String(password || '').trim();
    const cleanAvatar = String(avatarId || 'uncle_three');
    const cleanName = String(playerName || '玩家').slice(0, 12);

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

    socket.join(cleanRoomId);

    if (asSpectator) {
      room.spectators.set(socket.id, { playerId, name: cleanName });
      socket.data = { roomId: cleanRoomId, isSpectator: true };
      addLog(room, `👀 好友【${cleanName}】進入旁觀席觀戰！`);
      broadcastRoom(room);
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
        socket.emit('room_full_spectate', { roomId: cleanRoomId });
        return;
      }
      room.seats[seatIdx] = {
        playerId,
        socketId: socket.id,
        name: cleanName || `玩家${seatIdx + 1}`,
        title: '雀館玩家',
        avatarId: cleanAvatar,
        isAI: false,
        isAuto: false,
        autoMode: 'balanced',
        autoWin: false,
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
      socket.emit('room_full_spectate', { roomId: cleanRoomId });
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
      name: cleanName || `玩家${chosenIdx + 1}`,
      title: '雀館玩家',
      avatarId: cleanAvatar,
      isAI: false,
      isAuto: false,
      autoMode: 'balanced',
      autoWin: false,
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

  socket.on('send_chat_bubble', ({ text, targetSeat, throwType }) => {
    const { roomId, seatIdx, isSpectator } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;

    if (isSpectator) {
      const spec = room.spectators.get(socket.id);
      const clean = String(text || '').slice(0, 24);
      if (spec && clean) {
        addLog(room, `💬 [觀戰彈幕] ${spec.name}：${clean}`);
        io.to(roomId).emit('spectator_danmaku', { name: spec.name, text: clean });
        broadcastRoom(room);
      }
      return;
    }

    if (seatIdx === undefined || !room.seats[seatIdx]) return;
    const sender = room.seats[seatIdx];

    if (throwType && targetSeat !== undefined && room.seats[targetSeat]) {
      const label = throwType === 'tea' ? '🍵 敬上一杯靚普洱！' : '⏰ 催促：快啲出牌啦！';
      addLog(room, `🎭 ${sender.name} 對 ${room.seats[targetSeat].name} 發送了【${label}】`);
      io.to(roomId).emit('throw_prop_fx', { fromSeat: seatIdx, toSeat: Number(targetSeat), throwType });
      broadcastRoom(room);
      return;
    }

    const clean = String(text || '').slice(0, 20);
    if (clean) {
      setSeatBubble(room, seatIdx, clean);
      addLog(room, `💬 ${sender.name}：「${clean}」`);
      io.to(roomId).emit('voice_announce', { text: clean, seat: seatIdx });
      broadcastRoom(room);
    }
  });

  socket.on('toggle_auto_play', ({ mode } = {}) => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || seatIdx === undefined) return;
    const p = room.seats[seatIdx];
    if (!p || p.isAI) return;

    if (mode && ['balanced', 'defend', 'attack'].includes(mode)) {
      p.autoMode = mode;
      p.isAuto = true;
    } else {
      p.isAuto = !p.isAuto;
    }

    const modeName = p.autoMode === 'defend' ? '穩陣防守' : p.autoMode === 'attack' ? '全力進攻' : '智能平衡';
    setSeatBubble(room, seatIdx, p.isAuto ? `🤖 託管中(${modeName})` : '🙋 已取消託管！');
    addLog(room, `🤖 ${p.name} ${p.isAuto ? `開啟【${modeName}託管】` : '取消了託管，恢復手動操作'}。`);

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
          handleDiscard(room, seatIdx, chooseAiDiscard(room, seatIdx));
        }, 450);
        return;
      } else if (room.phase === 'claim' && room.pendingClaims && room.pendingClaims.optionsBySeat.has(seatIdx)) {
        const opt = room.pendingClaims.optionsBySeat.get(seatIdx);
        const wantPonProb = p.autoMode === 'attack' ? 0.85 : p.autoMode === 'defend' ? 0.2 : 0.45;
        if (opt.ron) {
          room.pendingClaims.responses.set(seatIdx, { action: 'ron' });
        } else if (opt.pon && (opt.tile >= 31 || Math.random() < wantPonProb)) {
          room.pendingClaims.responses.set(seatIdx, { action: 'pon' });
        } else {
          room.pendingClaims.responses.set(seatIdx, { action: 'pass' });
        }
        resolvePendingClaims(room);
        return;
      }
    } else {
      if (room.phase === 'discard' && room.turn === seatIdx) {
        clearRoomTimer(room);
        room.deadline = Date.now() + 15000;
        room.timer = setTimeout(() => handleDiscard(room, seatIdx, room.hands[seatIdx].length - 1), 15000);
      }
    }

    broadcastRoom(room);
  });

  socket.on('toggle_auto_win', () => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room || seatIdx === undefined) return;
    const p = room.seats[seatIdx];
    if (!p || p.isAI) return;
    p.autoWin = !p.autoWin;
    broadcastRoom(room);
  });

  socket.on('update_rules', ({ minFan, maxFan, scoringMode }) => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    const me = room.seats[seatIdx];
    if (!me || me.playerId !== room.hostPlayerId) return;
    if ([0, 1, 3].includes(Number(minFan))) room.minFan = Number(minFan);
    if ([8, 10, 13].includes(Number(maxFan))) room.maxFan = Number(maxFan);
    if (['half', 'full'].includes(scoringMode)) room.scoringMode = scoringMode;
    addLog(room, `房主調整規矩：【${room.minFan}番起胡 · ${room.maxFan}番封頂 · ${room.scoringMode === 'full' ? '辣辣上' : '半辣上'}】`);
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
    if (['half', 'full'].includes(opts.scoringMode)) room.scoringMode = opts.scoringMode;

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
          autoMode: 'balanced',
          autoWin: false,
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

    if (action === 'pass') {
      room.passedTiles[seatIdx].add(room.pendingClaims.tile);
    }

    room.pendingClaims.responses.set(seatIdx, { action, combo });
    resolvePendingClaims(room);
  });

  socket.on('leave_room', () => {
    const { roomId, seatIdx, isSpectator } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    socket.leave(roomId);
    socket.data = {};
    if (isSpectator) {
      room.spectators.delete(socket.id);
      broadcastRoom(room);
      return;
    }
    if (seatIdx !== undefined) convertSeatToAI(room, seatIdx, '');
  });

  socket.on('disconnect', () => {
    const { roomId, seatIdx, isSpectator } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;

    if (isSpectator) {
      room.spectators.delete(socket.id);
      broadcastRoom(room);
      return;
    }

    if (!room.seats[seatIdx] || room.seats[seatIdx].isAI) return;

    const p = room.seats[seatIdx];
    p.connected = false;

    if (destroyRoomIfEmpty(room)) return;

    addLog(room, `⚠️ ${p.name} 暫時斷線（系統暫時代打，60秒未歸將由電腦接管）。`);
    transferHostIfNeeded(room);
    broadcastRoom(room);

    if (room.phase === 'discard' && room.turn === seatIdx) {
      clearRoomTimer(room);
      room.timer = setTimeout(() => {
        if (!p.connected) handleDiscard(room, seatIdx, chooseAiDiscard(room, seatIdx));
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
  console.log(`🀄 香港麻將全功能實戰館已啟動，Port: ${PORT}`);
});
