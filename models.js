/**
 * Modelos compartidos entre backend y frontend.
 * Documentados como JSDoc para que sirvan de contrato sin TS.
 *
 * @typedef {Object} Driver
 * @property {string} id              - id estable (ej. "VER")
 * @property {number} number          - dorsal (ej. 1)
 * @property {string} code            - 3 letras
 * @property {string} name
 * @property {string} team
 * @property {string} color           - hex con #
 *
 * @typedef {Object} DriverState
 * @property {string} id
 * @property {number} lap
 * @property {number} lapProgress     - 0..1 sobre el trazado
 * @property {number} sector          - 1|2|3
 * @property {number|null} lastLapTime
 * @property {number|null} bestLapTime
 * @property {number[]} sectorTimes   - [s1, s2, s3] última vuelta
 * @property {number[]} bestSectors   - [b1, b2, b3] mejores personales
 * @property {string} tyre            - 'S'|'M'|'H'|'I'|'W'
 * @property {number} tyreAge         - vueltas con ese juego
 * @property {boolean} pit            - en boxes ahora mismo
 * @property {number} position        - 1..N, calculado
 * @property {number} gapToLeader     - segundos
 * @property {number} interval        - segundos al de delante
 * @property {number} estimatedLapTime
 * @property {number} lastUpdate      - epoch ms del último update real
 *
 * @typedef {Object} Snapshot
 * @property {number} t               - epoch ms
 * @property {string} circuitId
 * @property {string} sessionState    - 'green'|'sc'|'vsc'|'red'|'finished'
 * @property {DriverState[]} drivers
 * @property {Object[]} events        - eventos recientes (pit, overtake…)
 * @property {Object} fastestLap      - { driverId, time, lap }
 *
 * @typedef {Object} ClientHello
 * @property {string} type            - 'hello'
 * @property {number} delayMs         - retraso solicitado por el cliente
 * @property {string} circuitId
 */

const TYRES = { S: '#FF1E1E', M: '#FFCC00', H: '#FFFFFF', I: '#43B02A', W: '#0A6CC0' };
const SESSION_STATES = ['green', 'sc', 'vsc', 'red', 'finished'];

if (typeof module !== 'undefined') {
  module.exports = { TYRES, SESSION_STATES };
}
