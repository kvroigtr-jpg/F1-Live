/**
 * websocket.js
 * ─────────────
 * WebSocket server. A 10 Hz toma un snapshot del inference engine y lo
 * mete en un ring buffer. Cada cliente tiene su propio delayMs (sync
 * mode F1 TV-style) y recibe el snapshot que le corresponde a su offset.
 *
 * Mensajes hacia el cliente:
 *   { type: 'init', circuit, drivers }    una sola vez al conectar
 *   { type: 'snapshot', payload }         cada 100 ms
 *
 * Mensajes desde el cliente:
 *   { type: 'set_delay', delayMs }
 *   { type: 'set_circuit', circuitId }    no implementado en este MVP
 */

const { WebSocketServer } = require('ws');

const SNAPSHOT_HZ = 10;
const RING_SECONDS = 60; // 60s de buffer disponible para sync delay

class Broadcaster {
  constructor({ wss, engine, getCircuit, getDrivers }) {
    this.wss = wss;
    this.engine = engine;
    this.getCircuit = getCircuit;
    this.getDrivers = getDrivers;
    this.ring = []; // { t, snap }
    this.maxRing = SNAPSHOT_HZ * RING_SECONDS;

    /** @type {Map<WebSocket, {delayMs:number}>} */
    this.clientCfg = new Map();

    wss.on('connection', (ws) => this.#onConnect(ws));
  }

  start() {
    const interval = 1000 / SNAPSHOT_HZ;
    this.timer = setInterval(() => {
      const now = Date.now();
      this.engine.tick(now);
      const snap = this.engine.snapshot(now);
      this.ring.push({ t: now, snap });
      if (this.ring.length > this.maxRing) this.ring.shift();
      this.#broadcast(now);
    }, interval);
  }

  stop() { clearInterval(this.timer); }

  #onConnect(ws) {
    this.clientCfg.set(ws, { delayMs: 0 });
    // init message
    safeSend(ws, {
      type: 'init',
      circuit: this.getCircuit(),
      drivers: this.getDrivers()
    });

    ws.on('message', (data) => {
      let msg; try { msg = JSON.parse(data.toString()); } catch { return; }
      if (msg.type === 'set_delay') {
        const cfg = this.clientCfg.get(ws);
        if (cfg) cfg.delayMs = clamp(msg.delayMs | 0, 0, RING_SECONDS * 1000);
      }
    });

    ws.on('close', () => this.clientCfg.delete(ws));
  }

  #broadcast(now) {
    if (this.ring.length === 0) return;
    for (const ws of this.wss.clients) {
      if (ws.readyState !== ws.OPEN) continue;
      const cfg = this.clientCfg.get(ws) || { delayMs: 0 };
      const target = now - cfg.delayMs;
      const snap = this.#findSnapshot(target);
      if (snap) safeSend(ws, { type: 'snapshot', payload: snap });
    }
  }

  /** Búsqueda binaria del snapshot más cercano por timestamp (≤ target). */
  #findSnapshot(targetT) {
    const ring = this.ring;
    let lo = 0, hi = ring.length - 1;
    if (targetT <= ring[0].t) return ring[0].snap;
    if (targetT >= ring[hi].t) return ring[hi].snap;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (ring[mid].t <= targetT) lo = mid; else hi = mid - 1;
    }
    return ring[lo].snap;
  }
}

function safeSend(ws, obj) {
  try { ws.send(JSON.stringify(obj)); } catch { /* socket roto, descarta */ }
}
function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }

module.exports = { Broadcaster, WebSocketServer };
