// packages/core/src/music/musicxml.js
//
// De un MusicXML (lo que exporta MuseScore) al texto de notas de la app.
//
// El `.mscz` de MuseScore no lo lee nadie fuera de MuseScore, pero exporta
// MusicXML. Aquí se lee una parte y se escribe como el resto del repertorio:
// las notas en DO RE MI, una línea por sistema, `## Título` donde hay una
// sección y `## [KEY]` donde cambia la armadura (la sintaxis de las
// modulaciones). Con letra, la línea de letra arriba y la de notas debajo,
// cada nota bajo su sílaba.
//
// `content` y `key` van en la referencia de la trompeta en Sib, como todo el
// repertorio: una parte de saxo alto o de piano se pasa a ella.
//
// Puro: recibe el texto del XML (el `.mxl`, que es un zip, lo abre la web).

import { nombreDeTonalidad, ortografiaDe, nombrarNota, transponerTonalidad } from './ortografia';
import { normalizarCabeceras } from './notation';

const LETRAS = { C: 'DO', D: 'RE', E: 'MI', F: 'FA', G: 'SOL', A: 'LA', B: 'SI' };
const NATURALES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

// La referencia del repertorio: lo que se escribe para la trompeta en Sib está
// dos semitonos por encima de lo que suena
const REFERENCIA_SOBRE_CONCIERTO = 2;

// Sin sistemas marcados en el archivo, una línea cada tantos compases
const COMPASES_POR_LINEA = 4;

// Textos de dirección que son una sección (el resto, "rit.", "a tempo"... no)
const SECCIONES = /^(intro(ducci[oó]n)?|verso|verse|estrofa|coro|chorus|pre-?coro|pre-?chorus|puente|bridge|interludio|interlude|solo|final|outro|coda|tag|ending)\b/i;

const hijo = (nodo, nombre) => {
  if (!nodo) return null;
  for (const n of nodo.children) if (n.localName === nombre) return n;
  return null;
};
const hijos = (nodo, nombre) => (nodo ? [...nodo.children].filter((n) => n.localName === nombre) : []);
const texto = (nodo, nombre) => hijo(nodo, nombre)?.textContent?.trim() ?? '';

/**
 * Abre el XML y comprueba que es una partitura por partes.
 *
 * @param {string|Document} xml
 * @returns {Document}
 */
function abrir(xml) {
  if (xml && typeof xml === 'object' && xml.documentElement) return xml;
  const doc = new DOMParser().parseFromString(String(xml || ''), 'application/xml');
  const raiz = doc.documentElement;
  if (!raiz || raiz.localName === 'parsererror' || doc.getElementsByTagName('parsererror').length) {
    throw new Error('El archivo no es un MusicXML válido.');
  }
  if (raiz.localName === 'score-timewise') {
    throw new Error('Este MusicXML va por compases (timewise); expórtalo desde MuseScore, que lo da por partes.');
  }
  if (raiz.localName !== 'score-partwise') {
    throw new Error('El archivo no es un MusicXML.');
  }
  return doc;
}

/** La tonalidad de un `<key>`: fifths (−7…7) y mode */
function tonalidadDeArmadura(key) {
  const quintas = Number(texto(key, 'fifths'));
  if (!Number.isFinite(quintas)) return null;
  const menor = texto(key, 'mode').toLowerCase() === 'minor';
  const mayor = (((quintas * 7) % 12) + 12) % 12;
  const preferencia = quintas > 0 ? '#' : quintas < 0 ? 'b' : '';
  return nombreDeTonalidad(menor ? mayor + 9 : mayor, menor, preferencia);
}

/** Semitonos que hay que sumar a lo escrito para que suene (`<transpose>`) */
function transposicionDe(attributes) {
  const t = hijo(attributes, 'transpose');
  if (!t) return null;
  const cromatico = Number(texto(t, 'chromatic')) || 0;
  const octavas = Number(texto(t, 'octave-change')) || 0;
  return cromatico + 12 * octavas;
}

/**
 * Lo que hay en el archivo: título, autor y partes.
 *
 * @param {string|Document} xml
 * @returns {{titulo: string, compositor: string,
 *   partes: Array<{id: string, nombre: string, transposicion: number}>}}
 *   `transposicion`: semitonos de lo escrito a lo que suena (−2 la trompeta en Sib)
 */
