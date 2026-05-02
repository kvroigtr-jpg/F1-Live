/**
 * simulator.js
 * ─────────────
 * Fuente sintética que produce eventos en el formato esperado por el
 * Processor. Reemplazable por una capa real (WS upstream o polling)
 * con la misma forma de eventos.
 *
 * Características:
 *  - 20 pilotos con pace base por equipo
 *  - degradación de neumáticos lineal
 *  - estrategia 1-stop con ventana aleatoria
 *  - safety car ocasional
 *  - jitter en updates (1-2 Hz por piloto, no determinista)
 */

const GRID = [
  { id: 'VER', number: 1,  code: 'VER', name: 'Max Verstappen',     team: 'Red Bull',    color: '#3671C6', basePace: -0.45 },
  { id: 'PER', number: 11, code: 'PER', name: 'Sergio Pérez',       team: 'Red Bull',    color: '#3671C6', basePace: -0.10 },
  { id: 'HAM', number: 44, code: 'HAM', name: 'Lewis Hamilton',     team: 'Mercedes',    color: '#27F4D2', basePace: -0.20 },
  { id: 'RUS', number: 63, code: 'RUS', name: 'George Russell',     team: 'Mercedes',    color: '#27F4D2', basePace: -0.18 },
  { id: 'LEC', number: 16, code: 'LEC', name: 'Charles Leclerc',    team: 'Ferrari',     color: '#E80020', basePace: -0.30 },
  { id: 'SAI', number: 55, code: 'SAI', name: 'Carlos Sainz',       team: 'Ferrari',     color: '#E80020', basePace: -0.25 },
  { id: 'NOR', number: 4,  code: 'NOR', name: 'Lando Norris',       team: 'McLaren',     color: '#FF8000', basePace: -0.35 },
  { id: 'PIA', number: 81, code: 'PIA', name: 'Oscar Piastri',      team: 'McLaren',     color: '#FF8000', basePace: -0.28 },
  { id: 'ALO', number: 14, code: 'ALO', name: 'Fernando Alonso',    team: 'Aston Martin',color: '#229971', basePace: +0.05 },
  { id: 'STR', number: 18, code: 'STR', name: 'Lance Stroll',       team: 'Aston Martin',color: '#229971', basePace: +0.30 },
  { id: 'OCO', number: 31, code: 'OCO', name: 'Esteban Ocon',       team: 'Alpine',      color: '#FF87BC', basePace: +0.45 },
  { id: 'GAS', number: 10, code: 'GAS', name: 'Pierre Gasly',       team: 'Alpine',      color: '#FF87BC', basePace: +0.40 },
  { id: 'ALB', number: 23, code: 'ALB', name: 'Alex Albon',         team: 'Williams',    color: '#64C4FF', basePace: +0.50 },
  { id: 'SAR', number: 2,  code: 'SAR', name: 'Logan Sargeant',     team: 'Williams',    color: '#64C4FF', basePace: +0.85 },
  { id: 'HUL', number: 27, code: 'HUL', name: 'Nico Hülkenberg',    team: 'Haas',        color: '#B6BABD', basePace: +0.55 },
  { id: 'MAG', number: 20, code: 'MAG', name: 'Kevin Magnussen',    team: 'Haas',        color: '#B6BABD', basePace: +0.60 },
  { id: 'TSU', number: 22, code: 'TSU', name: 'Yuki Tsunoda',       team: 'RB',          color: '#6692FF', basePace: +0.35 },
  { id: 'RIC', number: 3,  code: 'RIC', name: 'Daniel Ricciardo',   team: 'RB',          color: '#6692FF', basePace: +0.42 },
  { id: 'BOT', number: 77, code: 'BOT', name: 'Valtteri Bottas',    team: 'Sauber',      color: '#52E252', basePace: +0.70 },
  { id: 'ZHO', number: 24, code: 'ZHO', name: 'Zhou Guanyu',        team: 'Sauber',      color: '#52E252', basePace: +0.75 }
];

class Simulator {
  /**
   * @param {object} circuit
   * @param {(ev: object) => void} emit  callback al processor
   */
  constructor(circuit, emit) {
    this.circuit = circuit;
    this.emit = emit;
    this.t0 = Date.now();
    this.scState = 'green';
    this.scUntil = 0;

    this.drivers = GRID.map((g, idx) => ({
      ...g,
      lap: 0,
      lapProgress: (1 - idx * 0.005),    // grid escalonado
      sector: 1,
      sectorStartTs: this.t0,
      lapStartTs: this.t0,
      tyre: idx % 3 === 0 ? 'S' : (idx % 3 === 1 ? 'M' : 'H'),
      tyreAge: 0,
      pit: false,
      pitUntil: 0,
      pitLapTarget: 18 + Math.floor(Math.random() * 12), // ventana 18-30
      hasPitted: false,
      // ruido por vuelta para que no haya empates eternos
      paceNoise: () => (Math.random() - 0.5) * 0.4
    }));

    this.timer = null;
  }

