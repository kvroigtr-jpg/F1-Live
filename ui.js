/* global window */
/**
 * ui.js
 * ──────
 * Componentes accesorios: sync delay slider, picker de circuito,
 * indicador de session state, fastest lap, event feed, focus card.
 */

(function () {
  class UI {
    constructor() {
      this.syncSlider = document.getElementById('sync-slider');
      this.syncValue  = document.getElementById('sync-value');
      this.circuitPicker = document.getElementById('circuit-picker');
      this.sessionEl = document.getElementById('session-state');
      this.fastestEl = document.getElementById('fastest-lap');
      this.latencyEl = document.getElementById('latency');
      this.mapTitle  = document.getElementById('map-circuit-name');
      this.mapSub    = document.getElementById('map-circuit-sub');
      this.eventFeed = document.getElementById('event-feed');
      this.focusEl   = document.getElementById('focus-driver');

      this.onSyncChange    = null;
      this.onCircuitChange = null;
      this._lastEventKeys  = new Set();

      this.syncSlider.addEventListener('input', () => {
        const v = +this.syncSlider.value;
        this.syncValue.textContent = `+${v}s`;
        if (this.onSyncChange) this.onSyncChange(v * 1000);
      });
      this.circuitPicker.addEventListener('change', () => {
        if (this.onCircuitChange) this.onCircuitChange(this.circuitPicker.value);
      });
    }

    setCircuits(ids, current) {
      this.circuitPicker.innerHTML = '';
      for (const id of ids) {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = id.toUpperCase();
        if (id === current) opt.selected = true;
        this.circuitPicker.appendChild(opt);
      }
    }

    setCircuitInfo(circuit) {
      this.mapTitle.textContent = circuit.name;
      const km = (circuit.length_m / 1000).toFixed(3);
      this.mapSub.textContent = `${km} km · target lap ${circuit.avgLapTime.toFixed(1)}s`;
    }

    setSessionState(state) {
      this.sessionEl.textContent = state.toUpperCase();
      this.sessionEl.className = 'stat-value flag flag-' + state;
    }

    setFastestLap(fl, drivers) {
      if (!fl || !fl.time) { this.fastestEl.textContent = '—:—.—'; return; }
      const code = drivers.find(d => d.id === fl.driverId)?.code || fl.driverId;
      const m = Math.floor(fl.time / 60);
      const r = (fl.time - m * 60).toFixed(3).padStart(6, '0');
      this.fastestEl.textContent = `${code} ${m}:${r}`;
    }

    setLatency(ms) {
      this.latencyEl.textContent = `${Math.round(ms)} ms`;
    }

    pushEvents(events, drivers) {
      // identificar eventos nuevos por (kind+ts+driverId)
      const driversMap = new Map(drivers.map(d => [d.id, d]));
      for (const ev of events) {
        const key = `${ev.kind}-${ev.ts}-${ev.driverId || ''}-${ev.lap || ''}`;
        if (this._lastEventKeys.has(key)) continue;
        this._lastEventKeys.add(key);
        this.#renderEvent(ev, driversMap);
      }
      // limitar tamaño del feed
      while (this.eventFeed.children.length > 30) this.eventFeed.removeChild(this.eventFeed.lastChild);
      // limitar memoria del set
      if (this._lastEventKeys.size > 200) {
        this._lastEventKeys = new Set([...this._lastEventKeys].slice(-100));
      }
    }

    #renderEvent(ev, driversMap) {
      const li = document.createElement('li');
      const tm = new Date(ev.ts);
      const time = `${pad(tm.getHours())}:${pad(tm.getMinutes())}:${pad(tm.getSeconds())}`;
      const d = ev.driverId ? driversMap.get(ev.driverId) : null;
      const tag = ev.kind.toUpperCase().replace('_', ' ');
      let descr = '';
      switch (ev.kind) {
        case 'pit_in':   descr = `${d?.code || ''} entered pits`; break;
        case 'pit_out':  descr = `${d?.code || ''} out on ${ev.tyre || '?'} tyres`; break;
        case 'overtake': descr = `${d?.code || ''} P${ev.from} → P${ev.to}`; break;
        case 'session':  descr = `Race control: ${ev.state}`; break;
        case 'lap_completed':
          descr = `${d?.code || ''} L${ev.lap}${ev.time ? ' · ' + ev.time.toFixed(3) + 's' : ''}`;
          break;
        default: descr = JSON.stringify(ev);
      }
      li.innerHTML = `
        <span class="ev-time">${time}</span>
        <span class="ev-tag ${ev.kind}">${tag}</span>
        <span>${descr}</span>
      `;
      this.eventFeed.insertBefore(li, this.eventFeed.firstChild);
    }

    setFocus(driver) {
      if (!driver) {
        this.focusEl.innerHTML = '<div class="focus-empty">Click a driver in the timing table</div>';
        return;
      }
      const tyreLabel = { S: 'SOFT', M: 'MEDIUM', H: 'HARD', I: 'INT', W: 'WET' }[driver.tyre] || driver.tyre;
      this.focusEl.innerHTML = `
        <div class="focus-card">
          <div class="focus-row" style="border-bottom:1px solid var(--line);padding-bottom:6px;margin-bottom:4px;">
            <span style="color:${driver.color};font-weight:700;">#${driver.number} ${driver.code}</span>
            <span style="color:var(--text-mute);">${driver.team}</span>
          </div>
          <div class="focus-row"><span>Position</span><span>P${driver.position}</span></div>
          <div class="focus-row"><span>Lap</span><span>${driver.lap}</span></div>
          <div class="focus-row"><span>Last lap</span><span>${driver.lastLapTime ? window._fmt.formatLapTime(driver.lastLapTime) : '—'}</span></div>
          <div class="focus-row"><span>Best lap</span><span>${driver.bestLapTime ? window._fmt.formatLapTime(driver.bestLapTime) : '—'}</span></div>
          <div class="focus-row"><span>Gap</span><span>${driver.position === 1 ? 'LEADER' : '+' + driver.gapToLeader.toFixed(3)}</span></div>
          <div class="focus-row"><span>Tyre</span><span>${tyreLabel} · ${driver.tyreAge}L</span></div>
          <div class="focus-row"><span>Sector</span><span>S${driver.sector}</span></div>
        </div>
      `;
    }
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  window.UI = UI;
})();
