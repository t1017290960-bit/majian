const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));

const WINDS = ['東', '南', '西', '北'];
const TILE_NAMES = Array.from({ length: 9 }, (_, i) => (i + 1) + '萬')
  .concat(Array.from({ length: 9 }, (_, i) => (i + 1) + '筒'))
  .concat(Array.from({ length: 9 }, (_, i) => (i + 1) + '索'))
  .concat(['東風', '南風', '西風', '北風', '紅中', '發財', '白板'])
  .concat(['1春', '2夏', '3秋', '4冬', '1梅', '2蘭', '3菊', '4竹']);

const AI_PRESETS = [
  { name: '旺角十三妹', avatarId: 'sister_13', style: 'attack' },
  { name: '中環大狀', avatarId: 'barrister_chan', style: 'defend' },
  { name: '九龍包租婆', avatarId: 'landlady_lau', style: 'balanced' },
  { name: '尖沙咀少爺', avatarId: 'young_master', style: 'attack' },
  { name: '深水埗阿伯', avatarId: 'uncle_po', style: 'defend' }
];

const rooms = new Map();

function getPublicRoomList() {
  const list = [];
  for (const room of rooms.values()) {
    if (room.isPrivate) continue;
    const humanCount = room.seats.filter(s => s && !s.isAI).length;
    if (humanCount === 0 && room.spectators.length === 0) continue;
    const canJoinCount = room.phase === 'lobby'
      ? room.seats.filter(s => !s).length
      : room.seats.filter(s => s && s.isAI).length;
    const hostSeat = room.seats.find(s => s && s.isHost) || room.seats.find(s => s && !s.isAI);
    list.push({
      roomId: room.id,
      hasPassword: Boolean(room.password),
      phase: room.phase,
      roundText: `${WINDS[room.roundWind]}圈${WINDS[room.dealer]}局`,
      hostName: hostSeat ? hostSeat.name : '雀友',
      humanCount,
      spectatorCount: room.spectators.length,
      canJoinCount
    });
  }
  return list;
}

function broadcastRoomList() {
  io.emit('room_list_update', getPublicRoomList());
}

function getOrCreateRoom(roomId) {
  if (!rooms.has(roomId)) {
    rooms.set(roomId, {
      id: roomId,
      password: '',
      isPrivate: false,
      seats: [null, null, null, null],
      spectators: [],
      scores: [25000, 25000, 25000, 25000],
      stats: Array.from({ length: 4 }, () => ({ wins: 0, tsumo: 0, dealIns: 0, maxFan: 0 })),
      minFan: 3,
      maxFan: 10,
      scoringMode: 'half',
      roundWind: 0,
      dealer: 0,
      honba: 0,
      laZhuangPot: [0, 0, 0, 0],
      phase: 'lobby',
      wall: [],
      hands: [[], [], [], []],
      melds: [[], [], [], []],
      flowers: [[], [], [], []],
      rivers: [[], [], [], []],
      passedTiles: [new Set(), new Set(), new Set(), new Set()],
      turn: 0,
      drawnTile: -1,
      lastDiscard: null,
      pendingClaims: null,
      bubbles: [null, null, null, null],
      bubbleSeq: 0,
      result: null,
      finalTournamentSummary: null,
      logs: [],
      timer: null,
      deadline: 0
    });
  }
  return rooms.get(roomId);
}

function clearRoomTimer(room) {
  if (room.timer) {
    clearTimeout(room.timer);
    room.timer = null;
  }
  room.deadline = 0;
}

function addLog(room, text) {
  room.logs.unshift(text);
  if (room.logs.length > 20) room.logs.pop();
}

function triggerBubble(room, seat, text, voiceText = null) {
  room.bubbleSeq++;
  room.bubbles[seat] = { id: room.bubbleSeq, text };
  if (voiceText) {
    io.to(room.id).emit('voice_announce', { text: voiceText });
  }
}

function getCounts(tiles) {
  const c = Array(34).fill(0);
  tiles.forEach(t => { if (t >= 0 && t < 34) c[t]++; });
  return c;
}

function sortHand(hand) {
  hand.sort((a, b) => a - b);
}

function isSeatAutoControlled(seatObj) {
  return Boolean(seatObj && (seatObj.isAI || seatObj.isAuto));
}

function createShuffledWall144() {
  const wall = [];
  for (let t = 0; t < 34; t++) {
    for (let k = 0; k < 4; k++) wall.push(t);
  }
  for (let f = 34; f < 42; f++) wall.push(f);
  for (let i = wall.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [wall[i], wall[j]] = [wall[j], wall[i]];
  }
  return wall;
}

