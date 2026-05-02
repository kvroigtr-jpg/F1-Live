/**
 * inference.js
 * ─────────────
 * Núcleo del sistema. Mantiene el estado canónico de cada piloto y
 * extrapola posiciones entre updates (los datos reales nunca llegan a
 * 60 fps; típicamente 1-5 Hz). También calcula gaps, intervalos,
 * detección de sectores y eventos derivados (pit, adelantamientos).
 *
 * Patrón clave: separamos
 *   - basisProgress / basisLap / basisTs   ← estado verdadero (de un update real)
 *   - lapProgress / lap                    ← derivado, calculado en cada tick
 *
 * Esto evita la acumulación de error que ocurriría si mutásemos
 * lapProgress en cada tick añadiendo (now - lastUpdate)/lapTime.
 */

class InferenceEngine {
  constructor({ drivers, circuit }) {
    this.circuit = circuit;
    this.sessionState = 'green';
    this.fastestLap = { driverId: null, time: null, lap: null };
    this.recentEvents = [];
    this.maxEvents = 30;

    /** @type {Map<string, any>} */
    this.drivers = new Map();
    const t0 = Date.now();
    drivers.forEach((d, idx) => {
      const startProgress = (1 - idx * 0.005 + 1) % 1;
      this.drivers.set(d.id, {
        id: d.id,
        meta: d,
        // basis: lo que sabemos por último update real
        basisProgress: startProgress,
        basisLap: 0,
        basisTs: t0,
        // derivados (snapshot)
        lapProgress: startProgress,
        lap: 0,
        sector: 1,
        // tiempos
        lastLapTime: null,
        bestLapTime: null,
        sectorTimes: [null, null, null],
        bestSectors: [null, null, null],
        // neumáticos / pit
        tyre: 'M',
        tyreAge: 0,
        pit: false,
        // ranking
        position: 0,
        gapToLeader: 0,
        interval: 0,
        // pace estimado, se ajusta con cada vuelta completada
        estimatedLapTime: circuit.avgLapTime,
        lastUpdate: t0
      });
    });

    this._stable = new Map();
  }

  applyEvent(ev) {
    switch (ev.kind) {
      case 'position_update': return this.#onPositionUpdate(ev);
      case 'pit_in':          return this.#onPit(ev, true);
      case 'pit_out':         return this.#onPit(ev, false);
      case 'session':         this.sessionState = ev.state; this.#pushEvent(ev); return;
      case 'fastest_lap':
        this.fastestLap = { driverId: ev.driverId, time: ev.time, lap: ev.lap };
        return;
    }
  }

  #onPositionUpdate(ev) {
    const d = this.drivers.get(ev.driverId);
    if (!d) return;

    const prevLap = d.lap;

    // tiempos: vuelta nueva
    if (ev.lap > d.basisLap) {
      if (Number.isFinite(ev.lapTime) && ev.lapTime > 30) {
        d.lastLapTime = ev.lapTime;
        if (d.bestLapTime == null || ev.lapTime < d.bestLapTime) d.bestLapTime = ev.lapTime;
        if (this.fastestLap.time == null || ev.lapTime < this.fastestLap.time) {
          this.fastestLap = { driverId: d.id, time: ev.lapTime, lap: ev.lap };
        }
        // estimación adaptativa del lap time del piloto
        d.estimatedLapTime = 0.7 * d.estimatedLapTime + 0.3 * ev.lapTime;
      }
      d.tyreAge += 1;
    }

    // sector time: cuando el sector reportado cambia respecto al actual
    if (ev.sector !== d.sector && Number.isFinite(ev.sectorTime) && ev.sectorTime > 5) {
      const prevSec = d.sector - 1;
      d.sectorTimes[prevSec] = ev.sectorTime;
      if (d.bestSectors[prevSec] == null || ev.sectorTime < d.bestSectors[prevSec]) {
        d.bestSectors[prevSec] = ev.sectorTime;
      }
    }

    // smoothing entre lo extrapolado actual (d.lapProgress) y el valor real
    // del update. Si la deriva es pequeña, suavizamos; si es grande (snap),
    // aceptamos el valor del feed.
    const drift = circularDelta(d.lapProgress, ev.lapProgress);
    let newBasis;
    if (Math.abs(drift) < 0.05) {
      newBasis = wrap1(d.lapProgress + drift * 0.6);
    } else {
      newBasis = ev.lapProgress;
    }

    d.basisProgress = newBasis;
    d.basisLap = ev.lap;
    d.basisTs = ev.ts;
    d.lastUpdate = ev.ts;

    // efecto inmediato en derivados (sin esperar al siguiente tick)
    d.lapProgress = newBasis;
    d.lap = ev.lap;
    d.sector = ev.sector;
    if (ev.tyre) d.tyre = ev.tyre;
    if (Number.isFinite(ev.tyreAge)) d.tyreAge = ev.tyreAge;
    d.pit = ev.pit;

