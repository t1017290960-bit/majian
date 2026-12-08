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

const AI_PROFILES = [
  { name: '雀神三叔', avatarId: 'uncle_three' },
  { name: '旺角十三妹', avatarId: 'sister_13' },
  { name: '中環大狀', avatarId: 'barrister_chan' },
  { name: '九龍包租婆', avatarId: 'landlady_lau' },
  { name: '尖沙咀少爺', avatarId: 'young_master' },
  { name: '深水埗阿伯', avatarId: 'uncle_po' }
];

const rooms = new Map();

function createDeck144() {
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
  tiles.forEach(t => { if (t >= 0 && t < 34) c[t]++; });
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

function isThirteenOrphans(hand, melds) {
  if (melds.length > 0 || hand.length !== 14) return false;
  const orphans = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  const c = getCounts(hand);
  let hasPair = false;
  for (const o of orphans) {
    if (c[o] === 0) return false;
    if (c[o] === 2) hasPair = true;
  }
  return hasPair;
}

function isSevenPairs(hand, melds) {
  if (melds.length > 0 || hand.length !== 14) return false;
  const c = getCounts(hand);
  let pairs = 0;
  for (let i = 0; i < 34; i++) {
    if (c[i] === 2) pairs++;
    else if (c[i] === 4) pairs += 2;
    else if (c[i] !== 0) return false;
  }
  return pairs === 7;
}

function canWin(hand, melds) {
  if (hand.length + melds.length * 3 !== 14) return false;
  if (isThirteenOrphans(hand, melds)) return true;
  if (isSevenPairs(hand, melds)) return true;
  const c = getCounts(hand);
  for (let i = 0; i < 34; i++) {
    if (c[i] >= 2) {
      c[i] -= 2;
      if (canFormMelds(c)) { c[i] += 2; return true; }
      c[i] += 2;
    }
  }
  return false;
}

function findBestDecomposition(hand, melds) {
  const c = getCounts(hand);
  let best = null;

  function backtrack(groups) {
    const i = c.findIndex(x => x > 0);
    if (i === -1) {
      const allGroups = [...melds.map(m => ({ type: m.type === 'chi' ? 'chi' : 'pon', tile: m.tiles[0] })), ...groups];
      const pons = allGroups.filter(g => g.type === 'pon').length;
      if (!best || pons > best.pons) best = { groups: allGroups, pons };
      return;
    }
    if (c[i] >= 3) {
      c[i] -= 3;
      backtrack([...groups, { type: 'pon', tile: i }]);
      c[i] += 3;
    }
    if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--;
      backtrack([...groups, { type: 'chi', tile: i }]);
      c[i]++; c[i + 1]++; c[i + 2]++;
    }
  }

  for (let p = 0; p < 34; p++) {
    if (c[p] >= 2) {
      c[p] -= 2;
      backtrack([]);
      c[p] += 2;
    }
  }
  return best ? best.groups : [];
}

function evaluateHongKongYaku(room, seat, hand, melds, isTsumo, extraFlags = {}) {
  const yaku = [];
  const seatWind = (seat - room.dealer + 4) % 4;
  const roundWind = room.roundWind;
  const flowers = room.flowers[seat] || [];
  const isConcealed = melds.every(m => m.type === 'ankan');

  if (isThirteenOrphans(hand, melds)) {
    return { yaku: [{ name: '十三么（例牌）', fan: room.maxFan }], totalFan: room.maxFan };
  }

  const allTiles = [...hand];
  melds.forEach(m => {
    const base = m.tiles.slice(0, 3);
    allTiles.push(...base);
  });

  const suits = new Set();
  let hasHonor = false;
  let allTerminalsOrHonors = true;
  let allTerminals = true;

  allTiles.forEach(t => {
    if (t < 27) {
      suits.add(Math.floor(t / 9));
      const r = t % 9;
      if (r !== 0 && r !== 8) { allTerminalsOrHonors = false; allTerminals = false; }
    } else {
      hasHonor = true;
      allTerminals = false;
    }
  });

  if (suits.size === 1 && !hasHonor) yaku.push({ name: '清一色', fan: 7 });
  else if (suits.size === 1 && hasHonor) yaku.push({ name: '混一色', fan: 3 });
  else if (suits.size === 0 && hasHonor) yaku.push({ name: '字一色（例牌）', fan: room.maxFan });

  if (allTerminals) yaku.push({ name: '清么九（例牌）', fan: room.maxFan });
  else if (allTerminalsOrHonors && suits.size > 0) yaku.push({ name: '混么九', fan: 4 });

  if (isSevenPairs(hand, melds)) {
    yaku.push({ name: '七對子（嚦咕嚦咕）', fan: 4 });
  } else {
    const groups = findBestDecomposition(hand, melds);
    const chis = groups.filter(g => g.type === 'chi');
    const pons = groups.filter(g => g.type === 'pon');

    if (chis.length === 4) yaku.push({ name: '平胡', fan: 1 });
    if (pons.length === 4) {
      if (isConcealed && isTsumo) yaku.push({ name: '坎坎胡（例牌）', fan: room.maxFan });
      else yaku.push({ name: '對對胡', fan: 3 });
    }

    const counts = getCounts(allTiles);
    let dragonPons = 0, dragonPairs = 0;
    [31, 32, 33].forEach((d, idx) => {
      const names = ['紅中', '發財', '白板'];
      if (counts[d] >= 3) { dragonPons++; yaku.push({ name: `番子（${names[idx]}）`, fan: 1 }); }
      else if (counts[d] === 2) dragonPairs++;
    });
    if (dragonPons === 3) yaku.push({ name: '大三元（例牌）', fan: room.maxFan });
    else if (dragonPons === 2 && dragonPairs === 1) yaku.push({ name: '小三元', fan: 5 });

    let windPons = 0, windPairs = 0;
    [27, 28, 29, 30].forEach((w, idx) => {
      if (counts[w] >= 3) {
        windPons++;
        if (idx === roundWind) yaku.push({ name: `圈風（${WINDS[idx]}）`, fan: 1 });
        if (idx === seatWind) yaku.push({ name: `門風（${WINDS[idx]}）`, fan: 1 });
      } else if (counts[w] === 2) windPairs++;
    });
    if (windPons === 4) yaku.push({ name: '大四喜（例牌）', fan: room.maxFan });
    else if (windPons === 3 && windPairs === 1) yaku.push({ name: '小四喜', fan: 6 });
  }

  if (flowers.length === 0) {
    yaku.push({ name: '無花', fan: 1 });
  } else {
    const seasons = flowers.filter(f => f >= 34 && f <= 37);
    const plants = flowers.filter(f => f >= 38 && f <= 41);
    if (seasons.length === 4) yaku.push({ name: '一台花（春夏秋冬）', fan: 2 });
    if (plants.length === 4) yaku.push({ name: '一台花（梅蘭菊竹）', fan: 2 });
    flowers.forEach(f => {
      const flowerSeat = (f - 34) % 4;
      if (flowerSeat === seatWind) yaku.push({ name: `正花（${TILE_NAMES[f]}）`, fan: 1 });
    });
  }

  if (isConcealed) yaku.push({ name: '門前清', fan: 1 });
  if (isTsumo) yaku.push({ name: '自摸', fan: 1 });
  if (extraFlags.robbingKan) yaku.push({ name: '搶槓', fan: 1 });
  if (extraFlags.kongBloom) yaku.push({ name: '槓上開花', fan: 1 });
  if (extraFlags.lastTile) yaku.push({ name: '海底撈月', fan: 1 });

  const rawFan = yaku.reduce((sum, item) => sum + item.fan, 0);
  return { yaku, totalFan: Math.min(room.maxFan, rawFan) };
}

