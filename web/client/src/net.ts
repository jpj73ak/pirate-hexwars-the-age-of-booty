// Browser WebSocket connection to the game server.
import { PROTO, parseServerMsg, type ClientMsg, type Cmd, type ServerMsg } from './protocol';

export type NetState = 'connecting' | 'open' | 'closed';

export class Net {
  state: NetState = 'connecting'; error = ''; rtt: number | null = null;
  onMessage: (m: ServerMsg) => void = () => {}; onClose: (reason: string) => void = () => {};
  private ws: WebSocket | null = null; private pc = 0; private pings = new Map<number, number>(); private timer: number | null = null; private queue: string[] = [];
  private helloSent = false;

  constructor(readonly url: string, readonly name: string) {}

  connect() {
    try { this.ws = new WebSocket(this.url); } catch (e) { this.fail(`Can't open ${this.url}`); return; }
    this.ws.onopen = () => { this.state = 'open'; this.send({ t: 'hello', proto: PROTO, name: this.name }); this.helloSent = true; for (const q of this.queue) this.ws?.send(q); this.queue = [];
      this.timer = window.setInterval(() => this.ping(), 3000); };
    this.ws.onmessage = ev => {
      if (typeof ev.data !== 'string') return;
      const m = parseServerMsg(ev.data); if (!m) return;
      if (m.t === 'pong') { const t0 = this.pings.get(m.c); if (t0 !== undefined) { this.rtt = performance.now() - t0; this.pings.delete(m.c); } return; }
      this.onMessage(m);
    };
    this.ws.onerror = () => { if (this.state === 'connecting') this.fail("Couldn't reach the server"); };
    this.ws.onclose = () => { const was = this.state; this.state = 'closed'; if (this.timer !== null) clearInterval(this.timer); this.onClose(this.error || (was === 'open' ? 'Connection lost' : "Couldn't reach the server")); };
  }
  private fail(msg: string) { this.error = msg; this.state = 'closed'; this.onClose(msg); }
  private ping() { this.pc++; this.pings.set(this.pc, performance.now()); this.send({ t: 'ping', c: this.pc }); }
  send(m: ClientMsg) {
    const s = JSON.stringify(m);
    if (this.state === 'open' && this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(s); else if (this.state === 'connecting') this.queue.push(s);
  }
  cmd(c: Cmd) { this.send({ t: 'cmd', c }); }
  close() { try { this.ws?.close(); } catch { /* already closed */ } }
}

/** Where is the game server? Same site the page came from (the server also serves the page), or ?server=host:port while developing. */
export function serverUrl(override?: string | null): string {
  const raw = (override ?? '').trim();
  if (raw) {
    if (/^wss?:\/\//.test(raw)) return raw;
    const host = raw.split('/')[0]!.split(':')[0]!;
    const local = host === 'localhost' || /^[\d.]+$/.test(host) || host.endsWith('.local') || host.endsWith('.lan');
    return (local ? 'ws://' : 'wss://') + raw;
  }
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}`;
}
