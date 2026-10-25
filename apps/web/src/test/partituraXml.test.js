import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  getSongFormat,
  isMusicXmlSong,
  isPdfSong,
  rutasDeArchivos,
  buildMusicXmlPath,
  contentTypeMusicXml,
  repartoInicialXml,
  vocesDeMusicXml,
  resolverParteXml,
  transposicionXml,
  TRANSPOSING_INSTRUMENTS,
  transposeKeyBySemitones,
  identificarTonalidad
} from '@notesheet/core';

/**
 * Partituras MusicXML: un archivo por canción con todas las partes, y para
 * cada músico la suya, transportada a su instrumento y a la tonalidad de la
 * lista.
 */

const CANCION = {
  key: 'DO',
  format: 'musicxml',
  primaryInstrument: 'bb_trumpet',
  primaryVoiceNumber: '1',
  musicxml: {
    path: 'partituras/s1/partitura.mxl',
    partes: {
      P1: { instrumentId: 'bb_trumpet', voiceNumber: '1' },
      P2: { instrumentId: 'bb_trumpet', voiceNumber: '2' },
      P3: { instrumentId: 'eb_alto_sax', voiceNumber: '1' },
      P4: null // la partitura completa: sin asignar
    }
  }
};

describe('formato musicxml', () => {
  it('es un tercer formato; lo desconocido sigue contando como notas', () => {
    expect(getSongFormat(CANCION)).toBe('musicxml');
    expect(isMusicXmlSong(CANCION)).toBe(true);
    expect(isPdfSong(CANCION)).toBe(false);
    expect(isMusicXmlSong({ format: 'pdf' })).toBe(false);
    expect(getSongFormat({ format: 'MusicXML' })).toBe('chords');
  });

  it('los archivos de la canción son sus PDF y su MusicXML', () => {
    expect(rutasDeArchivos({ ...CANCION, pdfs: { bb_trumpet: { 1: { partitura: 'a.pdf' } } } }))
      .toEqual(['a.pdf', 'partituras/s1/partitura.mxl']);
    expect(rutasDeArchivos({ title: 'Solo texto' })).toEqual([]);
    expect(rutasDeArchivos(null)).toEqual([]);
  });
});

describe('ruta y tipo en Storage', () => {
  it('una ruta por canción, con la extensión del archivo', () => {
    expect(buildMusicXmlPath('s1', 'Alégrense.MXL')).toBe('partituras/s1/partitura.mxl');
    expect(buildMusicXmlPath('s1', 'a.musicxml')).toBe('partituras/s1/partitura.musicxml');
    expect(buildMusicXmlPath('s1', 'a.xml')).toBe('partituras/s1/partitura.xml');
  });

  it('rechaza lo que no es MusicXML', () => {
    expect(() => buildMusicXmlPath('s1', 'a.mscz')).toThrow(/MusicXML/);
    expect(() => buildMusicXmlPath('s1', 'a.pdf')).toThrow(/MusicXML/);
    expect(() => buildMusicXmlPath('s1', 'sin-extension')).toThrow(/MusicXML/);
  });

  it('el tipo, el comprimido o el de texto (los que admite storage.rules)', () => {
    expect(contentTypeMusicXml('partituras/s1/partitura.mxl')).toBe('application/vnd.recordare.musicxml');
    expect(contentTypeMusicXml('partituras/s1/partitura.musicxml')).toBe('application/vnd.recordare.musicxml+xml');
    expect(contentTypeMusicXml('partituras/s1/partitura.xml')).toBe('application/vnd.recordare.musicxml+xml');
  });
});

