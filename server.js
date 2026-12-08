const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));

// ==================== 1. 香港麻將常數與角色庫 ====================
const TILE_NAMES = Array.from({ length: 9 }, (_, i) => `${i + 1}萬`)
  .concat(Array.from({ length: 9 }, (_, i) => `${i + 1}筒`))
  .concat(Array.from({ length: 9 }, (_, i) => `${i + 1}索`))
  .concat(['東風', '南風', '西風', '北風', '紅中', '發財', '白板'])
  .concat(['1春', '2夏', '3秋', '4冬', '1梅', '2蘭', '3菊', '4竹']);

const WINDS = ['東', '南', '西', '北'];

const AVATAR_POOL = [
  { id: 'uncle_three', name: '雀神三叔(AI)' },
  { id: 'sister_13', name: '旺角十三妹(AI)' },
  { id: 'barrister_chan', name: '中環大狀(AI)' },
  { id: 'landlady_lau', name: '九龍包租婆(AI)' },
  { id: 'young_master', name: '尖沙咀少爺(AI)' },
  { id: 'uncle_po', name: '深水埗阿伯(AI)' }
];

const rooms = new Map();
const disconnectTimers = new Map(); // playerId -> timeoutId (15秒重連寬限期)

// ==================== 2. 牌型與香港麻將番數引擎 ====================
function createFullDeck() {
  const deck = [];
  for (let t = 0; t < 34; t++) {
    for (let k = 0; k < 4; k++) deck.push(t);
  }
  for (let f = 34; f < 42; f++) deck.push(f);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function sortHand(hand) {
  return hand.sort((a, b) => a - b);
}

function getCounts(tiles) {
  const c = Array(34).fill(0);
  for (const t of tiles) if (t >= 0 && t < 34) c[t]++;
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

function isThirteenOrphans(tiles) {
  if (tiles.length !== 14) return false;
  const orphans = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  const c = getCounts(tiles);
  let hasPair = false;
  for (const o of orphans) {
    if (c[o] === 0) return false;
    if (c[o] === 2) hasPair = true;
  }
  return hasPair && tiles.every(t => orphans.includes(t));
}

function isSevenPairs(tiles) {
  if (tiles.length !== 14) return false;
  const c = getCounts(tiles);
  return c.filter(x => x === 2).length + c.filter(x => x === 4).length * 2 === 7;
}

function checkCanWin(standingHand, meldsCount) {
  if (standingHand.length + meldsCount * 3 !== 14) return false;
  if (meldsCount === 0 && (isThirteenOrphans(standingHand) || isSevenPairs(standingHand))) return true;
  const c = getCounts(standingHand);
  for (let i = 0; i < 34; i++) {
    if (c[i] >= 2) {
      c[i] -= 2;
      if (canFormMelds(c)) { c[i] += 2; return true; }
      c[i] += 2;
    }
  }
  return false;
}

function decomposeMelds(c) {
  const i = c.findIndex(x => x > 0);
  if (i === -1) return [];
  if (c[i] >= 3) {
    c[i] -= 3;
    const res = decomposeMelds(c);
    c[i] += 3;
    if (res !== null) return [{ type: 'pon', tile: i }, ...res];
  }
  if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--; c[i + 1]--; c[i + 2]--;
    const res = decomposeMelds(c);
    c[i]++; c[i + 1]++; c[i + 2]++;
    if (res !== null) return [{ type: 'chi', tile: i }, ...res];
  }
  return null;
}

function calculateHongKongFan(room, seatIdx, standingHand, isTsumo) {
  const melds = room.melds[seatIdx];
  const flowers = room.flowers[seatIdx] || [];
  const seatWindTile = 27 + ((seatIdx - room.dealer + 4) % 4);
  const roundWindTile = 27 + room.roundWind;
  const yaku = [];

  if (melds.length === 0 && isThirteenOrphans(standingHand)) {
    yaku.push({ name: '十三么（例牌）', fan: room.maxFan });
    return { totalFan: room.maxFan, yaku };
  }

  const allTiles = [...standingHand, ...melds.flatMap(m => m.realTiles || m.tiles.filter(t => t >= 0))];
  const suits = new Set(allTiles.filter(t => t < 27).map(t => Math.floor(t / 9)));
  const hasHonors = allTiles.some(t => t >= 27 && t < 34);

  if (suits.size === 0 && hasHonors) yaku.push({ name: '字一色', fan: 10 });
  else if (suits.size === 1 && !hasHonors) yaku.push({ name: '清一色', fan: 7 });
  else if (suits.size === 1 && hasHonors) yaku.push({ name: '混一色', fan: 3 });

  const isConcealed = melds.every(m => m.type === 'ankan');
  if (isConcealed && isTsumo) yaku.push({ name: '門前清自摸', fan: 1 });
  else if (isTsumo) yaku.push({ name: '自摸', fan: 1 });
  else if (isConcealed) yaku.push({ name: '門前清', fan: 1 });

  if (room.wall.length === 0) yaku.push({ name: isTsumo ? '海底撈月' : '河底撈魚', fan: 1 });

  if (flowers.length === 0) {
    yaku.push({ name: '無花', fan: 1 });
  } else {
    const seatNum = (seatIdx - room.dealer + 4) % 4;
    const seasons = flowers.filter(f => f >= 34 && f <= 37);
    const plants = flowers.filter(f => f >= 38 && f <= 41);
    if (seasons.length === 4) yaku.push({ name: '一台春花', fan: 2 });
    else seasons.forEach(f => { if ((f - 34) === seatNum) yaku.push({ name: `正花（${TILE_NAMES[f]}）`, fan: 1 }); });

    if (plants.length === 4) yaku.push({ name: '一台梅花', fan: 2 });
    else plants.forEach(f => { if ((f - 38) === seatNum) yaku.push({ name: `正花（${TILE_NAMES[f]}）`, fan: 1 }); });
  }

  let bestDecompFan = -1;
  let bestDecompYaku = [];

  if (melds.length === 0 && isSevenPairs(standingHand)) {
    bestDecompFan = 4;
    bestDecompYaku = [{ name: '七對子', fan: 4 }];
  }

  const c = getCounts(standingHand);
  for (let pair = 0; pair < 34; pair++) {
    if (c[pair] >= 2) {
      c[pair] -= 2;
      const handMelds = decomposeMelds(c);
      c[pair] += 2;
      if (handMelds !== null) {
        const subYaku = [];
        const combined = [
          ...handMelds.map(m => ({ type: m.type, tile: m.tile, concealed: true })),
          ...melds.map(m => ({ type: m.type === 'chi' ? 'chi' : 'pon', tile: m.baseTile, concealed: m.type === 'ankan' }))
        ];

        if (combined.every(m => m.type === 'chi') && pair < 27) subYaku.push({ name: '平胡', fan: 1 });
        if (combined.every(m => m.type === 'pon')) subYaku.push({ name: '對對胡', fan: 3 });

        const concealedPons = combined.filter(m => m.type === 'pon' && m.concealed).length;
        if (concealedPons === 4) subYaku.push({ name: '坎坎胡', fan: 8 });
        else if (concealedPons === 3) subYaku.push({ name: '三暗刻', fan: 2 });

        const dragons = [31, 32, 33];
        const dragonPons = dragons.filter(d => combined.some(m => m.type === 'pon' && m.tile === d));
        if (dragonPons.length === 3) subYaku.push({ name: '大三元', fan: 8 });
        else if (dragonPons.length === 2 && dragons.includes(pair)) subYaku.push({ name: '小三元', fan: 5 });
        else dragonPons.forEach(d => subYaku.push({ name: `${TILE_NAMES[d]}刻`, fan: 1 }));

        const winds = [27, 28, 29, 30];
        const windPons = winds.filter(w => combined.some(m => m.type === 'pon' && m.tile === w));
        if (windPons.length === 4) subYaku.push({ name: '大四喜', fan: 13 });
        else if (windPons.length === 3 && winds.includes(pair)) subYaku.push({ name: '小四喜', fan: 10 });
        else {
          windPons.forEach(w => {
            if (w === roundWindTile) subYaku.push({ name: `圈風（${TILE_NAMES[w]}）`, fan: 1 });
            if (w === seatWindTile) subYaku.push({ name: `門風（${TILE_NAMES[w]}）`, fan: 1 });
          });
        }

        const fSum = subYaku.reduce((s, x) => s + x.fan, 0);
        if (fSum > bestDecompFan) {
          bestDecompFan = fSum;
          bestDecompYaku = subYaku;
        }
      }
    }
  }

  const finalYaku = [...yaku, ...bestDecompYaku];
  if (finalYaku.length === 0) finalYaku.push({ name: '雞胡', fan: 0 });
  const totalFan = Math.min(room.maxFan, finalYaku.reduce((s, x) => s + x.fan, 0));
  return { totalFan, yaku: finalYaku };
}

function getFanBasePoints(fan, scoringMode) {
  const halfTable = [100, 200, 400, 800, 1600, 2400, 3200, 4800, 6400, 9600, 12800, 19200, 25600, 38400];
  if (scoringMode === 'full') return 100 * Math.pow(2, Math.min(fan, 13));
  return halfTable[Math.min(fan, halfTable.length - 1)] || 12800;
}

// ==================== 3. 房間狀態與等候室管理 ====================
function createRoom(roomId, password = '', isPrivate = false) {
  return {
    roomId,
    password,
    isPrivate,
    seats: [null, null, null, null],
    spectators: [],
    waitingList: [],
    scores: [25000, 25000, 25000, 25000],
    stats: Array.from({ length: 4 }, () => ({ wins: 0, tsumo: 0, dealIns: 0, maxFan: 0 })),
    minFan: 3,
    maxFan: 10,
    scoringMode: 'half',
    phase: 'lobby',
    roundWind: 0,
    dealer: 0,
    honba: 0,
    turn: 0,
    wall: [],
    hands: [[], [], [], []],
    rivers: [[], [], [], []],
    melds: [[], [], [], []],
    flowers: [[], [], [], []],
    lastDiscard: null,
    pendingClaims: null,
    bubbles: [null, null, null, null],
    bubbleSeq: 0,
    logs: ['歡迎來到正宗香港麻將館！'],
    result: null,
    deadline: 0,
    turnTimer: null,
    aiTimer: null
  };
}

function addLog(room, text) {
  room.logs.unshift(text);
  if (room.logs.length > 20) room.logs.length = 20;
}

function clearTimers(room) {
  if (room.turnTimer) { clearTimeout(room.turnTimer); room.turnTimer = null; }
  if (room.aiTimer) { clearTimeout(room.aiTimer); room.aiTimer = null; }
}

function getPublicRoomList() {
  const list = [];
  for (const r of rooms.values()) {
    if (r.isPrivate) continue;
    const host = r.seats.find(s => s && s.isHost) || r.seats.find(Boolean);
    const humanCount = r.seats.filter(s => s && !s.isAi).length;
    if (humanCount === 0) continue;
    const canJoinCount = r.seats.filter(s => !s || s.isAi).length;
    list.push({
      roomId: r.roomId,
      hasPassword: Boolean(r.password),
      phase: r.phase,
      hostName: host ? host.name : '雀友',
      humanCount,
      canJoinCount,
      waitingCount: r.waitingList.length
    });
  }
  return list;
}

function broadcastRoomList() {
  io.emit('room_list_update', getPublicRoomList());
}

function getSelfKanOptions(room, seatIdx) {
  const c = getCounts(room.hands[seatIdx]);
  const melds = room.melds[seatIdx];
  const opts = [];
  for (let t = 0; t < 34; t++) {
    if (c[t] === 4) opts.push({ type: 'ankan', tile: t });
    if (c[t] >= 1 && melds.some(m => m.type === 'pon' && m.baseTile === t)) {
      opts.push({ type: 'kakan', tile: t });
    }
  }
  return opts;
}

function getChiCombos(hand, tile) {
  if (tile >= 27) return [];
  const rank = tile % 9;
  const c = getCounts(hand);
  const combos = [];
  if (rank >= 2 && c[tile - 2] > 0 && c[tile - 1] > 0) combos.push([tile - 2, tile - 1]);
  if (rank >= 1 && rank <= 7 && c[tile - 1] > 0 && c[tile + 1] > 0) combos.push([tile - 1, tile + 1]);
  if (rank <= 6 && c[tile + 1] > 0 && c[tile + 2] > 0) combos.push([tile + 1, tile + 2]);
  return combos;
}

function getSharedRoomPayload(room) {
  return {
    roomId: room.roomId,
    hasPassword: Boolean(room.password),
    seats: room.seats.map(s => s ? {
      playerId: s.playerId, name: s.name, avatarId: s.avatarId,
      isAi: s.isAi, isHost: s.isHost, isAuto: s.isAuto,
      reconnecting: Boolean(s.reconnecting),
      micOn: s.micOn, camOn: s.camOn
    } : null),
    waitingList: room.waitingList.map(w => ({ playerId: w.playerId, name: w.name, avatarId: w.avatarId })),
    scores: room.scores,
    stats: room.stats,
    minFan: room.minFan,
    maxFan: room.maxFan,
    scoringMode: room.scoringMode,
    phase: room.phase,
    roundWind: room.roundWind,
    dealer: room.dealer,
    honba: room.honba,
    turn: room.turn,
    wallCount: room.wall.length,
    handCounts: room.hands.map(h => h.length),
    rivers: room.rivers,
    melds: room.melds,
    flowers: room.flowers,
    lastDiscard: room.lastDiscard,
    bubbles: room.bubbles,
    logs: room.logs,
    result: room.result,
    deadline: room.deadline
  };
}

function broadcastState(room) {
  const allHandsRevealed = room.phase === 'over' ? room.hands.map(h => [...h]) : null;
  const base = getSharedRoomPayload(room);

  room.seats.forEach((seat, idx) => {
    if (!seat || !seat.socketId) return;
    const sock = io.sockets.sockets.get(seat.socketId);
    if (!sock) return;

    const isMyTurnDiscard = room.phase === 'discard' && room.turn === idx;
    const canTsumo = isMyTurnDiscard && checkCanWin(room.hands[idx], room.melds[idx].length) &&
      calculateHongKongFan(room, idx, room.hands[idx], true).totalFan >= room.minFan;

    sock.emit('state_update', {
      ...base,
      isHost: Boolean(seat.isHost),
      isSpectator: false,
      isWaitingEntry: false,
      mySeat: idx,
      myHand: room.hands[idx],
      myIsAuto: Boolean(seat.isAuto),
      myAutoWin: Boolean(seat.autoWin),
      canTsumo,
      selfKanOptions: isMyTurnDiscard && room.wall.length > 0 ? getSelfKanOptions(room, idx) : [],
      myClaimOptions: (room.phase === 'claim' && room.pendingClaims) ? room.pendingClaims.options[idx] : null,
      allHandsRevealed
    });
  });

  room.spectators.forEach(sp => {
    const sock = io.sockets.sockets.get(sp.socketId);
    if (!sock) return;
    const isWaitingEntry = room.waitingList.some(w => w.playerId === sp.playerId);
    sock.emit('state_update', {
      ...base,
      isHost: false,
      isSpectator: true,
      isWaitingEntry,
      mySeat: 0,
      myHand: [],
      allHandsRevealed: room.hands.map(h => [...h])
    });
  });
}

// ==================== 4. 發牌、補花與出牌流程 ====================
function drawTileForSeat(room, seatIdx, isStarting = false) {
  while (room.wall.length > 0) {
    const t = room.wall.pop();
    if (t >= 34) {
      room.flowers[seatIdx].push(t);
      if (!isStarting) {
        const seatName = room.seats[seatIdx]?.name || `${WINDS[seatIdx]}位`;
        addLog(room, `${seatName} 補花【${TILE_NAMES[t]}】`);
        io.to(room.roomId).emit('voice_announce', { text: '補花' });
      }
      continue;
    }
    room.hands[seatIdx].push(t);
    return t;
  }
  return null;
}

function startNewHand(room) {
  clearTimers(room);
  room.wall = createFullDeck();
  room.hands = [[], [], [], []];
  room.rivers = [[], [], [], []];
  room.melds = [[], [], [], []];
  room.flowers = [[], [], [], []];
  room.lastDiscard = null;
  room.pendingClaims = null;
  room.result = null;
  room.phase = 'discard';

  for (let r = 0; r < 13; r++) {
    for (let s = 0; s < 4; s++) {
      drawTileForSeat(room, (room.dealer + s) % 4, true);
    }
  }
  for (let s = 0; s < 4; s++) sortHand(room.hands[s]);

  room.turn = room.dealer;
  if (drawTileForSeat(room, room.dealer, false) === null) return handleDrawGame(room);

  const dealerName = room.seats[room.dealer]?.name || `${WINDS[room.dealer]}位`;
  addLog(room, `🀄 ${WINDS[room.roundWind]}圈${WINDS[room.dealer]}局開始！莊家：${dealerName}`);
  scheduleTurn(room);
  broadcastState(room);
  broadcastRoomList();
}

function chooseSmartDiscard(room, seatIdx) {
  const hand = room.hands[seatIdx];
  const c = getCounts(hand);
  let bestIdx = hand.length - 1;
  let bestScore = -999;

  hand.forEach((t, idx) => {
    let score = 0;
    if (t >= 27) {
      score += c[t] === 1 ? 80 : c[t] === 2 ? 15 : -50;
    } else {
      const rank = t % 9;
      const hasSame = c[t] > 1;
      const hasAdj1 = (rank > 0 && c[t - 1] > 0) || (rank < 8 && c[t + 1] > 0);
      const hasAdj2 = (rank > 1 && c[t - 2] > 0) || (rank < 7 && c[t + 2] > 0);
      if (!hasSame && !hasAdj1 && !hasAdj2) score += (rank === 0 || rank === 8) ? 65 : 45;
      else if (!hasSame && !hasAdj1 && hasAdj2) score += 20;
      else score -= 30;
    }
    if (score > bestScore) { bestScore = score; bestIdx = idx; }
  });
  return bestIdx;
}

function scheduleTurn(room) {
  clearTimers(room);
  if (room.phase === 'discard') {
    const seatIdx = room.turn;
    const seat = room.seats[seatIdx];
    const isAuto = !seat || seat.isAi || seat.isAuto;
    room.deadline = Date.now() + (isAuto ? 1100 : 20000);

    if (isAuto) {
      room.aiTimer = setTimeout(() => {
        if (room.phase !== 'discard' || room.turn !== seatIdx) return;
        const canTsumo = checkCanWin(room.hands[seatIdx], room.melds[seatIdx].length) &&
          calculateHongKongFan(room, seatIdx, room.hands[seatIdx], true).totalFan >= room.minFan;
        if (canTsumo) return handleTsumoWin(room, seatIdx);
        executeDiscard(room, seatIdx, chooseSmartDiscard(room, seatIdx));
      }, 900);
    } else {
      const canTsumo = checkCanWin(room.hands[seatIdx], room.melds[seatIdx].length) &&
        calculateHongKongFan(room, seatIdx, room.hands[seatIdx], true).totalFan >= room.minFan;
      if (canTsumo && seat.autoWin) {
        room.aiTimer = setTimeout(() => handleTsumoWin(room, seatIdx), 400);
        return;
      }
      room.turnTimer = setTimeout(() => {
        if (room.phase === 'discard' && room.turn === seatIdx) {
          executeDiscard(room, seatIdx, room.hands[seatIdx].length - 1);
        }
      }, 20000);
    }
  } else if (room.phase === 'claim' && room.pendingClaims) {
    room.deadline = Date.now() + 10000;
    for (let s = 0; s < 4; s++) {
      const opt = room.pendingClaims.options[s];
      if (!opt) continue;
      const seat = room.seats[s];
      if (!seat || seat.isAi || seat.isAuto) {
        if (opt.ron) room.pendingClaims.responses[s] = { action: 'ron' };
        else if (opt.pon && (!seat || seat.isAi)) room.pendingClaims.responses[s] = { action: 'pon' };
        else room.pendingClaims.responses[s] = { action: 'pass' };
      } else if (opt.ron && seat.autoWin) {
        room.pendingClaims.responses[s] = { action: 'ron' };
      }
    }
    if (checkAllClaimsResolved(room)) return;

    room.turnTimer = setTimeout(() => {
      if (room.phase !== 'claim' || !room.pendingClaims) return;
      for (let s = 0; s < 4; s++) {
        if (room.pendingClaims.options[s] && !room.pendingClaims.responses[s]) {
          room.pendingClaims.responses[s] = { action: 'pass' };
        }
      }
      checkAllClaimsResolved(room);
    }, 10000);
  }
}

function executeDiscard(room, seatIdx, handIdx) {
  if (room.phase !== 'discard' || room.turn !== seatIdx) return;
  const hand = room.hands[seatIdx];
  if (handIdx < 0 || handIdx >= hand.length) handIdx = hand.length - 1;
  const tile = hand.splice(handIdx, 1)[0];
  sortHand(hand);
  room.rivers[seatIdx].push(tile);
  room.lastDiscard = { seat: seatIdx, tile };

  io.to(room.roomId).emit('voice_announce', { text: TILE_NAMES[tile] });

  const options = [null, null, null, null];
  let hasAnyOption = false;

  for (let offset = 1; offset <= 3; offset++) {
    const s = (seatIdx + offset) % 4;
    const testHand = [...room.hands[s], tile];
    const canRon = checkCanWin(testHand, room.melds[s].length) &&
      calculateHongKongFan(room, s, testHand, false).totalFan >= room.minFan;
    const cnt = room.hands[s].filter(x => x === tile).length;
    const canPon = cnt >= 2;
    const canKan = cnt >= 3 && room.wall.length > 0;
    const chiCombos = offset === 1 ? getChiCombos(room.hands[s], tile) : [];

    if (canRon || canPon || canKan || chiCombos.length > 0) {
      options[s] = { tile, ron: canRon, pon: canPon, kan: canKan, chiCombos };
      hasAnyOption = true;
    }
  }

  if (hasAnyOption) {
    room.phase = 'claim';
    room.pendingClaims = { fromSeat: seatIdx, tile, options, responses: {} };
    scheduleTurn(room);
    broadcastState(room);
  } else {
    advanceToNextDraw(room, (seatIdx + 1) % 4);
  }
}

function checkAllClaimsResolved(room) {
  const pc = room.pendingClaims;
  if (!pc) return false;
  for (let s = 0; s < 4; s++) {
    if (pc.options[s] && !pc.responses[s]) return false;
  }

  for (let offset = 1; offset <= 3; offset++) {
    const s = (pc.fromSeat + offset) % 4;
    if (pc.responses[s]?.action === 'ron') {
      handleRonWin(room, s, pc.fromSeat, pc.tile);
      return true;
    }
  }

  for (let offset = 1; offset <= 3; offset++) {
    const s = (pc.fromSeat + offset) % 4;
    const act = pc.responses[s]?.action;
    if (act === 'pon' || act === 'minkan') {
      room.rivers[pc.fromSeat].pop();
      const removeCnt = act === 'minkan' ? 3 : 2;
      for (let k = 0; k < removeCnt; k++) room.hands[s].splice(room.hands[s].indexOf(pc.tile), 1);
      const meldTiles = Array(removeCnt + 1).fill(pc.tile);
      room.melds[s].push({ type: act === 'minkan' ? 'kan' : 'pon', baseTile: pc.tile, tiles: meldTiles, realTiles: meldTiles });
      room.pendingClaims = null;
      room.phase = 'discard';
      room.turn = s;
      const actorName = room.seats[s]?.name || `${WINDS[s]}位`;
      io.to(room.roomId).emit('voice_announce', { text: act === 'minkan' ? '槓' : '碰' });
      addLog(room, `${actorName} ${act === 'minkan' ? '明槓' : '碰'}了【${TILE_NAMES[pc.tile]}】`);
      if (act === 'minkan' && drawTileForSeat(room, s, false) === null) return handleDrawGame(room);
      scheduleTurn(room);
      broadcastState(room);
      return true;
    }
  }

  const nextSeat = (pc.fromSeat + 1) % 4;
  if (pc.responses[nextSeat]?.action === 'chi') {
    const combo = pc.responses[nextSeat].combo;
    room.rivers[pc.fromSeat].pop();
    combo.forEach(t => room.hands[nextSeat].splice(room.hands[nextSeat].indexOf(t), 1));
    const meldTiles = [...combo, pc.tile].sort((a, b) => a - b);
    room.melds[nextSeat].push({ type: 'chi', baseTile: meldTiles[0], tiles: meldTiles, realTiles: meldTiles });
    room.pendingClaims = null;
    room.phase = 'discard';
    room.turn = nextSeat;
    const actorName = room.seats[nextSeat]?.name || `${WINDS[nextSeat]}位`;
    io.to(room.roomId).emit('voice_announce', { text: '吃' });
    addLog(room, `${actorName} 吃了【${TILE_NAMES[pc.tile]}】`);
    scheduleTurn(room);
    broadcastState(room);
    return true;
  }

  room.pendingClaims = null;
  advanceToNextDraw(room, nextSeat);
  return true;
}

function advanceToNextDraw(room, nextSeat) {
  if (room.wall.length === 0) return handleDrawGame(room);
  room.phase = 'discard';
  room.turn = nextSeat;
  if (drawTileForSeat(room, nextSeat, false) === null) return handleDrawGame(room);
  scheduleTurn(room);
  broadcastState(room);
}

function handleTsumoWin(room, winnerSeat) {
  clearTimers(room);
  const standing = [...room.hands[winnerSeat]];
  const winTile = standing.pop();
  const { totalFan, yaku } = calculateHongKongFan(room, winnerSeat, [...standing, winTile], true);
  const eachPay = Math.round(getFanBasePoints(totalFan, room.scoringMode) / 2);

  for (let s = 0; s < 4; s++) {
    room.scores[s] += s === winnerSeat ? eachPay * 3 : -eachPay;
  }

  room.stats[winnerSeat].wins++;
  room.stats[winnerSeat].tsumo++;
  room.stats[winnerSeat].maxFan = Math.max(room.stats[winnerSeat].maxFan, totalFan);

  const winnerName = room.seats[winnerSeat]?.name || `${WINDS[winnerSeat]}位`;
  room.phase = 'over';
  room.result = {
    headline: `🎉 ${winnerName} 自摸食胡（${totalFan} 番）！`,
    sub: `三家各付 ${eachPay.toLocaleString()} 點（共收 ${(eachPay * 3).toLocaleString()} 點）`,
    winnerSeat,
    winTile,
    winnerStandingHand: standing,
    winnerMelds: room.melds[winnerSeat],
    yaku
  };
  io.to(room.roomId).emit('voice_announce', { text: `自摸！${totalFan}番` });
  addLog(room, room.result.headline);
  advanceDealerAfterRound(room, winnerSeat === room.dealer);
  broadcastState(room);
  broadcastRoomList();
}

function handleRonWin(room, winnerSeat, loserSeat, winTile) {
  clearTimers(room);
  const standing = [...room.hands[winnerSeat]];
  const { totalFan, yaku } = calculateHongKongFan(room, winnerSeat, [...standing, winTile], false);
  const payPts = getFanBasePoints(totalFan, room.scoringMode);

  room.scores[winnerSeat] += payPts;
  room.scores[loserSeat] -= payPts;
  room.stats[winnerSeat].wins++;
  room.stats[loserSeat].dealIns++;
  room.stats[winnerSeat].maxFan = Math.max(room.stats[winnerSeat].maxFan, totalFan);

  const winnerName = room.seats[winnerSeat]?.name || `${WINDS[winnerSeat]}位`;
  const loserName = room.seats[loserSeat]?.name || `${WINDS[loserSeat]}位`;
  room.phase = 'over';
  room.result = {
    headline: `🔥 ${winnerName} 食胡（${totalFan} 番）！`,
    sub: `${loserName} 出銃包賠 ${payPts.toLocaleString()} 點`,
    winnerSeat,
    winTile,
    winnerStandingHand: standing,
    winnerMelds: room.melds[winnerSeat],
    yaku
  };
  io.to(room.roomId).emit('voice_announce', { text: `食胡！${totalFan}番` });
  addLog(room, room.result.headline);
  advanceDealerAfterRound(room, winnerSeat === room.dealer);
  broadcastState(room);
  broadcastRoomList();
}

function handleDrawGame(room) {
  clearTimers(room);
  room.phase = 'over';
  room.result = {
    headline: '🌊 海底流局（和局）',
    sub: '牌山已摸完，莊家連莊繼續下一局',
    yaku: []
  };
  io.to(room.roomId).emit('voice_announce', { text: '流局' });
  addLog(room, '🌊 本局海底流局，莊家連莊');
  room.honba++;
  broadcastState(room);
  broadcastRoomList();
}

function advanceDealerAfterRound(room, dealerWon) {
  if (dealerWon) {
    room.honba++;
  } else {
    room.honba = 0;
    room.dealer = (room.dealer + 1) % 4;
    if (room.dealer === 0) room.roundWind = (room.roundWind + 1) % 4;
  }
}

function seatPlayerIntoSlot(room, seatIdx, playerObj) {
  const oldSeat = room.seats[seatIdx];
  const hasHostAlready = room.seats.some((s, i) => i !== seatIdx && s && !s.isAi && s.isHost);

  room.seats[seatIdx] = {
    playerId: playerObj.playerId,
    socketId: playerObj.socketId,
    name: playerObj.name,
    avatarId: playerObj.avatarId || oldSeat?.avatarId || 'uncle_three',
    isAi: false,
    isHost: oldSeat ? oldSeat.isHost : !hasHostAlready,
    isAuto: false,
    autoWin: false,
    reconnecting: false,
    micOn: false,
    camOn: false
  };

  room.spectators = room.spectators.filter(sp => sp.playerId !== playerObj.playerId);
  room.waitingList = room.waitingList.filter(w => w.playerId !== playerObj.playerId);
  addLog(room, `👋 ${playerObj.name} 入座【${WINDS[seatIdx]}】位`);
  if (room.phase === 'discard' && room.turn === seatIdx) scheduleTurn(room);
}

// 真正執行離開房間清理（主動按離開按鈕，或重整超過15秒未重連）
function finalizePlayerLeave(roomId, playerId) {
  const room = rooms.get(roomId);
  if (!room) return;
  io.to(roomId).emit('rtc_peer_left', { playerId });
  room.spectators = room.spectators.filter(sp => sp.playerId !== playerId);
  room.waitingList = room.waitingList.filter(w => w.playerId !== playerId);

  const mySeat = room.seats.findIndex(s => s && s.playerId === playerId);
  if (mySeat !== -1) {
    const leaving = room.seats[mySeat];
    room.seats[mySeat] = room.phase === 'lobby' ? null : {
      ...leaving, socketId: null, isAi: true, isAuto: true, reconnecting: false, micOn: false, camOn: false, name: `${leaving.name}(代打)`
    };
    if (leaving.isHost) {
      const nextHuman = room.seats.find(s => s && !s.isAi);
      if (nextHuman) nextHuman.isHost = true;
    }
    if (room.seats.filter(s => s && !s.isAi).length === 0 && room.spectators.length === 0) {
      clearTimers(room);
      rooms.delete(room.roomId);
    } else {
      if (room.phase === 'discard' && room.turn === mySeat) scheduleTurn(room);
      broadcastState(room);
    }
  } else {
    broadcastState(room);
  }
  broadcastRoomList();
}

// ==================== 5. Socket.IO 即時連線、斷線重連與 WebRTC 信令 ====================
io.on('connection', (socket) => {
  socket.emit('room_list_update', getPublicRoomList());

  socket.on('get_room_list', () => socket.emit('room_list_update', getPublicRoomList()));

  socket.on('join_room', ({ roomId, password, isPrivate, playerId, playerName, avatarId, asSpectator, requestWait, isReconnect }) => {
    if (!/^\d{6}$/.test(roomId)) return socket.emit('error_msg', '房號必須為 6 位數字');

    let room = rooms.get(roomId);
    if (!room) {
      if (isReconnect) return socket.emit('reconnect_expired');
      room = createRoom(roomId, password || '', Boolean(isPrivate));
      rooms.set(roomId, room);
    } else if (!isReconnect && room.password && room.password !== (password || '')) {
      return socket.emit('error_msg', '房間密碼錯誤！');
    }

    // 取消斷線寬限期倒數（重新載入成功連回）
    if (disconnectTimers.has(playerId)) {
      clearTimeout(disconnectTimers.get(playerId));
      disconnectTimers.delete(playerId);
    }

    socket.join(roomId);
    socket.roomId = roomId;
    socket.playerId = playerId;

    // 檢查是否原本就坐在牌桌上（重新載入秒速恢復原位）
    let existingSeatIdx = room.seats.findIndex(s => s && s.playerId === playerId);
    if (existingSeatIdx !== -1) {
      const seat = room.seats[existingSeatIdx];
      seat.socketId = socket.id;
      seat.reconnecting = false;
      if (playerName) seat.name = playerName;
      if (avatarId) seat.avatarId = avatarId;
      broadcastState(room);
      return broadcastRoomList();
    }

    if (asSpectator || requestWait) {
      room.spectators = room.spectators.filter(sp => sp.playerId !== playerId);
      room.spectators.push({ playerId, socketId: socket.id, name: playerName, avatarId });
      if (requestWait) {
        room.waitingList = room.waitingList.filter(w => w.playerId !== playerId);
        room.waitingList.push({ playerId, socketId: socket.id, name: playerName, avatarId });
        addLog(room, `🔔 ${playerName} 正在等候室排隊等待入座`);
      }
      broadcastState(room);
      return broadcastRoomList();
    }

    let seatIdx = room.seats.findIndex(s => s === null);
    if (seatIdx === -1) seatIdx = room.seats.findIndex(s => s && s.isAi);

    if (seatIdx === -1) {
      room.spectators = room.spectators.filter(sp => sp.playerId !== playerId);
      room.spectators.push({ playerId, socketId: socket.id, name: playerName, avatarId });
      room.waitingList = room.waitingList.filter(w => w.playerId !== playerId);
      room.waitingList.push({ playerId, socketId: socket.id, name: playerName, avatarId });
      addLog(room, `🔔 牌桌已滿，${playerName} 已進入等候室等待房主安排`);
      broadcastState(room);
      return broadcastRoomList();
    }

    seatPlayerIntoSlot(room, seatIdx, { playerId, socketId: socket.id, name: playerName, avatarId });
    broadcastState(room);
    broadcastRoomList();
  });

  socket.on('request_seat_wait', ({ playerName, avatarId } = {}) => {
    const room = rooms.get(socket.roomId);
    if (!room || room.seats.some(s => s && s.playerId === socket.playerId)) return;
    if (room.waitingList.some(w => w.playerId === socket.playerId)) return;

    const sp = room.spectators.find(x => x.playerId === socket.playerId);
    const name = playerName || sp?.name || '雀友';
    room.waitingList.push({ playerId: socket.playerId, socketId: socket.id, name, avatarId: avatarId || sp?.avatarId || 'uncle_three' });
    addLog(room, `🙋 ${name} 舉手申請入座，等待房主確認`);
    broadcastState(room);
    broadcastRoomList();
  });

  socket.on('approve_waiting_player', ({ targetPlayerId }) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat === -1 || !room.seats[mySeat].isHost) return socket.emit('error_msg', '只有房主可以允許入座！');

    const waiter = room.waitingList.find(w => w.playerId === targetPlayerId);
    if (!waiter) return;

    let openSeat = room.seats.findIndex(s => s === null);
    if (openSeat === -1) openSeat = room.seats.findIndex(s => s && s.isAi);
    if (openSeat === -1) return socket.emit('error_msg', '目前 4 個座位皆為真人，無法安排入座！');

    seatPlayerIntoSlot(room, openSeat, waiter);
    io.to(waiter.socketId).emit('rtc_peer_ready', { playerId: waiter.playerId });
    broadcastState(room);
    broadcastRoomList();
  });

  socket.on('dismiss_waiting_player', ({ targetPlayerId }) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat === -1 || !room.seats[mySeat].isHost) return;
    room.waitingList = room.waitingList.filter(w => w.playerId !== targetPlayerId);
    broadcastState(room);
    broadcastRoomList();
  });

  socket.on('fill_ai_and_start', ({ minFan, maxFan, scoringMode } = {}) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat === -1 || !room.seats[mySeat].isHost) return socket.emit('error_msg', '只有房主可以開局！');

    if (typeof minFan === 'number') room.minFan = minFan;
    if (typeof maxFan === 'number') room.maxFan = maxFan;
    if (scoringMode) room.scoringMode = scoringMode;

    const usedAvatars = new Set(room.seats.filter(Boolean).map(s => s.avatarId));
    const availablePool = AVATAR_POOL.filter(a => !usedAvatars.has(a.id));

    for (let i = 0; i < 4; i++) {
      if (!room.seats[i]) {
        const pick = availablePool.length > 0
          ? availablePool.splice(Math.floor(Math.random() * availablePool.length), 1)[0]
          : AVATAR_POOL[i % AVATAR_POOL.length];
        room.seats[i] = {
          playerId: `ai_bot_${i}_${Date.now()}`,
          socketId: null,
          name: pick.name,
          avatarId: pick.id,
          isAi: true,
          isHost: false,
          isAuto: true,
          autoWin: true,
          micOn: false,
          camOn: false
        };
      }
    }
    startNewHand(room);
  });

  socket.on('kick_ai', ({ targetSeat } = {}) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat === -1 || !room.seats[mySeat].isHost) return socket.emit('error_msg', '只有房主可以踢出 AI！');

    const kicked = [];
    if (typeof targetSeat === 'number' && room.seats[targetSeat]?.isAi) {
      kicked.push(room.seats[targetSeat].name);
      room.seats[targetSeat] = null;
    } else {
      for (let i = 0; i < 4; i++) {
        if (room.seats[i]?.isAi) {
          kicked.push(room.seats[i].name);
          room.seats[i] = null;
        }
      }
    }
    if (kicked.length > 0) {
      addLog(room, `🚫 房主移除了 ${kicked.join('、')}`);
      broadcastState(room);
      broadcastRoomList();
    }
  });

  socket.on('update_rules', ({ minFan, maxFan, scoringMode }) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat === -1 || !room.seats[mySeat].isHost) return;
    room.minFan = minFan;
    room.maxFan = maxFan;
    room.scoringMode = scoringMode;
    broadcastState(room);
  });

  socket.on('discard_tile', ({ index }) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat !== -1) executeDiscard(room, mySeat, index);
  });

  socket.on('declare_tsumo', () => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat === room.turn && room.phase === 'discard' && checkCanWin(room.hands[mySeat], room.melds[mySeat].length)) {
      handleTsumoWin(room, mySeat);
    }
  });

  socket.on('declare_self_kan', ({ type, tile }) => {
    const room = rooms.get(socket.roomId);
    if (!room || room.phase !== 'discard') return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat !== room.turn || room.wall.length === 0) return;

    if (type === 'ankan' && room.hands[mySeat].filter(x => x === tile).length === 4) {
      for (let k = 0; k < 4; k++) room.hands[mySeat].splice(room.hands[mySeat].indexOf(tile), 1);
      room.melds[mySeat].push({ type: 'ankan', baseTile: tile, tiles: [-1, -1, -1, tile], realTiles: [tile, tile, tile, tile] });
      io.to(room.roomId).emit('voice_announce', { text: '暗槓' });
      if (drawTileForSeat(room, mySeat, false) === null) return handleDrawGame(room);
      scheduleTurn(room);
      broadcastState(room);
    } else if (type === 'kakan') {
      const ponMeld = room.melds[mySeat].find(m => m.type === 'pon' && m.baseTile === tile);
      const idx = room.hands[mySeat].indexOf(tile);
      if (ponMeld && idx !== -1) {
        room.hands[mySeat].splice(idx, 1);
        ponMeld.type = 'kan';
        ponMeld.tiles = [tile, tile, tile, tile];
        ponMeld.realTiles = [tile, tile, tile, tile];
        io.to(room.roomId).emit('voice_announce', { text: '加槓' });
        if (drawTileForSeat(room, mySeat, false) === null) return handleDrawGame(room);
        scheduleTurn(room);
        broadcastState(room);
      }
    }
  });

  socket.on('claim_response', ({ action, combo }) => {
    const room = rooms.get(socket.roomId);
    if (!room || room.phase !== 'claim' || !room.pendingClaims) return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat === -1 || !room.pendingClaims.options[mySeat]) return;
    room.pendingClaims.responses[mySeat] = { action, combo };
    checkAllClaimsResolved(room);
  });

  socket.on('toggle_auto_play', () => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat === -1) return;
    room.seats[mySeat].isAuto = !room.seats[mySeat].isAuto;
    if (room.phase === 'discard' && room.turn === mySeat) scheduleTurn(room);
    broadcastState(room);
  });

  socket.on('toggle_auto_win', () => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat === -1) return;
    room.seats[mySeat].autoWin = !room.seats[mySeat].autoWin;
    broadcastState(room);
  });

  socket.on('send_chat_bubble', ({ text }) => {
    const room = rooms.get(socket.roomId);
    if (!room || !text) return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat === -1) {
      const sp = room.spectators.find(x => x.socketId === socket.id);
      if (sp) io.to(room.roomId).emit('spectator_danmaku', { name: sp.name, text: String(text).slice(0, 20) });
      return;
    }
    room.bubbleSeq++;
    room.bubbles[mySeat] = { id: room.bubbleSeq, text: String(text).slice(0, 18) };
    broadcastState(room);
  });

  // WebRTC 信令轉發
  socket.on('rtc_request_peers', () => {
    if (socket.roomId) socket.to(socket.roomId).emit('rtc_peer_ready', { playerId: socket.playerId });
  });

  socket.on('rtc_signal', ({ targetPlayerId, signal }) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const targetSocketId = room.seats.find(s => s && s.playerId === targetPlayerId)?.socketId
      || room.spectators.find(sp => sp.playerId === targetPlayerId)?.socketId;
    if (targetSocketId) io.to(targetSocketId).emit('rtc_signal', { fromPlayerId: socket.playerId, signal });
  });

  socket.on('rtc_media_status', ({ micOn, camOn }) => {
    const room = rooms.get(socket.roomId);
    if (!room) return;
    const mySeat = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (mySeat !== -1) {
      room.seats[mySeat].micOn = Boolean(micOn);
      room.seats[mySeat].camOn = Boolean(camOn);
      broadcastState(room);
    }
  });

  // 主動按「離開牌桌」：立即退房不保留
  socket.on('leave_room', () => {
    const { roomId, playerId } = socket;
    if (!roomId || !playerId) return;
    if (disconnectTimers.has(playerId)) {
      clearTimeout(disconnectTimers.get(playerId));
      disconnectTimers.delete(playerId);
    }
    socket.leave(roomId);
    socket.roomId = null;
    finalizePlayerLeave(roomId, playerId);
  });

  // 重新載入或網路短暫斷開：保留座位 15 秒等待重連，不算離開房間
  socket.on('disconnect', () => {
    const { roomId, playerId } = socket;
    if (!roomId || !playerId) return;
    const room = rooms.get(roomId);
    if (!room) return;

    const seat = room.seats.find(s => s && s.playerId === playerId);
    if (seat) {
      seat.reconnecting = true;
      seat.camOn = false;
      seat.micOn = false;
      broadcastState(room);
    }

    if (disconnectTimers.has(playerId)) clearTimeout(disconnectTimers.get(playerId));
    const timer = setTimeout(() => {
      disconnectTimers.delete(playerId);
      finalizePlayerLeave(roomId, playerId);
    }, 15000);
    disconnectTimers.set(playerId, timer);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🀄 香港麻將館已啟動：http://localhost:${PORT}`));
