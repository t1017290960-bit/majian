const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const WINDS = ['東', '南', '西', '北'];
// 0-8:萬, 9-17:筒, 18-26:索, 27-30:東南西北, 31-33:中發白, 34-37:春夏秋冬, 38-41:梅蘭菊竹
const TILE_NAMES = Array.from({ length: 9 }, (_, i) => (i + 1) + '萬')
  .concat(Array.from({ length: 9 }, (_, i) => (i + 1) + '筒'))
  .concat(Array.from({ length: 9 }, (_, i) => (i + 1) + '索'))
  .concat(['東風', '南風', '西風', '北風', '紅中', '發財', '白板'])
  .concat(['🌸春(1)', '☀️夏(2)', '🍁秋(3)', '❄️冬(4)', '🌺梅(1)', '🌿蘭(2)', '🌼菊(3)', '🎍竹(4)']);

const isFlower = (t) => t >= 34 && t <= 41;
const rooms = new Map();

// ==================== 1. 香港麻將牌型與算番引擎 ====================
function getCounts(arr) {
  const c = Array(34).fill(0);
  for (const t of arr) if (t < 34) c[t]++;
  return c;
}

// 遞迴拆解面子，回傳所有可能的拆解方式（用來精準判斷平胡 vs 碰碰胡）
function findAllDecompositions(c, currentMelds = []) {
  const i = c.findIndex(x => x > 0);
  if (i === -1) return [currentMelds];
  const results = [];

  if (c[i] >= 3) {
    c[i] -= 3;
    results.push(...findAllDecompositions(c, [...currentMelds, { type: 'triplet', tile: i }]));
    c[i] += 3;
  }
  if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--; c[i + 1]--; c[i + 2]--;
    results.push(...findAllDecompositions(c, [...currentMelds, { type: 'sequence', tile: i }]));
    c[i]++; c[i + 1]++; c[i + 2]++;
  }
  return results;
}

function checkBasicStructure(handArr, meldsArr) {
  if (handArr.length + meldsArr.length * 3 !== 14) return false;
  const c = getCounts(handArr);
  for (let i = 0; i < 34; i++) {
    if (c[i] >= 2) {
      c[i] -= 2;
      const decomps = findAllDecompositions(c);
      c[i] += 2;
      if (decomps.length > 0) return true;
    }
  }
  return false;
}

