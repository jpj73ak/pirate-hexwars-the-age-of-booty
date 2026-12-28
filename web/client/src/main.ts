// Entry point: menu -> lobby -> match, with reconnect. Rules live on the server; this file only moves messages between the network and the screen.
import { Net, serverUrl } from './net';
import { ClientWorld } from './world';
import { Renderer } from './render';
import { Input } from './input';
import { Hud } from './hud';
import { Menu } from './menu';
import { AudioEngine } from './audio';
import { CAPTAINS } from './art/portrait';
import { fireworksAt } from './art/festive';
import { CUTSCENE_DUR, ANGELS_DUR, WIN_TOWNS, clamp, type RGB } from './core';
import { cutsceneHit, drawCutscene, drawCutsceneGate, nextChapter } from './cutscene';
import { angelsNextChapter, drawAngels } from './cutsceneAngels';
import { EmmanuelCutscene } from './cutsceneEmmanuel';
import type { ClientMsg, GameRow, Lobby, LobbyCfg, ServerMsg, State, Welcome } from './protocol';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { alpha: false })!;
const qs = new URLSearchParams(location.search);
const store = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

type Mode = 'menu' | 'play';
let mode: Mode = 'menu';
let net: Net | null = null;
let pendingAction: ClientMsg | null = null;
let welcome: Welcome | null = null;
let token: string | null = null, roomCode: string | null = null;
let world: ClientWorld | null = null, renderer: Renderer | null = null, input: Input | null = null, hud: Hud | null = null;
let reconnect: { t0: number; next: number } | null = null;
const audio = new AudioEngine();
let uiScale = clamp(Number(store.get('booty.ui') ?? '1') || 1, .6, 1.6);
function setUi(delta: number) {
  uiScale = clamp(Math.round((uiScale + delta) * 10) / 10, .6, 1.6); store.set('booty.ui', String(uiScale));
  const m = `Interface size ${Math.round(uiScale * 100)}%`; if (mode === 'play') hud?.addLog(m, [200, 220, 255]); else menu.status = m;
}
let gullT = 12;
let fireworksWas = false;
let playerName = (qs.get('name') ?? store.get('booty.name') ?? '').slice(0, 16);
let vw = window.innerWidth, vh = window.innerHeight, dpr = 1;
const stats: { frames: number; fpsAvg: number; drawMs: number; states: number; [k: string]: unknown } = { frames: 0, fpsAvg: 0, drawMs: 0, states: 0 };
(window as unknown as { __booty: unknown }).__booty = stats;   // read by the browser tests; harmless in normal play

// ---------------------------------------------------------------- saved session (rejoin after closing the tab)
const SESSION_KEY = 'booty.session';
interface Saved { room: string; token: string; name: string; server: string; at: number }
function saveSession() { if (token && roomCode) store.set(SESSION_KEY, JSON.stringify({ room: roomCode, token, name: playerName, server: location.host, at: Date.now() } satisfies Saved)); }
function clearSession() { try { localStorage.removeItem(SESSION_KEY); } catch { /* private mode */ } }
function loadSession(): Saved | null {
  try { const o = JSON.parse(store.get(SESSION_KEY) ?? 'null') as Saved | null; if (o && typeof o.room === 'string' && typeof o.token === 'string' && Date.now() - o.at < 80_000 && o.server === location.host) return o; } catch { /* bad data */ }
  clearSession(); return null;
}

