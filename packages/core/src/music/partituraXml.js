// packages/core/src/music/partituraXml.js
//
// Partituras MusicXML (exportadas de MuseScore): un archivo por canción con
// todas las partes, que se pinta transportado para cada músico.
//
//   format: "musicxml"
//   musicxml: {
//     path: "partituras/abc/partitura.mxl",
//     partes: { P1: { instrumentId: "bb_trumpet", voiceNumber: "1" },
//               P2: { instrumentId: "eb_alto_sax", voiceNumber: "1" } }
//   }
//
// A diferencia del PDF, que es una matriz de archivos, aquí el archivo es uno
// y lo que se elige es la parte. Cada parte dice de qué instrumento y voz es,
// y con eso vale lo mismo que en los PDF: `vozParaMusico` elige la del
// músico por su número en la sección, y si su instrumento no tiene parte, se
// le transporta la del instrumento principal.
//
// `key` está en la referencia de la trompeta en Sib, como en todo el
// repertorio. Cada parte está escrita para su instrumento, y de la diferencia
// sale cuánto hay que moverla.
//
// Puro: sin Firebase ni la librería que pinta.

import { vozParaMusico } from './voces';
import { interpretarParte } from './importarPdfs';
import { TRANSPOSING_INSTRUMENTS } from './instruments';
import { getKeyDistance } from './transposition';
import { transposeKeyBySemitones, getVisualKeyForInstrument } from './transposition-helper';

const EXTENSIONES = ['mxl', 'musicxml', 'xml'];

/**
 * Ruta en Storage del MusicXML de una canción. Uno por canción, con la
 * extensión del archivo (para saber si hay que descomprimirlo al abrirlo).
 *
 * @param {string} songId
 * @param {string} nombreArchivo - "Alégrense.mxl"
 * @returns {string}
 */
export const buildMusicXmlPath = (songId, nombreArchivo) => {
  const ext = String(nombreArchivo || '').toLowerCase().match(/\.([a-z]+)$/)?.[1];
  if (!EXTENSIONES.includes(ext)) {
    throw new Error('Sube un MusicXML (.mxl o .musicxml) exportado de MuseScore.');
  }
  return `partituras/${songId}/partitura.${ext}`;
};

/**
 * El tipo con el que se guarda en Storage. Se pone a mano: el navegador suele
 * dar un tipo vacío para `.mxl`, y `storage.rules` solo admite estos.
 */
export const contentTypeMusicXml = (path) => (
  /\.mxl$/i.test(path || '')
    ? 'application/vnd.recordare.musicxml'
    : 'application/vnd.recordare.musicxml+xml'
);

/**
 * El reparto de partida: cada parte, al instrumento y voz que dice su nombre
 * ("Trumpet in B♭ 2" → trompeta 2). La partitura completa y lo que no se
 * reconoce quedan sin asignar; si dos partes caen en la misma voz, se queda
 * la primera.
 *
 * @param {Array<{id: string, nombre: string}>} partes - Las de `leerMusicXml`
 * @returns {Object<string, {instrumentId: string, voiceNumber: string}>}
 */
export const repartoInicialXml = (partes = []) => {
  const reparto = {};
  const ocupadas = new Set();
  partes.forEach(({ id, nombre }) => {
    // La partitura completa ("Score") no trae instrumento: queda fuera aquí
    const { instrumentId, voiceNumber } = interpretarParte(nombre);
    const voz = `${instrumentId}-${voiceNumber}`;
    if (!instrumentId || ocupadas.has(voz)) return;
    ocupadas.add(voz);
    reparto[id] = { instrumentId, voiceNumber };
  });
  return reparto;
};

/**
 * Las partes asignadas, como voces (`bb_trumpet-1`), ordenadas por
 * instrumento y número.
 *
 * @param {Object} musicxml - El campo `musicxml` de la canción
 * @param {Object} [catalogo] - Instrumentos, para los nombres
 * @returns {Array<{id: string, instrumentId: string, voiceNumber: string, idParte: string, label: string}>}
 */
