# F1 Live System

Self-hosted **F1 Live Timing + Live Map** para circuitos reales, con motor
de inferencia, simulador integrado y sincronización de delay tipo F1 TV.

```
┌──────────┐  events   ┌───────────┐ normalized ┌────────────┐ snapshots
│Simulator │──────────▶│ Processor │───────────▶│ Inference  │──────────┐
│(or live) │           └───────────┘            │  Engine    │          │
└──────────┘                                    └────────────┘          │
                                                                        ▼
                                              ┌──────────────────────────────┐
                                              │  Broadcaster (ring + WS)     │
                                              └──────────────────────────────┘
                                                            │
                                                            ▼
                                              ┌──────────────────────────────┐
                                              │ Frontend: canvas map +       │
                                              │ timing + telemetry           │
                                              └──────────────────────────────┘
```

## Quickstart

```bash
npm install
npm start
# open http://localhost:3000
```

Por defecto arranca con Barcelona. Cambia con env var:

```bash
CIRCUIT=monaco      npm start
CIRCUIT=silverstone npm start
```

O desde la UI (recarga con `?circuit=monaco`).

## Sincronización de delay (F1 TV Sync Mode)

El backend mantiene un **ring buffer de 60 s** a 10 Hz. Cada cliente puede
pedir su propio offset con el slider de la cabecera (0–60 s). El
broadcaster busca el snapshot ≤ `now − delay` por búsqueda binaria y se lo
envía. Esto permite alinear con la transmisión TV cuando hay live data
real.

## Algoritmo de posición

Tres capas de suavizado:

1. **Updates reales** llegan a ~1–5 Hz por piloto con jitter
2. **Inference** extrapola por dead-reckoning a 10 Hz usando
   `progress += dt / estimatedLapTime`; aplica low-pass al recibir update
   (acepta el snap si la deriva es grande, suaviza si es pequeña)
3. **Frontend** interpola entre snapshots a 60 fps con `requestAnimationFrame`
   y aplica un segundo low-pass posicional contra el frame anterior

`progress` se convierte en `(x, y)` con lookup por **arc-length**
(`cumLengths` precalculado en el JSON del circuito).

## Cómo conectar una fuente real

`backend/simulator.js` produce eventos con esta forma:

```js
{ kind: 'position_update', ts, driverId, lap, lapProgress, sector,
  sectorTime, lapTime, pit, tyre, tyreAge }
```

Para usar una fuente real:

1. Crea un módulo, p.ej. `backend/sources/f1live.js`, que reciba el feed
   crudo (WebSocket upstream, polling REST, scraping del live timing…)
2. Mapea cada evento al esquema de arriba y llama a `processor.ingest(ev)`
3. En `server.js`, sustituye `simulator.start()` por tu fuente

El resto del sistema funciona igual.

## Añadir un circuito

1. Edita `backend/circuits/_generate.js` añadiendo los puntos de control
   y los cortes de sector
2. `node backend/circuits/_generate.js`
3. Reinicia el server. El picker de circuito lo detecta automáticamente
   vía `/api/circuits`

Los puntos de control son una polilínea simplificada del trazado — el
generador interpola con Catmull-Rom y precalcula longitudes acumuladas
para el render.

## Estructura

```
f1-live-system/
├── backend/
│   ├── server.js            entrypoint, Express + ws
│   ├── websocket.js         broadcaster + ring buffer + delay
│   ├── processor.js         normalización de eventos
│   ├── inference.js         estado canónico, gaps, eventos derivados
│   ├── simulator.js         fuente sintética (20 pilotos, SC, pits)
│   └── circuits/            datasets + script generador
├── frontend/
│   ├── index.html
│   ├── styles.css           tokens F1 TV
│   ├── app.js               WS + render loop
│   ├── map.js               canvas: trazado + coches
│   ├── timing.js            tabla con sectores coloreados
│   └── ui.js                slider, picker, feed, focus
├── shared/
│   └── models.js            tipos comunes (JSDoc)
└── package.json
```

## Escalado a producción

**Multi-circuito en paralelo.** Hoy hay un único pipeline. Para soportar
sesiones simultáneas, instancia `Processor + InferenceEngine + Broadcaster`
por circuito y usa namespacing en el WS (`/ws/barcelona`, `/ws/monaco`).

**Backpressure.** Con muchos clientes el `JSON.stringify` por cliente es
caro. Cachea el snapshot serializado por offset (cada cliente con el
mismo `delayMs` recibe el mismo blob). Una cola con sólo N offsets únicos
reduce el coste.

**Compresión.** WS soporta `permessage-deflate`. En `ws.WebSocketServer`
se activa con `perMessageDeflate: true`. Reduce ~70 % el tráfico de
snapshots.

**Persistencia.** El ring buffer es in-memory. Para replays, escribe los
snapshots a disco (NDJSON, una línea por snapshot) o a Redis Streams.

**Escalado horizontal.** El `InferenceEngine` debe ser único por sesión
(estado mutable). Pon Redis pub/sub entre la fuente y los nodos
broadcaster: la fuente publica eventos crudos, varios nodos broadcaster
mantienen su propio engine en sync. Para >10 k clientes, pon NGINX delante
y reparte por sticky session.

**Observabilidad.** Mete un `prom-client` en el server para exponer
`/metrics`: snapshots/s, drivers tracked, ingest rate, dropped events,
clients connected, p50/p99 broadcast time.

**WebGL.** El render Canvas 2D escala bien hasta ~50 coches. Si se quiere
mostrar la pista entera con telemetría avanzada (vectores de velocidad,
heatmap por sector), migra `map.js` a regl o Three.js manteniendo la
misma API `render(drivers, focusedId)`.