// ---------------------------------------------------------------- menu
const menu = new Menu({
  create: name => begin({ t: 'create', cfg: { humans: 2, ai: 1, diff: 0 } }, name),
  join: (name, code) => begin({ t: 'join', room: code }, name),
  start: () => net?.send({ t: 'start' }),
  setCfg: (c: Partial<LobbyCfg>) => net?.send({ t: 'cfg', cfg: c }),
  leave: () => leaveToMenu(''),
  uiSize: d => setUi(d),
}, playerName, (qs.get('join') ?? '').toUpperCase().slice(0, 4));
type CutKind = 'xmas' | 'angels';
let watchingCut: { t: number; kind: CutKind } | null = null;
let watchingEmmanuel: EmmanuelCutscene | null = null;
let cutGate = false, bgMode = '';
const cutDur = (k: CutKind) => k === 'angels' ? ANGELS_DUR : CUTSCENE_DUR;
const cutNext = (kind: CutKind, t: number) => kind === 'angels' ? angelsNextChapter(t) : nextChapter(t);
// The Christmas cut scenes no longer play during matches (server schedule is off and there is no in-match
// overlay). They remain available only by direct ?cutscene=angels / ?cutscene=1 / ?cutscene=emmanuel URL.
const cutQ = qs.get('cutscene');
if (cutQ && cutQ !== '0') {
  cutGate = true;
  if (cutQ === 'emmanuel' || cutQ === '3') watchingEmmanuel = new EmmanuelCutscene('standalone');
  else watchingCut = { t: 0, kind: (cutQ === 'angels' || cutQ === '2') ? 'angels' : 'xmas' };
  menu.hideInputs();
}
function clearEmmanuelState() {
  watchingEmmanuel = null; cutGate = false; stats.emmanuel = null;
  if (input) input.blocked = false;
}

stats.menuObj = menu; stats.audio = audio;
function begin(action: ClientMsg, name: string) {
  playerName = name; store.set('booty.name', name);
  dropNet(); pendingAction = action; welcome = null; token = null; roomCode = null;
  menu.busy = true; menu.screen = 'connecting'; menu.status = 'Connecting to the server...';
  openNet(name);
}

function openNet(name: string) {
  const n = new Net(serverUrl(qs.get('server')), name); net = n; stats.netObj = n;
  n.onMessage = m => { if (net === n) onMessage(m); };
  n.onClose = reason => { if (net === n) onClose(reason); };
  n.connect();
}
function dropNet() { const n = net; net = null; try { n?.close(); } catch { /* ignore */ } }

function onClose(reason: string) {
  net = null;
  if (mode === 'play' && token && roomCode) { if (!reconnect) { reconnect = { t0: performance.now(), next: 0 }; hud?.addLog('Connection lost - trying to reconnect...', [255, 200, 140]); } if (hud) hud.reconnecting = true; return; }
  if (reconnect) return;
  menu.busy = false; menu.screen = 'main'; menu.status = reason;
}

function leaveToMenu(msg: string) {
  const n = net; net = null; reconnect = null;
  if (n) { try { n.send({ t: 'leave' }); } catch { /* closing anyway */ } setTimeout(() => n.close(), 150); }
  input?.dispose(); input = null; hud = null; renderer = null; world = null; token = null; roomCode = null; welcome = null; pendingAction = null; clearSession();
  clearEmmanuelState(); watchingCut = null;
  mode = 'menu'; menu.screen = 'main'; menu.busy = false; menu.status = msg; menu.lobby = null; stats.world = null;
}

// ---------------------------------------------------------------- server messages
function onMessage(m: ServerMsg) {
  switch (m.t) {
    case 'hi': {
      if (pendingAction) { net?.send(pendingAction); pendingAction = null; }
      break;
    }
    case 'lobby': {
      const l = m as Lobby; menu.lobby = l; menu.screen = 'lobby'; menu.busy = false; menu.status = '';
      if (qs.get('create') && l.host === l.you && l.state === 'lobby') net?.send({ t: 'start' });     // test / kiosk shortcut
      break;
    }
    case 'welcome': welcome = m; break;
    case 'joined': token = m.token; roomCode = m.room; saveSession(); break;
    case 's':
      stats.states++;
      if (mode !== 'play' || reconnect || !world) startMatch(m); else world.ingest(m);
      break;
    case 'err': {
      if (reconnect) { leaveToMenu(m.msg); break; }
      if (mode === 'play') { hud?.addLog(m.msg, [255, 180, 120]); break; }
      menu.status = m.msg; menu.busy = false; if (menu.screen === 'connecting') menu.screen = 'main'; break;
    }
    case 'left': leaveToMenu(''); break;
    case 'over': leaveToMenu('The game is over. Thanks for playing!'); break;
    default: break;
  }
}