function calcHongKongPoints(fan, mode) {
  if (fan <= 0) return 1;
  if (mode === 'full') return Math.pow(2, fan);
  if (fan <= 4) return Math.pow(2, fan);
  const base = Math.pow(2, Math.floor(fan / 2) + 2);
  return fan % 2 === 1 ? base * 1.5 : base;
}

function createRoom(roomId, password = '', isPrivate = false) {
  return {
    roomId,
    password,
    isPrivate,
    hostPlayerId: null,
    minFan: 3,
    maxFan: 10,
    scoringMode: 'half',
    seats: [null, null, null, null],
    spectators: [],
    scores: [25000, 25000, 25000, 25000],
    laZhuangPot: [0, 0, 0, 0],
    stats: Array.from({ length: 4 }, () => ({ wins: 0, tsumo: 0, dealIns: 0, maxFan: 0 })),
    roundWind: 0,
    dealer: 0,
    honba: 0,
    phase: 'lobby',
    deck: [],
    hands: [[], [], [], []],
    melds: [[], [], [], []],
    rivers: [[], [], [], []],
    flowers: [[], [], [], []],
    turn: 0,
    lastDiscard: null,
    pendingClaims: {},
    bubbles: [null, null, null, null],
    bubbleSeq: 1,
    deadline: 0,
    timer: null,
    logs: ['歡迎來到正宗香港麻將館！'],
    result: null,
    finalTournamentSummary: null,
    justDrewFromKong: false
  };
}

function addLog(room, msg) {
  room.logs.unshift(msg);
  if (room.logs.length > 25) room.logs.pop();
}

function setBubble(room, seat, text) {
  const id = room.bubbleSeq++;
  room.bubbles[seat] = { id, text };
  setTimeout(() => {
    if (room.bubbles[seat] && room.bubbles[seat].id === id) {
      room.bubbles[seat] = null;
    }
  }, 3200);
}

function voiceBroadcast(room, text) {
  io.to(room.roomId).emit('voice_announce', { text });
}

function broadcastRoomList() {
  const list = [];
  rooms.forEach(r => {
    if (r.isPrivate) return;
    const humanCount = r.seats.filter(s => s && !s.isAi).length;
    if (humanCount === 0 && r.spectators.length === 0) return;
    const hostSeat = r.seats.find(s => s && s.playerId === r.hostPlayerId) || r.seats.find(s => s && !s.isAi);
    const canJoinCount = r.seats.filter(s => !s || s.isAi).length;
    list.push({
      roomId: r.roomId,
      hasPassword: Boolean(r.password),
      phase: r.phase,
      hostName: hostSeat ? hostSeat.name : '雀友',
      humanCount,
      spectatorCount: r.spectators.length,
      canJoinCount
    });
  });
  io.emit('room_list_update', list);
}