describe('repartoInicialXml', () => {
  it('cada parte, a su instrumento y voz por el nombre; la completa y lo desconocido, sin asignar', () => {
    expect(repartoInicialXml([
      { id: 'P0', nombre: 'Score' },
      { id: 'P1', nombre: 'Trumpet in B♭ 1' },
      { id: 'P2', nombre: 'Trumpet in B♭ 2' },
      { id: 'P3', nombre: 'Alto Saxophone' },
      { id: 'P4', nombre: 'Drumset' }
    ])).toEqual({
      P1: { instrumentId: 'bb_trumpet', voiceNumber: '1' },
      P2: { instrumentId: 'bb_trumpet', voiceNumber: '2' },
      P3: { instrumentId: 'eb_alto_sax', voiceNumber: '1' }
    });
  });

  it('dos partes en la misma voz: se queda la primera', () => {
    expect(repartoInicialXml([
      { id: 'P1', nombre: 'Trumpet' },
      { id: 'P2', nombre: 'Trompeta 1' }
    ])).toEqual({ P1: { instrumentId: 'bb_trumpet', voiceNumber: '1' } });
  });
});

describe('vocesDeMusicXml', () => {
  it('las asignadas, ordenadas por instrumento y número, con su parte', () => {
    expect(vocesDeMusicXml(CANCION.musicxml, { bb_trumpet: { name: 'Trompeta' } })).toEqual([
      { id: 'bb_trumpet-1', instrumentId: 'bb_trumpet', voiceNumber: '1', idParte: 'P1', label: 'Trompeta 1' },
      { id: 'bb_trumpet-2', instrumentId: 'bb_trumpet', voiceNumber: '2', idParte: 'P2', label: 'Trompeta 2' },
      { id: 'eb_alto_sax-1', instrumentId: 'eb_alto_sax', voiceNumber: '1', idParte: 'P3', label: 'eb_alto_sax 1' }
    ]);
  });

  it('la voz 10 va después de la 2', () => {
    const voces = vocesDeMusicXml({ partes: {
      A: { instrumentId: 'bb_trumpet', voiceNumber: '10' },
      B: { instrumentId: 'bb_trumpet', voiceNumber: '2' }
    } });
    expect(voces.map((v) => v.voiceNumber)).toEqual(['2', '10']);
  });

  it('sin partes, ninguna', () => {
    expect(vocesDeMusicXml(null)).toEqual([]);
  });

  it('una parte a medio asignar (sin instrumento o sin voz) no cuenta', () => {
    expect(vocesDeMusicXml({ partes: {
      A: { instrumentId: null, voiceNumber: '1' },
      B: { instrumentId: 'bb_trumpet', voiceNumber: '' },
      C: { instrumentId: 'bb_trumpet', voiceNumber: '1' }
    } }).map((v) => v.idParte)).toEqual(['C']);
  });
});

describe('resolverParteXml', () => {
  const parte = (opciones) => resolverParteXml(CANCION, opciones)?.idParte;

  it('la voz ya elegida manda', () => {
    expect(parte({ voiceKey: 'bb_trumpet-2', instrument: 'eb_alto_sax' })).toBe('P2');
  });

  it('el número del músico en su sección', () => {
    expect(parte({ instrument: 'bb_trumpet', voiceNumber: '2' })).toBe('P2');
    // Tres trompetas y dos voces: la tercera lee la 2
    expect(parte({ instrument: 'bb_trumpet', voiceNumber: '3' })).toBe('P2');
  });

  it('su instrumento, sin número', () => {
    expect(parte({ instrument: 'eb_alto_sax' })).toBe('P3');
  });

  it('un instrumento sin parte lee la principal (y se le transporta)', () => {
    expect(resolverParteXml(CANCION, { instrument: 'bb_tenor_sax' }))
      .toEqual({ idParte: 'P1', voiceKey: 'bb_trumpet-1', instrumentId: 'bb_trumpet' });
    // Con número: el de las voces del instrumento principal
    expect(parte({ instrument: 'bb_tenor_sax', voiceNumber: '2' })).toBe('P2');
  });

  it('el instrumento principal no tiene por qué ser el primero', () => {
    const delSaxo = { ...CANCION, primaryInstrument: 'eb_alto_sax' };
    expect(resolverParteXml(delSaxo, { instrument: 'bb_tenor_sax' })?.idParte).toBe('P3');
  });

  it('de su instrumento, sin número, la voz que la canción declara principal', () => {
    const laSegunda = { ...CANCION, primaryVoiceNumber: '2' };
    expect(resolverParteXml(laSegunda, { instrument: 'bb_trumpet' })?.idParte).toBe('P2');
  });

  it('una voz elegida que ya no existe no cuenta', () => {
    expect(parte({ voiceKey: 'bb_trumpet-4', instrument: 'eb_alto_sax' })).toBe('P3');
  });

  it('sin principal declarada, la primera', () => {
    expect(resolverParteXml({ musicxml: CANCION.musicxml }, {})?.idParte).toBe('P1');
  });

  it('sin partes asignadas, nada', () => {
    expect(resolverParteXml({ ...CANCION, musicxml: { path: 'x', partes: {} } })).toBeNull();
    expect(resolverParteXml({ title: 'Texto' })).toBeNull();
  });
});