function drawPlayableTileForSeat(room, seat) {
  while (room.wall.length > 0) {
    const t = room.wall.pop();
    if (t >= 34) {
      room.flowers[seat].push(t);
      triggerBubble(room, seat, `補花！摸到${TILE_NAMES[t]}🌸`, '補花');
    } else {
      return t;
    }
  }
  return null;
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

function isStandardWin(hand14, meldsCount) {
  if (hand14.length + meldsCount * 3 !== 14) return false;
  const c = getCounts(hand14);
  for (let i = 0; i < 34; i++) {
    if (c[i] >= 2) {
      c[i] -= 2;
      if (canFormMelds(c)) { c[i] += 2; return true; }
      c[i] += 2;
    }
  }
  return false;
}

function isThirteenOrphans(hand14) {
  if (hand14.length !== 14) return false;
  const terminals = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  const c = getCounts(hand14);
  let hasPair = false;
  for (const t of terminals) {
    if (c[t] === 0) return false;
    if (c[t] >= 2) hasPair = true;
  }
  return hasPair;
}

function findAllPartitions(hand, melds) {
  const results = [];
  const c = getCounts(hand);
  const fixedGroups = melds.map(m => ({
    type: m.type === 'chi' ? 'seq' : 'tri',
    tile: m.tiles[0],
    open: m.type !== 'ankan'
  }));

  function backtrack(groups) {
    const i = c.findIndex(x => x > 0);
    if (i === -1) {
      results.push([...fixedGroups, ...groups]);
      return;
    }
    if (c[i] >= 3) {
      c[i] -= 3;
      groups.push({ type: 'tri', tile: i, open: false });
      backtrack(groups);
      groups.pop();
      c[i] += 3;
    }
    if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--;
      groups.push({ type: 'seq', tile: i, open: false });
      backtrack(groups);
      groups.pop();
      c[i]++; c[i + 1]++; c[i + 2]++;
    }
  }

  for (let pair = 0; pair < 34; pair++) {
    if (c[pair] >= 2) {
      c[pair] -= 2;
      backtrack([{ type: 'pair', tile: pair }]);
      c[pair] += 2;
    }
  }
  return results;
}

function evaluateHKMahjong(room, seat, winTile, isTsumo, isRinshan = false) {
  const standing = [...room.hands[seat]];
  if (!isTsumo) standing.push(winTile);
  const melds = room.melds[seat];
  const flowers = room.flowers[seat] || [];
  const allTiles = [...standing, ...melds.flatMap(m => m.tiles)];
  const seatWindTile = 27 + ((seat - room.dealer + 4) % 4);
  const roundWindTile = 27 + room.roundWind;
  const seatNo = ((seat - room.dealer + 4) % 4) + 1;

  if (melds.length === 0 && isThirteenOrphans(standing)) {
    return {
      totalFan: room.maxFan,
      yaku: [{ name: '十三么（例牌滿貫）', fan: room.maxFan }]
    };
  }

  if (!isStandardWin(standing, melds.length)) return null;

  const partitions = findAllPartitions(standing, melds);
  let best = null;

  for (const groups of partitions) {
    const yaku = [];
    const tris = groups.filter(g => g.type === 'tri');
    const seqs = groups.filter(g => g.type === 'seq');
    const pair = groups.find(g => g.type === 'pair');
    const isMenzen = melds.every(m => m.type === 'ankan');

    const suits = new Set(allTiles.filter(t => t < 27).map(t => Math.floor(t / 9)));
    const hasHonors = allTiles.some(t => t >= 27);
    if (suits.size === 1 && !hasHonors) yaku.push({ name: '清一色', fan: 7 });
    else if (suits.size === 1 && hasHonors) yaku.push({ name: '混一色', fan: 3 });
    else if (suits.size === 0 && hasHonors) yaku.push({ name: '字一色', fan: 10 });

    if (tris.length === 4) yaku.push({ name: '對對胡', fan: 3 });
    if (seqs.length === 4) yaku.push({ name: '平胡', fan: 1 });

    const dragonTris = tris.filter(g => g.tile >= 31 && g.tile <= 33).length;
    const dragonPair = pair && pair.tile >= 31 && pair.tile <= 33;
    if (dragonTris === 3) yaku.push({ name: '大三元', fan: 8 });
    else if (dragonTris === 2 && dragonPair) yaku.push({ name: '小三元', fan: 5 });

    const windTris = tris.filter(g => g.tile >= 27 && g.tile <= 30).length;
    const windPair = pair && pair.tile >= 27 && pair.tile <= 30;
    if (windTris === 4) yaku.push({ name: '大四喜', fan: 13 });
    else if (windTris === 3 && windPair) yaku.push({ name: '小四喜', fan: 6 });

    for (const g of tris) {
      if (g.tile === 31) yaku.push({ name: '紅中刻', fan: 1 });
      if (g.tile === 32) yaku.push({ name: '發財刻', fan: 1 });
      if (g.tile === 33) yaku.push({ name: '白板刻', fan: 1 });
      if (g.tile === roundWindTile) yaku.push({ name: `圈風牌(${WINDS[room.roundWind]})`, fan: 1 });
      if (g.tile === seatWindTile) yaku.push({ name: `門風牌(${WINDS[seatNo - 1]})`, fan: 1 });
    }

    if (isMenzen) yaku.push({ name: '門前清', fan: 1 });
    if (isTsumo) yaku.push({ name: '自摸', fan: 1 });
    if (isRinshan) yaku.push({ name: '槓上開花', fan: 1 });
    if (room.wall.length === 0) yaku.push({ name: isTsumo ? '海底撈月' : '河底撈魚', fan: 1 });

    if (flowers.length === 0) {
      yaku.push({ name: '無花', fan: 1 });
    } else {
      const ownSeason = 34 + (seatNo - 1);
      const ownPlant = 38 + (seatNo - 1);
      if (flowers.includes(ownSeason)) yaku.push({ name: `正花(${TILE_NAMES[ownSeason]})`, fan: 1 });
      if (flowers.includes(ownPlant)) yaku.push({ name: `正花(${TILE_NAMES[ownPlant]})`, fan: 1 });
    }

    const rawFan = yaku.reduce((s, item) => s + item.fan, 0);
    const cappedFan = Math.min(room.maxFan, rawFan);
    if (!best || cappedFan > best.totalFan) {
      best = { totalFan: cappedFan, yaku };
    }
  }

  return best;
}

