import { interpretarParte } from "@notesheet/core";

/**
 * La parte que más se parece a la voz de la pestaña: mismo instrumento y
 * número, o el mismo instrumento, o la primera que no sea la partitura
 * completa.
 */
export function parteSugerida(partes, instrumentId, voiceNumber) {
  const leidas = partes.map((p) => ({ ...p, ...interpretarParte(p.nombre) }));
  const exacta = leidas.find((p) => p.instrumentId === instrumentId && p.voiceNumber === voiceNumber);
  const delInstrumento = leidas.find((p) => p.instrumentId === instrumentId);
  return (exacta || delInstrumento || leidas.find((p) => !p.esScore) || leidas[0])?.id ?? "";
}
