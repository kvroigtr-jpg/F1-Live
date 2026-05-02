/* global window */
/**
 * timing.js
 * ──────────
 * Renderiza la tabla de tiempos. Diff-friendly: reusa filas para no
 * thrashear el DOM. Calcula los colores de sector (purple = mejor de
 * la sesión, green = mejor personal, yellow = válido reciente).
 */

(function () {
  class TimingTable {
    constructor(rootEl) {
      this.root = rootEl;
      this.rows = new Map(); // id -> {row, sectors, ...}
      this.focusedId = null;
      this.onFocus = null;
    }

    /**
     * @param {Array} drivers ordenados por posición
     * @param {Object} fastestLap
     */
    render(drivers) {
      // calcular best sectors de sesión
      const sessionBest = [Infinity, Infinity, Infinity];
      for (const d of drivers) {
        for (let i = 0; i < 3; i++) {
          const t = d.bestSectors?.[i];
          if (t != null && t < sessionBest[i]) sessionBest[i] = t;
        }
      }

      // marcar filas que ya no existen
      const seen = new Set();

      for (const d of drivers) {
        seen.add(d.id);
        let entry = this.rows.get(d.id);
        if (!entry) {
          entry = this.#createRow(d);
          this.rows.set(d.id, entry);
          this.root.appendChild(entry.row);
        }
        this.#updateRow(entry, d, sessionBest);
      }

      // borrar filas zombies
      for (const [id, entry] of this.rows) {
        if (!seen.has(id)) {
          entry.row.remove();
          this.rows.delete(id);
        }
      }

      // reordenar por posición usando CSS order (más barato que reinserción)
      for (const d of drivers) {
        const e = this.rows.get(d.id);
        if (e) e.row.style.order = String(d.position);
      }
    }

    setFocus(id) {
      this.focusedId = id;
      for (const [_id, entry] of this.rows) {
        entry.row.classList.toggle('focused', _id === id);
      }
    }

    #createRow(d) {
      const row = document.createElement('div');
      row.className = 'timing-row';
      row.dataset.id = d.id;
      row.innerHTML = `
        <span class="t-pos"></span>
        <span class="t-num"></span>
        <span class="t-driver">
          <span class="t-color"></span>
          <span class="t-code"></span>
        </span>
        <span class="t-gap"></span>
        <span class="t-int"></span>
        <span class="t-sec t-s1"></span>
        <span class="t-sec t-s2"></span>
        <span class="t-sec t-s3"></span>
        <span class="t-last"></span>
        <span class="t-tyre"></span>
      `;
      row.addEventListener('click', () => {
        if (this.onFocus) this.onFocus(d.id);
      });
      return {
        row,
        pos: row.querySelector('.t-pos'),
        num: row.querySelector('.t-num'),
        color: row.querySelector('.t-color'),
        code: row.querySelector('.t-code'),
        gap: row.querySelector('.t-gap'),
        int: row.querySelector('.t-int'),
        s: [row.querySelector('.t-s1'), row.querySelector('.t-s2'), row.querySelector('.t-s3')],
        last: row.querySelector('.t-last'),
        tyre: row.querySelector('.t-tyre')
      };
    }

    #updateRow(e, d, sessionBest) {
      e.row.dataset.pos = d.position;
      e.row.classList.toggle('in-pit', !!d.pit);
      e.pos.textContent = d.position;
      e.num.textContent = d.number;
      e.color.style.background = d.color;
      e.code.textContent = d.code;

      if (d.position === 1) {
        e.gap.textContent = 'LEADER';
        e.gap.classList.add('leader');
        e.int.textContent = '—';
      } else {
        e.gap.classList.remove('leader');
        e.gap.textContent = formatGap(d.gapToLeader);
        e.int.textContent = formatGap(d.interval);
      }
      e.int.classList.toggle('close', d.interval > 0 && d.interval < 1.0);

      for (let i = 0; i < 3; i++) {
        const t = d.sectorTimes?.[i];
        const cell = e.s[i];
        cell.classList.remove('purple', 'green', 'yellow');
        if (t == null) {
          cell.textContent = '—';
        } else {
          cell.textContent = t.toFixed(1);
          if (sessionBest[i] !== Infinity && t <= sessionBest[i] + 0.001) cell.classList.add('purple');
          else if (d.bestSectors?.[i] != null && t <= d.bestSectors[i] + 0.001) cell.classList.add('green');
          else cell.classList.add('yellow');
        }
      }
      e.last.textContent = d.lastLapTime ? formatLapTime(d.lastLapTime) : '—:—.—';

      const tyre = d.tyre || 'M';
      e.tyre.innerHTML = `<span class="tyre-dot tyre-${tyre}">${tyre}</span>`;
    }
  }

  function formatGap(s) {
    if (s == null || isNaN(s)) return '—';
    if (s >= 60) {
      // gap por vueltas
      return `+${Math.floor(s / 60)}L`;
    }
    return `+${s.toFixed(3)}`;
  }
  function formatLapTime(s) {
    const m = Math.floor(s / 60);
    const r = (s - m * 60);
    return `${m}:${r.toFixed(3).padStart(6, '0')}`;
  }

  window.TimingTable = TimingTable;
  window._fmt = { formatGap, formatLapTime };
})();
