import { useRef, useState } from "react";
import { leerMusicXml, parteATexto } from "@notesheet/core";
import Desplegable from "../Desplegable";
import Icono from "../Icono";
import { abrirMusicXml, ACCEPT_MUSICXML } from "../../lib/abrirMusicXml";
import { parteSugerida } from "../../utils/parteSugerida";

// "Desde MuseScore": abre un MusicXML exportado de MuseScore, deja elegir la
// parte y escribe sus notas (con su letra) en la pestaña. No guarda nada: el
// músico revisa el texto y guarda como siempre.

/**
 * @param {Object} props
 * @param {string} [props.instrumentId] - El de la pestaña, para preelegir la parte
 * @param {string} [props.voiceNumber]
 * @param {(importado: {content: string, key: string|null, titulo: string, compositor: string}) => void} props.onImportar
 */
function ImportarMuseScore({ instrumentId, voiceNumber, onImportar }) {
  const entrada = useRef(null);
  const [leido, setLeido] = useState(null); // { xml, titulo, compositor, partes }
  const [parte, setParte] = useState("");
  const [conLetra, setConLetra] = useState(true);
  const [error, setError] = useState("");

  const abrir = async (e) => {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (!archivo) return;
    setError("");
    try {
      const xml = await abrirMusicXml(archivo);
      const datos = leerMusicXml(xml);
      if (!datos.partes.length) throw new Error("El archivo no trae ninguna parte.");
      setLeido({ xml, ...datos });
      setParte(parteSugerida(datos.partes, instrumentId, voiceNumber));
    } catch (err) {
      setLeido(null);
      setError(err.message);
    }
  };

  const usar = () => {
    try {
      const { content, key } = parteATexto(leido.xml, parte, { conLetra });
      if (!content.trim()) throw new Error("Esa parte no tiene notas.");
      onImportar({ content, key, titulo: leido.titulo, compositor: leido.compositor });
      setLeido(null);
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="importar-musescore">
      <button type="button" className="barra-editor-boton" onClick={() => entrada.current?.click()}>
        <Icono nombre="upload-simple" className="me-1" />
        Desde MuseScore
      </button>
      <input
        ref={entrada}
        type="file"
        accept={ACCEPT_MUSICXML}
        className="d-none"
        aria-label="Archivo MusicXML exportado de MuseScore"
        onChange={abrir}
      />

      {error && <p className="importar-musescore-error" role="alert">{error}</p>}

      {leido && (
        <div className="importar-musescore-panel" role="group" aria-label="Importar de MuseScore">
          <p className="barra-editor-ayuda">
            {leido.titulo ? <><strong>{leido.titulo}</strong>. </> : null}
            Elige la parte: sus notas se escriben aquí, en la referencia de la trompeta en Sib.
            Revísalas antes de guardar.
          </p>
          <div className="importar-musescore-opciones">
            <Desplegable
              ariaLabel="Parte"
              value={parte}
              onChange={setParte}
              opciones={leido.partes.map((p) => ({ value: p.id, label: p.nombre }))}
            />
            <label className="importar-musescore-letra">
              <input type="checkbox" checked={conLetra} onChange={(e) => setConLetra(e.target.checked)} />
              Con letra
            </label>
          </div>
          <div className="importar-musescore-opciones">
            <button type="button" className="barra-editor-boton barra-editor-boton--modulacion activo" onClick={usar}>
              Escribir sus notas
            </button>
            <button type="button" className="barra-editor-boton" onClick={() => setLeido(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default ImportarMuseScore;