export function leerMusicXml(xml) {
  const doc = abrir(xml);
  const raiz = doc.documentElement;
  const titulo = texto(hijo(raiz, 'work'), 'work-title') || texto(raiz, 'movement-title');
  const creadores = hijos(hijo(raiz, 'identification'), 'creator');
  const compositor = (creadores.find((c) => c.getAttribute('type') === 'composer') || creadores[0])?.textContent?.trim() || '';

  const lista = hijo(raiz, 'part-list');
  const partes = hijos(lista, 'score-part').map((sp) => {
    const id = sp.getAttribute('id');
    const parte = hijos(raiz, 'part').find((p) => p.getAttribute('id') === id);
    let transposicion = 0;
    for (const compas of hijos(parte, 'measure')) {
      const t = transposicionDe(hijo(compas, 'attributes'));
      if (t !== null) { transposicion = t; break; }
    }
    const nombre = texto(sp, 'part-name') || texto(sp, 'part-abbreviation') || id;
    return { id, nombre: nombre.replace(/\s+/g, ' '), transposicion };
  });

  return { titulo, compositor, partes };
}

/** El nombre de una nota (`<pitch>`), con la ortografía del arreglista o la de la tonalidad */
function nombreDeNota(pitch, desplazamiento, ortografia) {
  const step = texto(pitch, 'step').toUpperCase();
  if (!(step in LETRAS)) return null;
  const alter = Math.round(Number(texto(pitch, 'alter')) || 0);
  if (!desplazamiento && Math.abs(alter) <= 1) {
    return LETRAS[step] + (alter === 1 ? '#' : alter === -1 ? 'b' : '');
  }
  return nombrarNota(NATURALES[step] + alter + desplazamiento, ortografia);
}

/** El título de sección de un compás: `<rehearsal>` o un texto que nombra una sección */
function seccionDelCompas(compas) {
  for (const direccion of hijos(compas, 'direction')) {
    for (const tipo of hijos(direccion, 'direction-type')) {
      const ensayo = texto(tipo, 'rehearsal');
      if (ensayo) return ensayo;
      const palabras = texto(tipo, 'words');
      if (palabras && SECCIONES.test(palabras)) return palabras;
    }
  }
  return null;
}

/** ¿El compás empieza un sistema nuevo? */
function empiezaSistema(compas) {
  const print = hijo(compas, 'print');
  return Boolean(print && (print.getAttribute('new-system') === 'yes' || print.getAttribute('new-page') === 'yes'));
}

/**
 * Las notas de una línea, con su letra, en dos líneas alineadas: cada nota
 * empieza en la columna de su sílaba. Dentro de una palabra no se meten
 * espacios: es la nota la que se corre.
 */
function alinear(eventos) {
  const conLetra = eventos.some((e) => e.silaba);
  const notas = eventos.map((e) => e.nota).join(' ').replace(/\s+/g, ' ').trim();
  if (!conLetra) return notas ? [notas] : [];

  let letra = '';
  let linea = '';
  let dentroDePalabra = false;
  for (const e of eventos) {
    if (e.nota === '-') {
      linea += linea && !linea.endsWith(' ') ? ' - ' : '- ';
      continue;
    }
    if (e.silaba) {
      if (!dentroDePalabra && letra && !letra.endsWith(' ')) letra += ' ';
      if (!dentroDePalabra) letra = letra.padEnd(linea.length, ' ');
      const columna = Math.max(letra.length, linea.length);
      linea = linea.padEnd(columna, ' ');
      letra += e.silaba.texto;
      dentroDePalabra = e.silaba.tipo === 'begin' || e.silaba.tipo === 'middle';
    } else if (linea && !linea.endsWith(' ')) {
      linea += ' ';
    }
    linea += e.nota;
  }
  return [letra.trimEnd(), linea.replace(/\s*-\s*$/, '').trimEnd()].filter(Boolean);
}