// 香港麻將完整計番器（同時驗證是否達到房間設定的 minFan 起胡門檻）
function evaluateHKYaku(room, seat, winTile, isTsumo, isRinshan = false, isChankan = false) {
  const hand = [...room.hands[seat]];
  if (!isTsumo) hand.push(winTile);
  if (!checkBasicStructure(hand, room.melds[seat])) return null;

  const melds = room.melds[seat];
  const flowers = room.flowers[seat];
  const allTiles = [...hand, ...melds.flatMap(m => m.tiles)];
  const isMenzen = melds.every(m => m.type === 'ankan');
  const seatWind = (seat - room.dealer + 4) % 4; // 0:東(1), 1:南(2), 2:西(3), 3:北(4)
  const yaku = [];

  // 1. 花牌番數
  if (flowers.length === 0) {
    yaku.push({ name: '無花', fan: 1 });
  } else if (flowers.length === 8) {
    yaku.push({ name: '八仙過海（滿貫）', fan: room.maxFan });
  } else {
    const hasAllSeasons = [34, 35, 36, 37].every(f => flowers.includes(f));
    const hasAllPlants = [38, 39, 40, 41].every(f => flowers.includes(f));
    if (hasAllSeasons) yaku.push({ name: '一台花（春夏秋冬）', fan: 2 });
    if (hasAllPlants) yaku.push({ name: '一台花（梅蘭菊竹）', fan: 2 });

    // 正花：1號位(東)對應春(34)/梅(38)，2號位(南)對應夏(35)/蘭(39)...
    const seasonTile = 34 + seatWind;
    const plantTile = 38 + seatWind;
    if (!hasAllSeasons && flowers.includes(seasonTile)) {
      yaku.push({ name: `正花（${TILE_NAMES[seasonTile]}）`, fan: 1 });
    }
    if (!hasAllPlants && flowers.includes(plantTile)) {
      yaku.push({ name: `正花（${TILE_NAMES[plantTile]}）`, fan: 1 });
    }
  }

  // 2. 門清與自摸
  if (isMenzen) yaku.push({ name: '門前清', fan: 1 });
  if (isTsumo) yaku.push({ name: '自摸', fan: 1 });
  if (isRinshan) yaku.push({ name: '槓上開花', fan: 1 });
  if (isChankan) yaku.push({ name: '搶槓胡', fan: 1 });
  if (room.wall.length === 0) yaku.push({ name: isTsumo ? '海底撈月' : '河底撈魚', fan: 1 });

  // 3. 拆解面子判斷平胡、碰碰胡
  const c = getCounts(hand);
  let bestDecomp = null;
  for (let i = 0; i < 34; i++) {
    if (c[i] >= 2) {
      c[i] -= 2;
      const decomps = findAllDecompositions(c);
      c[i] += 2;
      if (decomps.length > 0) {
        bestDecomp = decomps[0];
        // 優先找全順子或全刻子
        for (const d of decomps) {
          if (d.every(m => m.type === 'triplet') || d.every(m => m.type === 'sequence')) {
            bestDecomp = d;
            break;
          }
        }
        break;
      }
    }
  }

  const allMeldsCount = bestDecomp.length + melds.length;
  const isAllSequences = melds.every(m => m.type === 'chi') && bestDecomp.every(m => m.type === 'sequence');
  const isAllTriplets = melds.every(m => m.type !== 'chi') && bestDecomp.every(m => m.type === 'triplet');

  if (isAllSequences && allMeldsCount === 4) yaku.push({ name: '平胡', fan: 1 });
  if (isAllTriplets && allMeldsCount === 4) yaku.push({ name: '對對胡（碰碰胡）', fan: 3 });

  // 4. 番子（三元牌、圈風、門風）
  const cAll = getCounts(allTiles);
  if (cAll[31] >= 3) yaku.push({ name: '紅中', fan: 1 });
  if (cAll[32] >= 3) yaku.push({ name: '發財', fan: 1 });
  if (cAll[33] >= 3) yaku.push({ name: '白板', fan: 1 });

  // 大三元 / 小三元加計
  const dragonTriplets = [31, 32, 33].filter(d => cAll[d] >= 3).length;
  const dragonPairs = [31, 32, 33].filter(d => cAll[d] === 2).length;
  if (dragonTriplets === 3) yaku.push({ name: '大三元', fan: 5 });
  else if (dragonTriplets === 2 && dragonPairs === 1) yaku.push({ name: '小三元', fan: 3 });

  if (cAll[27 + room.roundWind] >= 3) yaku.push({ name: `圈風牌（${WINDS[room.roundWind]}）`, fan: 1 });
  if (cAll[27 + seatWind] >= 3) yaku.push({ name: `門風牌（${WINDS[seatWind]}）`, fan: 1 });

  // 5. 花色（混一色、清一色、字一色、花么九）
  const suits = new Set(allTiles.filter(t => t < 27).map(t => Math.floor(t / 9)));
  const hasHonors = allTiles.some(t => t >= 27);
  if (suits.size === 0 && hasHonors) {
    yaku.push({ name: '字一色', fan: 10 });
  } else if (suits.size === 1) {
    yaku.push({ name: hasHonors ? '混一色' : '清一色', fan: hasHonors ? 3 : 7 });
  }

  if (allTiles.every(t => t >= 27 || t % 9 === 0 || t % 9 === 8) && suits.size > 0) {
    yaku.push({ name: '花么九（混老頭）', fan: 4 });
  }

  let totalFan = yaku.reduce((sum, item) => sum + item.fan, 0);
  if (totalFan === 0) yaku.push({ name: '雞胡', fan: 0 });

  // 檢查是否符合起胡番數要求
  if (totalFan < room.minFan) return null;

  // 封頂限制
  const cappedFan = Math.min(totalFan, room.maxFan);
  // 香港麻將辣數計分（0番=4底, 1番=8底, 2番=16底, 3番=32底, 4番=64底...）
  const baseUnit = 100;
  const totalPts = baseUnit * Math.pow(2, Math.min(cappedFan + 2, 10));

  return { yaku, totalFan, cappedFan, totalPts };
}