function startMatch(first: State) {
  if (!welcome) return;
  const keep = renderer ? { x: renderer.cam.x, y: renderer.cam.y, z: renderer.cam.z } : null;
  input?.dispose();
  world = new ClientWorld(welcome, first, c => net?.cmd(c));
  renderer = new Renderer(canvas, world); renderer.cam.resize(vw, vh);
  const hooks = {
    toggleHelp: () => { if (hud) { hud.showHelp = !hud.showHelp; hud.paused = false; } },
    menu: () => { if (hud) { hud.paused = !hud.paused; hud.showHelp = false; } },
    message: (t: string) => hud?.note(t),
    escape: () => {
      if (!hud) return false;
      if (hud.showHelp) { hud.showHelp = false; return true; }
      if (hud.paused) { hud.paused = false; return true; }
      if (input && (input.patrolArm || input.selected.size || input.selTown !== null)) return false;
      hud.paused = true; return true;
    },
  };
  input = new Input(canvas, renderer.cam, () => renderer!.minimapRect(), world, hooks, (x, y, fire) => (hud ? hud.click(x, y, fire) : false), renderer.mini);
  input.blocked = false;
  hud = new Hud(world, input, { leave: () => { net?.send({ t: 'leave' }); leaveToMenu(''); }, resume: () => { if (hud) hud.paused = false; }, uiSize: d => setUi(d) });
  const mine = world.myShips(), c = mine[0];
  if (c) input.selected = new Set([c.id]);
  if (keep) { renderer.cam.x = keep.x; renderer.cam.y = keep.y; renderer.cam.z = keep.z; renderer.cam.clampView(); }
  else { renderer.cam.z = vw >= 1400 ? 1.0 : (vw < 900 || vh < 520 ? .85 : 1.15); renderer.cam.clampView(); if (c) renderer.cam.center([c.x, c.y]); }
  renderer.refreshFog();
  const wasReconnect = reconnect !== null;
  reconnect = null; mode = 'play'; menu.hideInputs(); if (hud) hud.reconnecting = false; stats.reconnectDone = wasReconnect ? true : stats.reconnectDone;
  hud.addLog(`Hold ${WIN_TOWNS} towns for 20 seconds to win. Good luck, ${world.names.get(world.me) ?? 'Captain'}!`, [255, 240, 200]);
  stats.world = world; stats.input = input; stats.cam = renderer.cam; stats.renderer = renderer; stats.hud = hud;
}

/** Volume and stereo position of a sound at a world point, as heard from the middle of the screen. */
function hear(pos: [number, number] | null | undefined): { vol: number; pan: number } {
  if (!pos || !renderer) return { vol: 1, pan: 0 };
  const [sx, sy] = renderer.cam.w2s(pos), cx = vw / 2, cy = vh / 2, d = Math.hypot(sx - cx, sy - cy) / (vw * .7);
  return { vol: clamp(1.1 - d * .7, .15, 1), pan: clamp((sx - cx) / cx, -1, 1) * .8 };
}
function processEvents() {
  if (!world || !renderer || !hud) return;
  const evs = world.popEvents();
  for (const ev of evs) {
    if (ev.k === 'log') hud.addLog(String(ev['text']), (ev['col'] as RGB) ?? [255, 255, 255]);
    else if (ev.k === 'bark') {
      const s = world.ships.get(Number(ev['sid']));
      if (s) { hud.setComm({ name: s.captain, ship: s.name, faction: s.f, text: String(ev['text']), t: 4.2 }); const h = hear([s.x, s.y]); audio.babble(String(ev['text']), CAPTAINS[s.captain]?.voice ?? 5, .7 * h.vol, h.pan); }
    } else if (ev.k === 'snd') { const h = hear(ev.pos), name = String(ev['n']); audio.play(name, Number(ev['vol'] ?? 1) * h.vol, h.pan); }
    else if (ev.k === 'discover') audio.play('discover');
  }
  renderer.handleEvents(evs);
}