function getDangerAlerts(room, viewerSeat) {
  const alerts = [];
  for (let s = 0; s < 4; s++) {
    if (s === viewerSeat) continue;
    const name = room.seats[s]?.name || `${WINDS[s]}家`;
    const m = room.melds[s];
    if (m.length >= 3) {
      const suits = new Set(m.flatMap(x => x.tiles.filter(t => t >= 0 && t < 27).map(t => Math.floor(t / 9))));
      const hasHonor = m.some(x => x.tiles.some(t => t >= 27));
      if (suits.size === 1 && !hasHonor) {
        const suitNames = ['萬子', '筒子', '索子'];
        alerts.push(`⚠️ 警戒！【${name}】已落地三副【${suitNames[[...suits][0]]}】，小心清一色包牌！`);
      } else if (m.every(x => x.type !== 'chi')) {
        alerts.push(`⚠️ 警戒！【${name}】已落地三副刻子，小心對對胡！`);
      }
      const dragonPons = m.filter(x => x.tiles[0] >= 31 && x.tiles[0] <= 33).length;
      if (dragonPons >= 2) {
        alerts.push(`🚨 高度警戒！【${name}】已碰出兩組三元牌，小心大三元包牌！`);
      }
    }
  }
  return alerts;
}

function getSelfKanOptions(room, seat) {
  if (room.phase !== 'discard' || room.turn !== seat || room.deck.length <= 14) return [];
  const opts = [];
  const hand = room.hands[seat];
  const counts = getCounts(hand);
  for (let t = 0; t < 34; t++) {
    if (counts[t] === 4) opts.push({ type: 'ankan', tile: t });
  }
  room.melds[seat].forEach(m => {
    if (m.type === 'pon' && counts[m.tiles[0]] > 0) {
      opts.push({ type: 'kakan', tile: m.tiles[0] });
    }
  });
  return opts;
}

function broadcastState(room) {
  const sendToSocket = (socketId, viewerSeat, isSpectator) => {
    const sObj = room.seats[viewerSeat];
    const myHand = isSpectator ? [] : [...room.hands[viewerSeat]];
    const myClaim = (!isSpectator && room.phase === 'claim') ? (room.pendingClaims[viewerSeat] || null) : null;
    const canTsumo = !isSpectator && room.phase === 'discard' && room.turn === viewerSeat &&
      canWin(myHand, room.melds[viewerSeat]) &&
      evaluateHongKongYaku(room, viewerSeat, myHand, room.melds[viewerSeat], true, { kongBloom: room.justDrewFromKong }).totalFan >= room.minFan;

    const revealAll = isSpectator || room.phase === 'over';

    io.to(socketId).emit('state_update', {
      roomId: room.roomId,
      hasPassword: Boolean(room.password),
      isHost: !isSpectator && sObj && sObj.playerId === room.hostPlayerId,
      isSpectator,
      mySeat: viewerSeat,
      myHand,
      myIsAuto: !isSpectator && sObj ? Boolean(sObj.isAuto) : false,
      myAutoMode: !isSpectator && sObj ? (sObj.autoMode || 'balanced') : 'balanced',
      myAutoWin: !isSpectator && sObj ? Boolean(sObj.autoWin) : false,
      myClaimOptions: myClaim,
      selfKanOptions: isSpectator ? [] : getSelfKanOptions(room, viewerSeat),
      canTsumo,
      minFan: room.minFan,
      maxFan: room.maxFan,
      scoringMode: room.scoringMode,
      seats: room.seats.map(s => s ? {
        playerId: s.playerId,
        name: s.name,
        avatarId: s.avatarId,
        isAi: s.isAi,
        isAuto: Boolean(s.isAuto),
        isHost: s.playerId === room.hostPlayerId,
        micOn: Boolean(s.micOn),
        camOn: Boolean(s.camOn)
      } : null),
      scores: room.scores,
      laZhuangPot: room.laZhuangPot,
      stats: room.stats,
      roundWind: room.roundWind,
      dealer: room.dealer,
      honba: room.honba,
      phase: room.phase,
      wallCount: Math.max(0, room.deck.length - 14),
      handCounts: room.hands.map(h => h.length),
      allHandsRevealed: revealAll ? room.hands : null,
      melds: room.melds,
      rivers: room.rivers,
      flowers: room.flowers,
      turn: room.turn,
      lastDiscard: room.lastDiscard,
      bubbles: room.bubbles,
      dangerAlerts: getDangerAlerts(room, viewerSeat),
      deadline: room.deadline,
      logs: room.logs,
      result: room.result,
      finalTournamentSummary: room.finalTournamentSummary
    });
  };

  room.seats.forEach((s, idx) => {
    if (s && !s.isAi && s.socketId) sendToSocket(s.socketId, idx, false);
  });
  room.spectators.forEach(sp => {
    if (sp.socketId) sendToSocket(sp.socketId, 0, true);
  });
}

function drawTileWithFlowers(room, seat, fromBack = false) {
  while (room.deck.length > 14) {
    const tile = fromBack ? room.deck.pop() : room.deck.shift();
    if (tile >= 34) {
      room.flowers[seat].push(tile);
      const name = room.seats[seat]?.name || WINDS[seat];
      addLog(room, `🌸 ${name} 補花摸到【${TILE_NAMES[tile]}】`);
      setBubble(room, seat, `補花！摸到${TILE_NAMES[tile]}🌸`);
      fromBack = true;
    } else {
      room.hands[seat].push(tile);
      return tile;
    }
  }
  return null;
}

