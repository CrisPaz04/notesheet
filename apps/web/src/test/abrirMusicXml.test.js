import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { abrirMusicXml } from '../lib/abrirMusicXml';

const XML = '<?xml version="1.0"?><score-partwise version="4.0"><part-list/></score-partwise>';

// Un File de mentira: jsdom no siempre trae arrayBuffer en Blob
const archivo = (bytes, name) => ({ name, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });

describe('abrirMusicXml', () => {
  it('un .musicxml se lee como texto', async () => {
    expect(await abrirMusicXml(archivo(strToU8(XML), 'cancion.musicxml'))).toBe(XML);
  });

  it('un .mxl se descomprime y abre la partitura que dice el container.xml', async () => {
    const zip = zipSync({
      'META-INF/container.xml': strToU8('<container><rootfiles><rootfile full-path="score/cancion.xml"/></rootfiles></container>'),
      'otra.xml': strToU8('<no-es-esta/>'),
      'score/cancion.xml': strToU8(XML)
    });
    expect(await abrirMusicXml(archivo(zip, 'cancion.mxl'))).toBe(XML);
  });

  it('un .mxl sin container.xml abre el primer XML que haya', async () => {
    const zip = zipSync({ 'cancion.musicxml': strToU8(XML) });
    expect(await abrirMusicXml(archivo(zip, 'cancion.mxl'))).toBe(XML);
  });

  it('el .mscz de MuseScore se rechaza diciendo cómo exportarlo', async () => {
    await expect(abrirMusicXml(archivo(strToU8('x'), 'cancion.mscz'))).rejects.toThrow(/Exportar/);
  });

  it('otro tipo de archivo se rechaza', async () => {
    await expect(abrirMusicXml(archivo(strToU8('x'), 'cancion.pdf'))).rejects.toThrow(/MusicXML/);
  });

  it('un .mxl vacío por dentro avisa', async () => {
    const zip = zipSync({ 'META-INF/container.xml': strToU8('<container/>') });
    await expect(abrirMusicXml(archivo(zip, 'cancion.mxl'))).rejects.toThrow(/ninguna partitura/);
  });
});