function canWinWithMinFan(room, seat, handArr, winTile, isTsumo) {
  const tempRoom = { ...room, hands: room.hands.map((h, i) => i === seat ? [...handArr] : h) };
  return evaluateHKYaku(tempRoom, seat, winTile, isTsumo, room.isRinshanTurn, false) !== null;
}

function getSelfKans(hand, melds, wallLen) {
  if (wallLen <= 0) return [];
  const c = getCounts(hand);
  const kans = [];
  for (let i = 0; i < 34; i++) {
    if (c[i] === 4) kans.push({ type: 'ankan', tile: i, name: TILE_NAMES[i] });
  }
  for (const m of melds) {
    if (m.type === 'pon' && c[m.tiles[0]] >= 1) {
      kans.push({ type: 'kakan', tile: m.tiles[0], name: TILE_NAMES[m.tiles[0]] });
    }
  }
  return kans;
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

// ==================== 2. 房間狀態與補花處理 ====================
function createRoom(roomId) {
  return {
    id: roomId,
    minFan: 3, // 預設香港主流「三番起胡」，可設為 0, 1, 3
    maxFan: 10, // 預設十番封頂（可設為 8, 10, 13）
    seats: [null, null, null, null],
    scores: [25000, 25000, 25000, 25000],
    dealer: 0,
    roundWind: 0,
    wall: [],
    hands: [[], [], [], []],
    flowers: [[], [], [], []], // 各家已補出的花牌
    melds: [[], [], [], []],
    rivers: [[], [], [], []],
    turn: 0,
    phase: 'lobby',
    drawnTile: null,
    isRinshanTurn: false,
    lastDiscard: null,
    pendingClaims: null,
    result: null,
    logs: [],
    timer: null,
    deadline: 0
  };
}

function addLog(room, msg) {
  room.logs.unshift(msg);
  if (room.logs.length > 30) room.logs.pop();
}

// 從牌牆摸一張非花牌（若摸到花牌則自動亮花並繼續從牌尾補摸）
function drawTileWithFlowerReplace(room, seat, announce = true) {
  while (room.wall.length > 0) {
    const t = room.wall.pop();
    if (isFlower(t)) {
      room.flowers[seat].push(t);
      room.flowers[seat].sort((a, b) => a - b);
      if (announce) {
        addLog(room, `🌺 ${room.seats[seat].name} 摸到花牌【${TILE_NAMES[t]}】，自動補牌！`);
      }
    } else {
      return t;
    }
  }
  return null; // 牌牆摸乾導致流局
}

function sanitizeStateForSeat(room, mySeat) {
  const isOver = room.phase === 'over';
  const isMyDiscard = (room.phase === 'discard' && room.turn === mySeat && mySeat >= 0);

  return {
    roomId: room.id,
    minFan: room.minFan,
    maxFan: room.maxFan,
    mySeat,
    seats: room.seats.map((s, idx) => s ? {
      seat: idx, name: s.name, isAI: s.isAI, connected: s.connected
    } : null),
    scores: room.scores,
    dealer: room.dealer,
    roundWind: room.roundWind,
    wallCount: room.wall.length,
    myHand: mySeat >= 0 ? room.hands[mySeat] : [],
    revealedHands: isOver ? room.hands : null,
    handCounts: room.hands.map(h => h.length),
    flowers: room.flowers,
    melds: room.melds.map((seatMelds, sIdx) => seatMelds.map(m => ({
      type: m.type,
      tiles: (m.type === 'ankan' && sIdx !== mySeat && !isOver) ? [-1, -1, -1, -1] : m.tiles
    }))),
    rivers: room.rivers,
    turn: room.turn,
    phase: room.phase,
    drawnTile: isMyDiscard ? room.drawnTile : null,
    canTsumo: isMyDiscard ? canWinWithMinFan(room, mySeat, room.hands[mySeat], room.drawnTile, true) : false,
    selfKans: isMyDiscard ? getSelfKans(room.hands[mySeat], room.melds[mySeat], room.wall.length) : [],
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

// ==================== 3. 開局、出牌與流局處理 ====================
function startRound(room) {
  clearRoomTimer(room);
  // 建立 144 張香港麻將牌組（0~33 各4張 + 34~41 花牌各1張）
  const deck = [];
  for (let i = 0; i < 34; i++) for (let j = 0; j < 4; j++) deck.push(i);
  for (let f = 34; f <= 41; f++) deck.push(f);

  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  room.hands = [[], [], [], []];
  room.flowers = [[], [], [], []];
  room.melds = [[], [], [], []];
  room.rivers = [[], [], [], []];
  room.wall = deck;
  room.lastDiscard = null;
  room.pendingClaims = null;
  room.result = null;

  // 配發 13 張初始手牌（遇到花牌直接補牌）
  for (let r = 0; r < 13; r++) {
    for (let p = 0; p < 4; p++) {
      const tile = drawTileWithFlowerReplace(room, p, false);
      room.hands[p].push(tile);
    }
  }
  room.hands.forEach(h => h.sort((a, b) => a - b));

  const totalStartFlowers = room.flowers.reduce((s, arr) => s + arr.length, 0);
  addLog(room, `【${WINDS[room.roundWind]}圈${WINDS[room.dealer]}局】開局（${room.minFan}番起胡），開門共補出 ${totalStartFlowers} 張花牌！`);
  beginTurn(room, room.dealer, false);
}

// 香港麻將流局處理：無人賠付，莊家連莊（門風與圈風不變）
function handleDrawGame(room) {
  clearRoomTimer(room);
  room.phase = 'over';
  room.pendingClaims = null;
  const dealerName = room.seats[room.dealer]?.name || '莊家';
  room.result = {
    headline: '🀄 荒牌流局！',
    sub: `牌牆 144 張已全部摸完，無人食胡。依香港牌規矩，本局無人賠付，由【${dealerName}】連莊。`,
    yaku: [],
    totalPts: 0
  };
  addLog(room, `牌牆已摸完，本局流局！由 ${dealerName} 繼續連莊。`);
  broadcastRoom(room);
}

function beginTurn(room, seat, isRinshan = false) {
  clearRoomTimer(room);
  room.turn = seat;
  room.phase = 'discard';
  room.pendingClaims = null;
  room.isRinshanTurn = isRinshan;

  const tile = drawTileWithFlowerReplace(room, seat, true);
  if (tile === null) {
    handleDrawGame(room);
    return;
  }

  room.hands[seat].push(tile);
  room.drawnTile = tile;

  const player = room.seats[seat];
  const isAiOrOffline = player.isAI || !player.connected;

  if (isAiOrOffline) {
    room.deadline = 0;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
      if (canWinWithMinFan(room, seat, room.hands[seat], tile, true)) {
        finishWin(room, seat, seat, tile, true, isRinshan, false);
        return;
      }
      const kans = getSelfKans(room.hands[seat], room.melds[seat], room.wall.length);
      if (kans.length > 0 && room.wall.length > 4) {
        executeSelfKan(room, seat, kans[0]);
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

function executeSelfKan(room, seat, kanObj) {
  if (room.phase !== 'discard' || room.turn !== seat) return;
  const validKans = getSelfKans(room.hands[seat], room.melds[seat], room.wall.length);
  const found = validKans.find(k => k.type === kanObj.type && k.tile === kanObj.tile);
  if (!found) return;

  clearRoomTimer(room);

  if (found.type === 'ankan') {
    room.hands[seat] = room.hands[seat].filter(t => t !== found.tile);
    room.hands[seat].sort((a, b) => a - b);
    room.melds[seat].push({ type: 'ankan', tiles: [found.tile, found.tile, found.tile, found.tile] });
    addLog(room, `${room.seats[seat].name} 宣告暗槓【${TILE_NAMES[found.tile]}】！`);
    beginTurn(room, seat, true);
  } else {
    const idx = room.hands[seat].indexOf(found.tile);
    room.hands[seat].splice(idx, 1);
    room.hands[seat].sort((a, b) => a - b);
    const ponMeld = room.melds[seat].find(m => m.type === 'pon' && m.tiles[0] === found.tile);
    ponMeld.type = 'minkan';
    ponMeld.tiles.push(found.tile);
    addLog(room, `${room.seats[seat].name} 宣告加槓【${TILE_NAMES[found.tile]}】！`);

    // 檢查他家能否搶槓胡（同樣需符合 minFan 起胡番數）
    const optionsBySeat = new Map();
    for (let offset = 1; offset <= 3; offset++) {
      const s = (seat + offset) % 4;
      const canRon = canWinWithMinFan(room, s, [...room.hands[s], found.tile], found.tile, false);
      if (canRon) {
        const p = room.seats[s];
        if (p.isAI || !p.connected) {
          finishWin(room, s, seat, found.tile, false, false, true);
          return;
        } else {
          optionsBySeat.set(s, { fromSeat: seat, tile: found.tile, ron: true, pon: false, kan: false, chiCombos: [], isChankan: true });
        }
      }
    }

    if (optionsBySeat.size === 0) {
      beginTurn(room, seat, true);
      return;
    }

    room.phase = 'claim';
    room.pendingClaims = { fromSeat: seat, tile: found.tile, isChankan: true, optionsBySeat, responses: new Map() };
    room.deadline = Date.now() + 8000;
    broadcastRoom(room);

    room.timer = setTimeout(() => {
      for (const s of optionsBySeat.keys()) {
        if (!room.pendingClaims.responses.has(s)) room.pendingClaims.responses.set(s, { action: 'pass' });
      }
      resolvePendingClaims(room);
    }, 8000);
  }
}

function handleDiscard(room, seat, index) {
  if (room.phase !== 'discard' || room.turn !== seat) return;
  clearRoomTimer(room);

  const safeIdx = (index >= 0 && index < room.hands[seat].length) ? index : room.hands[seat].length - 1;
  const tile = room.hands[seat].splice(safeIdx, 1)[0];
  room.hands[seat].sort((a, b) => a - b);
  room.drawnTile = null;
  room.isRinshanTurn = false;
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
    // 只有達到房間設定的「起胡番數」才允許食胡
    const ron = canWinWithMinFan(room, s, [...room.hands[s], tile], tile, false);
    const pon = c[tile] >= 2;
    const kan = c[tile] === 3 && room.wall.length > 0;
    const chiCombos = (offset === 1) ? getChiCombinations(room.hands[s], tile) : [];

    if (ron || pon || kan || chiCombos.length > 0) {
      const p = room.seats[s];
      if (p.isAI || !p.connected) {
        if (ron) { finishWin(room, s, fromSeat, tile, false, false, false); return; }
        if (kan && Math.random() < 0.6) {
          executeCall(room, s, 'minkan', [tile, tile, tile]);
          return;
        }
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
    beginTurn(room, (fromSeat + 1) % 4, false);
    return;
  }

  room.phase = 'claim';
  room.pendingClaims = { fromSeat, tile, isChankan: false, optionsBySeat, responses: new Map() };
  room.deadline = Date.now() + 10000;
  broadcastRoom(room);

  room.timer = setTimeout(() => {
    for (const s of optionsBySeat.keys()) {
      if (!room.pendingClaims.responses.has(s)) room.pendingClaims.responses.set(s, { action: 'pass' });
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
      finishWin(room, s, pc.fromSeat, pc.tile, false, false, !!pc.isChankan);
      return;
    }
  }

  if (pc.isChankan) {
    room.pendingClaims = null;
    beginTurn(room, pc.fromSeat, true);
    return;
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

  beginTurn(room, nextSeat, false);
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
  if (player.isAI || !player.connected) {
    room.deadline = 0;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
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

function finishWin(room, winnerSeat, fromSeat, winTile, isTsumo, isRinshan = false, isChankan = false) {
  clearRoomTimer(room);
  room.phase = 'over';
  room.pendingClaims = null;

  const res = evaluateHKYaku(room, winnerSeat, winTile, isTsumo, isRinshan, isChankan);
  const { yaku, totalFan, cappedFan, totalPts } = res;

  // 香港麻將全銃制（出銃者全包）與自摸三家平分
  if (isTsumo) {
    const eachPay = totalPts / 2;
    room.scores = room.scores.map((sc, i) => i === winnerSeat ? sc + eachPay * 3 : sc - eachPay);
  } else {
    room.scores[winnerSeat] += totalPts;
    room.scores[fromSeat] -= totalPts;
  }

  const fanLabel = totalFan > cappedFan ? `${totalFan} 番（${cappedFan} 番封頂）` : `${totalFan} 番`;
  const headline = `🎉 ${room.seats[winnerSeat].name} ${isTsumo ? '自摸食胡！' : '出銃食胡！'}`;
  const sub = `${isTsumo ? '自摸三家付' : `${room.seats[fromSeat].name}全包`} · 和了牌【${TILE_NAMES[winTile]}】 · ${fanLabel} (+${isTsumo ? (totalPts / 2) * 3 : totalPts} 點)`;
  room.result = { headline, sub, winnerSeat, winTile, yaku, totalPts };
  addLog(room, `${headline} ${sub}`);

  // 香港牌規矩：莊家食胡連莊，閒家食胡過莊
  if (winnerSeat !== room.dealer) {
    room.dealer = (room.dealer + 1) % 4;
    if (room.dealer === 0) room.roundWind = (room.roundWind + 1) % 4;
  }
  broadcastRoom(room);
}

// ==================== 4. Socket.io 事件監聽 ====================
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
        playerId, socketId: socket.id, name: playerName || `玩家${seatIdx + 1}`, isAI: false, connected: true
      };
      addLog(room, `${room.seats[seatIdx].name} 加入了牌桌（${WINDS[seatIdx]}位）。`);
    }

    socket.data = { roomId: cleanRoomId, seatIdx };
    broadcastRoom(room);
  });

  // 更新起胡番數與封頂設定
  socket.on('update_rules', ({ minFan, maxFan }) => {
    const { roomId } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    if ([0, 1, 3].includes(Number(minFan))) room.minFan = Number(minFan);
    if ([8, 10, 13].includes(Number(maxFan))) room.maxFan = Number(maxFan);
    addLog(room, `⚙️ 牌局規矩已更新為：【${room.minFan} 番起胡，${room.maxFan} 番封頂】`);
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

  socket.on('self_kan', ({ type, tile }) => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (room) executeSelfKan(room, seatIdx, { type, tile });
  });

  socket.on('declare_tsumo', () => {
    const { roomId, seatIdx } = socket.data || {};
    const room = rooms.get(roomId);
    if (room && room.phase === 'discard' && room.turn === seatIdx) {
      if (canWinWithMinFan(room, seatIdx, room.hands[seatIdx], room.drawnTile, true)) {
        finishWin(room, seatIdx, seatIdx, room.drawnTile, true, room.isRinshanTurn, false);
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
  console.log(`🀄 香港麻將伺服器已啟動，Port: ${PORT}`);
});