function startNewRound(room) {
  if (room.timer) clearTimeout(room.timer);
  room.deck = createDeck144();
  room.hands = [[], [], [], []];
  room.melds = [[], [], [], []];
  room.rivers = [[], [], [], []];
  room.flowers = [[], [], [], []];
  room.lastDiscard = null;
  room.pendingClaims = {};
  room.bubbles = [null, null, null, null];
  room.result = null;
  room.finalTournamentSummary = null;
  room.justDrewFromKong = false;

  for (let i = 0; i < 13; i++) {
    for (let s = 0; s < 4; s++) {
      const seat = (room.dealer + s) % 4;
      drawTileWithFlowers(room, seat, false);
    }
  }
  for (let s = 0; s < 4; s++) sortHand(room.hands[s]);

  room.turn = room.dealer;
  room.phase = 'discard';
  drawTileWithFlowers(room, room.dealer, false);

  addLog(room, `🎲 ${WINDS[room.roundWind]}圈${WINDS[room.dealer]}局開始！莊家：${room.seats[room.dealer].name}`);
  broadcastState(room);
  scheduleTurnAction(room);
}

function handleDrawGame(room) {
  if (room.timer) clearTimeout(room.timer);
  room.phase = 'over';
  room.deadline = 0;
  room.honba++;
  room.result = {
    headline: '🌊 荒牌流局！莊家連莊',
    sub: `海底剩餘 14 張王牌，無人食胡，本局流局（${room.honba}連莊）`,
    yaku: []
  };
  addLog(room, '🌊 海底牌摸盡，荒牌流局！');
  voiceBroadcast(room, '荒牌流局');
  broadcastState(room);
}

function finishWin(room, winnerSeat, loserSeat, winTile, isTsumo, extraFlags = {}) {
  if (room.timer) clearTimeout(room.timer);
  const fullHand = isTsumo ? [...room.hands[winnerSeat]] : [...room.hands[winnerSeat], winTile];
  const { yaku, totalFan } = evaluateHongKongYaku(room, winnerSeat, fullHand, room.melds[winnerSeat], isTsumo, extraFlags);
  const basePts = calcHongKongPoints(totalFan, room.scoringMode) * 100;
  const honbaBonus = room.honba * 100;

  const winnerName = room.seats[winnerSeat].name;
  room.stats[winnerSeat].wins++;
  if (isTsumo) room.stats[winnerSeat].tsumo++;
  if (totalFan > room.stats[winnerSeat].maxFan) room.stats[winnerSeat].maxFan = totalFan;

  let subText = '';
  if (isTsumo) {
    let totalWon = 0;
    for (let s = 0; s < 4; s++) {
      if (s === winnerSeat) continue;
      const isDealerInvolvement = (s === room.dealer || winnerSeat === room.dealer);
      const pay = (isDealerInvolvement ? basePts * 2 : basePts) + honbaBonus;
      room.scores[s] -= pay;
      totalWon += pay;
    }
    room.scores[winnerSeat] += totalWon;
    subText = `${winnerName} 自摸 ${totalFan} 番，三家共付 +${totalWon.toLocaleString()} 點！`;
    voiceBroadcast(room, `${winnerName}自摸，${totalFan}番！`);
  } else {
    room.stats[loserSeat].dealIns++;
    const loserName = room.seats[loserSeat].name;
    const isDealerInvolvement = (loserSeat === room.dealer || winnerSeat === room.dealer);
    const pay = (isDealerInvolvement ? basePts * 2 : basePts) + honbaBonus;
    room.scores[loserSeat] -= pay;
    room.scores[winnerSeat] += pay;
    subText = `${winnerName} 食出 ${loserName} 的【${TILE_NAMES[winTile]}】（${totalFan} 番），得 +${pay.toLocaleString()} 點！`;
    voiceBroadcast(room, `${winnerName}食胡，${totalFan}番！`);
  }

  const standingBeforeWin = [...room.hands[winnerSeat]];
  if (isTsumo) {
    const idx = standingBeforeWin.indexOf(winTile);
    if (idx >= 0) standingBeforeWin.splice(idx, 1);
  }
  sortHand(standingBeforeWin);

  room.phase = 'over';
  room.deadline = 0;
  room.result = {
    headline: isTsumo ? `🎉 ${winnerName} 自摸食胡（${totalFan} 番）` : `🎉 ${winnerName} 食胡（${totalFan} 番）`,
    sub: subText,
    yaku,
    winnerSeat,
    winTile,
    winnerMelds: room.melds[winnerSeat],
    winnerStandingHand: standingBeforeWin
  };

  addLog(room, `🏆 ${subText}`);

  if (winnerSeat === room.dealer) {
    room.honba++;
  } else {
    room.honba = 0;
    room.dealer = (room.dealer + 1) % 4;
    if (room.dealer === 0) {
      room.roundWind = (room.roundWind + 1) % 4;
      if (room.roundWind === 0) {
        const ranked = room.seats.map((s, idx) => ({ idx, name: s.name, score: room.scores[idx] }))
          .sort((a, b) => b.score - a.score);
        room.finalTournamentSummary = {
          awards: [
            { badge: '👑 雀神總冠軍', name: ranked[0].name, detail: `總分 ${ranked[0].score.toLocaleString()}` },
            { badge: '🥈 雀聖亞軍', name: ranked[1].name, detail: `總分 ${ranked[1].score.toLocaleString()}` },
            { badge: '🥉 雀俠季軍', name: ranked[2].name, detail: `總分 ${ranked[2].score.toLocaleString()}` },
            { badge: '💸 慈善雀王', name: ranked[3].name, detail: `總分 ${ranked[3].score.toLocaleString()}` }
          ]
        };
      }
    }
  }

  broadcastState(room);
}

