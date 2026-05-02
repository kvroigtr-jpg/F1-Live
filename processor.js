/**
 * processor.js
 * ─────────────
 * Capa de ingestión: recibe eventos crudos (de simulador, WS upstream o
 * polling) y los normaliza al esquema común. Hace de adaptador para que
 * el inference engine no sepa de la fuente.
 *
 * Eventos crudos esperados:
 *   { kind: 'position_update', ts, driverId, lap, lapProgress,
 *     sector, sectorTime, lapTime, pit, tyre, tyreAge }
 *   { kind: 'pit_in',  ts, driverId }
 *   { kind: 'pit_out', ts, driverId, tyre }
 *   { kind: 'session', ts, state }       // 'green'|'sc'|'vsc'|'red'
 *   { kind: 'fastest_lap', ts, driverId, time, lap }
 */

class Processor {
  constructor(inferenceEngine) {
    this.engine = inferenceEngine;
    this.dropped = 0;
    this.accepted = 0;
  }

  ingest(rawEvent) {
    if (!rawEvent || typeof rawEvent !== 'object') {
      this.dropped++;
      return;
    }
    const ev = this.#normalize(rawEvent);
    if (!ev) { this.dropped++; return; }
    this.accepted++;
    this.engine.applyEvent(ev);
  }

  #normalize(raw) {
    const ts = Number(raw.ts) || Date.now();
    switch (raw.kind) {
      case 'position_update': {
        if (typeof raw.driverId !== 'string') return null;
        const lp = clamp01(Number(raw.lapProgress));
        if (Number.isNaN(lp)) return null;
        return {
          kind: 'position_update',
          ts,
          driverId: raw.driverId,
          lap: Math.max(0, Number(raw.lap) | 0),
          lapProgress: lp,
          sector: clampSector(raw.sector),
          sectorTime: numOrNull(raw.sectorTime),
          lapTime: numOrNull(raw.lapTime),
          pit: !!raw.pit,
          tyre: typeof raw.tyre === 'string' ? raw.tyre : null,
          tyreAge: numOrNull(raw.tyreAge)
        };
      }
      case 'pit_in':
      case 'pit_out':
        if (typeof raw.driverId !== 'string') return null;
        return {
          kind: raw.kind,
          ts,
          driverId: raw.driverId,
          tyre: raw.tyre || null
        };
      case 'session':
        return {
          kind: 'session',
          ts,
          state: ['green', 'sc', 'vsc', 'red', 'finished'].includes(raw.state) ? raw.state : 'green'
        };
      case 'fastest_lap':
        return {
          kind: 'fastest_lap', ts,
          driverId: raw.driverId,
          time: Number(raw.time),
          lap: Number(raw.lap) | 0
        };
      default:
        return null;
    }
  }
}

function clamp01(x) { return Math.max(0, Math.min(1, x)); }
function numOrNull(x) { const n = Number(x); return Number.isFinite(n) ? n : null; }
function clampSector(x) { const n = Number(x) | 0; return n >= 1 && n <= 3 ? n : 1; }

module.exports = { Processor };
