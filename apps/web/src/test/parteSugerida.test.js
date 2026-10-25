import { describe, it, expect } from 'vitest';
import { parteSugerida } from '../utils/parteSugerida';

const PARTES = [
  { id: 'P0', nombre: 'Score' },
  { id: 'P1', nombre: 'Alto Saxophone' },
  { id: 'P2', nombre: 'Trumpet in B♭ 1' },
  { id: 'P3', nombre: 'Trumpet in B♭ 2' }
];

describe('parteSugerida', () => {
  it('elige la del mismo instrumento y número de voz', () => {
    expect(parteSugerida(PARTES, 'bb_trumpet', '2')).toBe('P3');
    expect(parteSugerida(PARTES, 'bb_trumpet', '1')).toBe('P2');
  });

  it('si no hay ese número, la primera del instrumento', () => {
    expect(parteSugerida(PARTES, 'bb_trumpet', '3')).toBe('P2');
    expect(parteSugerida(PARTES, 'eb_alto_sax', '2')).toBe('P1');
  });

  it('si el instrumento no está, la primera que no sea la partitura completa', () => {
    expect(parteSugerida(PARTES, 'c_flute', '1')).toBe('P1');
  });

  it('sin partes, nada', () => {
    expect(parteSugerida([], 'bb_trumpet', '1')).toBe('');
  });
});