function advanceTurnTo(room, nextSeat, fromBack = false) {
  if (room.deck.length <= 14) {
    handleDrawGame(room);
    return;
  }
  room.turn = nextSeat;
  room.phase = 'discard';
  room.pendingClaims = {};
  room.justDrewFromKong = fromBack;
  const drawn = drawTileWithFlowers(room, nextSeat, fromBack);
  if (drawn === null) {
    handleDrawGame(room);
    return;
  }
  broadcastState(room);
  scheduleTurnAction(room);
}

function checkClaimsAfterDiscard(room, discardSeat, tile) {
  const claims = {};
  let hasAnyClaim = false;

  for (let offset = 1; offset <= 3; offset++) {
    const s = (discardSeat + offset) % 4;
    const hand = room.hands[s];
    const counts = getCounts(hand);
    const opt = { tile, ron: false, pon: false, kan: false, chiCombos: [] };

    if (canWin([...hand, tile], room.melds[s])) {
      const evalRes = evaluateHongKongYaku(room, s, [...hand, tile], room.melds[s], false, { lastTile: room.deck.length <= 14 });
      if (evalRes.totalFan >= room.minFan) opt.ron = true;
    }
    if (counts[tile] >= 2) opt.pon = true;
    if (counts[tile] >= 3 && room.deck.length > 14) opt.kan = true;

    if (offset === 1 && tile < 27) {
      const r = tile % 9;
      if (r >= 2 && counts[tile - 2] > 0 && counts[tile - 1] > 0) opt.chiCombos.push([tile - 2, tile - 1]);
      if (r >= 1 && r <= 7 && counts[tile - 1] > 0 && counts[tile + 1] > 0) opt.chiCombos.push([tile - 1, tile + 1]);
      if (r <= 6 && counts[tile + 1] > 0 && counts[tile + 2] > 0) opt.chiCombos.push([tile + 1, tile + 2]);
    }

    if (opt.ron || opt.pon || opt.kan || opt.chiCombos.length > 0) {
      claims[s] = opt;
      hasAnyClaim = true;
    }
  }

  if (!hasAnyClaim) {
    advanceTurnTo(room, (discardSeat + 1) % 4, false);
    return;
  }

  room.phase = 'claim';
  room.pendingClaims = claims;
  room.claimDecisions = {};

  Object.keys(claims).forEach(seatStr => {
    const s = Number(seatStr);
    const seatObj = room.seats[s];
    const opt = claims[s];
    if (!seatObj.isAi && !seatObj.isAuto && seatObj.autoWin && opt.ron) {
      room.claimDecisions[s] = { action: 'ron' };
    } else if (seatObj.isAi || seatObj.isAuto) {
      if (opt.ron) room.claimDecisions[s] = { action: 'ron' };
      else if (opt.kan && Math.random() < 0.7) room.claimDecisions[s] = { action: 'minkan' };
      else if (opt.pon && Math.random() < 0.65) room.claimDecisions[s] = { action: 'pon' };
      else if (opt.chiCombos.length > 0 && Math.random() < 0.45) room.claimDecisions[s] = { action: 'chi', combo: opt.chiCombos[0] };
      else room.claimDecisions[s] = { action: 'pass' };
    }
  });

  if (Object.keys(room.claimDecisions).length === Object.keys(claims).length) {
    resolveAllClaims(room);
    return;
  }

  room.deadline = Date.now() + 10000;
  broadcastState(room);
  if (room.timer) clearTimeout(room.timer);
  room.timer = setTimeout(() => {
    Object.keys(room.pendingClaims).forEach(s => {
      if (!room.claimDecisions[s]) room.claimDecisions[s] = { action: 'pass' };
    });
    resolveAllClaims(room);
  }, 10200);
}

function resolveAllClaims(room) {
  if (room.timer) clearTimeout(room.timer);
  const { seat: discardSeat, tile } = room.lastDiscard;
  const decisions = room.claimDecisions || {};

  for (let offset = 1; offset <= 3; offset++) {
    const s = (discardSeat + offset) % 4;
    if (decisions[s]?.action === 'ron') {
      room.rivers[discardSeat].pop();
      finishWin(room, s, discardSeat, tile, false);
      return;
    }
  }

  for (let offset = 1; offset <= 3; offset++) {
    const s = (discardSeat + offset) % 4;
    const act = decisions[s]?.action;
    if (act === 'pon' || act === 'minkan') {
      room.rivers[discardSeat].pop();
      const need = act === 'minkan' ? 3 : 2;
      for (let k = 0; k < need; k++) {
        const idx = room.hands[s].indexOf(tile);
        if (idx >= 0) room.hands[s].splice(idx, 1);
      }
      room.melds[s].push({
        type: act === 'minkan' ? 'kan' : 'pon',
        tiles: act === 'minkan' ? [tile, tile, tile, tile] : [tile, tile, tile]
      });
      const label = act === 'minkan' ? '槓' : '碰';
      addLog(room, `⚡ ${room.seats[s].name} ${label}了【${TILE_NAMES[tile]}】`);
      voiceBroadcast(room, label);
      if (act === 'minkan') {
        advanceTurnTo(room, s, true);
      } else {
        room.turn = s;
        room.phase = 'discard';
        room.pendingClaims = {};
        broadcastState(room);
        scheduleTurnAction(room);
      }
      return;
    }
  }

  const nextSeat = (discardSeat + 1) % 4;
  if (decisions[nextSeat]?.action === 'chi') {
    const combo = decisions[nextSeat].combo;
    if (combo && combo.length === 2) {
      room.rivers[discardSeat].pop();
      combo.forEach(t => {
        const idx = room.hands[nextSeat].indexOf(t);
        if (idx >= 0) room.hands[nextSeat].splice(idx, 1);
      });
      const sorted = [...combo, tile].sort((a, b) => a - b);
      room.melds[nextSeat].push({ type: 'chi', tiles: sorted });
      addLog(room, `⚡ ${room.seats[nextSeat].name} 吃了【${TILE_NAMES[tile]}】`);
      voiceBroadcast(room, '吃');
      room.turn = nextSeat;
      room.phase = 'discard';
      room.pendingClaims = {};
      broadcastState(room);
      scheduleTurnAction(room);
      return;
    }
  }

  advanceTurnTo(room, nextSeat, false);
}