function tryReconnect() {
  if (!reconnect || net) return;
  if (!roomCode || !token) { reconnect = null; return; }
  const now = performance.now();
  if (now - reconnect.t0 > 75000) { leaveToMenu('Could not reconnect to the game.'); return; }
  if (now < reconnect.next) return;
  reconnect.next = now + 4000;
  pendingAction = { t: 'rejoin', room: roomCode!, token: token! };
  openNet(playerName || 'Captain');
}

// ---------------------------------------------------------------- window, canvas, frame loop
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2); vw = window.innerWidth; vh = window.innerHeight;
  canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr); renderer?.cam.resize(vw, vh);
}
window.addEventListener('resize', resize); resize();
canvas.addEventListener('pointerdown', e => {
  const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const em = watchingEmmanuel;
  if (em) {
    if (cutGate) { cutGate = false; audio.unlock(); return; }
    const hit = em.hit(x, y, vw, vh, true);
    if (hit === 'menu') { watchingEmmanuel = null; menu.screen = 'main'; stats.emmanuel = null; return; }
    if (hit === 'prompt') { em.activatePrompt(); return; }
    if (hit === 'continue') { em.skipBeat(); return; }
    if (hit === 'advance') em.advance();
    return;
  }
  if (watchingCut) {
    if (cutGate) { cutGate = false; audio.unlock(); return; }
    const hit = cutsceneHit(x, y, vw, vh, true);
    if (hit === 'continue') { watchingCut.t = cutNext(watchingCut.kind, watchingCut.t); if (watchingCut.t >= cutDur(watchingCut.kind) - .01) watchingCut = null; }
    else if (hit === 'menu') watchingCut = null;
    return;
  }
  if (mode === 'play' && world?.cutscene) {
    if (cutsceneHit(x, y, vw, vh, false) === 'continue') world.send(['cutscene_next']);
    return;
  }
  if (mode === 'menu') menu.click(x, y);
});
window.addEventListener('keydown', e => {
  const em = watchingEmmanuel;
  if (em) {
    if (cutGate) { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { cutGate = false; audio.unlock(); } return; }
    if (e.key === 'Escape') {
      watchingEmmanuel = null; cutGate = false; menu.screen = 'main'; stats.emmanuel = null;
      return;
    }
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (e.key === 'ArrowRight') em.skipBeat();
      else if (em.awaitingPrompt) em.activatePrompt();
      else em.advance();
    }
    return;
  }
  if (watchingCut) {
    if (cutGate) { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { cutGate = false; audio.unlock(); } return; }
    if (e.key === 'Escape') watchingCut = null;
    else if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') { watchingCut.t = cutNext(watchingCut.kind, watchingCut.t); if (watchingCut.t >= cutDur(watchingCut.kind) - .01) watchingCut = null; }
    return;
  }
  if (mode === 'play' && world?.cutscene) { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') world.send(['cutscene_next']); return; }
  if (mode === 'menu' && e.key === 'Escape' && menu.screen !== 'main') leaveToMenu('');
  if ((e.key === '[' || e.key === ']') && !(e.target as HTMLElement | null)?.matches?.('input')) setUi(e.key === ']' ? .1 : -.1);
  if (e.key.toLowerCase() === 'm' && !(e.target as HTMLElement | null)?.matches?.('input')) { const msg = audio.cycle(); if (mode === 'play') hud?.addLog(msg, [200, 220, 255]); else menu.status = msg; }
});