    if (prevLap !== ev.lap && prevLap !== 0) {
      this.#pushEvent({
        kind: 'lap_completed', ts: ev.ts,
        driverId: d.id, lap: prevLap, time: d.lastLapTime
      });
    }
  }

  #onPit(ev, isIn) {
    const d = this.drivers.get(ev.driverId);
    if (!d) return;
    d.pit = isIn;
    if (!isIn && ev.tyre) { d.tyre = ev.tyre; d.tyreAge = 0; }
    this.#pushEvent({ kind: isIn ? 'pit_in' : 'pit_out', ts: ev.ts, driverId: d.id, tyre: d.tyre });
  }

  #pushEvent(ev) {
    this.recentEvents.push(ev);
    if (this.recentEvents.length > this.maxEvents) this.recentEvents.shift();
  }

  /**
   * Extrapola progress de cada piloto al instante `now` desde su basis,
   * y recalcula posiciones/gaps/intervalos.
   *
   * No muta basisProgress — sólo el derivado lapProgress/lap, que es lo
   * que consume el snapshot.
   */
  tick(now) {
    // 1) extrapolar desde basis
    for (const d of this.drivers.values()) {
      if (d.pit) {
        d.lapProgress = d.basisProgress;
        d.lap = d.basisLap;
        continue;
      }
      const dt = Math.max(0, (now - d.basisTs) / 1000);
      const delta = dt / d.estimatedLapTime;
      let p = d.basisProgress + delta;
      let lap = d.basisLap;
      while (p >= 1) { p -= 1; lap += 1; }
      d.lapProgress = p;
      d.lap = lap;
      d.sector = sectorFromProgress(p, this.circuit);
    }

    // 2) ranking por progreso absoluto
    const arr = [...this.drivers.values()];
    arr.sort((a, b) => (b.lap + b.lapProgress) - (a.lap + a.lapProgress));

    const leader = arr[0];
    const leaderAbs = leader.lap + leader.lapProgress;
    leader.position = 1;
    leader.gapToLeader = 0;
    leader.interval = 0;

    for (let i = 1; i < arr.length; i++) {
      const d = arr[i];
      d.position = i + 1;
      const absDelta = leaderAbs - (d.lap + d.lapProgress);
      d.gapToLeader = absDelta * d.estimatedLapTime;
      const ahead = arr[i - 1];
      const intDelta = (ahead.lap + ahead.lapProgress) - (d.lap + d.lapProgress);
      d.interval = intDelta * d.estimatedLapTime;
    }

    // 3) detección de adelantamientos: cambio de orden estable durante
    //    >=3 ticks consecutivos para evitar flapping
    if (this._lastOrder) {
      for (const d of arr) {
        const prev = this._lastOrder.get(d.id);
        if (prev != null && prev > d.position) {
          const cnt = (this._stable.get(d.id) || 0) + 1;
          this._stable.set(d.id, cnt);
          if (cnt === 3) {
            this.#pushEvent({ kind: 'overtake', ts: now, driverId: d.id, from: prev, to: d.position });
          }
        } else if (prev === d.position) {
          this._stable.delete(d.id);
        }
      }
    }
    this._lastOrder = new Map(arr.map(d => [d.id, d.position]));
  }

  /** Devuelve el snapshot JSON-serializable. */
  snapshot(now) {
    const drivers = [...this.drivers.values()].map(d => ({
      id: d.id, number: d.meta.number, code: d.meta.code,
      name: d.meta.name, team: d.meta.team, color: d.meta.color,
      lap: d.lap,
      lapProgress: +d.lapProgress.toFixed(5),
      sector: d.sector,
      lastLapTime: d.lastLapTime, bestLapTime: d.bestLapTime,
      sectorTimes: d.sectorTimes.slice(),
      bestSectors: d.bestSectors.slice(),
      tyre: d.tyre, tyreAge: d.tyreAge,
      pit: d.pit,
      position: d.position,
      gapToLeader: +d.gapToLeader.toFixed(3),
      interval: +d.interval.toFixed(3),
      estimatedLapTime: +d.estimatedLapTime.toFixed(3),
      lastUpdate: d.lastUpdate
    }));
    drivers.sort((a, b) => a.position - b.position);
    return {
      t: now,
      circuitId: this.circuit.id,
      sessionState: this.sessionState,
      drivers,
      events: this.recentEvents.slice(-10),
      fastestLap: this.fastestLap
    };
  }
}

/** Diferencia angular en [-0.5, 0.5] sobre un dominio circular [0,1). */
function circularDelta(from, to) {
  let d = to - from;
  while (d > 0.5) d -= 1;
  while (d < -0.5) d += 1;
  return d;
}
function wrap1(x) { x = x % 1; return x < 0 ? x + 1 : x; }

function sectorFromProgress(p, circuit) {
  for (const s of circuit.sectors) {
    if (p <= s.endProgress) return s.index;
  }
  return 3;
}

module.exports = { InferenceEngine, sectorFromProgress, circularDelta, wrap1 };