function chooseAiDiscardIndex(room, seat) {
  const hand = room.hands[seat];
  const counts = getCounts(hand);
  let bestIdx = hand.length - 1;
  let lowestScore = 9999;

  hand.forEach((t, idx) => {
    let score = 0;
    if (counts[t] >= 3) score += 80;
    else if (counts[t] === 2) score += 45;
    if (t < 27) {
      const r = t % 9;
      if (r > 0 && counts[t - 1] > 0) score += 30;
      if (r < 8 && counts[t + 1] > 0) score += 30;
      if (r > 1 && counts[t - 2] > 0) score += 12;
      if (r < 7 && counts[t + 2] > 0) score += 12;
      if (r === 0 || r === 8) score -= 5;
    } else {
      if (counts[t] === 1) score -= 15;
    }
    if (score < lowestScore) {
      lowestScore = score;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

function performDiscard(room, seat, index) {
  if (room.phase !== 'discard' || room.turn !== seat) return;
  const hand = room.hands[seat];
  if (index < 0 || index >= hand.length) index = hand.length - 1;
  const [tile] = hand.splice(index, 1);
  sortHand(hand);
  room.rivers[seat].push(tile);
  room.lastDiscard = { seat, tile };
  room.justDrewFromKong = false;

  addLog(room, `🀄 ${room.seats[seat].name} 打出【${TILE_NAMES[tile]}】`);
  voiceBroadcast(room, TILE_NAMES[tile]);
  checkClaimsAfterDiscard(room, seat, tile);
}

function scheduleTurnAction(room) {
  if (room.timer) clearTimeout(room.timer);
  if (room.phase !== 'discard') return;
  const seat = room.turn;
  const seatObj = room.seats[seat];
  if (!seatObj) return;

  const canTsumo = canWin(room.hands[seat], room.melds[seat]) &&
    evaluateHongKongYaku(room, seat, room.hands[seat], room.melds[seat], true, { kongBloom: room.justDrewFromKong }).totalFan >= room.minFan;

  if ((seatObj.isAi || seatObj.isAuto || seatObj.autoWin) && canTsumo) {
    room.timer = setTimeout(() => finishWin(room, seat, -1, room.hands[seat][room.hands[seat].length - 1], true, { kongBloom: room.justDrewFromKong }), 600);
    return;
  }

  if (seatObj.isAi || seatObj.isAuto) {
    room.deadline = 0;
    room.timer = setTimeout(() => {
      const idx = chooseAiDiscardIndex(room, seat);
      performDiscard(room, seat, idx);
    }, seatObj.isAi ? 950 : 750);
  } else {
    room.deadline = Date.now() + 18000;
    broadcastState(room);
    room.timer = setTimeout(() => {
      performDiscard(room, seat, room.hands[seat].length - 1);
    }, 18200);
  }
}

io.on('connection', (socket) => {
  socket.emit('room_list_update', []);
  broadcastRoomList();

  socket.on('get_room_list', () => broadcastRoomList());

  socket.on('join_room', ({ roomId, password = '', isPrivate = false, playerId, playerName, avatarId, targetSeat = -1, asSpectator = false }) => {
    if (!/^\d{6}$/.test(roomId)) {
      socket.emit('error_msg', '房號必須為 6 位數字');
      return;
    }
    let room = rooms.get(roomId);
    if (!room) {
      room = createRoom(roomId, password, isPrivate);
      room.hostPlayerId = playerId;
      rooms.set(roomId, room);
    } else if (room.password && room.password !== password) {
      socket.emit('error_msg', '房間密碼錯誤！');
      return;
    }

    socket.join(roomId);
    socket.data = { roomId, playerId };

    if (asSpectator) {
      room.spectators = room.spectators.filter(sp => sp.playerId !== playerId);
      room.spectators.push({ playerId, name: playerName, socketId: socket.id });
      addLog(room, `👀 ${playerName} 進入旁觀席觀戰`);
      broadcastState(room);
      broadcastRoomList();
      return;
    }

    let seatIdx = room.seats.findIndex(s => s && !s.isAi && s.playerId === playerId);
    if (seatIdx >= 0) {
      room.seats[seatIdx].socketId = socket.id;
      room.seats[seatIdx].name = playerName;
      room.seats[seatIdx].avatarId = avatarId;
      broadcastState(room);
      socket.to(roomId).emit('rtc_peer_ready', { playerId });
      return;
    }

    if (room.phase === 'lobby') {
      seatIdx = room.seats.findIndex(s => s === null);
      if (seatIdx === -1) {
        socket.emit('room_full_spectate');
        return;
      }
      room.seats[seatIdx] = { playerId, name: playerName, avatarId, socketId: socket.id, isAi: false, isAuto: false, autoWin: false, micOn: false, camOn: false };
      addLog(room, `👋 ${playerName} 入座【${WINDS[seatIdx]}】位`);
      broadcastState(room);
      broadcastRoomList();
      socket.to(roomId).emit('rtc_peer_ready', { playerId });
      return;
    }

    const aiSeats = [];
    room.seats.forEach((s, idx) => {
      if (s && s.isAi) {
        aiSeats.push({ seat: idx, wind: WINDS[(idx - room.dealer + 4) % 4], name: s.name, avatarId: s.avatarId, score: room.scores[idx] });
      }
    });

    if (aiSeats.length === 0) {
      socket.emit('room_full_spectate');
      return;
    }

    if (targetSeat >= 0 && room.seats[targetSeat]?.isAi) {
      room.seats[targetSeat] = { playerId, name: playerName, avatarId, socketId: socket.id, isAi: false, isAuto: false, autoWin: false, micOn: false, camOn: false };
      addLog(room, `🔄 ${playerName} 接管了【${WINDS[targetSeat]}】位！`);
      broadcastState(room);
      broadcastRoomList();
      socket.to(roomId).emit('rtc_peer_ready', { playerId });
      return;
    }

    socket.emit('select_ai_seat', {
      roomId,
      roundText: `${WINDS[room.roundWind]}圈${WINDS[room.dealer]}局`,
      aiSeats
    });
  });

  // ==================== WebRTC 語音與視訊信令轉發 ====================
  socket.on('rtc_media_status', ({ micOn, camOn }) => {
    const room = rooms.get(socket.data?.roomId);
    if (!room) return;
    const seat = room.seats.findIndex(s => s && !s.isAi && s.playerId === socket.data.playerId);
    if (seat >= 0) {
      room.seats[seat].micOn = Boolean(micOn);
      room.seats[seat].camOn = Boolean(camOn);
      broadcastState(room);
    }
  });

  socket.on('rtc_signal', ({ targetPlayerId, signal }) => {
    const room = rooms.get(socket.data?.roomId);
    if (!room) return;
    const fromPlayerId = socket.data.playerId;
    const targetSeat = room.seats.find(s => s && !s.isAi && s.playerId === targetPlayerId);
    const targetSpec = room.spectators.find(sp => sp.playerId === targetPlayerId);
    const destSocketId = targetSeat?.socketId || targetSpec?.socketId;
    if (destSocketId) {
      io.to(destSocketId).emit('rtc_signal', { fromPlayerId, signal });
    }
  });

  socket.on('rtc_request_peers', () => {
    const room = rooms.get(socket.data?.roomId);
    if (!room) return;
    const fromPlayerId = socket.data.playerId;
    socket.to(room.roomId).emit('rtc_peer_ready', { playerId: fromPlayerId });
  });

  socket.on('update_rules', ({ minFan, maxFan, scoringMode }) => {
    const room = rooms.get(socket.data?.roomId);
    if (!room || room.hostPlayerId !== socket.data?.playerId) return;
    room.minFan = Number(minFan);
    room.maxFan = Number(maxFan);
    room.scoringMode = scoringMode;
    broadcastState(room);
  });

  socket.on('fill_ai_and_start', ({ minFan, maxFan, scoringMode }) => {
    const room = rooms.get(socket.data?.roomId);
    if (!room || room.hostPlayerId !== socket.data?.playerId) return;
    if (minFan !== undefined) room.minFan = Number(minFan);
    if (maxFan !== undefined) room.maxFan = Number(maxFan);
    if (scoringMode) room.scoringMode = scoringMode;

    const usedNames = new Set(room.seats.filter(Boolean).map(s => s.name));
    let aiIdx = 0;
    for (let s = 0; s < 4; s++) {
      if (!room.seats[s]) {
        while (usedNames.has(AI_PROFILES[aiIdx % AI_PROFILES.length].name)) aiIdx++;
        const prof = AI_PROFILES[aiIdx % AI_PROFILES.length];
        usedNames.add(prof.name);
        room.seats[s] = { playerId: `ai_${s}`, name: prof.name, avatarId: prof.avatarId, isAi: true };
        aiIdx++;
      }
    }
    startNewRound(room);
    broadcastRoomList();
  });

  socket.on('discard_tile', ({ index }) => {
    const room = rooms.get(socket.data?.roomId);
    if (!room) return;
    const seat = room.seats.findIndex(s => s && !s.isAi && s.playerId === socket.data.playerId);
    if (seat >= 0) performDiscard(room, seat, index);
  });

  socket.on('declare_tsumo', () => {
    const room = rooms.get(socket.data?.roomId);
    if (!room || room.phase !== 'discard') return;
    const seat = room.seats.findIndex(s => s && !s.isAi && s.playerId === socket.data.playerId);
    if (seat !== room.turn) return;
    if (canWin(room.hands[seat], room.melds[seat])) {
      const winTile = room.hands[seat][room.hands[seat].length - 1];
      finishWin(room, seat, -1, winTile, true, { kongBloom: room.justDrewFromKong });
    }
  });

  socket.on('declare_self_kan', ({ type, tile }) => {
    const room = rooms.get(socket.data?.roomId);
    if (!room || room.phase !== 'discard') return;
    const seat = room.seats.findIndex(s => s && !s.isAi && s.playerId === socket.data.playerId);
    if (seat !== room.turn) return;

    if (type === 'ankan') {
      let removed = 0;
      room.hands[seat] = room.hands[seat].filter(t => {
        if (t === tile && removed < 4) { removed++; return false; }
        return true;
      });
      if (removed === 4) {
        room.melds[seat].push({ type: 'ankan', tiles: [-1, tile, tile, -1] });
        addLog(room, `🀄 ${room.seats[seat].name} 暗槓了【${TILE_NAMES[tile]}】`);
        voiceBroadcast(room, '暗槓');
        advanceTurnTo(room, seat, true);
      }
    } else if (type === 'kakan') {
      const idx = room.hands[seat].indexOf(tile);
      const meld = room.melds[seat].find(m => m.type === 'pon' && m.tiles[0] === tile);
      if (idx >= 0 && meld) {
        room.hands[seat].splice(idx, 1);
        meld.type = 'kan';
        meld.tiles.push(tile);
        addLog(room, `🀄 ${room.seats[seat].name} 加槓了【${TILE_NAMES[tile]}】`);
        voiceBroadcast(room, '加槓');
        advanceTurnTo(room, seat, true);
      }
    }
  });

  socket.on('claim_response', ({ action, combo }) => {
    const room = rooms.get(socket.data?.roomId);
    if (!room || room.phase !== 'claim') return;
    const seat = room.seats.findIndex(s => s && !s.isAi && s.playerId === socket.data.playerId);
    if (seat < 0 || !room.pendingClaims[seat]) return;
    room.claimDecisions[seat] = { action, combo };
    if (Object.keys(room.claimDecisions).length === Object.keys(room.pendingClaims).length) {
      resolveAllClaims(room);
    }
  });

  socket.on('toggle_auto_play', (payload) => {
    const room = rooms.get(socket.data?.roomId);
    if (!room) return;
    const seat = room.seats.findIndex(s => s && !s.isAi && s.playerId === socket.data.playerId);
    if (seat < 0) return;
    const sObj = room.seats[seat];
    if (payload && payload.mode) {
      sObj.isAuto = true;
      sObj.autoMode = payload.mode;
    } else {
      sObj.isAuto = !sObj.isAuto;
    }
    broadcastState(room);
    if (sObj.isAuto && room.phase === 'discard' && room.turn === seat) scheduleTurnAction(room);
  });

  socket.on('toggle_auto_win', () => {
    const room = rooms.get(socket.data?.roomId);
    if (!room) return;
    const seat = room.seats.findIndex(s => s && !s.isAi && s.playerId === socket.data.playerId);
    if (seat < 0) return;
    room.seats[seat].autoWin = !room.seats[seat].autoWin;
    broadcastState(room);
  });

  socket.on('send_chat_bubble', ({ text, targetSeat, throwType }) => {
    const room = rooms.get(socket.data?.roomId);
    if (!room) return;
    const seat = room.seats.findIndex(s => s && !s.isAi && s.playerId === socket.data.playerId);
    if (throwType) {
      io.to(room.roomId).emit('throw_prop_fx', { throwType, targetSeat });
      return;
    }
    if (seat >= 0 && text) {
      setBubble(room, seat, text.slice(0, 20));
      broadcastState(room);
    } else {
      const sp = room.spectators.find(x => x.playerId === socket.data.playerId);
      if (sp && text) {
        io.to(room.roomId).emit('spectator_danmaku', { name: sp.name, text: text.slice(0, 24) });
      }
    }
  });

  socket.on('leave_room', () => {
    const { roomId, playerId } = socket.data || {};
    const room = rooms.get(roomId);
    if (!room) return;
    socket.leave(roomId);
    socket.to(roomId).emit('rtc_peer_left', { playerId });
    room.spectators = room.spectators.filter(sp => sp.playerId !== playerId);
    const seat = room.seats.findIndex(s => s && !s.isAi && s.playerId === playerId);
    if (seat >= 0) {
      if (room.phase === 'lobby') {
        room.seats[seat] = null;
      } else {
        const prof = AI_PROFILES[seat % AI_PROFILES.length];
        room.seats[seat] = { playerId: `ai_${seat}`, name: `${prof.name}(代打)`, avatarId: prof.avatarId, isAi: true };
        if (room.phase === 'discard' && room.turn === seat) scheduleTurnAction(room);
      }
      const nextHuman = room.seats.find(s => s && !s.isAi);
      if (nextHuman) room.hostPlayerId = nextHuman.playerId;
      broadcastState(room);
    }
    if (!room.seats.some(s => s && !s.isAi) && room.spectators.length === 0) {
      if (room.timer) clearTimeout(room.timer);
      rooms.delete(roomId);
    }
    broadcastRoomList();
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🀄 香港麻將伺服器已啟動：http://localhost:${PORT}`);
});
