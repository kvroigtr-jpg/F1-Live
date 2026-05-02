/**
 * server.js
 * ──────────
 * Punto de entrada. Cablea las piezas:
 *
 *   Simulator ──events──► Processor ──normalized──► InferenceEngine
 *                                                          │
 *                                                  tick + snapshot
 *                                                          │
 *                                                          ▼
 *                                                    Broadcaster (WS)
 *
 * Sirve también el frontend estático en /.
 */

const path = require('path');
const http = require('http');
const fs = require('fs');
const express = require('express');
const { WebSocketServer } = require('ws');

const { Processor } = require('./processor');
const { InferenceEngine } = require('./inference');
const { Simulator, GRID } = require('./simulator');
const { Broadcaster } = require('./websocket');

const CIRCUIT_ID = process.env.CIRCUIT || 'barcelona';
const PORT = Number(process.env.PORT || 3000);

// 1. Cargar circuito
const circuitPath = path.join(__dirname, 'circuits', `${CIRCUIT_ID}.json`);
const circuit = JSON.parse(fs.readFileSync(circuitPath, 'utf8'));
console.log(`[server] circuit loaded: ${circuit.name} (${circuit.points.length} pts)`);

// 2. Cablear pipeline
const engine = new InferenceEngine({ drivers: GRID, circuit });
const processor = new Processor(engine);
const simulator = new Simulator(circuit, (ev) => processor.ingest(ev));

// 3. HTTP + WS
const app = express();
app.use(express.static(path.join(__dirname, '..', 'frontend')));
app.use('/shared', express.static(path.join(__dirname, '..', 'shared')));

// Endpoint para que el cliente sepa qué circuitos hay disponibles
app.get('/api/circuits', (_req, res) => {
  const dir = path.join(__dirname, 'circuits');
  const ids = fs.readdirSync(dir)
    .filter(f => f.endsWith('.json'))
    .map(f => f.replace(/\.json$/, ''));
  res.json(ids);
});
app.get('/api/circuit/:id', (req, res) => {
  const p = path.join(__dirname, 'circuits', `${req.params.id}.json`);
  if (!fs.existsSync(p)) return res.status(404).json({ error: 'not found' });
  res.sendFile(p);
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

const broadcaster = new Broadcaster({
  wss, engine,
  getCircuit: () => circuit,
  getDrivers: () => GRID
});

simulator.start();
broadcaster.start();

server.listen(PORT, () => {
  console.log(`[server] http://localhost:${PORT}  (circuit=${CIRCUIT_ID})`);
  console.log(`[server] WS:    ws://localhost:${PORT}`);
});

// shutdown limpio
function shutdown() {
  console.log('\n[server] shutting down…');
  simulator.stop();
  broadcaster.stop();
  server.close(() => process.exit(0));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