export const vocesDeMusicXml = (musicxml, catalogo = {}) => {
  const partes = musicxml?.partes || {};
  return Object.entries(partes)
    .filter(([, p]) => p?.instrumentId && p?.voiceNumber)
    .map(([idParte, { instrumentId, voiceNumber }]) => ({
      id: `${instrumentId}-${voiceNumber}`,
      instrumentId,
      voiceNumber: String(voiceNumber),
      idParte,
      label: `${catalogo[instrumentId]?.name || instrumentId} ${voiceNumber}`
    }))
    .sort((a, b) => a.instrumentId.localeCompare(b.instrumentId)
      || Number(a.voiceNumber) - Number(b.voiceNumber));
};

/**
 * Qué parte ve el músico. El mismo orden que `resolveScore` con los PDF: la
 * voz ya elegida, la que le toca por su número, la de su instrumento, la
 * principal de la canción y, si no, la primera.
 *
 * @param {Object} song
 * @param {{voiceKey?: string|null, instrument?: string|null, voiceNumber?: string|null}} [opciones]
 * @returns {{idParte: string, voiceKey: string, instrumentId: string}|null}
 */
export const resolverParteXml = (song, { voiceKey = null, instrument = null, voiceNumber = null } = {}) => {
  const voces = vocesDeMusicXml(song?.musicxml);
  if (voces.length === 0) return null;
  const buscar = (id) => voces.find((v) => v.id === id) || null;
  const delInstrumento = (inst) => (inst
    ? buscar(`${inst}-${song.primaryVoiceNumber}`) || voces.find((v) => v.instrumentId === inst) || null
    : null);

  const elegida = (voiceKey && buscar(voiceKey))
    || vozParaMusico(voces, { instrument, voiceNumber, primaryInstrument: song.primaryInstrument })
    || delInstrumento(instrument)
    || delInstrumento(song.primaryInstrument)
    || voces[0];

  return { idParte: elegida.idParte, voiceKey: elegida.id, instrumentId: elegida.instrumentId };
};

const transposicionDe = (instrumento) => TRANSPOSING_INSTRUMENTS[instrumento]?.transposition || 0;

const distanciaEntre = (de, a) => {
  if (!de || !a || de === a) return 0;
  try {
    return getKeyDistance(de, a);
  } catch {
    return 0;
  }
};

/**
 * Cuánto hay que mover la parte para el músico, y en qué tonalidad la lee.
 *
 * Se suman dos cosas: el cambio de tonalidad de la lista o la sesión (`key`
 * de la entrada frente a la de la canción) y la diferencia entre el
 * instrumento de la parte y el del músico (el saxo alto que lee la parte de
 * trompeta la ve una quinta más arriba). La octava se conserva: el tenor lee
 * la de trompeta una octava más alta, como se escribe para él.
 *
 * @param {Object} params
 * @param {string} params.keyCancion - `key` de la canción (referencia de Sib)
 * @param {string} [params.keyEntrada] - La de la lista o la sesión
 * @param {string} params.instrumentoParte - De qué instrumento es la parte
 * @param {string} [params.instrumentoMusico] - El del músico; sin él, el de la parte
 * @returns {{semitonos: number, tonalidad: string}}
 */
export const transposicionXml = ({ keyCancion, keyEntrada, instrumentoParte, instrumentoMusico }) => {
  const musico = instrumentoMusico || instrumentoParte;
  const porTonalidad = distanciaEntre(keyCancion, keyEntrada || keyCancion);
  const semitonos = porTonalidad + transposicionDe(musico) - transposicionDe(instrumentoParte);
  const tonalidad = getVisualKeyForInstrument(
    transposeKeyBySemitones(keyCancion, porTonalidad),
    musico
  );
  return { semitonos, tonalidad };
};