  start() {
    // tick interno a 200 ms — no todos los pilotos emiten cada tick
    this.timer = setInterval(() => this.#step(), 200);
    this.emit({ kind: 'session', ts: Date.now(), state: 'green' });
  }

  stop() { clearInterval(this.timer); }

  #step() {
    const now = Date.now();

    // Safety car aleatorio ocasional (~ cada ~2-3 minutos)
    if (this.scState === 'green' && Math.random() < 0.0015) {
      this.scState = 'sc';
      this.scUntil = now + 25_000 + Math.random() * 15_000;
      this.emit({ kind: 'session', ts: now, state: 'sc' });
    } else if (this.scState === 'sc' && now > this.scUntil) {
      this.scState = 'green';
      this.emit({ kind: 'session', ts: now, state: 'green' });
    }
    const scActive = this.scState === 'sc';

    for (const d of this.drivers) {
      // Pit handling
      if (d.pit) {
        if (now > d.pitUntil) {
          d.pit = false;
          d.tyre = pickNewTyre(d.tyre);
          d.tyreAge = 0;
          this.emit({ kind: 'pit_out', ts: now, driverId: d.id, tyre: d.tyre });
        } else {
          continue; // sigue en boxes, no hay update de posición
        }
      }

      // ¿toca parar? (sólo una vez)
      if (!d.hasPitted && d.lap >= d.pitLapTarget && d.lapProgress > 0.95) {
        d.pit = true;
        d.hasPitted = true;
        d.pitUntil = now + 22_000 + Math.random() * 4_000; // 22-26s pit loss
        this.emit({ kind: 'pit_in', ts: now, driverId: d.id });
        continue;
      }

      // Pace efectivo: base del circuito + pace del piloto + degradación + ruido + SC
      const deg = d.tyreAge * tyreDegPerLap(d.tyre);
      const lapTimeEst = this.circuit.avgLapTime
        + d.basePace
        + deg
        + (scActive ? 18 : 0)              // SC mucho más lento
        + (d.paceNoise() * 0.15);

      // Avance de progreso para este tick
      const dt = 0.2; // 200ms tick
      const dprog = dt / lapTimeEst;
      const prevProgress = d.lapProgress;
      const prevSector = d.sector;
      let newProgress = d.lapProgress + dprog;
      let lapEvent = null;
      if (newProgress >= 1) {
        newProgress -= 1;
        d.lap += 1;
        d.tyreAge += 1;
        const lapTime = (now - d.lapStartTs) / 1000;
        d.lapStartTs = now;
        // sector 3 termina al cruzar
        const s3time = (now - d.sectorStartTs) / 1000;
        d.sectorStartTs = now;
        lapEvent = { lapTime, sectorTime: s3time };
      }
      d.lapProgress = newProgress;

      const newSector = sectorFromProgress(newProgress, this.circuit);
      let sectorEvent = null;
      if (newSector !== prevSector && !lapEvent) {
        const stime = (now - d.sectorStartTs) / 1000;
        d.sectorStartTs = now;
        sectorEvent = { sectorTime: stime, sectorJustEnded: prevSector };
      }
      d.sector = newSector;

      // Emisión: ~1.5 Hz por piloto (no cada tick) + siempre en cruces de sector/vuelta
      const shouldEmit = lapEvent || sectorEvent || Math.random() < 0.32;
      if (shouldEmit) {
        this.emit({
          kind: 'position_update',
          ts: now,
          driverId: d.id,
          lap: d.lap,
          lapProgress: d.lapProgress,
          sector: d.sector,
          sectorTime: lapEvent?.sectorTime ?? sectorEvent?.sectorTime ?? null,
          lapTime: lapEvent?.lapTime ?? null,
          pit: false,
          tyre: d.tyre,
          tyreAge: d.tyreAge
        });
      }
    }
  }
}

function tyreDegPerLap(t) {
  return { S: 0.12, M: 0.07, H: 0.04, I: 0.10, W: 0.15 }[t] ?? 0.07;
}
function pickNewTyre(prev) {
  const order = ['S', 'M', 'H'];
  const others = order.filter(x => x !== prev);
  return others[Math.floor(Math.random() * others.length)];
}
function sectorFromProgress(p, circuit) {
  for (const s of circuit.sectors) if (p <= s.endProgress) return s.index;
  return 3;
}

module.exports = { Simulator, GRID };