describe('transposicionXml', () => {
  it('la trompeta en su parte y en la tonalidad de la canción: nada que mover', () => {
    expect(transposicionXml({ keyCancion: 'DO', instrumentoParte: 'bb_trumpet', instrumentoMusico: 'bb_trumpet' }))
      .toEqual({ semitonos: 0, tonalidad: 'DO' });
  });

  it('la lista la sube a RE: dos semitonos', () => {
    expect(transposicionXml({ keyCancion: 'DO', keyEntrada: 'RE', instrumentoParte: 'bb_trumpet' }))
      .toEqual({ semitonos: 2, tonalidad: 'RE' });
  });

  it('el saxo alto que lee la parte de trompeta la ve una quinta arriba, en su tonalidad', () => {
    expect(transposicionXml({ keyCancion: 'DO', instrumentoParte: 'bb_trumpet', instrumentoMusico: 'eb_alto_sax' }))
      .toEqual({ semitonos: 7, tonalidad: 'SOL' });
  });

  it('el saxo alto en su propia parte no se mueve, y ve su tonalidad', () => {
    expect(transposicionXml({ keyCancion: 'DO', instrumentoParte: 'eb_alto_sax', instrumentoMusico: 'eb_alto_sax' }))
      .toEqual({ semitonos: 0, tonalidad: 'SOL' });
  });

  it('sin saber el instrumento del músico, la parte se ve como está escrita', () => {
    expect(transposicionXml({ keyCancion: 'DO', instrumentoParte: 'eb_alto_sax' }))
      .toEqual({ semitonos: 0, tonalidad: 'SOL' });
  });

  it('el tenor lee la de trompeta una octava más alta, como se le escribe', () => {
    expect(transposicionXml({ keyCancion: 'DO', instrumentoParte: 'bb_trumpet', instrumentoMusico: 'bb_tenor_sax' }).semitonos)
      .toBe(12);
  });

  it('las menores conservan el modo', () => {
    expect(transposicionXml({ keyCancion: 'LAm', keyEntrada: 'SIm', instrumentoParte: 'bb_trumpet' }))
      .toEqual({ semitonos: 2, tonalidad: 'SIm' });
  });

  it('propiedad: la tonalidad que se enseña es la de la parte movida esos semitonos', () => {
    const instrumentos = Object.keys(TRANSPOSING_INSTRUMENTS);
    const tonalidades = ['DO', 'RE', 'MIb', 'FA', 'SOL', 'LA', 'SIb', 'LAm', 'SIm', 'REm', 'FA#m'];
    fc.assert(fc.property(
      fc.constantFrom(...tonalidades), fc.integer({ min: -5, max: 6 }),
      fc.constantFrom(...instrumentos), fc.constantFrom(...instrumentos),
      (keyCancion, salto, instrumentoParte, instrumentoMusico) => {
        const keyEntrada = transposeKeyBySemitones(keyCancion, salto);
        const { semitonos, tonalidad } = transposicionXml({ keyCancion, keyEntrada, instrumentoParte, instrumentoMusico });
        // La tonalidad de la parte, en su instrumento, movida `semitonos`
        const deLaParte = transposeKeyBySemitones(keyCancion, TRANSPOSING_INSTRUMENTS[instrumentoParte].transposition);
        const esperada = transposeKeyBySemitones(deLaParte, semitonos);
        expect(identificarTonalidad(tonalidad)).toBe(identificarTonalidad(esperada));
      }
    ));
  });
});
