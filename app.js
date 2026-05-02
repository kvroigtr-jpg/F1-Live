/* global window, TrackMap, TimingTable, UI */
/**
 * app.js
 * ───────
 * Orquestador del frontend.
 *
 *   WebSocket  ──snapshots@10Hz──►  Store (prev + curr)
 *                                       │
 *                              requestAnimationFrame
 *                                       │
 *                          interpolación lapProgress
 *                                       │
 *                          ┌────────────┴────────────┐
 *                          ▼                          ▼
 *                       TrackMap                  TimingTable
 */

(function () {
  const map = new TrackMap(document.getElementById('track-canvas'));
  const timing = new TimingTable(document.getElementById('timing-body'));
  const ui = new UI();

  /** @type {WebSocket|null} */
  let ws = null;
  /** @type {{prev: any, curr: any, prevAt: number, currAt: number}} */
  const store = { prev: null, curr: null, prevAt: 0, currAt: 0 };
  let circuit = null;
  let driversMeta = [];
  let focusedId = null;
  let latencyMs = 0;

  // ─────────── focus selection ───────────
  timing.onFocus = (id) => {
    focusedId = (focusedId === id) ? null : id;
    timing.setFocus(focusedId);
    if (!store.curr) return;
    const d = focusedId ? store.curr.drivers.find(x => x.id === focusedId) : null;
    ui.setFocus(d);
  };

  // ─────────── sync slider ───────────
  ui.onSyncChange = (delayMs) => {
    if (ws && ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type: 'set_delay', delayMs }));
    }
  };

  // ─────────── circuit picker ───────────
  ui.onCircuitChange = async (id) => {
    // recargar página con ?circuit=id (la fuente del simulador
    // se selecciona por env del backend; en producción esto cambiaría
    // la suscripción WS)
    const url = new URL(window.location);
    url.searchParams.set('circuit', id);
    window.location.href = url.toString();
  };

  // ─────────── carga inicial de circuitos disponibles ───────────
  fetch('/api/circuits').then(r => r.json()).then(ids => {
    ui.setCircuits(ids, getQueryCircuit() || ids[0]);
  }).catch(() => {});

  function getQueryCircuit() {
    const u = new URL(window.location);
    return u.searchParams.get('circuit');
  }

  // ─────────── WebSocket ───────────
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}`);
    ws.onopen = () => console.log('[ws] connected');
    ws.onclose = () => {
      console.log('[ws] disconnected — reconnecting in 1s');
      setTimeout(connect, 1000);
    };
    ws.onerror = (e) => console.warn('[ws] error', e);
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'init') onInit(msg);
      else if (msg.type === 'snapshot') onSnapshot(msg.payload);
    };
  }

  function onInit(msg) {
    circuit = msg.circuit;
    driversMeta = msg.drivers;
    map.setCircuit(circuit);
    ui.setCircuitInfo(circuit);
    console.log(`[init] ${circuit.name} · ${driversMeta.length} drivers`);
  }

  function onSnapshot(snap) {
    const now = performance.now();
    if (store.curr) {
      store.prev = store.curr;
      store.prevAt = store.currAt;
    } else {
      store.prev = snap;
      store.prevAt = now;
    }
    store.curr = snap;
    store.currAt = now;

    // latency aprox = (clientTime - serverTime)
    latencyMs = Date.now() - snap.t;
    ui.setLatency(latencyMs);

    ui.setSessionState(snap.sessionState);
    ui.setFastestLap(snap.fastestLap, snap.drivers);
    ui.pushEvents(snap.events || [], snap.drivers);

    timing.render(snap.drivers);
    if (focusedId) ui.setFocus(snap.drivers.find(d => d.id === focusedId));
  }

  // ─────────── render loop ───────────
  function lerpCircular(a, b, t) {
    let d = b - a;
    if (d > 0.5) d -= 1;
    if (d < -0.5) d += 1;
    let v = a + d * t;
    if (v < 0) v += 1;
    if (v >= 1) v -= 1;
    return v;
  }

  function tick() {
    requestAnimationFrame(tick);
    if (!store.curr) return;
    const now = performance.now();
    // alpha entre prev y curr (0..1+). El backend envía a 10 Hz → 100 ms.
    const span = Math.max(1, store.currAt - store.prevAt);
    let alpha = (now - store.prevAt) / span;
    // permitimos overshoot ligero para mantener movimiento si el siguiente
    // snapshot llega tarde — extrapolación corta (hasta alpha=1.5)
    alpha = Math.max(0, Math.min(1.5, alpha));

    const prevById = new Map(store.prev.drivers.map(d => [d.id, d]));
    const interp = store.curr.drivers.map(d => {
      const p = prevById.get(d.id);
      const renderProgress = p
        ? lerpCircular(p.lapProgress, d.lapProgress, Math.min(1, alpha))
        : d.lapProgress;
      return { ...d, renderProgress };
    });

    map.render(interp, focusedId);
  }

  connect();
  requestAnimationFrame(tick);
})();
