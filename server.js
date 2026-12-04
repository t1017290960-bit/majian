<!DOCTYPE html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<script src="https://cdn.tailwindcss.com"></script>
<script src="/socket.io/socket.io.js"></script>
<title>香港麻將 · 手機/電腦全功能正宗雀館</title>
<style>
:root { color-scheme: dark; }
* {
  box-sizing: border-box;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
}
html, body {
  margin: 0;
  padding: 0;
  overscroll-behavior: none;
  background: radial-gradient(circle at 50% 25%, #16493e 0%, #0a2923 55%, #041512 100%);
  color: #f5f4e9;
  font-family: system-ui, -apple-system, "Noto Sans TC", "PingFang TC", sans-serif;
  min-height: 100dvh;
  overflow-x: hidden;
}

.app-shell {
  min-height: 100dvh;
  padding: max(4px, env(safe-area-inset-top)) 6px max(6px, env(safe-area-inset-bottom));
  max-width: 1120px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
}

/* ==================== 1. 擬真立體竹絲玉石麻將牌 ==================== */
.tile {
  position: relative;
  width: 50px;
  height: 70px;
  padding: 6.5px 3px 3px;
  border-radius: 8px;
  background:
    linear-gradient(180deg,
      #145338 0%,
      #257a55 9%,
      #16593c 13.5%,
      #d6cfb8 14.5%,
      #fcfaf0 18%,
      #f5f1e3 88%,
      #cbc3ab 100%);
  border: 1px solid #dfd8c2;
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,0.65),
    0 4px 0 #948b73,
    0 6px 0 #665f4d,
    0 9px 14px rgba(0, 0, 0, 0.65);
  display: inline-flex;
  align-items: stretch;
  justify-content: stretch;
  flex-shrink: 0;
  transition: transform 0.14s cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 0.14s ease;
  cursor: pointer;
  touch-action: none;
}
.tile:hover:not(:disabled) { transform: translateY(-7px); }
.tile.selected {
  transform: translateY(-15px) scale(1.04);
  border-color: #fde047;
  box-shadow:
    inset 0 1px 0 #fff,
    0 15px 0 #b89128,
    0 18px 0 #785c12,
    0 22px 24px rgba(0, 0, 0, 0.85);
  z-index: 15;
}
.tile.drawn-gap { margin-left: 10px; }
.tile.tenpai-hint::after {
  content: '聽';
  position: absolute;
  top: -8px; right: -4px;
  background: linear-gradient(180deg, #fbbf24, #d97706);
  color: #0f172a;
  font-size: 10px; font-weight: 900;
  padding: 1px 5px; border-radius: 99px;
  border: 1px solid #fef08a;
  box-shadow: 0 2px 5px rgba(0,0,0,0.6);
  z-index: 5;
}
.tile:disabled { cursor: default; }

.tile .face {
  width: 100%; height: 100%;
  border-radius: 5px;
  background: radial-gradient(circle at 30% 25%, #ffffff 0%, #faf6e8 60%, #ece5cf 100%);
  box-shadow:
    inset 0 1px 2px rgba(0, 0, 0, 0.12),
    inset 0 0 0 1px rgba(180, 170, 145, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.tile svg { width: 100%; height: 100%; display: block; pointer-events: none; }

/* 結算食胡展示專用牌面 */
.win-showcase-tile {
  position: relative;
  display: inline-flex;
  width: 36px;
  height: 50px;
  padding: 4.5px 2px 2px;
  border-radius: 6px;
  background: linear-gradient(180deg, #145338 0%, #257a55 11%, #fcfaf0 18%, #efe9d5 100%);
  border: 1px solid #dfd8c2;
  box-shadow: 0 3px 0 #8c826a, 0 5px 10px rgba(0,0,0,0.6);
  flex-shrink: 0;
}
.win-showcase-tile .face {
  width: 100%; height: 100%;
  border-radius: 3.5px;
  background: #fffefa;
  display: flex; align-items: center; justify-content: center;
}
.win-showcase-tile svg { width: 100%; height: 100%; display: block; }
.win-showcase-tile.winning-tile {
  border: 2px solid #fde047;
  box-shadow: 0 0 14px #fbbf24, 0 3px 0 #b89128;
  transform: translateY(-4px);
}
.win-showcase-tile.winning-tile::after {
  content: '胡';
  position: absolute;
  top: -8px; right: -5px;
  background: #ef4444;
  color: #fff;
  font-size: 9px;
  font-weight: 900;
  padding: 0 4px;
  border-radius: 99px;
  border: 1px solid #fef08a;
  box-shadow: 0 2px 4px rgba(0,0,0,0.7);
}

/* 手機觸控滑動放大預覽浮標 */
.mobile-magnifier {
  position: fixed;
  left: 50%;
  bottom: 185px;
  transform: translateX(-50%);
  z-index: 80;
  pointer-events: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  animation: magPop 0.12s ease-out;
}
@keyframes magPop {
  from { opacity: 0; transform: translate(-50%, 10px) scale(0.85); }
  to { opacity: 1; transform: translate(-50%, 0) scale(1); }
}
.mag-card {
  width: 68px;
  height: 96px;
  padding: 8px 4px 4px;
  border-radius: 11px;
  background: linear-gradient(180deg, #145338 0%, #257a55 12%, #fcfaf0 18%, #f2eee0 100%);
  border: 2px solid #fde047;
  box-shadow: 0 14px 30px rgba(0,0,0,0.85);
}
.mag-card .face { width: 100%; height: 100%; background: #fffefa; border-radius: 6px; }

/* ==================== 2. 底部固定手牌操作台 ==================== */
.sticky-hand-dock {
  position: sticky;
  bottom: max(4px, env(safe-area-inset-bottom));
  z-index: 50;
  background: linear-gradient(180deg, rgba(6, 46, 36, 0.96) 0%, rgba(4, 18, 16, 0.99) 100%);
  backdrop-filter: blur(10px);
  border: 2px solid rgba(245, 158, 11, 0.65);
  border-radius: 16px;
  padding: 7px 10px;
  box-shadow: 0 -8px 28px rgba(0, 0, 0, 0.75), 0 10px 25px rgba(0, 0, 0, 0.85);
}

/* ==================== 3. 虛擬人物頭像、語音氣泡與彈幕 ==================== */
.avatar-badge {
  width: 38px;
  height: 38px;
  border-radius: 999px;
  overflow: hidden;
  border: 2px solid #fbbf24;
  background: #0f172a;
  box-shadow: 0 4px 10px rgba(0,0,0,0.65);
  flex-shrink: 0;
}
.avatar-badge svg { width: 100%; height: 100%; display: block; }

.speech-bubble {
  position: absolute;
  z-index: 45;
  background: #fffbeb;
  color: #1e293b;
  font-size: 11px;
  font-weight: 900;
  padding: 3px 9px;
  border-radius: 12px;
  border: 2px solid #f59e0b;
  box-shadow: 0 6px 14px rgba(0,0,0,0.6);
  white-space: nowrap;
  pointer-events: none;
  animation: bubblePop 0.28s cubic-bezier(0.18, 0.89, 0.32, 1.28);
}
@keyframes bubblePop {
  0% { opacity: 0; transform: scale(0.5); }
  100% { opacity: 1; transform: scale(1); }
}

.danmaku-item {
  position: absolute;
  right: -250px;
  background: rgba(15, 23, 42, 0.85);
  border: 1px solid #38bdf8;
  color: #e0f2fe;
  padding: 3px 12px;
  border-radius: 99px;
  font-size: 12px;
  font-weight: 800;
  white-space: nowrap;
  z-index: 48;
  animation: danmakuFly 6s linear forwards;
}
@keyframes danmakuFly {
  from { transform: translateX(0); }
  to { transform: translateX(-1150px); }
}

/* ==================== 4. 高利用率中央真人打牌 3D 牌桌（空間全面撐滿） ==================== */
.table-stage {
  perspective: 1250px;
  padding: 0;
  flex: 1;
  display: flex;
  align-items: stretch;
}
.mahjong-felt {
  position: relative;
  width: 100%;
  max-width: 1080px;
  min-height: 465px;
  margin: 0 auto;
  border-radius: 24px;
  border: 8px solid #5e371d;
  background:
    radial-gradient(ellipse at 50% 50%, rgba(42, 148, 108, 0.38) 0%, rgba(10, 62, 46, 0.88) 78%),
    repeating-linear-gradient(45deg, #136146 0px, #136146 2px, #11583f 2px, #11583f 4px);
  box-shadow: inset 0 0 0 3px #c58c53, inset 0 0 55px #031f17cc, 0 16px 36px #000000aa;
  transform: rotateX(7deg);
  transform-style: preserve-3d;
  display: grid;
  grid-template-columns: 128px 1fr 128px;
  grid-template-rows: 86px 1fr 56px;
  padding: 6px;
  overflow: hidden;
  transition: transform 0.08s ease;
}
.mahjong-felt.table-shake { animation: tableImpact 0.22s ease-out; }
@keyframes tableImpact {
  0% { transform: rotateX(7deg) translateY(0); }
  35% { transform: rotateX(7deg) translateY(4px) scale(0.996); }
  100% { transform: rotateX(7deg) translateY(0); }
}

.opp-rack { display: flex; align-items: center; justify-content: center; position: relative; }
.opp-top { grid-column: 1 / 4; grid-row: 1; flex-direction: column; justify-content: flex-start; padding-top: 2px; }
.opp-left { grid-column: 1; grid-row: 2; flex-direction: column; justify-content: center; align-items: flex-start; padding-left: 4px; }
.opp-right { grid-column: 3; grid-row: 2; flex-direction: column; justify-content: center; align-items: flex-end; padding-right: 4px; }

.stand-back {
  display: inline-block; width: 22px; height: 30px; margin: 0 1px; border-radius: 4px;
  background: linear-gradient(180deg, #f3efe0 0%, #dcd5be 15%, #2d7a58 17%, #1b543b 85%, #113827 100%);
  border: 1px solid #d5cfb8; box-shadow: 0 3px 0 #0d2b1e, 0 4px 6px #00000080;
}
.side-back {
  display: block; width: 25px; height: 12px; margin: 1px 0; border-radius: 3px;
  background: linear-gradient(90deg, #f3efe0 0%, #dcd5be 18%, #2d7a58 20%, #1b543b 100%);
  border: 1px solid #cfc9b2; box-shadow: 0 2px 0 #0d2b1e;
}

.opp-meld-tile {
  display: inline-flex;
  width: 24px;
  height: 33px;
  padding: 2.5px 1.5px 1.5px;
  background: linear-gradient(180deg, #1b6344 0%, #dcd5be 15%, #fcfaf0 22%, #efe9d5 100%);
  border: 1px solid #cfc9b2;
  border-radius: 3.5px;
  box-shadow: 0 2px 0 #7b7562, 0 2px 4px rgba(0,0,0,0.45);
}
.opp-meld-tile .face {
  width: 100%; height: 100%;
  border-radius: 2px;
  background: #fcfaf0;
  display: flex; align-items: center; justify-content: center;
}
.opp-meld-tile svg { width: 100%; height: 100%; display: block; }
.opp-meld-tile.ankan-back {
  background: linear-gradient(180deg, #f3efe0 0%, #2d7a58 18%, #16422f 100%);
}

.side-meld-tile {
  display: flex;
  width: 31px;
  height: 22px;
  padding: 1.5px 1.5px 1.5px 3px;
  background: linear-gradient(90deg, #1b6344 0%, #dcd5be 14%, #fcfaf0 20%, #efe9d5 100%);
  border: 1px solid #cfc9b2;
  border-radius: 3.5px;
  box-shadow: 0 2px 0 #7b7562, 0 2px 4px rgba(0,0,0,0.45);
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.side-meld-tile .face {
  width: 100%; height: 100%;
  border-radius: 2px;
  background: #fcfaf0;
  display: flex; align-items: center; justify-content: center;
}
.side-meld-tile.rot-left svg { transform: rotate(90deg); width: 20px; height: 28px; flex-shrink: 0; }
.side-meld-tile.rot-right svg { transform: rotate(-90deg); width: 20px; height: 28px; flex-shrink: 0; }
.side-meld-tile.ankan-back {
  background: linear-gradient(90deg, #f3efe0 0%, #2d7a58 18%, #16422f 100%);
}

/* 中央牌河區：上下牌河橫向寬展（每排 6–8 隻） */
.center-pit {
  grid-column: 2;
  grid-row: 2;
  position: relative;
  display: grid;
  grid-template-columns: minmax(145px, 1fr) 126px minmax(145px, 1fr);
  grid-template-rows: minmax(78px, auto) 106px minmax(78px, auto);
  gap: 6px;
  align-items: center;
  justify-items: center;
  padding: 2px 4px;
}

.center-compass {
  grid-column: 2; grid-row: 2;
  width: 124px; height: 104px;
  background: radial-gradient(circle, #0d2e26, #061a15);
  border: 3px solid #c58c53; border-radius: 16px;
  box-shadow: 0 6px 18px #000000bb, inset 0 0 14px #000;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  position: relative; z-index: 5;
}
.wind-indicator { position: absolute; font-size: 12px; font-weight: 900; padding: 1px 7px; border-radius: 5px; color: #94a3b8; transition: 0.2s; }
.wind-indicator.active { background: #f59e0b; color: #0f172a; box-shadow: 0 0 10px #fbbf24; transform: scale(1.12); }
.wind-top { top: 4px; } .wind-bottom { bottom: 4px; } .wind-left { left: 5px; } .wind-right { right: 5px; }

.river-zone {
  display: flex;
  flex-wrap: wrap;
  gap: 2.5px;
  padding: 4px;
  border-radius: 9px;
  background: rgba(0, 0, 0, 0.2);
  border: 1px solid rgba(255, 255, 255, 0.06);
}
.rz-top {
  grid-column: 1 / 4;
  grid-row: 1;
  align-self: end;
  justify-content: center;
  width: 100%;
  max-width: 265px;
  min-height: 44px;
}
.rz-bottom {
  grid-column: 1 / 4;
  grid-row: 3;
  align-self: start;
  justify-content: center;
  width: 100%;
  max-width: 265px;
  min-height: 44px;
}
.rz-left {
  grid-column: 1;
  grid-row: 2;
  justify-self: end;
  align-content: center;
  width: 100%;
  max-width: 198px;
  min-height: 82px;
}
.rz-right {
  grid-column: 3;
  grid-row: 2;
  justify-self: start;
  align-content: center;
  width: 100%;
  max-width: 198px;
  min-height: 82px;
}

.river-tile {
  display: inline-flex;
  width: 28px;
  height: 39px;
  padding: 3px 1.8px 1.8px;
  background: linear-gradient(180deg, #1b6344 0%, #dcd5be 15%, #fcfaf0 22%, #efe9d5 100%);
  border: 1px solid #cfc9b2;
  border-radius: 4.5px;
  box-shadow: 0 2px 0 #7b7562, 0 3px 5px rgba(0,0,0,0.5);
  position: relative;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.river-tile .face {
  width: 100%; height: 100%;
  border-radius: 2.5px;
  background: #fcfaf0;
  display: flex; align-items: center; justify-content: center;
}
.river-tile svg { width: 100%; height: 100%; display: block; }
.river-tile.ankan-back {
  background: linear-gradient(180deg, #f3efe0 0%, #2d7a58 18%, #16422f 100%);
}
.river-tile.same-highlight {
  outline: 2.5px solid #38bdf8;
  box-shadow: 0 0 14px #38bdf8;
  transform: scale(1.14);
  z-index: 12;
}
.river-tile.latest-pulse {
  outline: 2.5px solid #fbbf24;
  box-shadow: 0 0 14px #fbbf24ee;
  animation: pulseTile 1.1s infinite alternate;
  z-index: 10;
}
@keyframes pulseTile { from { transform: scale(1.04); } to { transform: scale(1.13); } }

.fx-layer { position: absolute; inset: 0; pointer-events: none; z-index: 30; overflow: hidden; }
.hand-slam-actor { position: absolute; display: flex; flex-direction: column; align-items: center; opacity: 0; }
.slam-tile-card {
  width: 46px; height: 66px; padding: 6px 3px 3px; border-radius: 8px;
  background: linear-gradient(180deg, #145338 0%, #257a55 12%, #fcfaf0 18%, #f2eee0 100%);
  box-shadow: 0 10px 24px #000000cc, 0 0 0 2px #fbbf24;
  display: flex; align-items: center; justify-content: center;
}
.slam-tile-card .face { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: #fffefa; border-radius: 5px; }
.slam-tile-card svg { width: 100%; height: 100%; }
.real-hand-svg { width: 72px; height: 80px; margin-top: -14px; filter: drop-shadow(0 8px 12px #000000aa); }

.slam-from-bottom { left: 50%; bottom: -40px; transform: translateX(-50%); animation: slamBottom 0.58s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
@keyframes slamBottom { 0% { opacity: 0; transform: translate(-50%, 60px) scale(1.25); } 45% { opacity: 1; transform: translate(-50%, -105px) scale(1.05); } 65% { opacity: 1; transform: translate(-50%, -100px) scale(0.95); } 100% { opacity: 0; transform: translate(-50%, -100px) scale(0.85); } }
.slam-from-top { left: 50%; top: -40px; transform: translateX(-50%) rotate(180deg); animation: slamTop 0.58s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
@keyframes slamTop { 0% { opacity: 0; transform: translate(-50%, -60px) rotate(180deg) scale(1.2); } 45% { opacity: 1; transform: translate(-50%, 95px) rotate(180deg) scale(1.02); } 65% { opacity: 1; transform: translate(-50%, 90px) rotate(180deg) scale(0.95); } 100% { opacity: 0; transform: translate(-50%, 90px) rotate(180deg) scale(0.85); } }
.slam-from-left { left: -40px; top: 45%; transform: translateY(-50%) rotate(90deg); animation: slamLeft 0.58s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
@keyframes slamLeft { 0% { opacity: 0; transform: translate(-60px, -50%) rotate(90deg) scale(1.2); } 45% { opacity: 1; transform: translate(145px, -50%) rotate(90deg) scale(1.02); } 65% { opacity: 1; transform: translate(140px, -50%) rotate(90deg) scale(0.95); } 100% { opacity: 0; transform: translate(140px, -50%) rotate(90deg) scale(0.85); } }
.slam-from-right { right: -40px; top: 45%; transform: translateY(-50%) rotate(-90deg); animation: slamRight 0.58s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
@keyframes slamRight { 0% { opacity: 0; transform: translate(60px, -50%) rotate(-90deg) scale(1.2); } 45% { opacity: 1; transform: translate(-145px, -50%) rotate(-90deg) scale(1.02); } 65% { opacity: 1; transform: translate(-140px, -50%) rotate(-90deg) scale(0.95); } 100% { opacity: 0; transform: translate(-140px, -50%) rotate(-90deg) scale(0.85); } }

.call-banner {
  position: absolute; left: 50%; top: 46%; transform: translate(-50%, -50%) scale(0.3);
  font-size: 48px; font-weight: 900; font-family: "KaiTi", "STKaiti", serif; color: #fde047;
  text-shadow: 0 4px 0 #991b1b, 0 0 28px #f59e0b, 0 10px 25px #000;
  background: radial-gradient(circle, rgba(153, 27, 27, 0.92), rgba(69, 10, 10, 0.85));
  border: 4px solid #fbbf24; border-radius: 22px; padding: 6px 26px; box-shadow: 0 12px 35px #000000cc;
  animation: bannerPop 0.95s cubic-bezier(0.18, 0.89, 0.32, 1.28) forwards; z-index: 40;
}
@keyframes bannerPop { 0% { opacity: 0; transform: translate(-50%, -50%) scale(0.2) rotate(-8deg); } 30% { opacity: 1; transform: translate(-50%, -50%) scale(1.12) rotate(2deg); } 75% { opacity: 1; transform: translate(-50%, -50%) scale(1) rotate(0deg); } 100% { opacity: 0; transform: translate(-50%, -60%) scale(1.15); } }

.prop-fly {
  position: absolute;
  left: 50%; top: 50%;
  font-size: 46px;
  transform: translate(-50%, -50%);
  animation: propBounce 1.1s ease-out forwards;
  z-index: 46;
}
@keyframes propBounce {
  0% { opacity: 0; transform: translate(-50%, -50%) scale(0.3); }
  40% { opacity: 1; transform: translate(-50%, -70%) scale(1.3); }
  100% { opacity: 0; transform: translate(-50%, -90%) scale(0.9); }
}

/* ==================== 5. 手機版高利用率空間適配（直屏 / 橫屏全優化） ==================== */
@media (max-width: 760px) {
  .mahjong-felt {
    transform: none;
    grid-template-columns: 62px 1fr 62px;
    grid-template-rows: 74px 1fr 48px;
    min-height: 365px;
    border-width: 5px;
    border-radius: 18px;
    padding: 3px;
  }
  .opp-left { padding-left: 1px; }
  .opp-right { padding-right: 1px; }

  .center-pit {
    grid-template-columns: 1fr 78px 1fr;
    grid-template-rows: minmax(64px, auto) 76px minmax(64px, auto);
    gap: 3px;
    padding: 1px;
  }
  .center-compass { width: 76px; height: 74px; border-width: 2px; border-radius: 12px; }
  .wind-indicator { font-size: 10px; padding: 0 4px; }

  .rz-top, .rz-bottom {
    grid-column: 1 / 4;
    max-width: 215px;
    min-height: 36px;
    padding: 2.5px;
    gap: 2px;
  }
  .rz-left, .rz-right {
    max-width: 96px;
    min-height: 64px;
    padding: 2.5px;
    gap: 2px;
  }

  .river-tile { width: 21px; height: 29px; padding: 2px 1.2px 1.2px; border-radius: 3.5px; }

  .tile {
    width: calc((100vw - 40px) / 14.2);
    max-width: 38px;
    min-width: 23px;
    height: 50px;
    padding: 4px 1.5px 2px;
    border-radius: 5px;
  }
  .win-showcase-tile { width: 25px; height: 35px; padding: 3px 1.5px 1.5px; }
  .tile.drawn-gap { margin-left: 5px; }
  .tile.selected { transform: translateY(-12px) scale(1.06); }

  .stand-back { width: 15px; height: 21px; }
  .side-back { width: 16px; height: 8px; }
  .opp-meld-tile { width: 19px; height: 26px; padding: 2px 1px 1px; }
  .side-meld-tile { width: 24px; height: 17px; }
  .side-meld-tile.rot-left svg, .side-meld-tile.rot-right svg { width: 15px; height: 21px; }

  .avatar-badge { width: 28px; height: 28px; }
  .sticky-hand-dock { padding: 6px 8px; border-radius: 14px; }
  .call-banner { font-size: 36px; padding: 4px 18px; }
}

@media (max-height: 500px) and (orientation: landscape) {
  .mahjong-felt { min-height: 230px; grid-template-rows: 58px 1fr 40px; }
  .tile { width: 38px; height: 52px; }
  .sticky-hand-dock { padding: 4px 10px; }
  #logBox { display: none; }
}
</style>
</head>
<body>
<div class="app-shell">

  <!-- 手機觸控滑動放大預覽浮標 -->
  <div id="mobileMagnifier" class="mobile-magnifier hidden">
    <div id="magCard" class="mag-card"></div>
    <div id="magLabel" class="mt-1 px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black text-xs shadow"></div>
    <div class="text-[10px] text-amber-200 font-bold mt-0.5 bg-black/70 px-2 rounded">⬆️ 往上滑動直接出牌</div>
  </div>

  <!-- 1. 房間大廳 -->
  <section id="lobbyBox" class="bg-black/45 backdrop-blur p-4 sm:p-6 rounded-2xl border border-white/15 max-w-lg w-full mx-auto my-auto shadow-2xl">
    <h1 class="text-2xl font-black text-amber-300 text-center">🀄 正宗香港麻將館（144張）</h1>
    <p class="text-xs text-center text-emerald-100/70 mt-1 mb-3">支援手機單手滑牌 · 粵語語音播報 · 拉莊包牌 · 智能託管</p>

    <div id="joinFormBox" class="space-y-3">
      <div>
        <label class="text-xs text-white/75">你的暱稱</label>
        <input id="inputName" maxlength="12" class="w-full mt-1 px-3 py-2 rounded-lg bg-white/10 border border-white/20 text-white text-base" placeholder="輸入暱稱">
      </div>

      <div>
        <label class="text-xs text-white/75">選擇你的雀館虛擬人物頭像</label>
        <div id="avatarPicker" class="grid grid-cols-3 gap-2 mt-1.5"></div>
      </div>

      <div class="pt-1">
        <div class="flex justify-between items-center mb-1.5">
          <span class="text-xs font-bold text-emerald-200">🏠 目前已開啟的牌桌（點擊直接進入或觀戰）</span>
          <button id="btnRefreshRooms" type="button" class="text-[11px] text-amber-300 hover:underline">🔄 重新整理</button>
        </div>
        <div id="activeRoomsList" class="space-y-2 max-h-36 overflow-y-auto pr-1">
          <div class="text-xs text-white/45 text-center py-3 bg-black/25 rounded-xl border border-white/10">目前尚無公開房間，可在下方建立新牌桌</div>
        </div>
      </div>

      <div class="border-t border-white/10 pt-3">
        <div class="flex justify-between items-center">
          <label class="text-xs text-white/75">建立或輸入房間號碼（6位數字）</label>
          <button id="btnGenRoom" type="button" class="text-[11px] text-amber-300 underline">🎲 隨機安全房號</button>
        </div>
        <input id="inputRoom" maxlength="6" inputmode="numeric" pattern="[0-9]*" class="w-full mt-1 px-3 py-2 rounded-lg bg-white/10 border border-white/20 text-white font-mono tracking-widest text-lg" placeholder="例如：948721">
      </div>

      <div>
        <label class="text-xs text-white/75">房間密碼（選填，留空則免密碼）</label>
        <input id="inputPwd" maxlength="16" class="w-full mt-1 px-3 py-2 rounded-lg bg-white/10 border border-white/20 text-white text-base" placeholder="設定或輸入房間密碼">
      </div>

      <label class="flex items-center gap-2 text-xs text-white/75 cursor-pointer">
        <input id="chkPrivate" type="checkbox" class="rounded bg-white/10 border-white/20">
        <span>隱藏房間（不出現在上方公開大廳列表，僅限輸入房號進入）</span>
      </label>

      <div class="grid grid-cols-3 gap-2">
        <button id="btnJoin" class="col-span-2 py-3 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 font-black shadow-lg active:scale-95 transition">建立 / 入座牌桌</button>
        <button id="btnSpectateJoin" type="button" class="py-3 rounded-xl bg-sky-500/30 hover:bg-sky-500/45 border border-sky-400/50 text-sky-200 font-black text-xs active:scale-95 transition">👀 進入觀戰</button>
      </div>
    </div>

    <div id="selectAiBox" class="hidden space-y-3">
      <div class="p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 text-center">
        <div id="selectAiTitle" class="font-black text-amber-300 text-sm">此牌局正在進行中</div>
        <div class="text-[11px] text-emerald-100/80 mt-0.5">請選擇要接管的虛擬人物座位，或直接進入旁觀席觀戰</div>
      </div>
      <div id="aiSeatList" class="space-y-2"></div>
      <div class="grid grid-cols-2 gap-2">
        <button id="btnSpectateFromSelect" type="button" class="py-2.5 rounded-xl bg-sky-500/30 hover:bg-sky-500/45 border border-sky-400/40 text-xs font-black text-sky-200">👀 進入旁觀觀戰</button>
        <button id="btnCancelSelect" type="button" class="py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white/80">返回大廳列表</button>
      </div>
    </div>
  </section>

  <!-- 2. 真人打牌主舞台 -->
  <section id="gameBox" class="hidden flex-1 flex flex-col justify-between gap-1.5">
    <div class="flex flex-wrap justify-between items-center gap-1.5 bg-black/45 px-2.5 py-1.5 rounded-xl border border-white/15">
      <div class="flex flex-wrap items-center gap-1.5">
        <button id="btnCopyRoom" type="button" class="px-2 py-0.5 bg-amber-400 active:bg-amber-300 text-slate-950 font-black text-xs rounded-full font-mono flex items-center gap-1" title="點擊複製房號分享給朋友">
          <span id="roomBadge"></span><span>📋</span>
        </button>
        <span id="hostBadge" class="hidden px-1.5 py-0.5 bg-rose-500/80 text-white font-bold text-[10px] rounded">👑房主</span>
        <span id="spectatorBadge" class="hidden px-1.5 py-0.5 bg-sky-500/80 text-white font-bold text-[10px] rounded">👀觀戰</span>
        <span id="turnInfo" class="font-bold text-xs sm:text-sm text-amber-200">等待開局...</span>
      </div>

      <div class="flex flex-wrap items-center gap-1">
        <select id="selectMinFan" class="bg-slate-900 border border-amber-400/50 text-amber-200 text-[11px] font-bold rounded-lg px-1.5 py-1">
          <option value="3" selected>3番起</option>
          <option value="1">1番起</option>
          <option value="0">0番起</option>
        </select>
        <select id="selectMaxFan" class="bg-slate-900 border border-amber-400/50 text-amber-200 text-[11px] font-bold rounded-lg px-1.5 py-1">
          <option value="10" selected>10番頂</option>
          <option value="8">8番頂</option>
          <option value="13">13番頂</option>
        </select>
        <select id="selectScoringMode" class="bg-slate-900 border border-amber-400/50 text-amber-200 text-[11px] font-bold rounded-lg px-1.5 py-1">
          <option value="half" selected>半辣上</option>
          <option value="full">辣辣上</option>
        </select>
        <span id="timerText" class="text-xs sm:text-sm font-mono text-rose-400 font-black px-1"></span>
        <button id="btnVoice" class="px-2 py-1 rounded-lg bg-white/15 text-[11px] font-bold">🗣️</button>
        <button id="btnSound" class="px-2 py-1 rounded-lg bg-white/15 text-[11px] font-bold">🔊</button>
        <button id="btnVibrate" class="px-2 py-1 rounded-lg bg-white/15 text-[11px] font-bold" title="手機震動回饋">📳</button>
        <button id="btnStatsModal" class="px-2 py-1 rounded-lg bg-amber-500/25 border border-amber-400/40 text-amber-200 text-[11px] font-bold">📊</button>
        <button id="btnStartAi" class="px-2.5 py-1 rounded-lg bg-emerald-400 text-slate-950 font-black text-xs shadow">開局</button>
        <button id="btnLeave" class="px-2 py-1 rounded-lg bg-rose-500/30 text-rose-200 text-[11px] font-bold border border-rose-400/30">離開</button>
      </div>
    </div>

    <div id="dangerAlertBar" class="hidden space-y-1"></div>

    <!-- 中央 3D 牌桌 -->
    <div class="table-stage">
      <div id="mahjongFelt" class="mahjong-felt">
        <div id="seatTop" class="opp-rack opp-top"></div>
        <div id="seatLeft" class="opp-rack opp-left"></div>
        <div id="seatRight" class="opp-rack opp-right"></div>

        <div class="center-pit">
          <div id="riverTop" class="river-zone rz-top"></div>
          <div id="riverLeft" class="river-zone rz-left"></div>

          <div class="center-compass">
            <span id="wTop" class="wind-indicator wind-top">西</span>
            <span id="wLeft" class="wind-indicator wind-left">北</span>
            <span id="wRight" class="wind-indicator wind-right">南</span>
            <span id="wBottom" class="wind-indicator wind-bottom">東</span>
            <div id="roundDisplay" class="text-[11px] sm:text-xs font-black text-amber-300">東圈東局</div>
            <div id="honbaDisplay" class="text-[9px] sm:text-[10px] text-rose-300 font-bold"></div>
            <div class="text-[10px] sm:text-xs text-emerald-200/85">餘 <b id="wallInfo" class="text-amber-300 text-xs sm:text-sm">78</b></div>
          </div>

          <div id="riverRight" class="river-zone rz-right"></div>
          <div id="riverBottom" class="river-zone rz-bottom"></div>
        </div>

        <div id="seatBottomMelds" style="grid-column:1 / 4;grid-row:3;" class="flex flex-wrap items-center justify-center gap-1.5"></div>
        <div id="fxLayer" class="fx-layer"></div>
      </div>
    </div>

    <!-- 四圈結束：雀神頒獎狀面板 -->
    <div id="tournamentAwardBox" class="hidden bg-gradient-to-b from-amber-900/95 to-slate-950/95 border-2 border-amber-300 p-3 rounded-2xl text-center shadow-2xl">
      <div class="text-lg sm:text-2xl font-black text-amber-300">🏆 東南西北四圈「一雀」圓滿頒獎典禮</div>
      <div id="awardGrid" class="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2"></div>
    </div>

    <!-- 單局結算：直接攤開食胡者完整 14 張和了牌型 + 四家復盤 -->
    <div id="resultBox" class="hidden bg-amber-950/95 border-2 border-amber-400 p-3 rounded-2xl text-center shadow-2xl">
      <div id="resHeadline" class="text-lg sm:text-xl font-black text-amber-300"></div>
      <div id="resSub" class="text-xs text-emerald-100 mt-1"></div>

      <div id="resWinningHandBox" class="hidden mt-2.5 p-2.5 rounded-xl bg-black/50 border border-amber-400/50">
        <div class="text-[11px] font-black text-amber-300 mb-1.5">🀄 食胡和了牌型（副露 ＋ 門清手牌 ＋ 和了牌）：</div>
        <div id="resWinningTilesRow" class="flex flex-wrap justify-center items-end gap-1.5"></div>
      </div>

      <div id="resYaku" class="max-w-sm mx-auto mt-2 text-xs text-amber-200 space-y-1 max-h-28 overflow-y-auto"></div>

      <div id="revealHandsBox" class="hidden mt-2 p-2 rounded-xl bg-black/45 border border-white/15 text-left space-y-2 max-h-36 overflow-y-auto"></div>

      <div class="flex justify-center items-center gap-2 mt-2.5">
        <button id="btnToggleReveal" type="button" class="px-3.5 py-2 rounded-xl bg-sky-500/30 border border-sky-400/50 text-sky-200 font-bold text-xs">🔍 檢視其餘三家手牌</button>
        <button id="btnNextGame" class="px-5 py-2 rounded-xl bg-amber-400 text-slate-950 font-black text-sm">繼續下一局</button>
      </div>
    </div>

    <!-- 觀戰者彈幕發送列 -->
    <div id="spectatorBar" class="hidden bg-sky-950/85 border border-sky-400/50 p-2.5 rounded-2xl flex gap-2 items-center">
      <span class="text-xs font-black text-sky-300 shrink-0">👀 彈幕：</span>
      <input id="inputDanmaku" maxlength="24" class="flex-1 px-3 py-1.5 rounded-lg bg-black/40 border border-white/15 text-sm text-white" placeholder="發送彈幕與牌友互動...">
      <button id="btnSendDanmaku" type="button" class="px-4 py-1.5 rounded-lg bg-sky-400 text-slate-950 font-black text-xs">發送</button>
    </div>

    <!-- 底部固定第一人稱自家手牌操作台 -->
    <div id="playerHandDock" class="sticky-hand-dock">
      <div class="flex flex-wrap justify-between items-center gap-1.5 mb-1.5">
        <div class="flex items-center gap-1.5 relative">
          <div id="myAvatarBox" class="avatar-badge"></div>
          <div id="myBubbleBox"></div>
          <div>
            <div class="flex flex-wrap items-center gap-1">
              <span id="mySeatTitle" class="font-black text-amber-300 text-xs sm:text-sm">我的手牌</span>
              <span id="myScoreBadge" class="text-[11px] px-1.5 py-0.5 rounded bg-white/10 text-emerald-200 font-mono">25,000</span>
              <span id="myPotBadge" class="hidden text-[10px] px-1.5 py-0.5 rounded bg-rose-500/30 text-rose-200 font-bold"></span>
              <div id="myFlowersBadge" class="inline-flex items-center gap-0.5"></div>
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1">
          <button id="btnQuickChat" type="button" class="px-2.5 py-1.5 rounded-lg bg-white/15 active:bg-white/30 text-amber-200 text-xs font-bold">💬 雀語</button>
          <button id="btnAutoWin" type="button" class="px-2.5 py-1.5 rounded-lg bg-white/15 active:bg-white/30 text-white/75 border border-white/20 text-xs font-bold">⚡ 自動胡：關</button>
          <button id="btnAutoPlay" type="button" class="px-2.5 py-1.5 rounded-lg bg-white/15 active:bg-white/30 text-emerald-200 border border-white/20 text-xs font-black transition">
            🤖 託管
          </button>
        </div>
      </div>

      <div id="quickChatDrawer" class="hidden mb-2 p-2 rounded-xl bg-black/75 border border-amber-400/30 space-y-1.5">
        <div class="flex flex-wrap gap-1.5">
          <button type="button" onclick="sendChatPhrase('快啲啦，天光喇！')" class="px-2.5 py-1.5 rounded-lg bg-white/10 active:bg-amber-400/25 text-xs font-bold">⏰ 快啲啦！</button>
          <button type="button" onclick="sendChatPhrase('呢鋪做大牌！')" class="px-2.5 py-1.5 rounded-lg bg-white/10 active:bg-amber-400/25 text-xs font-bold">🔥 做大牌！</button>
          <button type="button" onclick="sendChatPhrase('承讓承讓！')" class="px-2.5 py-1.5 rounded-lg bg-white/10 active:bg-amber-400/25 text-xs font-bold">🙏 承讓！</button>
          <button type="button" onclick="sendChatPhrase('差一隻就聽牌！')" class="px-2.5 py-1.5 rounded-lg bg-white/10 active:bg-amber-400/25 text-xs font-bold">😱 差一隻！</button>
        </div>
        <div id="propTargetRow" class="flex flex-wrap items-center gap-2 pt-1 border-t border-white/10 text-xs text-emerald-200"></div>
      </div>

      <div id="autoBanner" class="hidden mb-1.5 px-2.5 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400 text-xs font-black text-amber-200 flex flex-wrap justify-between items-center gap-1.5">
        <span>🤖 託管中</span>
        <div class="flex items-center gap-1">
          <button type="button" onclick="setAutoMode('defend')" id="btnModeDefend" class="px-2 py-1 rounded text-[11px] border border-white/20">🛡️防守</button>
          <button type="button" onclick="setAutoMode('balanced')" id="btnModeBalanced" class="px-2 py-1 rounded text-[11px] border border-white/20">⚖️平衡</button>
          <button type="button" onclick="setAutoMode('attack')" id="btnModeAttack" class="px-2 py-1 rounded text-[11px] border border-white/20">⚔️進攻</button>
          <button type="button" onclick="toggleAutoPlay()" class="px-2.5 py-1 rounded bg-amber-400 text-slate-950 font-black text-[11px]">取消</button>
        </div>
      </div>

      <div id="myHandArea" class="flex flex-nowrap justify-center items-end gap-[2px] sm:gap-1.5 min-h-[58px] sm:min-h-[76px] px-1 sm:px-2 py-1.5 bg-black/40 rounded-xl border border-white/10"></div>

      <div id="waitInfoBar" class="hidden mt-1.5 px-2.5 py-1 rounded-lg bg-amber-950/85 border border-amber-400/40 flex flex-wrap items-center gap-1.5 text-xs">
        <span class="font-black text-amber-300">🎯 聽牌：</span>
        <div id="waitTilesList" class="flex flex-wrap items-center gap-1"></div>
      </div>

      <div id="chiPicker" class="hidden mt-1.5 p-2 rounded-xl bg-sky-950/90 border border-sky-400/50 text-center">
        <div class="text-xs font-bold text-sky-200 mb-1.5">請選擇要「吃」哪一組順子：</div>
        <div id="chiOptions" class="flex flex-wrap justify-center gap-3"></div>
      </div>

      <div class="flex flex-wrap justify-center items-center gap-2 mt-2">
        <button id="btnDiscard" class="px-6 py-2 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950 font-black text-sm shadow-lg active:scale-95 transition disabled:opacity-35">拍出選中牌</button>
        <div id="selfKanBtns" class="inline-flex flex-wrap gap-1.5"></div>
        <button id="btnTsumo" class="hidden px-6 py-2 rounded-xl bg-gradient-to-b from-rose-500 to-rose-700 text-white font-black text-sm shadow-lg animate-bounce">自摸食胡！</button>
        <button id="btnRon" class="hidden px-6 py-2 rounded-xl bg-gradient-to-b from-rose-500 to-rose-700 text-white font-black text-sm shadow-lg animate-bounce">食胡！</button>
        <button id="btnPon" class="hidden px-5 py-2 rounded-xl bg-emerald-400 text-slate-950 font-black text-sm shadow active:scale-95">碰！</button>
        <button id="btnKan" class="hidden px-5 py-2 rounded-xl bg-sky-400 text-slate-950 font-black text-sm shadow active:scale-95">明槓！</button>
        <button id="btnChi" class="hidden px-5 py-2 rounded-xl bg-sky-400 text-slate-950 font-black text-sm shadow active:scale-95">吃！</button>
        <button id="btnPass" class="hidden px-4 py-2 rounded-xl bg-white/20 text-white font-bold text-sm active:scale-95">過牌</button>
      </div>
    </div>

    <div id="logBox" class="bg-black/35 px-2.5 py-1.5 rounded-xl text-[11px] text-emerald-100/75 space-y-0.5 max-h-14 overflow-y-auto border border-white/10"></div>
  </section>

  <div id="statsModal" class="hidden fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
    <div class="bg-slate-900 border-2 border-amber-400 rounded-2xl max-w-md w-full p-4 space-y-3 shadow-2xl">
      <div class="flex justify-between items-center">
        <h3 class="text-base font-black text-amber-300">📊 本場雀館即時戰績排行榜</h3>
        <button type="button" onclick="$('statsModal').classList.add('hidden')" class="text-white/60 hover:text-white font-bold text-sm">✕ 關閉</button>
      </div>
      <div id="statsTableBody" class="space-y-2 text-xs"></div>
    </div>
  </div>
</div>

<script>
const TILE_NAMES = Array.from({length:9},(_,i)=>(i+1)+'萬')
  .concat(Array.from({length:9},(_,i)=>(i+1)+'筒'))
  .concat(Array.from({length:9},(_,i)=>(i+1)+'索'))
  .concat(['東風','南風','西風','北風','紅中','發財','白板'])
  .concat(['1春','2夏','3秋','4冬','1梅','2蘭','3菊','4竹']);
const WINDS = ['東','南','西','北'];
const $ = id => document.getElementById(id);

function generate6DigitRoom() {
  return String(Math.floor(100000 + Math.random() * 900000));
}
$('inputRoom').value = generate6DigitRoom();
$('btnGenRoom').onclick = () => { $('inputRoom').value = generate6DigitRoom(); };

let vibrateOn = true;
let wakeLock = null;

async function requestScreenWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch (e) {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && gameState) requestScreenWakeLock();
});

function triggerHaptic(pattern = [25]) {
  if (!vibrateOn || !('vibrate' in navigator)) return;
  try { navigator.vibrate(pattern); } catch (e) {}
}

$('btnCopyRoom').onclick = async () => {
  if (!gameState) return;
  const shareText = `🀄 來打正宗香港麻將！房號：${gameState.roomId}，網址：${window.location.href}`;
  triggerHaptic([30]);
  try {
    if (navigator.share) {
      await navigator.share({ title: '正宗香港麻將館', text: shareText, url: window.location.href });
      return;
    }
    await navigator.clipboard.writeText(shareText);
    alert(`已複製邀請訊息！\n${shareText}`);
  } catch (e) {
    prompt('請長按複製以下房號傳給朋友：', gameState.roomId);
  }
};

const AVATAR_CATALOG = [
  {
    id: 'uncle_three', label: '雀神三叔',
    svg: `<svg viewBox="0 0 100 100"><defs><radialGradient id="g1" cx="50%" cy="35%" r="65%"><stop offset="0%" stop-color="#f59e0b"/><stop offset="100%" stop-color="#78350f"/></radialGradient></defs><circle cx="50" cy="50" r="50" fill="url(#g1)"/><path d="M22 95 C24 72 76 72 78 95 Z" fill="#1e293b"/><path d="M38 74 L50 86 L62 74" fill="none" stroke="#fbbf24" stroke-width="3"/><circle cx="50" cy="46" r="21" fill="#fed7aa"/><path d="M29 44 C29 22 71 22 71 44 C64 33 36 33 29 44 Z" fill="#e2e8f0"/><rect x="33" y="42" width="14" height="9" rx="3" fill="#0f172a"/><rect x="53" y="42" width="14" height="9" rx="3" fill="#0f172a"/><line x1="47" y1="45" x2="53" y2="45" stroke="#fbbf24" stroke-width="2.5"/><path d="M41 58 Q50 53 59 58" fill="none" stroke="#94a3b8" stroke-width="3.5" stroke-linecap="round"/><path d="M44 62 Q50 66 56 62" fill="none" stroke="#7c2d12" stroke-width="2" stroke-linecap="round"/></svg>`
  },
  {
    id: 'sister_13', label: '旺角十三妹',
    svg: `<svg viewBox="0 0 100 100"><defs><radialGradient id="g2" cx="50%" cy="35%" r="65%"><stop offset="0%" stop-color="#ec4899"/><stop offset="100%" stop-color="#831843"/></radialGradient></defs><circle cx="50" cy="50" r="50" fill="url(#g2)"/><path d="M24 45 C20 20 80 20 76 45 L80 86 L20 86 Z" fill="#18181b"/><path d="M22 95 C25 74 75 74 78 95 Z" fill="#be123c"/><circle cx="50" cy="47" r="20" fill="#ffedd5"/><path d="M30 42 Q42 28 50 38 Q60 28 70 42" fill="#18181b"/><circle cx="42" cy="46" r="2.6" fill="#18181b"/><circle cx="58" cy="46" r="2.6" fill="#18181b"/><path d="M44 58 Q50 63 56 58" fill="none" stroke="#e11d48" stroke-width="2.5" stroke-linecap="round"/><circle cx="29" cy="53" r="3" fill="#fbbf24"/><circle cx="71" cy="53" r="3" fill="#fbbf24"/></svg>`
  },
  {
    id: 'barrister_chan', label: '中環大狀',
    svg: `<svg viewBox="0 0 100 100"><defs><radialGradient id="g3" cx="50%" cy="35%" r="65%"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#1e3a8a"/></radialGradient></defs><circle cx="50" cy="50" r="50" fill="url(#g3)"/><path d="M20 95 C24 72 76 72 80 95 Z" fill="#0f172a"/><polygon points="44,74 56,74 50,92" fill="#dc2626"/><circle cx="50" cy="46" r="20" fill="#fed7aa"/><path d="M30 42 C30 22 70 22 70 42 C60 32 36 30 30 42 Z" fill="#1e293b"/><rect x="34" y="42" width="13" height="8" rx="2" fill="none" stroke="#1e293b" stroke-width="2.2"/><rect x="53" y="42" width="13" height="8" rx="2" fill="none" stroke="#1e293b" stroke-width="2.2"/><line x1="47" y1="45" x2="53" y2="45" stroke="#1e293b" stroke-width="2"/><path d="M44 59 Q51 62 57 57" fill="none" stroke="#7c2d12" stroke-width="2.2" stroke-linecap="round"/></svg>`
  },
  {
    id: 'landlady_lau', label: '九龍包租婆',
    svg: `<svg viewBox="0 0 100 100"><defs><radialGradient id="g4" cx="50%" cy="35%" r="65%"><stop offset="0%" stop-color="#34d399"/><stop offset="100%" stop-color="#065f46"/></radialGradient></defs><circle cx="50" cy="50" r="50" fill="url(#g4)"/><path d="M22 95 C25 73 75 73 78 95 Z" fill="#047857"/><circle cx="50" cy="48" r="20" fill="#ffedd5"/><rect x="31" y="22" width="11" height="9" rx="3" fill="#f43f5e"/><rect x="44" y="20" width="12" height="9" rx="3" fill="#fbbf24"/><rect x="58" y="22" width="11" height="9" rx="3" fill="#38bdf8"/><path d="M37 42 L45 45 M63 42 L55 45" stroke="#1e293b" stroke-width="2.5" stroke-linecap="round"/><circle cx="42" cy="48" r="2.5" fill="#1e293b"/><circle cx="58" cy="48" r="2.5" fill="#1e293b"/><ellipse cx="50" cy="60" rx="5" ry="3.5" fill="#e11d48"/></svg>`
  },
  {
    id: 'young_master', label: '尖沙咀少爺',
    svg: `<svg viewBox="0 0 100 100"><defs><radialGradient id="g5" cx="50%" cy="35%" r="65%"><stop offset="0%" stop-color="#a855f7"/><stop offset="100%" stop-color="#4c1d95"/></radialGradient></defs><circle cx="50" cy="50" r="50" fill="url(#g5)"/><path d="M20 95 C24 72 76 72 80 95 Z" fill="#f8fafc"/><path d="M40 74 L50 85 L60 74" fill="#7e22ce"/><circle cx="50" cy="46" r="20" fill="#ffedd5"/><path d="M29 44 C28 20 74 20 71 44 C64 34 45 30 29 44 Z" fill="#4c1d95"/><circle cx="42" cy="46" r="2.5" fill="#1e293b"/><circle cx="58" cy="46" r="2.5" fill="#1e293b"/><path d="M43 57 Q50 64 58 56" fill="none" stroke="#9a3412" stroke-width="2.3" stroke-linecap="round"/></svg>`
  },
  {
    id: 'uncle_po', label: '深水埗阿伯',
    svg: `<svg viewBox="0 0 100 100"><defs><radialGradient id="g6" cx="50%" cy="35%" r="65%"><stop offset="0%" stop-color="#fb923c"/><stop offset="100%" stop-color="#9a3412"/></radialGradient></defs><circle cx="50" cy="50" r="50" fill="url(#g6)"/><path d="M22 95 C25 74 75 74 78 95 Z" fill="#f1f5f9"/><circle cx="50" cy="47" r="20" fill="#fed7aa"/><path d="M31 38 Q50 26 69 38" fill="none" stroke="#cbd5e1" stroke-width="5" stroke-linecap="round"/><path d="M38 46 Q42 43 46 46 M54 46 Q58 43 62 46" fill="none" stroke="#1e293b" stroke-width="2.3" stroke-linecap="round"/><path d="M43 58 Q50 64 57 58" fill="none" stroke="#7c2d12" stroke-width="2.3" stroke-linecap="round"/></svg>`
  }
];

function getAvatarSVG(avatarId) {
  const found = AVATAR_CATALOG.find(a => a.id === avatarId) || AVATAR_CATALOG[0];
  return found.svg;
}

let selectedAvatarId = localStorage.getItem('mj_avatar_id') || 'uncle_three';
function renderAvatarPicker() {
  $('avatarPicker').innerHTML = AVATAR_CATALOG.map(a => `
    <button type="button" onclick="pickAvatar('${a.id}')"
      class="p-1.5 rounded-xl border flex flex-col items-center gap-1 transition ${selectedAvatarId === a.id ? 'bg-amber-400/25 border-amber-400 text-amber-200' : 'bg-white/5 border-white/15 text-white/70 hover:bg-white/10'}">
      <div class="w-9 h-9 rounded-full overflow-hidden border border-amber-300/60">${a.svg}</div>
      <span class="text-[11px] font-bold">${a.label}</span>
    </button>
  `).join('');
}
window.pickAvatar = (id) => {
  selectedAvatarId = id;
  localStorage.setItem('mj_avatar_id', id);
  renderAvatarPicker();
};
renderAvatarPicker();

let soundOn = true;
let voiceOn = true;
let audioCtx = null;

function speakCantonese(text) {
  if (!voiceOn || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'zh-HK';
    utter.rate = 1.15;
    utter.pitch = 1.05;
    window.speechSynthesis.speak(utter);
  } catch (e) {}
}

function playRealSound(type) {
  if (!soundOn) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain); gain.connect(audioCtx.destination);
    if (type === 'slam') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(460, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.085);
      gain.gain.setValueAtTime(0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.start(now); osc.stop(now + 0.095);
    } else if (type === 'call') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587, now);
      osc.frequency.setValueAtTime(880, now + 0.08);
      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.start(now); osc.stop(now + 0.26);
    }
  } catch (e) {}
}

function getCounts(arr) { const c = Array(34).fill(0); arr.forEach(t => { if (t < 34) c[t]++; }); return c; }
function canFormMelds(c) {
  const i = c.findIndex(x => x > 0);
  if (i === -1) return true;
  if (c[i] >= 3) { c[i] -= 3; if (canFormMelds(c)) { c[i] += 3; return true; } c[i] += 3; }
  if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--; c[i + 1]--; c[i + 2]--;
    if (canFormMelds(c)) { c[i]++; c[i + 1]++; c[i + 2]++; return true; }
    c[i]++; c[i + 1]++; c[i + 2]++;
  }
  return false;
}
function checkWinLocal(handArr, meldsCount) {
  if (handArr.length + meldsCount * 3 !== 14) return false;
  const c = getCounts(handArr);
  for (let i = 0; i < 34; i++) {
    if (c[i] >= 2) { c[i] -= 2; if (canFormMelds(c)) { c[i] += 2; return true; } c[i] += 2; }
  }
  return false;
}
function computeWaitsMap(state) {
  const map = new Map();
  if (!state || state.isSpectator || state.phase !== 'discard' || state.turn !== state.mySeat || state.myIsAuto) return map;
  const hand = state.myHand;
  const meldsCount = state.melds[state.mySeat].length;
  const visible = getCounts([...hand, ...state.rivers.flat(), ...state.melds.flatMap(m => m.flatMap(x => x.tiles.filter(t => t >= 0)))]);

  for (const d of new Set(hand)) {
    const temp = [...hand];
    temp.splice(temp.indexOf(d), 1);
    const waits = [];
    for (let w = 0; w < 34; w++) {
      if (checkWinLocal([...temp, w], meldsCount)) {
        waits.push({ tile: w, left: Math.max(0, 4 - visible[w]) });
      }
    }
    if (waits.length > 0) map.set(d, waits);
  }
  return map;
}

const SVG_CACHE = {};

function renderPipSVG(cx, cy, r, theme) {
  const palette = {
    blue: { outer: '#164e87', mid: '#3b82f6', inner: '#dbeafe' },
    red:  { outer: '#991b1b', mid: '#ef4444', inner: '#fee2e2' },
    green:{ outer: '#14532d', mid: '#22c55e', inner: '#dcfce7' }
  }[theme];

  let petals = '';
  for (let a = 0; a < 360; a += 45) {
    const rad = a * Math.PI / 180;
    const px = cx + Math.cos(rad) * (r * 0.52);
    const py = cy + Math.sin(rad) * (r * 0.52);
    petals += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${(r * 0.16).toFixed(1)}" fill="${palette.inner}" opacity="0.9"/>`;
  }

  return `
    <g>
      <circle cx="${cx}" cy="${cy + 0.8}" r="${r}" fill="rgba(0,0,0,0.18)"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="${palette.outer}"/>
      <circle cx="${cx}" cy="${cy}" r="${(r * 0.82).toFixed(1)}" fill="#fffef7"/>
      <circle cx="${cx}" cy="${cy}" r="${(r * 0.72).toFixed(1)}" fill="${palette.mid}"/>
      ${petals}
      <circle cx="${cx}" cy="${cy}" r="${(r * 0.26).toFixed(1)}" fill="#fffef7"/>
      <circle cx="${cx}" cy="${cy}" r="${(r * 0.13).toFixed(1)}" fill="${palette.outer}"/>
    </g>`;
}

function renderBambooSVG(x, y, w, h, colorType) {
  const isRed = colorType === 'red';
  const main = isRed ? '#b91c1c' : '#15803d';
  const dark = isRed ? '#7f1d1d' : '#0f5132';
  const light = isRed ? '#fca5a5' : '#86efac';
  const cx = x + w / 2;
  const midY = y + h / 2;

  return `
    <g>
      <rect x="${x + 0.6}" y="${y + 0.8}" width="${w}" height="${h}" rx="${w / 2}" fill="rgba(0,0,0,0.18)"/>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${w / 2}" fill="${main}" stroke="${dark}" stroke-width="0.9"/>
      <line x1="${cx}" y1="${y + 3}" x2="${cx}" y2="${midY - 2.2}" stroke="${light}" stroke-width="1.3" stroke-linecap="round"/>
      <line x1="${cx}" y1="${midY + 2.2}" x2="${cx}" y2="${y + h - 3}" stroke="${light}" stroke-width="1.3" stroke-linecap="round"/>
      <ellipse cx="${cx}" cy="${midY}" rx="${w * 0.56}" ry="1.8" fill="#fffef7" stroke="${dark}" stroke-width="0.8"/>
    </g>`;
}

function renderOneSouBirdSVG() {
  return `
    <svg viewBox="0 0 100 140">
      <path d="M46 92 C26 98 18 118 24 128 C32 122 40 110 48 100 Z" fill="#15803d" stroke="#0f5132" stroke-width="2"/>
      <path d="M52 94 C44 108 42 126 50 132 C56 124 58 108 56 96 Z" fill="#dc2626" stroke="#7f1d1d" stroke-width="2"/>
      <path d="M58 92 C74 102 82 118 76 128 C68 122 60 110 55 98 Z" fill="#15803d" stroke="#0f5132" stroke-width="2"/>
      <path d="M48 44 C34 52 30 74 44 92 L58 92 C70 76 68 54 54 44 Z" fill="#16a34a" stroke="#0f5132" stroke-width="2.2"/>
      <path d="M42 56 C28 62 24 78 36 86 C44 82 48 70 46 58 Z" fill="#2563eb" stroke="#1e3a8a" stroke-width="1.8"/>
      <path d="M58 56 C72 62 76 78 64 86 C56 82 52 70 54 58 Z" fill="#dc2626" stroke="#7f1d1d" stroke-width="1.8"/>
      <ellipse cx="51" cy="70" rx="8" ry="14" fill="#fef08a" stroke="#ca8a04" stroke-width="1.5"/>
      <circle cx="51" cy="36" r="10" fill="#15803d" stroke="#0f5132" stroke-width="2"/>
      <path d="M48 26 C44 16 38 14 36 18 M52 25 C52 14 48 12 46 15 M55 26 C59 16 64 15 65 19" stroke="#dc2626" stroke-width="2.2" stroke-linecap="round" fill="none"/>
      <circle cx="48" cy="35" r="2.2" fill="#fff"/>
      <circle cx="47.5" cy="35" r="1.1" fill="#000"/>
      <polygon points="41,37 31,40 41,42" fill="#f59e0b" stroke="#92400e" stroke-width="1.2"/>
    </svg>`;
}

function buildTileSVG(id) {
  if (SVG_CACHE[id]) return SVG_CACHE[id];
  let svg = '';

  if (id < 9) {
    const nums = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
    svg = `
      <svg viewBox="0 0 100 140">
        <text x="50" y="56" text-anchor="middle" font-size="48" font-weight="900" font-family="'KaiTi','STKaiti','DFKai-SB',serif" fill="#1e3a8a" stroke="#172554" stroke-width="1">${nums[id]}</text>
        <text x="50" y="116" text-anchor="middle" font-size="52" font-weight="900" font-family="'KaiTi','STKaiti','DFKai-SB',serif" fill="#b91c1c" stroke="#7f1d1d" stroke-width="1">萬</text>
      </svg>`;
  } else if (id < 18) {
    const rank = id - 9;
    let body = '';
    if (rank === 0) {
      let ring = '';
      for (let a = 0; a < 360; a += 30) {
        const rad = a * Math.PI / 180;
        ring += `<circle cx="${(50 + Math.cos(rad) * 28).toFixed(1)}" cy="${(70 + Math.sin(rad) * 28).toFixed(1)}" r="4.2" fill="#22c55e" stroke="#14532d" stroke-width="1"/>`;
      }
      body = `
        <circle cx="50" cy="71" r="39" fill="rgba(0,0,0,0.18)"/>
        <circle cx="50" cy="70" r="39" fill="#1e3a8a"/>
        <circle cx="50" cy="70" r="34" fill="#fffef7"/>
        ${ring}
        <circle cx="50" cy="70" r="20" fill="#dc2626"/>
        <circle cx="50" cy="70" r="14" fill="#fffef7"/>
        <circle cx="50" cy="70" r="9" fill="#1e3a8a"/>
        <circle cx="50" cy="70" r="3.5" fill="#fef08a"/>`;
    } else {
      const coords = [
        [],
        [[50, 38, 17, 'green'], [50, 102, 17, 'blue']],
        [[28, 32, 14, 'blue'], [50, 70, 14, 'red'], [72, 108, 14, 'green']],
        [[30, 38, 15, 'blue'], [70, 38, 15, 'green'], [30, 102, 15, 'green'], [70, 102, 15, 'blue']],
        [[28, 34, 13.5, 'blue'], [72, 34, 13.5, 'green'], [50, 70, 13.5, 'red'], [28, 106, 13.5, 'green'], [72, 106, 13.5, 'blue']],
        [[30, 28, 12.5, 'green'], [70, 28, 12.5, 'green'], [30, 68, 12.5, 'red'], [70, 68, 12.5, 'red'], [30, 108, 12.5, 'red'], [70, 108, 12.5, 'red']],
        [[26, 26, 11, 'green'], [50, 32, 11, 'green'], [74, 38, 11, 'green'], [32, 74, 12, 'red'], [68, 74, 12, 'red'], [32, 108, 12, 'red'], [68, 108, 12, 'red']],
        [[30, 24, 11, 'blue'], [70, 24, 11, 'blue'], [30, 54, 11, 'blue'], [70, 54, 11, 'blue'], [30, 84, 11, 'blue'], [70, 84, 11, 'blue'], [30, 114, 11, 'blue'], [70, 114, 11, 'blue']],
        [[24, 26, 10.5, 'blue'], [50, 26, 10.5, 'blue'], [76, 26, 10.5, 'blue'],
         [24, 70, 10.5, 'red'],  [50, 70, 10.5, 'red'],  [76, 70, 10.5, 'red'],
         [24, 114, 10.5, 'green'],[50, 114, 10.5, 'green'],[76, 114, 10.5, 'green']]
      ][rank];
      body = coords.map(([cx, cy, r, t]) => renderPipSVG(cx, cy, r, t)).join('');
    }
    svg = `<svg viewBox="0 0 100 140">${body}</svg>`;
  } else if (id < 27) {
    const rank = id - 18;
    if (rank === 0) {
      svg = renderOneSouBirdSVG();
    } else if (rank === 7) {
      svg = `<svg viewBox="0 0 100 140">
        ${renderBambooSVG(20, 18, 11, 44, 'green')}
        ${renderBambooSVG(69, 18, 11, 44, 'green')}
        <g transform="rotate(34 36 42)">${renderBambooSVG(31, 18, 10, 44, 'green')}</g>
        <g transform="rotate(-34 64 42)">${renderBambooSVG(59, 18, 10, 44, 'green')}</g>
        ${renderBambooSVG(20, 78, 11, 44, 'green')}
        ${renderBambooSVG(69, 78, 11, 44, 'green')}
        <g transform="rotate(-34 36 98)">${renderBambooSVG(31, 78, 10, 44, 'green')}</g>
        <g transform="rotate(34 64 98)">${renderBambooSVG(59, 78, 10, 44, 'green')}</g>
      </svg>`;
    } else {
      const layouts = [
        [],
        [[44, 18, 12, 46, 'green'], [44, 76, 12, 46, 'green']],
        [[44, 18, 12, 46, 'green'], [24, 76, 12, 46, 'green'], [64, 76, 12, 46, 'green']],
        [[24, 18, 12, 46, 'green'], [64, 18, 12, 46, 'green'], [24, 76, 12, 46, 'green'], [64, 76, 12, 46, 'green']],
        [[22, 18, 11, 46, 'green'], [67, 18, 11, 46, 'green'], [44.5, 47, 11, 46, 'red'], [22, 76, 11, 46, 'green'], [67, 76, 11, 46, 'green']],
        [[22, 18, 11, 46, 'green'], [44.5, 18, 11, 46, 'green'], [67, 18, 11, 46, 'green'], [22, 76, 11, 46, 'green'], [44.5, 76, 11, 46, 'green'], [67, 76, 11, 46, 'green']],
        [[44.5, 12, 11, 34, 'red'], [22, 52, 11, 36, 'green'], [44.5, 52, 11, 36, 'green'], [67, 52, 11, 36, 'green'], [22, 93, 11, 36, 'green'], [44.5, 93, 11, 36, 'green'], [67, 93, 11, 36, 'green']],
        [],
        [[21, 13, 10.5, 35, 'green'], [44.8, 13, 10.5, 35, 'red'], [68.5, 13, 10.5, 35, 'green'],
         [21, 52.5, 10.5, 35, 'green'],[44.8, 52.5, 10.5, 35, 'red'],[68.5, 52.5, 10.5, 35, 'green'],
         [21, 92, 10.5, 35, 'green'], [44.8, 92, 10.5, 35, 'red'], [68.5, 92, 10.5, 35, 'green']]
      ][rank];
      svg = `<svg viewBox="0 0 100 140">${layouts.map(b => renderBambooSVG(...b)).join('')}</svg>`;
    }
  } else if (id < 34) {
    if (id === 33) {
      svg = `
        <svg viewBox="0 0 100 140">
          <rect x="18" y="18" width="64" height="104" rx="8" fill="none" stroke="#1e3a8a" stroke-width="5"/>
          <rect x="25" y="25" width="50" height="90" rx="4" fill="none" stroke="#3b82f6" stroke-width="2" stroke-dasharray="6 3"/>
        </svg>`;
    } else {
      const chars = ['東', '南', '西', '北', '中', '發'];
      const color = id === 31 ? '#b91c1c' : id === 32 ? '#15803d' : '#111827';
      svg = `
        <svg viewBox="0 0 100 140">
          <text x="50" y="92" text-anchor="middle" font-size="68" font-weight="900" font-family="'KaiTi','STKaiti','DFKai-SB',serif" fill="${color}" stroke="${color}" stroke-width="1">${chars[id - 27]}</text>
        </svg>`;
    }
  } else {
    const isSeason = id <= 37;
    const num = (id - 34) % 4 + 1;
    const chars = ['春', '夏', '秋', '冬', '梅', '蘭', '菊', '竹'];
    const color = isSeason ? '#b91c1c' : '#15803d';
    const borderCol = isSeason ? '#fca5a5' : '#86efac';
    svg = `
      <svg viewBox="0 0 100 140">
        <rect x="10" y="10" width="80" height="120" rx="10" fill="none" stroke="${borderCol}" stroke-width="2.5"/>
        <text x="50" y="88" text-anchor="middle" font-size="78" font-weight="900" font-family="system-ui, -apple-system, sans-serif" fill="${color}" stroke="${color}" stroke-width="1.5">${num}</text>
        <text x="74" y="122" text-anchor="middle" font-size="26" font-weight="900" font-family="'KaiTi','STKaiti','DFKai-SB',serif" fill="${color}">${chars[id - 34]}</text>
      </svg>`;
  }

  SVG_CACHE[id] = `<div class="face">${svg}</div>`;
  return SVG_CACHE[id];
}

const REAL_HAND_SVG = `
<svg class="real-hand-svg" viewBox="0 0 100 110" fill="none">
  <path d="M35 105 L33 58 C33 52 39 50 41 55 L42 35 C42 28 49 28 49 35 L50 24 C50 17 57 17 57 24 L58 29 C58 23 65 23 65 29 L66 42 C68 38 74 40 73 46 L70 76 C69 87 64 96 63 105 Z"
        fill="#f1c29b" stroke="#b87d56" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M33 65 C25 60 22 50 27 46 C31 43 35 49 36 56" fill="#eab58b" stroke="#b87d56" stroke-width="2.2"/>
</svg>`;

function triggerRealHandSlam(relativePos, tileId) {
  const fx = $('fxLayer'), felt = $('mahjongFelt');
  const actor = document.createElement('div');
  actor.className = `hand-slam-actor slam-from-${relativePos}`;
  actor.innerHTML = `<div class="slam-tile-card">${buildTileSVG(tileId)}</div>${REAL_HAND_SVG}`;
  fx.appendChild(actor);

  setTimeout(() => {
    playRealSound('slam');
    if (relativePos === 'bottom') triggerHaptic([35]);
    felt.classList.remove('table-shake');
    void felt.offsetWidth;
    felt.classList.add('table-shake');
  }, 240);
  setTimeout(() => actor.remove(), 620);
}

function triggerCallBanner(text) {
  playRealSound('call');
  triggerHaptic([40, 30, 60]);
  const fx = $('fxLayer');
  const banner = document.createElement('div');
  banner.className = 'call-banner';
  banner.textContent = text;
  fx.appendChild(banner);
  setTimeout(() => banner.remove(), 980);
}

const socket = io();
let gameState = null;
let selectedIdx = -1;
let highlightTileId = -1;
let revealOpen = false;
let prevRiverLens = [0, 0, 0, 0];
let prevMeldLens = [0, 0, 0, 0];
let seenBubbleIds = [0, 0, 0, 0];
let activeBubbles = [null, null, null, null];
let activeBubbleTimers = [null, null, null, null];
let prevWasMyTurn = false;

let playerId = localStorage.getItem('mj_player_id') || ('p_' + Math.random().toString(36).slice(2, 10));
localStorage.setItem('mj_player_id', playerId);

$('btnSound').onclick = () => {
  soundOn = !soundOn;
  $('btnSound').textContent = soundOn ? '🔊' : '🔇';
};
$('btnVoice').onclick = () => {
  voiceOn = !voiceOn;
  $('btnVoice').textContent = voiceOn ? '🗣️' : '🤐';
};
$('btnVibrate').onclick = () => {
  vibrateOn = !vibrateOn;
  $('btnVibrate').textContent = vibrateOn ? '📳' : '📴';
  if (vibrateOn) triggerHaptic([30]);
};

socket.on('voice_announce', ({ text }) => speakCantonese(text));

socket.on('spectator_danmaku', ({ name, text }) => {
  const fx = $('fxLayer');
  const el = document.createElement('div');
  el.className = 'danmaku-item';
  el.style.top = `${15 + Math.random() * 65}%`;
  el.textContent = `👀 ${name}：${text}`;
  fx.appendChild(el);
  setTimeout(() => el.remove(), 6100);
});

socket.on('throw_prop_fx', ({ throwType }) => {
  const fx = $('fxLayer');
  const el = document.createElement('div');
  el.className = 'prop-fly';
  el.textContent = throwType === 'tea' ? '🍵' : '⏰';
  fx.appendChild(el);
  setTimeout(() => el.remove(), 1150);
});

window.toggleAutoPlay = () => socket.emit('toggle_auto_play');
window.setAutoMode = (mode) => socket.emit('toggle_auto_play', { mode });
$('btnAutoPlay').onclick = window.toggleAutoPlay;
$('btnAutoWin').onclick = () => socket.emit('toggle_auto_win');

$('btnQuickChat').onclick = () => $('quickChatDrawer').classList.toggle('hidden');
window.sendChatPhrase = (text) => {
  socket.emit('send_chat_bubble', { text });
  $('quickChatDrawer').classList.add('hidden');
};
window.throwPropTo = (targetSeat, throwType) => {
  socket.emit('send_chat_bubble', { targetSeat, throwType });
  $('quickChatDrawer').classList.add('hidden');
};

$('btnSendDanmaku').onclick = () => {
  const txt = $('inputDanmaku').value.trim();
  if (txt) {
    socket.emit('send_chat_bubble', { text: txt });
    $('inputDanmaku').value = '';
  }
};

$('btnStatsModal').onclick = () => {
  if (!gameState) return;
  const rows = gameState.seats.map((s, idx) => {
    const st = (gameState.stats && gameState.stats[idx]) || { wins: 0, tsumo: 0, dealIns: 0, maxFan: 0 };
    return `
      <div class="p-2.5 rounded-xl bg-white/10 border border-white/10 flex justify-between items-center">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-full overflow-hidden border border-amber-400">${getAvatarSVG(s ? s.avatarId : 'uncle_three')}</div>
          <div>
            <div class="font-black text-amber-200">${s ? s.name : WINDS[idx] + '家'}</div>
            <div class="text-[11px] text-white/60">食胡 ${st.wins} · 自摸 ${st.tsumo} · 出銃 ${st.dealIns} · 最高 ${st.maxFan}番</div>
          </div>
        </div>
        <div class="font-mono font-black text-emerald-300 text-sm">${gameState.scores[idx].toLocaleString()}</div>
      </div>`;
  }).join('');
  $('statsTableBody').innerHTML = rows;
  $('statsModal').classList.remove('hidden');
};

$('btnRefreshRooms').onclick = () => socket.emit('get_room_list');

socket.on('room_list_update', (rooms) => {
  const box = $('activeRoomsList');
  if (!rooms || rooms.length === 0) {
    box.innerHTML = `<div class="text-xs text-white/45 text-center py-3 bg-black/25 rounded-xl border border-white/10">目前尚無公開房間，可在下方建立新牌桌</div>`;
    return;
  }

  box.innerHTML = rooms.map(r => {
    const statusTag = r.phase === 'lobby'
      ? `<span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">等待開局</span>`
      : `<span class="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">對戰中</span>`;
    const btnText = r.canJoinCount > 0
      ? (r.phase === 'lobby' ? '加入牌桌' : '接管電腦')
      : '👀 觀戰';

    return `
      <div class="p-2.5 rounded-xl bg-white/10 border border-white/15 flex justify-between items-center gap-2">
        <div>
          <div class="flex items-center gap-1.5">
            <span class="font-mono font-black text-amber-300 text-sm">#${r.roomId}</span>
            ${r.hasPassword ? '<span class="text-xs" title="需要密碼">🔒</span>' : ''}
            ${statusTag}
          </div>
          <div class="text-[11px] text-white/70 mt-0.5">
            房主：${r.hostName} · 真人 ${r.humanCount}/4 · 觀戰 ${r.spectatorCount || 0}人
          </div>
        </div>
        <button type="button"
          onclick="quickJoinRoom('${r.roomId}', ${r.hasPassword}, ${r.canJoinCount === 0})"
          class="px-3 py-1.5 rounded-lg ${r.canJoinCount > 0 ? 'bg-amber-400 text-slate-950' : 'bg-sky-400 text-slate-950'} font-black text-xs shrink-0">
          ${btnText}
        </button>
      </div>`;
  }).join('');
});

window.quickJoinRoom = (roomId, hasPassword, forceSpectate = false) => {
  $('inputRoom').value = roomId;
  if (hasPassword) {
    const pwd = prompt(`房間 #${roomId} 設有密碼，請輸入房間密碼：`);
    if (pwd === null) return;
    $('inputPwd').value = pwd.trim();
  } else {
    $('inputPwd').value = '';
  }
  submitJoin(-1, forceSpectate);
};

function submitJoin(targetSeat = -1, asSpectator = false) {
  const name = $('inputName').value.trim() || `玩家_${playerId.slice(2, 6)}`;
  const roomId = $('inputRoom').value.trim();
  const password = $('inputPwd').value.trim();
  const isPrivate = $('chkPrivate').checked;
  if (!/^\d{6}$/.test(roomId)) {
    alert('請輸入 6 位數字房號（例如 948721）！');
    return;
  }
  prevRiverLens = [0, 0, 0, 0];
  prevMeldLens = [0, 0, 0, 0];
  seenBubbleIds = [0, 0, 0, 0];
  activeBubbles = [null, null, null, null];
  requestScreenWakeLock();
  socket.emit('join_room', { roomId, password, isPrivate, playerId, playerName: name, avatarId: selectedAvatarId, targetSeat, asSpectator });
}

$('btnJoin').onclick = () => submitJoin(-1, false);
$('btnSpectateJoin').onclick = () => submitJoin(-1, true);
$('btnSpectateFromSelect').onclick = () => submitJoin(-1, true);

socket.on('room_full_spectate', () => {
  if (confirm('此房間已滿 4 位真人玩家，是否改以「👀 好友觀戰模式」進入旁觀席？')) {
    submitJoin(-1, true);
  }
});

$('btnCancelSelect').onclick = () => {
  $('selectAiBox').classList.add('hidden');
  $('joinFormBox').classList.remove('hidden');
  socket.emit('get_room_list');
};

socket.on('select_ai_seat', ({ roomId, roundText, aiSeats }) => {
  $('joinFormBox').classList.add('hidden');
  $('selectAiBox').classList.remove('hidden');
  $('selectAiTitle').textContent = `房號 #${roomId}（${roundText}）正在進行中`;

  $('aiSeatList').innerHTML = aiSeats.map(item => `
    <button type="button" onclick="confirmTakeOver(${item.seat})"
      class="w-full p-3 rounded-xl bg-white/10 hover:bg-amber-400/20 border border-white/15 hover:border-amber-400 flex justify-between items-center transition">
      <div class="flex items-center gap-2.5 text-left">
        <div class="w-10 h-10 rounded-full overflow-hidden border border-amber-400">${getAvatarSVG(item.avatarId)}</div>
        <div>
          <div class="font-black text-amber-300 text-sm">${item.wind}位 · ${item.name}</div>
          <div class="text-[11px] text-white/60">目前點數：${item.score.toLocaleString()} 點</div>
        </div>
      </div>
      <span class="px-3 py-1 rounded-lg bg-emerald-400 text-slate-950 font-black text-xs">接管此位</span>
    </button>
  `).join('');
});

window.confirmTakeOver = (seatIdx) => submitJoin(seatIdx, false);

$('btnLeave').onclick = () => {
  if (confirm('確定要離開牌桌嗎？')) {
    socket.emit('leave_room');
    gameState = null;
    $('gameBox').classList.add('hidden');
    $('selectAiBox').classList.add('hidden');
    $('joinFormBox').classList.remove('hidden');
    $('lobbyBox').classList.remove('hidden');
    socket.emit('get_room_list');
  }
};

function emitStartWithRules() {
  revealOpen = false;
  socket.emit('fill_ai_and_start', {
    minFan: Number($('selectMinFan').value),
    maxFan: Number($('selectMaxFan').value),
    scoringMode: $('selectScoringMode').value
  });
}

$('btnStartAi').onclick = emitStartWithRules;
$('btnNextGame').onclick = emitStartWithRules;
const syncRules = () => socket.emit('update_rules', {
  minFan: Number($('selectMinFan').value),
  maxFan: Number($('selectMaxFan').value),
  scoringMode: $('selectScoringMode').value
});
$('selectMinFan').onchange = syncRules;
$('selectMaxFan').onchange = syncRules;
$('selectScoringMode').onchange = syncRules;

$('btnToggleReveal').onclick = () => {
  revealOpen = !revealOpen;
  if (gameState) renderState(gameState);
};

$('btnDiscard').onclick = () => {
  if (selectedIdx >= 0 && !gameState?.myIsAuto) {
    socket.emit('discard_tile', { index: selectedIdx });
    selectedIdx = -1;
    highlightTileId = -1;
    $('mobileMagnifier').classList.add('hidden');
  }
};
$('btnTsumo').onclick = () => socket.emit('declare_tsumo');
$('btnRon').onclick = () => socket.emit('claim_response', { action: 'ron' });
$('btnPon').onclick = () => socket.emit('claim_response', { action: 'pon' });
$('btnKan').onclick = () => socket.emit('claim_response', { action: 'minkan' });
$('btnChi').onclick = () => {
  const combos = gameState?.myClaimOptions?.chiCombos || [];
  if (combos.length === 1) {
    socket.emit('claim_response', { action: 'chi', combo: combos[0] });
  } else if (combos.length > 1) {
    $('chiPicker').classList.toggle('hidden');
  }
};
$('btnPass').onclick = () => {
  $('chiPicker').classList.add('hidden');
  socket.emit('claim_response', { action: 'pass' });
};

socket.on('error_msg', msg => alert(msg));
socket.on('kicked', msg => {
  if (msg) alert(msg);
  gameState = null;
  $('gameBox').classList.add('hidden');
  $('selectAiBox').classList.add('hidden');
  $('joinFormBox').classList.remove('hidden');
  $('lobbyBox').classList.remove('hidden');
  socket.emit('get_room_list');
});
socket.on('state_update', state => renderState(state));

function showMagnifier(tileId) {
  $('magCard').innerHTML = buildTileSVG(tileId);
  $('magLabel').textContent = TILE_NAMES[tileId];
  $('mobileMagnifier').classList.remove('hidden');
}
function hideMagnifier() {
  $('mobileMagnifier').classList.add('hidden');
}

function renderState(state) {
  const me = state.mySeat;
  const rightSeat = (me + 1) % 4;
  const topSeat = (me + 2) % 4;
  const leftSeat = (me + 3) % 4;
  const seatPosMap = { [me]: 'bottom', [rightSeat]: 'right', [topSeat]: 'top', [leftSeat]: 'left' };

  for (let s = 0; s < 4; s++) {
    const curLen = state.rivers[s].length;
    if (curLen > prevRiverLens[s] && curLen > 0) {
      triggerRealHandSlam(seatPosMap[s], state.rivers[s][curLen - 1]);
    }
    prevRiverLens[s] = curLen;

    const curMeldLen = state.melds[s].length;
    if (curMeldLen > prevMeldLens[s]) {
      const lastMeld = state.melds[s][curMeldLen - 1];
      const label = lastMeld.type === 'pon' ? '碰！' : lastMeld.type === 'chi' ? '吃！' : '槓！';
      triggerCallBanner(label);
    }
    prevMeldLens[s] = curMeldLen;

    const b = state.bubbles && state.bubbles[s];
    if (b && b.id !== seenBubbleIds[s]) {
      seenBubbleIds[s] = b.id;
      activeBubbles[s] = b;
      if (activeBubbleTimers[s]) clearTimeout(activeBubbleTimers[s]);
      activeBubbleTimers[s] = setTimeout(() => {
        activeBubbles[s] = null;
        const el = document.getElementById(`bubble_${s}`);
        if (el) el.remove();
      }, 2800);
    }
  }

  gameState = state;
  $('lobbyBox').classList.add('hidden');
  $('selectAiBox').classList.add('hidden');
  $('joinFormBox').classList.remove('hidden');
  $('gameBox').classList.remove('hidden');

  $('roomBadge').textContent = `#${state.roomId}${state.hasPassword ? '🔒' : ''}`;
  $('hostBadge').classList.toggle('hidden', !state.isHost);
  $('spectatorBadge').classList.toggle('hidden', !state.isSpectator);
  $('btnStartAi').classList.toggle('hidden', !(state.isHost && state.phase === 'lobby'));

  $('playerHandDock').classList.toggle('hidden', state.isSpectator);
  $('spectatorBar').classList.toggle('hidden', !state.isSpectator);

  const alerts = state.dangerAlerts || [];
  $('dangerAlertBar').classList.toggle('hidden', alerts.length === 0);
  $('dangerAlertBar').innerHTML = alerts.map(a =>
    `<div class="px-2.5 py-1 rounded-xl bg-rose-950/90 border border-rose-500 text-rose-200 text-[11px] font-black text-center animate-pulse">${a}</div>`
  ).join('');

  const myIsAuto = Boolean(state.myIsAuto);
  $('autoBanner').classList.toggle('hidden', !myIsAuto);
  const autoBtn = $('btnAutoPlay');
  if (myIsAuto) {
    autoBtn.textContent = '🤖 託管中';
    autoBtn.className = 'px-2.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 border border-amber-200 text-xs font-black shadow animate-pulse';
    ['defend', 'balanced', 'attack'].forEach(m => {
      const btn = $(`btnMode${m[0].toUpperCase() + m.slice(1)}`);
      if (btn) btn.className = `px-2 py-1 rounded text-[11px] font-black ${state.myAutoMode === m ? 'bg-amber-300 text-slate-950' : 'bg-black/30 text-white/75'}`;
    });
  } else {
    autoBtn.textContent = '🤖 託管';
    autoBtn.className = 'px-2.5 py-1.5 rounded-lg bg-white/15 active:bg-white/30 text-emerald-200 border border-white/20 text-xs font-black transition';
  }

  const autoWinBtn = $('btnAutoWin');
  autoWinBtn.textContent = state.myAutoWin ? '⚡ 自動胡：開' : '⚡ 自動胡：關';
  autoWinBtn.className = state.myAutoWin
    ? 'px-2.5 py-1.5 rounded-lg bg-rose-500 text-white border border-rose-300 text-xs font-black shadow'
    : 'px-2.5 py-1.5 rounded-lg bg-white/15 active:bg-white/30 text-white/75 border border-white/20 text-xs font-bold';

  $('propTargetRow').innerHTML = `<span>丟道具：</span>` + state.seats.map((s, idx) => {
    if (!s || idx === me) return '';
    return `<span class="inline-flex items-center gap-1 bg-white/10 px-2 py-1 rounded">
      <b>${s.name}</b>
      <button type="button" onclick="throwPropTo(${idx}, 'tea')" class="text-base">🍵</button>
      <button type="button" onclick="throwPropTo(${idx}, 'clock')" class="text-base">⏰</button>
    </span>`;
  }).join('');

  $('selectMinFan').value = String(state.minFan ?? 3);
  $('selectMaxFan').value = String(state.maxFan ?? 10);
  $('selectScoringMode').value = state.scoringMode || 'half';
  $('selectMinFan').disabled = !state.isHost;
  $('selectMaxFan').disabled = !state.isHost;
  $('selectScoringMode').disabled = !state.isHost;

  $('wallInfo').textContent = state.wallCount;
  $('roundDisplay').textContent = `${WINDS[state.roundWind]}圈${WINDS[state.dealer]}局`;
  $('honbaDisplay').textContent = state.honba > 0 ? `🔥${state.honba}連莊` : '';

  const turnSeatObj = state.seats[state.turn];
  $('turnInfo').textContent = state.phase === 'lobby'
    ? '等待入座...'
    : state.phase === 'claim'
      ? '鳴牌決策中...'
      : `輪到 ${turnSeatObj ? turnSeatObj.name : ''}`;

  const updateWindTag = (elId, seatIdx) => {
    const el = $(elId);
    el.textContent = WINDS[(seatIdx - state.dealer + 4) % 4];
    el.classList.toggle('active', state.turn === seatIdx && state.phase === 'discard');
  };
  updateWindTag('wBottom', me);
  updateWindTag('wRight', rightSeat);
  updateWindTag('wTop', topSeat);
  updateWindTag('wLeft', leftSeat);

  const renderOpp = (s, sideDir) => {
    const info = state.seats[s];
    const flowers = (state.flowers && state.flowers[s]) ? state.flowers[s] : [];
    const pot = (state.laZhuangPot && state.laZhuangPot[s]) || 0;

    const showOpenTiles = (state.isSpectator || state.phase === 'over') && state.allHandsRevealed && state.allHandsRevealed[s];
    const backs = showOpenTiles
      ? `<div class="flex flex-wrap justify-center gap-0.5 my-0.5 max-w-[110px] sm:max-w-none">${state.allHandsRevealed[s].map(t => `<span class="opp-meld-tile">${buildTileSVG(t)}</span>`).join('')}</div>`
      : sideDir
        ? `<div class="flex flex-col items-center my-0.5">${'<span class="side-back"></span>'.repeat(Math.min(13, state.handCounts[s]))}</div>`
        : `<div class="flex justify-center flex-wrap">${'<span class="stand-back"></span>'.repeat(Math.min(13, state.handCounts[s]))}</div>`;

    const flowersHtml = flowers.map(f =>
      sideDir
        ? `<span class="side-meld-tile rot-${sideDir}" title="${TILE_NAMES[f]}">${buildTileSVG(f)}</span>`
        : `<span class="opp-meld-tile" title="${TILE_NAMES[f]}">${buildTileSVG(f)}</span>`
    ).join('');

    const meldsHtml = state.melds[s].map(m => {
      const tilesHtml = m.tiles.map(t => {
        if (t < 0) return sideDir ? `<span class="side-meld-tile ankan-back"></span>` : `<span class="opp-meld-tile ankan-back"></span>`;
        return sideDir
          ? `<span class="side-meld-tile rot-${sideDir}" title="${TILE_NAMES[t]}">${buildTileSVG(t)}</span>`
          : `<span class="opp-meld-tile" title="${TILE_NAMES[t]}">${buildTileSVG(t)}</span>`;
      }).join('');
      return `<div class="inline-flex ${sideDir ? 'flex-col' : ''} gap-0.5 bg-black/40 p-0.5 rounded border border-amber-400/30">${tilesHtml}</div>`;
    }).join(' ');

    const b = activeBubbles[s];
    const bubblePos = sideDir === 'left'
      ? 'left: 64px; top: 4px;'
      : sideDir === 'right'
        ? 'right: 64px; top: 4px;'
        : 'top: 34px; left: 50%; transform: translateX(-50%);';
    const bubbleHtml = b ? `<div id="bubble_${s}" class="speech-bubble" style="${bubblePos}">${b.text}</div>` : '';

    const avatarHtml = info
      ? `<div class="flex items-center justify-center gap-1 mb-0.5 relative">
          <div class="avatar-badge">${getAvatarSVG(info.avatarId)}</div>
          <div class="text-left leading-tight">
            <div class="text-[10px] sm:text-[11px] font-black text-amber-200 truncate max-w-[54px] sm:max-w-none">
              ${info.isHost ? '👑' : ''}${info.name}${info.isAuto ? '<span class="ml-0.5 px-1 rounded bg-amber-400 text-slate-950 text-[8px]">託</span>' : ''}
            </div>
            <div class="text-[9px] sm:text-[10px] text-emerald-200/85 font-mono">
              ${state.scores[s]}${pot > 0 ? `<span class="text-rose-400">(-${pot})</span>` : ''}
            </div>
          </div>
          ${bubbleHtml}
        </div>`
      : `<div class="text-center mb-1"><span class="text-[10px] px-2 py-0.5 rounded-full bg-black/60 text-white/50">空位</span></div>`;

    return `
      ${avatarHtml}
      ${backs}
      ${(flowersHtml || meldsHtml) ? `<div class="mt-0.5 flex flex-wrap justify-center items-center gap-0.5">${flowersHtml}${meldsHtml}</div>` : ''}`;
  };

  $('seatTop').innerHTML = renderOpp(topSeat, null);
  $('seatLeft').innerHTML = renderOpp(leftSeat, 'left');
  $('seatRight').innerHTML = renderOpp(rightSeat, 'right');

  const myInfo = state.seats[me];
  $('myAvatarBox').innerHTML = getAvatarSVG(myInfo ? myInfo.avatarId : selectedAvatarId);
  const myBubble = activeBubbles[me];
  $('myBubbleBox').innerHTML = myBubble
    ? `<div id="bubble_${me}" class="speech-bubble" style="bottom: 44px; left: 0;">${myBubble.text}</div>`
    : '';

  const myPot = (state.laZhuangPot && state.laZhuangPot[me]) || 0;
  $('myPotBadge').classList.toggle('hidden', myPot === 0);
  $('myPotBadge').textContent = `拉莊:-${myPot}`;

  const myFlowers = (state.flowers && state.flowers[me]) ? state.flowers[me] : [];
  $('myFlowersBadge').innerHTML = myFlowers.map(f =>
    `<span class="opp-meld-tile" title="${TILE_NAMES[f]}">${buildTileSVG(f)}</span>`
  ).join('');

  $('seatBottomMelds').innerHTML = state.melds[me].map(m =>
    `<div class="inline-flex gap-0.5 bg-black/40 p-0.5 rounded border border-amber-400/40">
      ${m.tiles.map(t => t < 0
        ? `<span class="river-tile ankan-back"></span>`
        : `<span class="river-tile" title="${TILE_NAMES[t]}">${buildTileSVG(t)}</span>`
      ).join('')}
    </div>`
  ).join('');

  const renderRiver = (elId, s) => {
    $(elId).innerHTML = state.rivers[s].map((t, idx) => {
      const isLast = state.lastDiscard && state.lastDiscard.seat === s && idx === state.rivers[s].length - 1;
      const isSame = highlightTileId >= 0 && t === highlightTileId;
      return `<span class="river-tile ${isLast ? 'latest-pulse' : ''} ${isSame ? 'same-highlight' : ''}" title="${TILE_NAMES[t]}">${buildTileSVG(t)}</span>`;
    }).join('');
  };
  renderRiver('riverBottom', me);
  renderRiver('riverRight', rightSeat);
  renderRiver('riverTop', topSeat);
  renderRiver('riverLeft', leftSeat);

  const isMyDiscard = !state.isSpectator && state.phase === 'discard' && state.turn === me && !myIsAuto;
  if (isMyDiscard && !prevWasMyTurn) {
    triggerHaptic([35, 30, 35]);
  }
  prevWasMyTurn = isMyDiscard;

  if (isMyDiscard && selectedIdx < 0) selectedIdx = state.myHand.length - 1;
  if (selectedIdx >= 0 && selectedIdx < state.myHand.length) {
    highlightTileId = state.myHand[selectedIdx];
  } else {
    highlightTileId = -1;
  }
  const waitsMap = computeWaitsMap(state);

  $('mySeatTitle').textContent = `${myInfo ? myInfo.name : '我'}（${WINDS[(me - state.dealer + 4) % 4]}）`;
  $('myScoreBadge').textContent = `${state.scores[me].toLocaleString()}`;

  $('myHandArea').innerHTML = state.myHand.map((t, idx) => {
    const isDrawn = (state.phase === 'discard' && state.turn === me) && idx === state.myHand.length - 1 && state.myHand.length % 3 === 2;
    const hasWait = isMyDiscard && waitsMap.has(t);
    return `<button class="tile ${isMyDiscard && selectedIdx === idx ? 'selected' : ''} ${isDrawn ? 'drawn-gap' : ''} ${hasWait ? 'tenpai-hint' : ''}" data-idx="${idx}" ${isMyDiscard ? '' : 'disabled'}>${buildTileSVG(t)}</button>`;
  }).join('');

  function updateWaitBar() {
    if (!isMyDiscard || selectedIdx < 0 || selectedIdx >= state.myHand.length) {
      $('waitInfoBar').classList.add('hidden');
      return;
    }
    const tileId = state.myHand[selectedIdx];
    const waits = waitsMap.get(tileId);
    if (!waits || waits.length === 0) {
      $('waitInfoBar').classList.add('hidden');
      return;
    }
    $('waitInfoBar').classList.remove('hidden');
    $('waitTilesList').innerHTML = waits.map(w =>
      `<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-black/50 border border-amber-400/40 text-amber-200 font-bold">
        ${TILE_NAMES[w.tile]} <small class="text-emerald-300">(剩${w.left})</small>
      </span>`
    ).join('');
  }
  updateWaitBar();

  document.querySelectorAll('#myHandArea .tile').forEach(btn => {
    const idx = Number(btn.dataset.idx);
    const tileId = state.myHand[idx];
    let touchStartY = 0;
    let isSwiping = false;

    const selectThisTile = () => {
      selectedIdx = idx;
      highlightTileId = tileId;
      document.querySelectorAll('#myHandArea .tile').forEach((b, i) => b.classList.toggle('selected', i === idx));
      renderRiver('riverBottom', me);
      renderRiver('riverRight', rightSeat);
      renderRiver('riverTop', topSeat);
      renderRiver('riverLeft', leftSeat);
      updateWaitBar();
    };

    const fireDiscard = () => {
      hideMagnifier();
      triggerHaptic([25]);
      socket.emit('discard_tile', { index: idx });
      selectedIdx = -1;
      highlightTileId = -1;
    };

    btn.addEventListener('touchstart', (e) => {
      if (myIsAuto || !isMyDiscard) return;
      touchStartY = e.touches[0].clientY;
      isSwiping = false;
      triggerHaptic([12]);
      showMagnifier(tileId);
      if (selectedIdx !== idx) selectThisTile();
    }, { passive: true });

    btn.addEventListener('touchmove', (e) => {
      if (myIsAuto || !isMyDiscard) return;
      const touch = e.touches[0];
      const dy = touchStartY - touch.clientY;
      if (dy > 20) {
        isSwiping = true;
        btn.style.transform = `translateY(${-Math.min(dy, 55)}px) scale(1.08)`;
      } else {
        const targetEl = document.elementFromPoint(touch.clientX, touch.clientY);
        const tileBtn = targetEl && targetEl.closest('.tile');
        if (tileBtn && tileBtn.dataset.idx !== undefined) {
          const hoverIdx = Number(tileBtn.dataset.idx);
          const hoverTile = state.myHand[hoverIdx];
          if (hoverIdx !== selectedIdx) {
            selectedIdx = hoverIdx;
            highlightTileId = hoverTile;
            document.querySelectorAll('#myHandArea .tile').forEach((b, i) => b.classList.toggle('selected', i === hoverIdx));
            showMagnifier(hoverTile);
            updateWaitBar();
          }
        }
      }
    }, { passive: true });

    btn.addEventListener('touchend', (e) => {
      if (myIsAuto || !isMyDiscard) return;
      btn.style.transform = '';
      const endY = e.changedTouches[0].clientY;
      const dy = touchStartY - endY;
      hideMagnifier();
      if (dy > 32) {
        fireDiscard();
      }
    });

    btn.onclick = () => {
      if (myIsAuto || !isMyDiscard || isSwiping) return;
      if (selectedIdx === idx) {
        fireDiscard();
      } else {
        selectThisTile();
      }
    };
  });

  const selfKans = (isMyDiscard && state.selfKanOptions) ? state.selfKanOptions : [];
  $('selfKanBtns').innerHTML = selfKans.map(k =>
    `<button type="button" onclick="declareSelfKan('${k.type}', ${k.tile})" class="px-3.5 py-2 rounded-xl bg-sky-400 text-slate-950 font-black shadow text-xs">
      ${k.type === 'ankan' ? '暗槓' : '加槓'} ${TILE_NAMES[k.tile]}
    </button>`
  ).join('');

  const claim = myIsAuto ? null : state.myClaimOptions;
  if (claim && !prevWasMyTurn) {
    triggerHaptic([50, 40, 50]);
  }
  if (claim && claim.chiCombos && claim.chiCombos.length > 1) {
    $('chiOptions').innerHTML = claim.chiCombos.map((combo, idx) => {
      const allThree = [...combo, claim.tile].sort((a, b) => a - b);
      return `<button type="button" onclick="pickChiCombo(${idx})" class="inline-flex items-center gap-1 p-1.5 rounded-lg bg-white/10 active:bg-amber-400/30 border border-white/20">
        ${allThree.map(t => `<span class="river-tile">${buildTileSVG(t)}</span>`).join('')}
      </button>`;
    }).join('');
  } else {
    $('chiPicker').classList.add('hidden');
  }

  $('btnDiscard').disabled = !isMyDiscard || selectedIdx < 0;
  $('btnTsumo').classList.toggle('hidden', !state.canTsumo || myIsAuto);
  $('btnRon').classList.toggle('hidden', !claim?.ron);
  $('btnPon').classList.toggle('hidden', !claim?.pon);
  $('btnKan').classList.toggle('hidden', !claim?.kan);
  $('btnChi').classList.toggle('hidden', !(claim?.chiCombos?.length > 0));
  $('btnPass').classList.toggle('hidden', !claim);

  if (state.finalTournamentSummary) {
    $('tournamentAwardBox').classList.remove('hidden');
    $('awardGrid').innerHTML = state.finalTournamentSummary.awards.map(a =>
      `<div class="p-2 rounded-xl bg-black/50 border border-amber-400/40">
        <div class="text-xs font-black text-amber-300">${a.badge}</div>
        <div class="text-sm font-black text-white mt-0.5">${a.name}</div>
        <div class="text-[10px] text-emerald-200/80">${a.detail}</div>
      </div>`
    ).join('');
  } else {
    $('tournamentAwardBox').classList.add('hidden');
  }

  if (state.phase === 'over' && state.result) {
    $('resultBox').classList.remove('hidden');
    $('resHeadline').textContent = state.result.headline;
    $('resSub').textContent = state.result.sub;

    if (state.result.winnerSeat !== undefined && state.result.winTile !== undefined) {
      $('resWinningHandBox').classList.remove('hidden');
      const melds = state.result.winnerMelds || [];
      const standing = state.result.winnerStandingHand || [];
      const winTile = state.result.winTile;

      const meldsHtml = melds.map(m =>
        `<div class="inline-flex gap-0.5 bg-emerald-950/80 p-1 rounded-lg border border-amber-400/40">
          ${m.tiles.map(t => `<span class="win-showcase-tile" title="${TILE_NAMES[t]}">${buildTileSVG(t)}</span>`).join('')}
        </div>`
      ).join('');

      const standingHtml = standing.length > 0
        ? `<div class="inline-flex gap-0.5">
            ${standing.map(t => `<span class="win-showcase-tile" title="${TILE_NAMES[t]}">${buildTileSVG(t)}</span>`).join('')}
          </div>`
        : '';

      const winTileHtml = `<span class="win-showcase-tile winning-tile ml-1.5" title="和了牌：${TILE_NAMES[winTile]}">${buildTileSVG(winTile)}</span>`;

      $('resWinningTilesRow').innerHTML = `${meldsHtml}${standingHtml}${winTileHtml}`;
    } else {
      $('resWinningHandBox').classList.add('hidden');
    }

    $('resYaku').innerHTML = (state.result.yaku || []).map(y =>
      `<div class="flex justify-between px-3 py-1 bg-black/35 rounded"><span>${y.name}</span><b>${y.fan} 番</b></div>`
    ).join('');
    $('btnNextGame').classList.toggle('hidden', !state.isHost);

    if (revealOpen && state.allHandsRevealed) {
      $('revealHandsBox').classList.remove('hidden');
      $('revealHandsBox').innerHTML = state.seats.map((s, idx) => {
        if (idx === state.result.winnerSeat) return '';
        return `
          <div>
            <div class="text-[11px] font-black text-amber-300 mb-1">${s ? s.name : WINDS[idx] + '家'}（${WINDS[(idx - state.dealer + 4) % 4]}家）：</div>
            <div class="flex flex-wrap gap-0.5">
              ${(state.allHandsRevealed[idx] || []).map(t => `<span class="river-tile">${buildTileSVG(t)}</span>`).join('')}
            </div>
          </div>`;
      }).join('');
    } else {
      $('revealHandsBox').classList.add('hidden');
    }
  } else {
    $('resultBox').classList.add('hidden');
  }

  $('logBox').innerHTML = state.logs.map(l => `<div>• ${l}</div>`).join('');
}

window.declareSelfKan = (type, tile) => socket.emit('declare_self_kan', { type, tile });
window.pickChiCombo = (idx) => {
  const combos = gameState?.myClaimOptions?.chiCombos || [];
  if (combos[idx]) {
    $('chiPicker').classList.add('hidden');
    socket.emit('claim_response', { action: 'chi', combo: combos[idx] });
  }
};

setInterval(() => {
  if (!gameState || !gameState.deadline) { $('timerText').textContent = ''; return; }
  const left = Math.max(0, Math.ceil((gameState.deadline - Date.now()) / 1000));
  $('timerText').textContent = left > 0 ? `⏳${left}s` : '';
}, 300);
</script>
</body>
</html>
