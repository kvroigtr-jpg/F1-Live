/**
 * Genera los JSON de circuitos con:
 *  - points:        polilínea cerrada [[x,y], ...]
 *  - segLengths:    longitud euclídea de cada segmento
 *  - cumLengths:    suma acumulada (para lookup arc-length)
 *  - totalLength:   longitud total
 *  - sectors:       cortes de sector como progress [0..1]
 *
 * No son coordenadas reales; son bocetos vectoriales con la silueta
 * y proporciones reconocibles de cada circuito en un viewBox 1000x600.
 */
const fs = require('fs');
const path = require('path');

function densify(controlPoints, samplesPerSegment = 12) {
  // Catmull-Rom -> polilínea densa, lazo cerrado
  const out = [];
  const n = controlPoints.length;
  for (let i = 0; i < n; i++) {
    const p0 = controlPoints[(i - 1 + n) % n];
    const p1 = controlPoints[i];
    const p2 = controlPoints[(i + 1) % n];
    const p3 = controlPoints[(i + 2) % n];
    for (let s = 0; s < samplesPerSegment; s++) {
      const t = s / samplesPerSegment;
      const t2 = t * t, t3 = t2 * t;
      const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t +
        (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
        (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t +
        (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
        (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([+x.toFixed(2), +y.toFixed(2)]);
    }
  }
  out.push(out[0]); // cerrar el lazo
  return out;
}

function withLengths(points) {
  const seg = [];
  const cum = [0];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1][0] - points[i][0];
    const dy = points[i + 1][1] - points[i][1];
    const l = Math.hypot(dx, dy);
    seg.push(+l.toFixed(3));
    total += l;
    cum.push(+total.toFixed(3));
  }
  return { segLengths: seg, cumLengths: cum, totalLength: +total.toFixed(3) };
}

/* ──────────────────────────────────────────────────────────
 * BARCELONA — Circuit de Barcelona-Catalunya
 * Recta principal larga arriba, T1-T2 derecha, T3 abierta,
 * Repsol-Seat (T4-T5), horquilla T7, T9 rápida, T13 chicane,
 * Stadium hasta línea de meta.
 * ────────────────────────────────────────────────────────── */
const barcelonaPts = [
  [120, 130], [340, 120], [560, 130], [760, 145],   // recta principal
  [870, 170], [905, 230],                            // T1
  [890, 305], [820, 360],                            // T2-T3
  [770, 380], [720, 360], [690, 320],                // T4
  [675, 280], [690, 245],                            // T5
  [740, 230], [780, 250], [800, 295],                // T6-T7 (corto)
  [780, 360], [720, 420], [640, 460],                // T8
  [560, 480], [475, 485],                            // T9
  [400, 470], [340, 440],                            // T10
  [280, 410], [240, 380],                            // T11
  [210, 345], [205, 305],                            // T12
  [220, 270], [255, 265], [280, 295],                // chicane T13 (in)
  [275, 335], [240, 360], [195, 360],                // T13 (out)
  [150, 340], [115, 305],                            // T14
  [95, 260], [95, 215],                              // T15
  [105, 175]                                          // T16 a meta
];

/* ──────────────────────────────────────────────────────────
 * MONACO — recorrido callejero, tight, irregular
 * Sainte Devote, subida Beau Rivage, Massenet, Casino,
 * Mirabeau, Loews (horquilla), Portier, túnel, chicane,
 * Tabac, piscina, Rascasse, Anthony Noghes.
 * ────────────────────────────────────────────────────────── */
const monacoPts = [
  [180, 460], [320, 470], [430, 460],                // recta de meta
  [510, 445], [555, 415],                            // Sainte Devote
  [580, 370], [600, 320], [615, 270],                // subida Beau Rivage
  [645, 220], [690, 195],                            // Massenet
  [740, 195], [780, 215], [795, 250],                // Casino square
  [780, 285], [740, 295],                            // Mirabeau
  [710, 285], [685, 270],                            // entry Loews
  [670, 285], [685, 305], [715, 310],                // horquilla Loews
  [755, 320], [790, 345],                            // Portier
  [820, 380], [840, 425], [820, 470],                // túnel salida
  [780, 500], [730, 500],                            // chicane
  [690, 480], [670, 460],                            // Tabac
  [630, 450], [600, 470], [580, 500],                // piscina (entrada)
  [550, 525], [510, 525],                            // piscina (salida)
  [475, 510], [455, 485],                            // Rascasse
  [420, 480], [395, 495], [380, 515],                // Anthony Noghes
  [330, 520], [260, 510], [200, 495]                 // vuelta a meta
];

/* ──────────────────────────────────────────────────────────
 * SILVERSTONE — rapidísimo y abierto
 * Abbey, Farm, Village, Loop, Aintree, Wellington straight,
 * Brooklands, Luffield, Woodcote, Copse, Maggotts-Becketts-Chapel,
 * Hangar, Stowe, Vale, Club.
 * ────────────────────────────────────────────────────────── */
const silverstonePts = [
  [150, 320], [280, 305], [400, 290],                // recta hacia Abbey
  [500, 275], [575, 270],                            // Abbey + Farm
  [625, 285], [650, 320],                            // Village
  [635, 365], [590, 385],                            // The Loop
  [540, 380], [510, 360],                            // Aintree
  [480, 335], [445, 320],                            // Wellington straight
  [395, 315], [355, 335],                            // Brooklands
  [325, 365], [325, 405],                            // Luffield
  [355, 435], [410, 445],                            // Woodcote → cruza
  [475, 440], [540, 425],                            // Copse
  [605, 405], [665, 380],                            // Maggotts
  [720, 360], [760, 345],                            // Becketts
  [800, 345], [835, 365],                            // Chapel
  [855, 405], [855, 450],                            // Hangar straight
  [830, 490], [780, 510],                            // Stowe
  [710, 515], [640, 510],                            // Vale
  [580, 495], [530, 470],                            // Club
  [475, 445], [410, 425],                            // back
  [340, 400], [270, 380],
  [200, 360], [155, 345]
];

const circuits = [
  {
    id: 'barcelona',
    name: 'Circuit de Barcelona-Catalunya',
    country: 'ES',
    length_m: 4657,
    avgLapTime: 79.0,
    startFinish: 0.0,
    sectors: [
      { index: 1, endProgress: 0.34 },
      { index: 2, endProgress: 0.70 },
      { index: 3, endProgress: 1.00 }
    ],
    viewBox: [0, 0, 1000, 600],
    direction: 'cw',
    controls: barcelonaPts
  },
  {
    id: 'monaco',
    name: 'Circuit de Monaco',
    country: 'MC',
    length_m: 3337,
    avgLapTime: 73.5,
    startFinish: 0.0,
    sectors: [
      { index: 1, endProgress: 0.30 },
      { index: 2, endProgress: 0.66 },
      { index: 3, endProgress: 1.00 }
    ],
    viewBox: [0, 0, 1000, 600],
    direction: 'cw',
    controls: monacoPts
  },
  {
    id: 'silverstone',
    name: 'Silverstone Circuit',
    country: 'GB',
    length_m: 5891,
    avgLapTime: 88.0,
    startFinish: 0.0,
    sectors: [
      { index: 1, endProgress: 0.32 },
      { index: 2, endProgress: 0.68 },
      { index: 3, endProgress: 1.00 }
    ],
    viewBox: [0, 0, 1000, 600],
    direction: 'cw',
    controls: silverstonePts
  }
];

for (const c of circuits) {
  const points = densify(c.controls, 14);
  const lens = withLengths(points);
  const out = {
    id: c.id,
    name: c.name,
    country: c.country,
    length_m: c.length_m,
    avgLapTime: c.avgLapTime,
    startFinish: c.startFinish,
    sectors: c.sectors,
    viewBox: c.viewBox,
    direction: c.direction,
    points,
    ...lens
  };
  fs.writeFileSync(
    path.join(__dirname, `${c.id}.json`),
    JSON.stringify(out)
  );
  console.log(`${c.id}: ${points.length} pts, totalLength=${lens.totalLength}`);
}
