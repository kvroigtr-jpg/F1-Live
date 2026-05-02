/* global window */
/**
 * map.js
 * ───────
 * Renderiza el trazado y los coches en un <canvas> 2D.
 * Conversión progress → punto en pista usando lookup por arc-length
 * (cumLengths). Smoothing por driver para evitar jitter.
 */

(function () {
  class TrackMap {
    constructor(canvasEl) {
      this.canvas = canvasEl;
      this.ctx = canvasEl.getContext('2d');
      this.dpr = Math.max(1, window.devicePixelRatio || 1);
      this.circuit = null;
      // Smoothing posicional por driver: { id: {x, y, lastSector} }
      this.renderState = new Map();
      this.transform = { sx: 1, sy: 1, tx: 0, ty: 0 };
      this._resizeBound = () => this.resize();
      window.addEventListener('resize', this._resizeBound);
      this.resize();
    }

    setCircuit(circuit) {
      this.circuit = circuit;
      this.renderState.clear();
      this.#computeTransform();
    }

    resize() {
      const r = this.canvas.getBoundingClientRect();
      this.canvas.width = r.width * this.dpr;
      this.canvas.height = r.height * this.dpr;
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.#computeTransform();
    }

    #computeTransform() {
      if (!this.circuit) return;
      const r = this.canvas.getBoundingClientRect();
      const [x0, y0, vw, vh] = this.circuit.viewBox;
      const padding = 60;
      const sx = (r.width - padding * 2) / vw;
      const sy = (r.height - padding * 2) / vh;
      const s = Math.min(sx, sy);
      const tx = (r.width - vw * s) / 2 - x0 * s;
      const ty = (r.height - vh * s) / 2 - y0 * s;
      this.transform = { s, tx, ty };
    }

    /** progress ∈ [0,1) → punto [x,y] en coords del viewBox. */
    pointAtProgress(progress) {
      const c = this.circuit;
      if (!c) return [0, 0];
      const target = ((progress % 1) + 1) % 1 * c.totalLength;
      const cum = c.cumLengths;
      // búsqueda binaria
      let lo = 0, hi = cum.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >>> 1;
        if (cum[mid] <= target) lo = mid; else hi = mid - 1;
      }
      const i0 = lo;
      const i1 = (i0 + 1) % c.points.length;
      const segLen = c.cumLengths[i0 + 1] - c.cumLengths[i0] || 1;
      const t = (target - cum[i0]) / segLen;
      const p0 = c.points[i0];
      const p1 = c.points[i1];
      return [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
    }

    /**
     * Dibuja un frame. drivers = [{ id, lapProgress (extrapolado), ... }]
     * focusedId opcional para resaltar.
     */
    render(drivers, focusedId) {
      const ctx = this.ctx;
      const r = this.canvas.getBoundingClientRect();
      ctx.clearRect(0, 0, r.width, r.height);
      if (!this.circuit) return;
      const { s, tx, ty } = this.transform;

      // ─── trazado base (glow + line) ───
      const pts = this.circuit.points;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // glow
      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.lineWidth = 22;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const x = pts[i][0] * s + tx;
        const y = pts[i][1] * s + ty;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // pista (gris medio)
      ctx.strokeStyle = '#3A3A3A';
      ctx.lineWidth = 12;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const x = pts[i][0] * s + tx;
        const y = pts[i][1] * s + ty;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // bordillos finos
      ctx.strokeStyle = '#1A1A1A';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // ─── marcadores de sector ───
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      for (const sec of this.circuit.sectors) {
        if (sec.endProgress >= 1) continue;
        const [px, py] = this.pointAtProgress(sec.endProgress);
        const [nx, ny] = this.pointAtProgress(sec.endProgress + 0.002);
        const angle = Math.atan2(ny - py, nx - px) + Math.PI / 2;
        const cx = px * s + tx;
        const cy = py * s + ty;
        const len = 14;
        ctx.strokeStyle = '#888';
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * len, cy + Math.sin(angle) * len);
        ctx.lineTo(cx - Math.cos(angle) * len, cy - Math.sin(angle) * len);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // ─── línea de meta (start/finish) ───
      const [sfx, sfy] = this.pointAtProgress(this.circuit.startFinish || 0);
      const [sfnx, sfny] = this.pointAtProgress((this.circuit.startFinish || 0) + 0.002);
      const sfAngle = Math.atan2(sfny - sfy, sfnx - sfx) + Math.PI / 2;
      const sfcx = sfx * s + tx;
      const sfcy = sfy * s + ty;
      ctx.strokeStyle = '#FF1E1E';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(sfcx + Math.cos(sfAngle) * 16, sfcy + Math.sin(sfAngle) * 16);
      ctx.lineTo(sfcx - Math.cos(sfAngle) * 16, sfcy - Math.sin(sfAngle) * 16);
      ctx.stroke();

      // ─── coches ───
      // dibujamos primero los no-focus, luego el focus encima
      const ordered = focusedId
        ? drivers.filter(d => d.id !== focusedId).concat(drivers.filter(d => d.id === focusedId))
        : drivers;

      for (const d of ordered) {
        const [px, py] = this.pointAtProgress(d.renderProgress);
        // smoothing posicional adicional (lerp con frame anterior)
        let st = this.renderState.get(d.id);
        if (!st) {
          st = { x: px, y: py };
          this.renderState.set(d.id, st);
        } else {
          st.x = st.x + (px - st.x) * 0.35;
          st.y = st.y + (py - st.y) * 0.35;
        }
        const x = st.x * s + tx;
        const y = st.y * s + ty;

        const isFocus = d.id === focusedId;
        const radius = isFocus ? 8 : 6;

        // halo (focus o pit)
        if (isFocus) {
          ctx.beginPath();
          ctx.arc(x, y, radius + 6, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.1)';
          ctx.fill();
        }
        if (d.pit) {
          ctx.beginPath();
          ctx.arc(x, y, radius + 3, 0, Math.PI * 2);
          ctx.strokeStyle = '#FFC800';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }

        // coche
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = d.color || '#FFFFFF';
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#0A0A0A';
        ctx.stroke();

        // dorsal (sólo focus o top 5)
        if (isFocus || d.position <= 5) {
          ctx.fillStyle = '#FFFFFF';
          ctx.font = '700 11px JetBrains Mono, monospace';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(d.code, x + radius + 4, y);
        }
      }
    }
  }

  window.TrackMap = TrackMap;
})();
