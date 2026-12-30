// Wire protocol between the game server (server.py / booty/net.py) and this client. Mirrors docs/PROTOCOL.md.
// Everything here is JSON. Positions are world pixels; hexes are [q, r] pairs.

export const PROTO = 1;

export type Hex = [number, number];
export type Col = [number, number, number];

export interface Hi { t: 'hi'; proto: number; version: string }
export interface Err { t: 'err'; msg: string }
export interface Left { t: 'left' }
export interface Over { t: 'over'; reason: string }
export interface Pong { t: 'pong'; c: number }

export type ShipClass = 'sloop' | 'brig' | 'galleon' | 'boarder';
export type Ammo = 'round' | 'chain' | 'grape' | 'mortar';
export type StructKind = 'fort' | 'tower' | 'dock';
export interface LobbyCfg { humans: number; ai: number; allies: number; aiteam: number; diff: number; listed?: number; chat?: number; shipcls?: number; ammo?: number; weather?: number; wind?: number; chapter?: string; seed?: number; kraken?: number }
/** 0.15: story chapter description (welcome.chap / GET /campaign). objectives: [id, text, optional] */
export interface ChapMeta { key: string; title: string; sub: string; blurb: string; brief: string; objectives: Array<[string, string, 0 | 1]>; epilogue?: string; unlocks?: string; order?: number }
/** One entry of GET /games: a lobby that is waiting for more captains. */
export interface GameRow { room: string; host: string; players: number; max: number; ai: number; diff: number; allies: number }
export interface Lobby {
  t: 'lobby'; room: string; cfg: LobbyCfg; players: string[]; host: number; you: number; state: string; need: number;
}
export interface Joined { t: 'joined'; token: string; room: string; slot: number; faction: number }

export interface Welcome {
  t: 'welcome'; proto: number; room: string;
  cells: string;                       // one char per map hex in sorted order: s sea, i island, r reef, w wreck, t town site
  art_seed: number; you: number; factions: number[]; human_f: number[];
  team: Record<string, number>; diff: number; n_towns: number; names: Record<string, string>;
  cfg: LobbyCfg; wrecks: number[];     // wrecks, whirls: indexes into the sorted cell list
  whirls?: number[]; chap?: ChapMeta | null;
}

export interface ShipMsg {
  id: number; f: number; i: number; x: number; y: number; h: number; hp: number; mh: number;
  sa: number; ca: number; hu: number; al: 0 | 1; st: number; fl: 0 | 1; mv: 0 | 1; nm: string; cp: string; ch?: number;
  // only on ships of your own team:
  rt?: number; md?: string; pa?: Hex[]; sp?: number; sv?: number; ar?: number; bd?: number; vn?: number;
  cd?: number; goal?: [number, number];   // cd: seconds until the next salvo; goal: world point of the attack / guard / quest target
  cl?: string; am?: string;               // cl: ship class ('sloop' | 'brig' | 'galleon') on every ship; am: chosen ammo, own ships only
}
// [id, owner, hp, tier, visibleNow, flash]
export type TownRow = [number, number, number, number, 0 | 1, 0 | 1];
// [id, q, r, kind, name, originalOwner]
export type NewTown = [number, number, number, 'home' | 'port' | 'lair', string, number];
// [id, kind, q, r, name, progress, big, need, known]
export type MissionRow = [number, 'treasure' | 'castaway' | 'bottle', number, number, string, number, 0 | 1, number, 0 | 1];
// [id, q, r, kind] - New Year gifts currently known (on explored hexes)
export type GiftRow = [number, number, number, 'gold' | 'wood' | 'upgrade' | 'festive'];
// [id, q, r, kind, owner, hp (0 when not visible now), visibleNow] - island structures on explored hexes
export type StructRow = [number, number, number, 'fort' | 'tower' | 'dock', number, number, 0 | 1];
/** weather / wind when enabled: drifting storm cells [x, y, r] and the trade-wind angle (radians) */
export interface WxMsg { storm?: Array<[number, number, number]>; wind?: number }

export interface FogMsg { vis: number[]; add: number[]; seen: Record<string, number> }

export interface GameEvent {
  k: string; pos?: [number, number] | null;
  [key: string]: unknown;
}

export interface State {
  t: 's'; tm: number; ships: ShipMsg[]; towns: TownRow[]; nt: NewTown[]; missions: MissionRow[]; gifts?: GiftRow[];
  res: Record<string, [number, number]>; team: Record<string, number>;
  dom: Record<string, [number, number]>; sunk: Record<string, number>; rescued: number; ais: number[]; lw: number[];
  pend?: [number, number]; out?: [number | null, number]; brk?: 1; pn?: number[]; win?: [number, number[]];
  cut?: [number, number, ('xmas' | 'angels')?];   // cut scene active: [elapsed seconds, total duration, which one]
  fog?: FogMsg; ev?: GameEvent[];
  st?: StructRow[]; wx?: WxMsg; obj?: Array<[string, number, number, 0 | 1]>;   // 0.15: structures, weather/wind, campaign objectives
  kr?: Array<[number, number, number, 0 | 1, number]>;   // 0.16: krakens [id, q, r, active, grabbed ship id or -1] on explored hexes
  cv?: Array<[number, number, number, number, number, number, number]>;   // 0.16: visible trade convoys [id, x, y, heading, hp, maxHp, escort faction or 8]
}

export type ServerMsg = Hi | Err | Left | Over | Pong | Lobby | Joined | Welcome | State;

// ---- client -> server
export type Cmd =
  | ['smart', number[], [number, number]] | ['patrol', number[], [number, number]]
  | ['move', number[], Hex] | ['stop', number[]] | ['dock', number[]]
  | ['upgrade', number[], 'sails' | 'cannons' | 'hull'] | ['build', number | null, ShipClass?] | ['ammo', number[], Ammo] | ['build_struct', StructKind, Hex] | ['fortify', number]
  | ['parley', number | null] | ['parley_answer', boolean] | ['break'] | ['hail', number] | ['say', number] | ['cutscene_next'];

export type ClientMsg =
  | { t: 'hello'; proto: number; name: string } | { t: 'create'; cfg: Partial<LobbyCfg> } | { t: 'join'; room: string }
  | { t: 'rejoin'; room: string; token: string } | { t: 'cfg'; cfg: Partial<LobbyCfg> } | { t: 'start' } | { t: 'leave' }
  | { t: 'ping'; c: number } | { t: 'cmd'; c: Cmd };

export function parseServerMsg(raw: string): ServerMsg | null {
  let m: unknown;
  try { m = JSON.parse(raw); } catch { return null; }
  if (typeof m !== 'object' || m === null || typeof (m as { t?: unknown }).t !== 'string') return null;
  return m as ServerMsg;
}