/**
 * Una parte, escrita como texto de notas.
 *
 * @param {string|Document} xml
 * @param {string} idParte - El `id` de `leerMusicXml`
 * @param {{conLetra?: boolean}} [opciones]
 * @returns {{key: string|null, content: string}} En la referencia de la
 *   trompeta en Sib; `key`, la del principio
 */
export function parteATexto(xml, idParte, { conLetra = true } = {}) {
  const doc = abrir(xml);
  const parte = hijos(doc.documentElement, 'part').find((p) => p.getAttribute('id') === idParte);
  if (!parte) throw new Error(`No hay ninguna parte "${idParte}" en el archivo.`);

  const compases = hijos(parte, 'measure');
  const conSistemas = compases.some(empiezaSistema);

  let transposicion = 0;
  let tonalidad = null; // la escrita, como está en la parte
  let keyInicial = null;
  let voz = null;
  let ligada = false;

  const salida = [];
  let eventos = [];
  let compasesEnLinea = 0;

  const cerrarLinea = () => {
    while (eventos.length && eventos[eventos.length - 1].nota === '-') eventos.pop();
    const lineas = alinear(eventos);
    if (lineas.length) salida.push(lineas.join('\n'), '');
    eventos = [];
    compasesEnLinea = 0;
  };

  // Lo escrito en la parte, llevado a la referencia
  const desplazamiento = () => transposicion + REFERENCIA_SOBRE_CONCIERTO;
  const enReferencia = (key) => (key ? transponerTonalidad(key, desplazamiento()) || key : null);

  compases.forEach((compas, i) => {
    const attributes = hijo(compas, 'attributes');
    const t = transposicionDe(attributes);
    if (t !== null) transposicion = t;

    const key = hijo(attributes, 'key');
    const nuevaTonalidad = key ? tonalidadDeArmadura(key) : null;
    const modula = nuevaTonalidad && tonalidad && nuevaTonalidad !== tonalidad;
    if (nuevaTonalidad) {
      tonalidad = nuevaTonalidad;
      if (!keyInicial) keyInicial = enReferencia(tonalidad);
    }

    const seccion = seccionDelCompas(compas);
    const corte = i > 0 && (conSistemas ? empiezaSistema(compas) : compasesEnLinea >= COMPASES_POR_LINEA);
    if (seccion || modula || corte) cerrarLinea();
    if (seccion || modula) {
      const corchetes = modula ? ` [${enReferencia(tonalidad)}]` : '';
      salida.push(`## ${seccion || ''}${seccion ? corchetes : corchetes.trim()}`.replace(/\s+$/, ''));
    }

    const ortografia = ortografiaDe(enReferencia(tonalidad)) || undefined;
    const antes = eventos.length;
    for (const nota of hijos(compas, 'note')) {
      if (hijo(nota, 'rest') || hijo(nota, 'chord') || hijo(nota, 'grace') || hijo(nota, 'cue')) continue;
      const v = texto(nota, 'voice') || '1';
      const staff = texto(nota, 'staff') || '1';
      if (staff !== '1') continue;
      if (voz === null) voz = v;
      if (v !== voz) continue;

      const ties = hijos(nota, 'tie').map((tie) => tie.getAttribute('type'));
      const continuaLigadura = ligada && ties.includes('stop');
      ligada = ties.includes('start');
      if (continuaLigadura) continue;

      const pitch = hijo(nota, 'pitch');
      const nombre = pitch && nombreDeNota(pitch, desplazamiento() % 12, ortografia);
      if (!nombre) continue;

      let silaba = null;
      if (conLetra) {
        const lyric = hijos(nota, 'lyric').find((l) => (l.getAttribute('number') || '1') === '1') || hijo(nota, 'lyric');
        const t = texto(lyric, 'text');
        if (t) silaba = { texto: t, tipo: texto(lyric, 'syllabic') || 'single' };
      }
      eventos.push({ nota: nombre, silaba });
    }
    if (eventos.length > antes) {
      eventos.push({ nota: '-', silaba: null });
      compasesEnLinea += 1;
    }
  });
  cerrarLinea();

  while (salida.length && salida[salida.length - 1] === '') salida.pop();
  return { key: keyInicial, content: normalizarCabeceras(salida.join('\n')) };
}