function canHuWithMinFan(room, seat, winTile, isTsumo, isRinshan = false) {
  const res = evaluateHKMahjong(room, seat, winTile, isTsumo, isRinshan);
  return Boolean(res && res.totalFan >= room.minFan);
}

function calculateHKBasePoints(fan, scoringMode) {
  if (fan <= 0) return 8;
  if (scoringMode === 'full') {
    return Math.min(8192, 8 * Math.pow(2, fan));
  }
  const table = [8, 16, 32, 64, 128, 256, 384, 512, 768, 1024, 1536, 2048, 3072, 4096];
  return table[Math.min(fan, table.length - 1)];
}

function getSelfKanOptions(room, seat) {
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

function getClaimOptionsForSeat(room, seat, tile, discardSeat) {
  if (seat === discardSeat) return null;
  const hand = room.hands[seat];
  const c = getCounts(hand);
  const ron = !room.passedTiles[seat].has(tile) && canHuWithMinFan(room, seat, tile, false, false);
  const pon = c[tile] >= 2;
  const kan = c[tile] >= 3;
  const chiCombos = [];

  if (seat === (discardSeat + 1) % 4 && tile < 27) {
    const r = tile % 9;
    if (r >= 2 && c[tile - 2] > 0 && c[tile - 1] > 0) chiCombos.push([tile - 2, tile - 1]);
    if (r >= 1 && r <= 7 && c[tile - 1] > 0 && c[tile + 1] > 0) chiCombos.push([tile - 1, tile + 1]);
    if (r <= 6 && c[tile + 1] > 0 && c[tile + 2] > 0) chiCombos.push([tile + 1, tile + 2]);
  }

  if (!ron && !pon && !kan && chiCombos.length === 0) return null;
  return { tile, discardSeat, ron, pon, kan, chiCombos };
}

function evaluateTileKeepValue(hand, idx, mode = 'balanced') {
  const t = hand[idx];
  const c = getCounts(hand);
  let score = 0;
  if (c[t] >= 3) score += 26;
  else if (c[t] === 2) score += 13;

  if (t < 27) {
    const r = t % 9;
    if (r >= 1 && c[t - 1] > 0) score += 10;
    if (r <= 7 && c[t + 1] > 0) score += 10;
    if (r >= 2 && c[t - 2] > 0) score += 5;
    if (r <= 6 && c[t + 2] > 0) score += 5;
    if (r === 0 || r === 8) score -= 2;
  } else {
    if (c[t] === 1) score -= (mode === 'defend' ? 1 : 6);
  }
  return score;
}

function chooseAiDiscard(room, seat) {
  const hand = room.hands[seat];
  const mode = (room.seats[seat] && room.seats[seat].autoMode) || 'balanced';
  let bestIdx = hand.length - 1;
  let minVal = Infinity;

  for (let i = 0; i < hand.length; i++) {
    let val = evaluateTileKeepValue(hand, i, mode);
    if (mode === 'defend') {
      const seenCount = room.rivers.flat().filter(x => x === hand[i]).length;
      val += seenCount * 4;
    }
    if (val < minVal) {
      minVal = val;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function startNewHand(room, resetMatch = false) {
  clearRoomTimer(room);
  if (resetMatch) {
    room.scores = [25000, 25000, 25000, 25000];
    room.stats = Array.from({ length: 4 }, () => ({ wins: 0, tsumo: 0, dealIns: 0, maxFan: 0 }));
    room.roundWind = 0;
    room.dealer = 0;
    room.honba = 0;
    room.laZhuangPot = [0, 0, 0, 0];
    room.finalTournamentSummary = null;
  }

  room.wall = createShuffledWall144();
  room.hands = [[], [], [], []];
  room.melds = [[], [], [], []];
  room.flowers = [[], [], [], []];
  room.rivers = [[], [], [], []];
  room.passedTiles = [new Set(), new Set(), new Set(), new Set()];
  room.lastDiscard = null;
  room.pendingClaims = null;
  room.result = null;
  room.bubbles = [null, null, null, null];

  for (let r = 0; r < 13; r++) {
    for (let s = 0; s < 4; s++) {
      const t = drawPlayableTileForSeat(room, s);
      if (t !== null) room.hands[s].push(t);
    }
  }
  for (let s = 0; s < 4; s++) sortHand(room.hands[s]);

  addLog(room, `${WINDS[room.roundWind]}圈${WINDS[room.dealer]}局開牌！`);
  beginTurn(room, room.dealer, false);
}

function beginTurn(room, seat, isRinshan = false) {
  clearRoomTimer(room);
  room.passedTiles[seat].clear();

  const tile = drawPlayableTileForSeat(room, seat);
  if (tile === null) {
    room.phase = 'over';
    room.honba++;
    room.result = {
      headline: '🀄 荒牌流局',
      sub: '牌牆已摸完，無人食胡（連莊繼續）。',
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
    }, 1000);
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

function handleDiscard(room, seat, index) {
  if (room.phase !== 'discard' || room.turn !== seat) return;
  const hand = room.hands[seat];
  if (index < 0 || index >= hand.length) index = hand.length - 1;

  clearRoomTimer(room);
  const [tile] = hand.splice(index, 1);
  sortHand(hand);
  room.rivers[seat].push(tile);
  room.lastDiscard = { seat, tile };
  room.drawnTile = -1;

  const claims = {};
  let hasAnyClaim = false;

  for (let s = 0; s < 4; s++) {
    const opt = getClaimOptionsForSeat(room, s, tile, seat);
    if (opt) {
      claims[s] = opt;
      hasAnyClaim = true;
    }
  }

  if (!hasAnyClaim) {
    beginTurn(room, (seat + 1) % 4, false);
    return;
  }

  room.phase = 'claim';
  room.pendingClaims = { tile, discardSeat: seat, options: claims, responses: {} };

  let hasHumanPending = false;
  for (const sStr of Object.keys(claims)) {
    const s = Number(sStr);
    const p = room.seats[s];
    const opt = claims[s];

    if (p && !p.isAI && p.autoWin && opt.ron) {
      room.pendingClaims.responses[s] = { action: 'ron' };
      continue;
    }

    if (isSeatAutoControlled(p)) {
      if (opt.ron) room.pendingClaims.responses[s] = { action: 'ron' };
      else if (opt.pon && Math.random() < 0.65) room.pendingClaims.responses[s] = { action: 'pon' };
      else room.pendingClaims.responses[s] = { action: 'pass' };
    } else {
      hasHumanPending = true;
    }
  }

  if (!hasHumanPending) {
    resolvePendingClaims(room);
    return;
  }

  room.deadline = Date.now() + 10000;
  broadcastRoom(room);
  room.timer = setTimeout(() => {
    if (room.phase !== 'claim' || !room.pendingClaims) return;
    for (const sStr of Object.keys(room.pendingClaims.options)) {
      if (!room.pendingClaims.responses[sStr]) {
        room.pendingClaims.responses[sStr] = { action: 'pass' };
      }
    }
    resolvePendingClaims(room);
  }, 10000);
}

function resolvePendingClaims(room) {
  const pc = room.pendingClaims;
  if (!pc) return;
  clearRoomTimer(room);

  const { tile, discardSeat, responses } = pc;
  const order = [1, 2, 3].map(off => (discardSeat + off) % 4);

  for (const s of order) {
    if (responses[s]?.action === 'ron') {
      room.rivers[discardSeat].pop();
      finishWin(room, s, discardSeat, tile, false, false);
      return;
    }
  }

  for (const s of order) {
    const act = responses[s]?.action;
    if (act === 'pon' || act === 'minkan') {
      room.rivers[discardSeat].pop();
      const need = act === 'pon' ? 2 : 3;
      for (let k = 0; k < need; k++) {
        room.hands[s].splice(room.hands[s].indexOf(tile), 1);
      }
      room.melds[s].push({
        type: act,
        tiles: Array(need + 1).fill(tile),
        fromSeat: discardSeat
      });
      triggerBubble(room, s, act === 'pon' ? '碰！' : '槓！', act === 'pon' ? '碰' : '槓');
      room.pendingClaims = null;

      if (act === 'minkan') {
        beginTurn(room, s, true);
      } else {
        room.phase = 'discard';
        room.turn = s;
        scheduleDiscardTurn(room, s);
      }
      return;
    }
  }

  const nextSeat = (discardSeat + 1) % 4;
  if (responses[nextSeat]?.action === 'chi' && Array.isArray(responses[nextSeat].combo)) {
    const combo = responses[nextSeat].combo;
    room.rivers[discardSeat].pop();
    for (const t of combo) {
      room.hands[nextSeat].splice(room.hands[nextSeat].indexOf(t), 1);
    }
    const meldTiles = [...combo, tile].sort((a, b) => a - b);
    room.melds[nextSeat].push({ type: 'chi', tiles: meldTiles, fromSeat: discardSeat });
    triggerBubble(room, nextSeat, '吃！', '上');
    room.pendingClaims = null;
    room.phase = 'discard';
    room.turn = nextSeat;
    scheduleDiscardTurn(room, nextSeat);
    return;
  }

  for (const sStr of Object.keys(pc.options)) {
    const s = Number(sStr);
    if (pc.options[s].ron) room.passedTiles[s].add(tile);
  }
  room.pendingClaims = null;
  beginTurn(room, nextSeat, false);
}

function scheduleDiscardTurn(room, seat) {
  clearRoomTimer(room);
  const player = room.seats[seat];
  if (isSeatAutoControlled(player)) {
    room.deadline = 0;
    broadcastRoom(room);
    room.timer = setTimeout(() => {
      if (room.phase === 'discard' && room.turn === seat) {
        handleDiscard(room, seat, chooseAiDiscard(room, seat));
      }
    }, 1000);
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

function finishWin(room, winnerSeat, loserSeat, winTile, isTsumo, isRinshan) {
  clearRoomTimer(room);
  const evalRes = evaluateHKMahjong(room, winnerSeat, winTile, isTsumo, isRinshan) || {
    totalFan: room.minFan,
    yaku: [{ name: '食胡', fan: room.minFan }]
  };

  const base = calculateHKBasePoints(evalRes.totalFan, room.scoringMode);
  const honbaBonus = room.honba * 100;
  let totalGain = 0;

  if (isTsumo) {
    const perLoser = base * 2 + honbaBonus;
    for (let s = 0; s < 4; s++) {
      if (s !== winnerSeat) {
        room.scores[s] -= perLoser;
        totalGain += perLoser;
      }
    }
    room.scores[winnerSeat] += totalGain;
    room.stats[winnerSeat].tsumo++;
  } else {
    const pay = base * 4 + honbaBonus * 3;
    room.scores[loserSeat] -= pay;
    room.scores[winnerSeat] += pay;
    totalGain = pay;
    room.stats[loserSeat].dealIns++;
  }

  room.stats[winnerSeat].wins++;
  room.stats[winnerSeat].maxFan = Math.max(room.stats[winnerSeat].maxFan, evalRes.totalFan);

  const winnerName = room.seats[winnerSeat] ? room.seats[winnerSeat].name : `${WINDS[winnerSeat]}家`;
  const loserName = room.seats[loserSeat] ? room.seats[loserSeat].name : `${WINDS[loserSeat]}家`;

  const winnerMelds = room.melds[winnerSeat].map(m => ({
    type: m.type,
    tiles: m.tiles.map(t => (t < 0 ? 33 : t))
  }));
  const winnerStandingHand = [...room.hands[winnerSeat]];
  if (isTsumo) {
    const winIdx = winnerStandingHand.lastIndexOf(winTile);
    if (winIdx >= 0) winnerStandingHand.splice(winIdx, 1);
  }
  sortHand(winnerStandingHand);

  room.phase = 'over';
  room.result = {
    winnerSeat,
    winTile,
    winnerMelds,
    winnerStandingHand,
    headline: `🎉 ${winnerName} ${isTsumo ? '自摸' : '食胡'}（${evalRes.totalFan}番）`,
    sub: isTsumo
      ? `三家各付，共贏得 +${totalGain.toLocaleString()} 點！`
      : `${loserName} 出銃，共贏得 +${totalGain.toLocaleString()} 點！`,
    yaku: evalRes.yaku,
    totalPts: totalGain
  };

  triggerBubble(room, winnerSeat, isTsumo ? '自摸食胡！' : '食胡！', isTsumo ? '自摸' : '食胡');

  if (winnerSeat === room.dealer) {
    room.honba++;
  } else {
    room.honba = 0;
    room.dealer = (room.dealer + 1) % 4;
    if (room.dealer === 0) {
      room.roundWind = (room.roundWind + 1) % 4;
      if (room.roundWind === 0) {
        const ranked = [0, 1, 2, 3].sort((a, b) => room.scores[b] - room.scores[a]);
        room.finalTournamentSummary = {
          awards: ranked.map((s, idx) => ({
            badge: ['🥇 雀神冠軍', '🥈 亞軍', '🥉 季軍', '🎖️ 殿軍'][idx],
            name: room.seats[s] ? room.seats[s].name : `${WINDS[s]}家`,
            detail: `${room.scores[s].toLocaleString()} 點`
          }))
        };
      }
    }
  }

  broadcastRoom(room);
}

function buildStateForViewer(room, viewerSeat, isSpectator) {
  const seatIdx = isSpectator ? 0 : viewerSeat;
  const seatObj = isSpectator ? null : room.seats[seatIdx];
  const canTsumo = !isSpectator && room.phase === 'discard' && room.turn === seatIdx &&
    canHuWithMinFan(room, seatIdx, room.drawnTile, true, false);
  const selfKanOptions = (!isSpectator && room.phase === 'discard' && room.turn === seatIdx)
    ? getSelfKanOptions(room, seatIdx)
    : [];
  const myClaimOptions = (!isSpectator && room.phase === 'claim' && room.pendingClaims &&
    room.pendingClaims.options[seatIdx] && !room.pendingClaims.responses[seatIdx])
    ? room.pendingClaims.options[seatIdx]
    : null;

  return {
    roomId: room.id,
    hasPassword: Boolean(room.password),
    phase: room.phase,
    isSpectator,
    mySeat: seatIdx,
    isHost: Boolean(seatObj && seatObj.isHost),
    myIsAuto: Boolean(seatObj && seatObj.isAuto),
    myAutoMode: (seatObj && seatObj.autoMode) || 'balanced',
    myAutoWin: Boolean(seatObj && seatObj.autoWin),
    seats: room.seats.map(s => s ? {
      name: s.name,
      avatarId: s.avatarId,
      isAI: s.isAI,
      isHost: s.isHost,
      isAuto: s.isAuto
    } : null),
    scores: room.scores,
    stats: room.stats,
    minFan: room.minFan,
    maxFan: room.maxFan,
    scoringMode: room.scoringMode,
    roundWind: room.roundWind,
    dealer: room.dealer,
    honba: room.honba,
    laZhuangPot: room.laZhuangPot,
    wallCount: room.wall.length,
    turn: room.turn,
    deadline: room.deadline,
    myHand: isSpectator ? [] : room.hands[seatIdx],
    handCounts: room.hands.map(h => h.length),
    melds: room.melds,
    flowers: room.flowers,
    rivers: room.rivers,
    lastDiscard: room.lastDiscard,
    bubbles: room.bubbles,
    canTsumo,
    selfKanOptions,
    myClaimOptions,
    result: room.result,
    finalTournamentSummary: room.finalTournamentSummary,
    allHandsRevealed: (isSpectator || room.phase === 'over') ? room.hands : null,
    logs: room.logs
  };
}

function broadcastRoom(room) {
  for (let s = 0; s < 4; s++) {
    const p = room.seats[s];
    if (p && !p.isAI && p.socketId) {
      io.to(p.socketId).emit('state_update', buildStateForViewer(room, s, false));
    }
  }
  for (const spec of room.spectators) {
    io.to(spec.socketId).emit('state_update', buildStateForViewer(room, 0, true));
  }
}

io.on('connection', (socket) => {
  socket.emit('room_list_update', getPublicRoomList());

  socket.on('get_room_list', () => {
    socket.emit('room_list_update', getPublicRoomList());
  });

  socket.on('join_room', ({ roomId, password, isPrivate, playerId, playerName, avatarId, targetSeat, asSpectator }) => {
    const room = getOrCreateRoom(roomId);
    const hasAnyOccupant = room.seats.some(Boolean) || room.spectators.length > 0;

    if (!hasAnyOccupant) {
      room.password = password || '';
      room.isPrivate = Boolean(isPrivate);
    } else if (room.password && room.password !== (password || '')) {
      socket.emit('error_msg', '房間密碼錯誤！');
      return;
    }

    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.playerId = playerId;

    const existingSeat = room.seats.findIndex(s => s && !s.isAI && s.playerId === playerId);
    if (existingSeat >= 0) {
      room.seats[existingSeat].socketId = socket.id;
      room.seats[existingSeat].name = playerName;
      room.seats[existingSeat].avatarId = avatarId;
      broadcastRoom(room);
      broadcastRoomList();
      return;
    }

    if (asSpectator) {
      room.spectators = room.spectators.filter(sp => sp.playerId !== playerId);
      room.spectators.push({ socketId: socket.id, playerId, name: playerName });
      broadcastRoom(room);
      broadcastRoomList();
      return;
    }

    let seatIdx = -1;
    if (room.phase === 'lobby') {
      seatIdx = room.seats.findIndex(s => !s);
      if (seatIdx === -1) {
        socket.emit('room_full_spectate');
        return;
      }
    } else {
      const aiSeats = room.seats
        .map((s, idx) => (s && s.isAI ? { seat: idx, name: s.name, avatarId: s.avatarId, wind: WINDS[(idx - room.dealer + 4) % 4], score: room.scores[idx] } : null))
        .filter(Boolean);

      if (aiSeats.length === 0) {
        socket.emit('room_full_spectate');
        return;
      }
      if (targetSeat === undefined || targetSeat < 0 || !room.seats[targetSeat]?.isAI) {
        socket.emit('select_ai_seat', {
          roomId,
          roundText: `${WINDS[room.roundWind]}圈${WINDS[room.dealer]}局`,
          aiSeats
        });
        return;
      }
      seatIdx = targetSeat;
    }

    const hasHost = room.seats.some(s => s && !s.isAI && s.isHost);
    room.seats[seatIdx] = {
      socketId: socket.id,
      playerId,
      name: playerName,
      avatarId: avatarId || 'uncle_three',
      isAI: false,
      isHost: !hasHost,
      isAuto: false,
      autoMode: 'balanced',
      autoWin: false
    };

    broadcastRoom(room);
    broadcastRoomList();
  });

  socket.on('fill_ai_and_start', ({ minFan, maxFan, scoringMode } = {}) => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    const seatIdx = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (seatIdx < 0 || !room.seats[seatIdx].isHost) return;

    if (minFan !== undefined) room.minFan = Number(minFan);
    if (maxFan !== undefined) room.maxFan = Number(maxFan);
    if (scoringMode) room.scoringMode = scoringMode;

    let presetIdx = 0;
    for (let s = 0; s < 4; s++) {
      if (!room.seats[s]) {
        const preset = AI_PRESETS[presetIdx++ % AI_PRESETS.length];
        room.seats[s] = {
          socketId: null,
          playerId: `ai_${s}`,
          name: preset.name,
          avatarId: preset.avatarId,
          isAI: true,
          isHost: false,
          isAuto: false,
          autoMode: preset.style,
          autoWin: false
        };
      }
    }

    const isTournamentEnd = Boolean(room.finalTournamentSummary);
    startNewHand(room, room.phase === 'lobby' || isTournamentEnd);
    broadcastRoomList();
  });

  socket.on('update_rules', ({ minFan, maxFan, scoringMode }) => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    const seatIdx = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (seatIdx < 0 || !room.seats[seatIdx].isHost) return;
    room.minFan = Number(minFan);
    room.maxFan = Number(maxFan);
    room.scoringMode = scoringMode;
    broadcastRoom(room);
  });

  socket.on('discard_tile', ({ index }) => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    const seatIdx = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (seatIdx < 0) return;
    handleDiscard(room, seatIdx, index);
  });

  socket.on('declare_tsumo', () => {
    const room = rooms.get(socket.data.roomId);
    if (!room || room.phase !== 'discard') return;
    const seatIdx = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (seatIdx !== room.turn) return;
    if (canHuWithMinFan(room, seatIdx, room.drawnTile, true, false)) {
      finishWin(room, seatIdx, seatIdx, room.drawnTile, true, false);
    }
  });

  socket.on('declare_self_kan', ({ type, tile }) => {
    const room = rooms.get(socket.data.roomId);
    if (!room || room.phase !== 'discard') return;
    const seatIdx = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (seatIdx !== room.turn) return;

    if (type === 'ankan') {
      for (let k = 0; k < 4; k++) {
        room.hands[seatIdx].splice(room.hands[seatIdx].indexOf(tile), 1);
      }
      room.melds[seatIdx].push({ type: 'ankan', tiles: [-1, tile, tile, -1] });
      triggerBubble(room, seatIdx, '暗槓！', '暗槓');
      beginTurn(room, seatIdx, true);
    } else if (type === 'kakan') {
      const m = room.melds[seatIdx].find(x => x.type === 'pon' && x.tiles[0] === tile);
      if (m) {
        room.hands[seatIdx].splice(room.hands[seatIdx].indexOf(tile), 1);
        m.type = 'kakan';
        m.tiles.push(tile);
        triggerBubble(room, seatIdx, '加槓！', '加槓');
        beginTurn(room, seatIdx, true);
      }
    }
  });

  socket.on('claim_response', ({ action, combo }) => {
    const room = rooms.get(socket.data.roomId);
    if (!room || room.phase !== 'claim' || !room.pendingClaims) return;
    const seatIdx = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (seatIdx < 0 || !room.pendingClaims.options[seatIdx]) return;

    room.pendingClaims.responses[seatIdx] = { action, combo };
    const allAnswered = Object.keys(room.pendingClaims.options).every(s => room.pendingClaims.responses[s]);
    if (allAnswered) {
      resolvePendingClaims(room);
    }
  });

  socket.on('toggle_auto_play', ({ mode } = {}) => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    const seatIdx = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (seatIdx < 0) return;
    const p = room.seats[seatIdx];
    if (mode) {
      p.isAuto = true;
      p.autoMode = mode;
    } else {
      p.isAuto = !p.isAuto;
    }
    broadcastRoom(room);
    if (p.isAuto && room.phase === 'discard' && room.turn === seatIdx) {
      scheduleDiscardTurn(room, seatIdx);
    }
  });

  socket.on('toggle_auto_win', () => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    const seatIdx = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (seatIdx < 0) return;
    room.seats[seatIdx].autoWin = !room.seats[seatIdx].autoWin;
    broadcastRoom(room);
  });

  socket.on('send_chat_bubble', ({ text, targetSeat, throwType }) => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    const seatIdx = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (seatIdx < 0) {
      const spec = room.spectators.find(sp => sp.socketId === socket.id);
      if (spec && text) {
        io.to(room.id).emit('spectator_danmaku', { name: spec.name, text: String(text).slice(0, 24) });
      }
      return;
    }
    if (throwType) {
      io.to(room.id).emit('throw_prop_fx', { fromSeat: seatIdx, targetSeat, throwType });
      return;
    }
    if (text) {
      triggerBubble(room, seatIdx, String(text).slice(0, 16), String(text).slice(0, 16));
      broadcastRoom(room);
    }
  });

  const handleLeave = () => {
    const room = rooms.get(socket.data.roomId);
    if (!room) return;
    room.spectators = room.spectators.filter(sp => sp.socketId !== socket.id);
    const seatIdx = room.seats.findIndex(s => s && s.socketId === socket.id);
    if (seatIdx >= 0) {
      const wasHost = room.seats[seatIdx].isHost;
      if (room.phase === 'lobby') {
        room.seats[seatIdx] = null;
      } else {
        const preset = AI_PRESETS[seatIdx % AI_PRESETS.length];
        room.seats[seatIdx] = {
          socketId: null,
          playerId: `ai_${seatIdx}`,
          name: preset.name,
          avatarId: preset.avatarId,
          isAI: true,
          isHost: false,
          isAuto: false,
          autoMode: 'balanced',
          autoWin: false
        };
      }
      if (wasHost) {
        const nextHuman = room.seats.find(s => s && !s.isAI);
        if (nextHuman) nextHuman.isHost = true;
      }
      if (room.phase === 'discard' && room.turn === seatIdx) {
        scheduleDiscardTurn(room, seatIdx);
      }
    }

    if (!room.seats.some(s => s && !s.isAI) && room.spectators.length === 0) {
      clearRoomTimer(room);
      rooms.delete(room.id);
    } else {
      broadcastRoom(room);
    }
    broadcastRoomList();
  };

  socket.on('leave_room', handleLeave);
  socket.on('disconnect', handleLeave);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Hong Kong Mahjong server running on port ${PORT}`));