let last = performance.now(), acc = 0, n = 0, lastSave = 0;
function drawCutHint(ctx: CanvasRenderingContext2D, vw: number, vh: number, s: string) {
  ctx.save(); ctx.font = '13px system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  const tw = ctx.measureText(s).width + 20; ctx.fillStyle = 'rgba(4,8,20,.72)'; ctx.beginPath(); ctx.roundRect(vw - tw - 12, 10, tw, 26, 8); ctx.fill();
  ctx.fillStyle = 'rgb(235,240,250)'; ctx.fillText(s, vw - 22, 24); ctx.restore();
}
function frame(now: number) {
  const dt = Math.min(.05, (now - last) / 1000); last = now;
  acc += dt; n++; if (acc >= 1) { stats.fpsAvg = n / acc; acc = 0; n = 0; }
  tryReconnect();
  const activeEmmanuel = watchingEmmanuel;
  const cutKind: CutKind | null = activeEmmanuel ? null : (watchingCut ? watchingCut.kind : (mode === 'play' && world?.cutscene ? world.cutscene.kind : null));
  const wantBg: 'normal' | 'intro' | 'hymn' | 'angels' = activeEmmanuel ? 'hymn' : cutKind ? (cutKind === 'angels' ? 'angels' : 'hymn') : (mode === 'menu' ? 'intro' : 'normal');
  if (wantBg !== bgMode) { bgMode = wantBg; audio.setAngels(wantBg === 'angels'); audio.setHymn(wantBg === 'hymn'); audio.setIntro(wantBg === 'intro'); }
  if (watchingEmmanuel) {
    const cut = watchingEmmanuel;
    if (!cutGate) cut.update(dt);
    if (cut.done) { watchingEmmanuel = null; cutGate = false; menu.screen = 'main'; stats.emmanuel = null; }
    else {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (cutGate) { ctx.fillStyle = '#02040a'; ctx.fillRect(0, 0, vw, vh); drawCutsceneGate(ctx, vw, vh, 'emmanuel'); }
      else cut.draw(ctx, vw, vh, true);
      stats.frames++; stats.watchingCut = true; stats.cutsceneT = cut.beatTime; stats.cutsceneKind = 'emmanuel'; stats.cutGate = cutGate; stats.emmanuel = cut;
      requestAnimationFrame(frame); return;
    }
  }
  if (watchingCut) {
    const dur = cutDur(watchingCut.kind);
    if (!cutGate) watchingCut.t += dt;
    if (watchingCut.t >= dur) { watchingCut = null; cutGate = false; menu.screen = 'main'; }
    else {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const k = watchingCut.kind, at = cutGate ? 1.05 : watchingCut.t;
      if (k === 'angels') drawAngels(ctx, vw, vh, at, dur, true); else drawCutscene(ctx, vw, vh, at, dur, true);
      if (cutGate) drawCutsceneGate(ctx, vw, vh, k);
      stats.frames++; stats.watchingCut = true; stats.cutsceneT = watchingCut.t; stats.cutsceneKind = k; stats.cutGate = cutGate;
      requestAnimationFrame(frame); return;
    }
  }
  stats.cutGate = false;
  stats.watchingCut = false; stats.cutsceneT = null; stats.cutsceneKind = null;
  if (mode === 'play' && world && renderer && hud && input) {
    stats.cutsceneT = world.cutscene ? world.cutscene.t : null;
    world.update(dt); input.update(dt); processEvents(); audio.pump();
    gullT -= dt; if (gullT <= 0) { gullT = 14 + Math.random() * 16; audio.play('gull', .6, Math.random() * 1.6 - .8); } if (world.fogDirty) renderer.refreshFog(); renderer.update(dt);
    const fireworksNow = fireworksAt(renderer.time, vw, vh).length > 0; if (fireworksNow && !fireworksWas) audio.play('jingle', .5, 0); fireworksWas = fireworksNow;
    if (token && now - lastSave > 5000) { lastSave = now; saveSession(); }
    hud.netRtt = net?.rtt ?? null; hud.soundLocked = audio.state === 'locked'; hud.update(dt);
    renderer.draw(input.selected, dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (world.cutscene) {
      if (world.cutscene.kind === 'angels') drawAngels(ctx, vw, vh, world.cutscene.t, world.cutscene.dur, false);
      else drawCutscene(ctx, vw, vh, world.cutscene.t, world.cutscene.dur, false);
      stats.drawMs = renderer.drawMs; stats.frames++;
    } else {
      const touch = input.mode === 'touch', small = vw < 900 || vh < 520;
      renderer.compact = touch || small; hud.compact = small || (touch && vh < 700);
      const base = touch ? clamp(Math.min(vw / 980, vh / 520), .55, 1.25) : (small ? clamp(Math.min(vw / 980, vh / 520), .55, 1) : clamp(Math.min(vw / 1100, vh / 650), .5, 1.1));
      const hu = clamp(base * uiScale, .4, 2);
      renderer.mini.topInset = (hud.top + 10) * hu;
      hud.draw(ctx, vw, vh, hu, renderer.minimapRect());
      stats.drawMs = renderer.drawMs; stats.frames++;
    }
  } else {
    menu.scale = uiScale; menu.soundLocked = audio.state === 'locked'; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); menu.draw(ctx, vw, vh, dt);
  }
  if (vh > vw && vw < 700) {                                              // portrait phone: the game plays best sideways
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = 'rgba(4,16,28,.92)'; ctx.fillRect(0, 0, vw, vh);
    ctx.fillStyle = '#ffd65a'; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('Turn your phone sideways', vw / 2, vh / 2 - 12);
    ctx.fillStyle = '#cfe6f5'; ctx.font = '16px system-ui, sans-serif'; ctx.fillText('Pirate Hexwars plays best in landscape.', vw / 2, vh / 2 + 20);
    ctx.save(); ctx.translate(vw / 2, vh / 2 - 90); ctx.rotate(Math.sin(performance.now() / 500) * .5 - .5 + Math.PI / 2 * 0); ctx.strokeStyle = '#ffd65a'; ctx.lineWidth = 4; ctx.strokeRect(-18, -30, 36, 60); ctx.restore();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------------------------------------------------------------- list of games waiting for captains (start page)
let gamesBusy = false;
async function refreshGames() {
  if (gamesBusy || mode !== 'menu' || menu.screen !== 'main' || document.visibilityState !== 'visible') return;
  gamesBusy = true;
  try {
    const base = serverUrl(qs.get('server')).replace(/^ws/, 'http');
    const res = await fetch(base + '/games', { cache: 'no-store' });
    if (!res.ok) throw new Error(String(res.status));
    const d = await res.json() as { games?: GameRow[]; playing?: number };
    menu.games = Array.isArray(d.games) ? d.games.filter(g => typeof g.room === 'string' && typeof g.host === 'string').slice(0, 12) : [];
    menu.playing = Number(d.playing) || 0;
  } catch { menu.games = null; }          // an older server, or no connection: just show the code box
  gamesBusy = false;
}
setInterval(() => { void refreshGames(); }, 3000); void refreshGames();

// ---------------------------------------------------------------- rejoin on page load, PWA, wake lock, rotate hint
const saved = (qs.get('create') || qs.get('join')) ? null : loadSession();
if (saved) {
  playerName = saved.name; token = saved.token; roomCode = saved.room; menu.status = 'Rejoining your game...';
  reconnect = { t0: performance.now(), next: 0 };                       // the same loop that recovers a dropped connection does the rejoin
  mode = 'menu'; menu.screen = 'connecting';
}

if ('serviceWorker' in navigator && location.protocol !== 'file:' && !qs.get('nosw')) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { /* the game works without it */ }); });
}

let wake: WakeLockSentinel | null = null;
async function keepAwake() {
  try { if ('wakeLock' in navigator && mode === 'play' && document.visibilityState === 'visible' && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); stats.wakeLock = true; } } catch { /* denied or unsupported */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void keepAwake(); });
setInterval(() => { void keepAwake(); }, 5000);

// ---------------------------------------------------------------- shortcuts for tests and links
if (qs.get('create')) begin({ t: 'create', cfg: { humans: 1, ai: Number(qs.get('ai') ?? 2), diff: Number(qs.get('diff') ?? 0) } }, playerName || 'Captain');
else if (qs.get('join') && playerName && qs.get('autojoin')) begin({ t: 'join', room: String(qs.get('join')).toUpperCase() }, playerName);
