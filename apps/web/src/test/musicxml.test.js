import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { leerMusicXml, parteATexto, normalizarNotas } from '@notesheet/core';

/**
 * Del MusicXML que exporta MuseScore al texto de notas de la app. Los archivos
 * de aquí son sintéticos y pequeños: el repositorio es público y los arreglos
 * de la banda no entran.
 */

// Una nota: "C4", "F#4", "Bb3", "r" (silencio); `{ letra, silabico, liga }`
const nota = (n, extra = {}) => {
  if (n === 'r') return '<note><rest/><duration>1</duration><voice>1</voice></note>';
  const [, step, acc, octave] = n.match(/^([A-G])(#|b)?(\d)$/);
  const alter = acc === '#' ? '<alter>1</alter>' : acc === 'b' ? '<alter>-1</alter>' : '';
  const ties = (extra.liga || []).map((t) => `<tie type="${t}"/>`).join('');
  const letra = extra.letra
    ? `<lyric number="1"><syllabic>${extra.silabico || 'single'}</syllabic><text>${extra.letra}</text></lyric>`
    : '';
  const voz = `<voice>${extra.voz || 1}</voice>`;
  const acorde = extra.acorde ? '<chord/>' : '';
  return `<note>${acorde}<pitch><step>${step}</step>${alter}<octave>${octave}</octave></pitch><duration>1</duration>${ties}${voz}${letra}</note>`;
};

// Un compás: { notas: [...], key: {fifths, mode}, transponer: -2, seccion, palabras, sistema }
const compas = (c, i) => {
  const key = c.key ? `<key><fifths>${c.key.fifths}</fifths>${c.key.mode ? `<mode>${c.key.mode}</mode>` : ''}</key>` : '';
  const octava = c.octava ? `<octave-change>${c.octava}</octave-change>` : '';
  const transpose = c.transponer !== undefined ? `<transpose><chromatic>${c.transponer}</chromatic>${octava}</transpose>` : '';
  const attributes = key || transpose ? `<attributes>${key}${transpose}</attributes>` : '';
  const print = c.sistema ? '<print new-system="yes"/>' : '';
  const ensayo = c.seccion ? `<direction><direction-type><rehearsal>${c.seccion}</rehearsal></direction-type></direction>` : '';
  const palabras = c.palabras ? `<direction><direction-type><words>${c.palabras}</words></direction-type></direction>` : '';
  const notas = c.notas.map((n) => (typeof n === 'string' ? nota(n) : nota(n[0], n[1]))).join('');
  return `<measure number="${i + 1}">${print}${attributes}${ensayo}${palabras}${notas}</measure>`;
};

const partitura = ({ titulo = 'Grande es el Señor', compositor = 'Autor de prueba', partes }) => `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <work><work-title>${titulo}</work-title></work>
  <identification><creator type="composer">${compositor}</creator></identification>
  <part-list>${partes.map((p) => `<score-part id="${p.id}"><part-name>${p.nombre}</part-name></score-part>`).join('')}</part-list>
  ${partes.map((p) => `<part id="${p.id}">${p.compases.map(compas).join('')}</part>`).join('')}
</score-partwise>`;

const unaParte = (compases, nombre = 'Trumpet in Bb') =>
  partitura({ partes: [{ id: 'P1', nombre, compases }] });

const TROMPETA = { transponer: -2 };

describe('leerMusicXml', () => {
  it('lee título, autor y las partes con su transposición', () => {
    const xml = partitura({
      partes: [
        { id: 'P1', nombre: 'Trumpet in B♭ 1', compases: [{ ...TROMPETA, key: { fifths: 0 }, notas: ['C5'] }] },
        { id: 'P2', nombre: 'Alto Saxophone', compases: [{ transponer: -9, key: { fifths: 0 }, notas: ['C5'] }] },
        { id: 'P3', nombre: 'Piano', compases: [{ key: { fifths: 0 }, notas: ['C4'] }] }
      ]
    });
    expect(leerMusicXml(xml)).toEqual({
      titulo: 'Grande es el Señor',
      compositor: 'Autor de prueba',
      partes: [
        { id: 'P1', nombre: 'Trumpet in B♭ 1', transposicion: -2 },
        { id: 'P2', nombre: 'Alto Saxophone', transposicion: -9 },
        { id: 'P3', nombre: 'Piano', transposicion: 0 }
      ]
    });
  });

  it('la transposición cuenta el cambio de octava (saxo tenor: una novena)', () => {
    const xml = unaParte([{ transponer: -2, octava: -1, notas: ['D5'] }], 'Tenor Saxophone');
    expect(leerMusicXml(xml).partes[0].transposicion).toBe(-14);
    // Para la trompeta, lo mismo que escribe el tenor (una octava no cambia el nombre)
    expect(parteATexto(xml, 'P1').content).toBe('RE');
  });

  it('con varios créditos, el autor es el compositor', () => {
    const xml = unaParte([{ notas: ['C5'] }]).replace(
      '<creator type="composer">',
      '<creator type="lyricist">Letrista</creator><creator type="composer">'
    );
    expect(leerMusicXml(xml).compositor).toBe('Autor de prueba');
    const despues = unaParte([{ notas: ['C5'] }]).replace(
      'Autor de prueba</creator>',
      'Autor de prueba</creator><creator type="lyricist">Letrista</creator>'
    );
    expect(leerMusicXml(despues).compositor).toBe('Autor de prueba');
  });

  it('sin work-title usa el movement-title', () => {
    const xml = unaParte([{ notas: ['C4'] }]).replace(/<work>.*<\/work>/, '<movement-title>Otra</movement-title>');
    expect(leerMusicXml(xml).titulo).toBe('Otra');
  });

  it('rechaza lo que no es MusicXML, con un mensaje que se entiende', () => {
    expect(() => leerMusicXml('no es xml <')).toThrow(/no es un MusicXML válido/);
    expect(() => leerMusicXml('<html><body/></html>')).toThrow(/no es un MusicXML/);
    expect(() => leerMusicXml('<score-timewise/>')).toThrow(/timewise/);
  });
});

describe('parteATexto: notas', () => {
  it('escribe las notas de la trompeta tal cual, con la ortografía del arreglista', () => {
    const xml = unaParte([{ ...TROMPETA, key: { fifths: 2 }, notas: ['D5', 'F#5', 'A5', 'Bb4'] }]);
    expect(parteATexto(xml, 'P1')).toEqual({ key: 'RE', content: 'RE FA# LA SIb' });
  });

  it('separa los compases con un guion y salta los silencios', () => {
    const xml = unaParte([
      { ...TROMPETA, key: { fifths: 0 }, notas: ['C5', 'r', 'D5'] },
      { notas: ['r'] },
      { notas: ['E5', 'F5'] }
    ]);
    expect(parteATexto(xml, 'P1').content).toBe('DO RE - MI FA');
  });

  it('una nota ligada no se repite', () => {
    const xml = unaParte([
      { ...TROMPETA, key: { fifths: 0 }, notas: ['C5', ['G5', { liga: ['start'] }]] },
      { notas: [['G5', { liga: ['stop'] }], 'A5'] }
    ]);
    expect(parteATexto(xml, 'P1').content).toBe('DO SOL - LA');
  });

  it('una ligadura que termina sin haber empezado no se come la nota', () => {
    const xml = unaParte([{ ...TROMPETA, key: { fifths: 0 }, notas: ['C5', ['D5', { liga: ['stop'] }]] }]);
    expect(parteATexto(xml, 'P1').content).toBe('DO RE');
  });

  it('de un acorde, solo la primera nota; de dos voces, solo la primera', () => {
    const xml = unaParte([
      { ...TROMPETA, key: { fifths: 0 }, notas: ['C5', ['E5', { acorde: true }], 'D5', ['G4', { voz: 2 }]] }
    ]);
    expect(parteATexto(xml, 'P1').content).toBe('DO RE');
  });

  it('pasa una parte en concierto (piano) a la referencia de la trompeta, con la armadura de destino', () => {
    // SIb mayor en concierto es DO para la trompeta
    const xml = unaParte([{ key: { fifths: -2 }, notas: ['Bb4', 'D5', 'Eb5', 'F5'] }], 'Piano');
    expect(parteATexto(xml, 'P1')).toEqual({ key: 'DO', content: 'DO MI FA SOL' });
  });

  it('al pasar a la referencia, las notas toman la ortografía de la tonalidad de destino', () => {
    // LA mayor en concierto es SI para la trompeta: RE# y LA#, no MIb ni SIb
    const xml = unaParte([{ key: { fifths: 3 }, notas: ['A4', 'C#5', 'G#5'] }], 'Piano');
    expect(parteATexto(xml, 'P1')).toEqual({ key: 'SI', content: 'SI RE# LA#' });
  });

  it('pasa una parte de saxo alto a la referencia', () => {
    // El saxo alto escribe LA donde la trompeta escribe RE (concierto DO)
    const xml = unaParte([{ transponer: -9, key: { fifths: 3 }, notas: ['A4', 'C#5', 'E5'] }], 'Alto Sax');
    expect(parteATexto(xml, 'P1')).toEqual({ key: 'RE', content: 'RE FA# LA' });
  });

  it('lee las menores', () => {
    const xml = unaParte([{ ...TROMPETA, key: { fifths: 0, mode: 'minor' }, notas: ['A4', 'G#4'] }]);
    expect(parteATexto(xml, 'P1')).toEqual({ key: 'LAm', content: 'LA SOL#' });
  });
});

describe('parteATexto: líneas, secciones y modulaciones', () => {
  it('corta una línea por cada sistema de MuseScore', () => {
    const xml = unaParte([
      { ...TROMPETA, key: { fifths: 0 }, notas: ['C5'] },
      { notas: ['D5'] },
      { sistema: true, notas: ['E5'] }
    ]);
    expect(parteATexto(xml, 'P1').content).toBe('DO - RE\n\nMI');
  });

  it('sin sistemas en el archivo, una línea cada cuatro compases', () => {
    const compases = ['C5', 'D5', 'E5', 'F5', 'G5'].map((n, i) => ({ ...(i === 0 ? { ...TROMPETA, key: { fifths: 0 } } : {}), notas: [n] }));
    expect(parteATexto(unaParte(compases), 'P1').content).toBe('DO - RE - MI - FA\n\nSOL');
  });

  it('una marca de ensayo o un texto de sección abre una sección; el resto de textos no', () => {
    const xml = unaParte([
      { ...TROMPETA, key: { fifths: 0 }, palabras: 'Intro', notas: ['C5'] },
      { palabras: 'rit.', notas: ['D5'] },
      { seccion: 'CORO', notas: ['E5'] }
    ]);
    expect(parteATexto(xml, 'P1').content).toBe('## Intro\nDO - RE\n\n## Coro\nMI');
  });

  it('un cambio de armadura es una modulación, en la tonalidad de la referencia', () => {
    const xml = unaParte([
      { ...TROMPETA, key: { fifths: 0 }, notas: ['C5'] },
      { key: { fifths: 2 }, notas: ['D5'] },
      { key: { fifths: 4 }, seccion: 'Final', notas: ['E5'] }
    ]);
    expect(parteATexto(xml, 'P1')).toEqual({ key: 'DO', content: 'DO\n\n## [RE]\nRE\n\n## Final [MI]\nMI' });
  });

  it('repetir la misma armadura no es modulación', () => {
    const xml = unaParte([
      { ...TROMPETA, key: { fifths: 0 }, notas: ['C5'] },
      { key: { fifths: 0 }, notas: ['D5'] }
    ]);
    expect(parteATexto(xml, 'P1').content).toBe('DO - RE');
  });

  it('error claro si la parte no existe', () => {
    expect(() => parteATexto(unaParte([{ notas: ['C5'] }]), 'P9')).toThrow(/P9/);
  });
});

describe('parteATexto: letra', () => {
  const xml = unaParte([
    {
      ...TROMPETA, key: { fifths: 0 }, notas: [
        ['E5', { letra: 'Gran', silabico: 'begin' }],
        ['D5', { letra: 'de', silabico: 'end' }],
        ['C5', { letra: 'es', silabico: 'single' }],
        'D5'
      ]
    },
    { notas: [['E5', { letra: 'Dios' }]] }
  ]);

  it('pone la letra arriba y cada nota bajo su sílaba, sin partir las palabras', () => {
    const [letra, notas] = parteATexto(xml, 'P1').content.split('\n');
    expect(letra.replace(/\s+/g, ' ')).toBe('Grande es Dios');
    expect(notas.trim().split(/\s+/)).toEqual(['MI', 'RE', 'DO', 'RE', '-', 'MI']);
    // La primera sílaba de cada palabra queda encima de su nota
    expect(notas.indexOf('DO')).toBe(letra.indexOf('es'));
    expect(notas.lastIndexOf('MI')).toBe(letra.indexOf('Dios'));
  });

  it('sin letra si se pide', () => {
    expect(parteATexto(xml, 'P1', { conLetra: false }).content).toBe('MI RE DO RE - MI');
  });
});

describe('parteATexto: propiedad', () => {
  const NOTAS = ['C', 'C#', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  const LATINAS = { C: 'DO', D: 'RE', E: 'MI', F: 'FA', G: 'SOL', A: 'LA', B: 'SI' };

  it('las notas de una parte de trompeta salen todas, en orden, con su nombre', () => {
    fc.assert(fc.property(
      fc.array(fc.array(fc.constantFrom(...NOTAS), { minLength: 1, maxLength: 6 }), { minLength: 1, maxLength: 9 }),
      (compases) => {
        const xml = unaParte(compases.map((ns, i) => ({
          ...(i === 0 ? { ...TROMPETA, key: { fifths: 0 } } : {}),
          notas: ns.map((n) => `${n}5`)
        })));
        const salida = parteATexto(xml, 'P1').content.split(/\s+/).filter((t) => t && t !== '-');
        const esperadas = compases.flat().map((n) => LATINAS[n[0]] + n.slice(1));
        expect(salida).toEqual(esperadas);
        // Ya en la forma única que pide el editor
        expect(normalizarNotas(salida.join(' '))).toBe(salida.join(' '));
      }
    ));
  });
});
