// Abre un archivo exportado de MuseScore y devuelve el texto del MusicXML.
//
// `.musicxml` y `.xml` son texto. `.mxl` es un zip: dentro, el
// `META-INF/container.xml` dice cuál es la partitura (`rootfile`). Se
// descomprime con fflate, que se carga solo al usarlo.
//
// El `.mscz` (el formato propio de MuseScore) no lo lee nada fuera de
// MuseScore: hay que exportarlo.

const EXTENSIONES = /\.(mxl|musicxml|xml)$/i;

export const ACCEPT_MUSICXML = '.mxl,.musicxml,.xml';

/** ¿Empieza como un zip ("PK\3\4")? */
const esZip = (bytes) => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;

const decodificar = (bytes) => new TextDecoder('utf-8').decode(bytes);

// `Blob.arrayBuffer` no está en los Safari anteriores al 14 (iPads viejos de
// la banda) ni en jsdom: ahí, con FileReader
const leerBytes = (archivo) => {
  if (typeof archivo.arrayBuffer === 'function') return archivo.arrayBuffer();
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(lector.result);
    lector.onerror = () => rechazar(new Error('No se pudo leer el archivo.'));
    lector.readAsArrayBuffer(archivo);
  });
};

/**
 * @param {Blob & {name?: string}} archivo
 * @returns {Promise<string>} El XML
 */
export async function abrirMusicXml(archivo) {
  const nombre = archivo?.name || '';
  if (/\.mscz?$/i.test(nombre)) {
    throw new Error('Ese es el archivo de MuseScore. En MuseScore, Archivo → Exportar → MusicXML (.mxl), y sube ese.');
  }
  if (nombre && !EXTENSIONES.test(nombre)) {
    throw new Error('Sube un MusicXML (.mxl o .musicxml) exportado de MuseScore.');
  }

  const bytes = new Uint8Array(await leerBytes(archivo));
  if (!esZip(bytes)) return decodificar(bytes);

  const { unzipSync } = await import('fflate');
  let archivos;
  try {
    archivos = unzipSync(bytes);
  } catch {
    throw new Error('No se pudo abrir el .mxl: el archivo está dañado.');
  }

  let ruta = null;
  const contenedor = archivos['META-INF/container.xml'];
  if (contenedor) {
    const doc = new DOMParser().parseFromString(decodificar(contenedor), 'application/xml');
    ruta = doc.getElementsByTagName('rootfile')[0]?.getAttribute('full-path') || null;
  }
  if (!ruta || !archivos[ruta]) {
    ruta = Object.keys(archivos).find((r) => !r.startsWith('META-INF/') && /\.(musicxml|xml)$/i.test(r)) || null;
  }
  if (!ruta) throw new Error('El .mxl no trae ninguna partitura dentro.');
  return decodificar(archivos[ruta]);
}
