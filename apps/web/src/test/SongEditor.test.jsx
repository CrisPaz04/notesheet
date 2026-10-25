import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { elegirEnDesplegable, valorDe } from './utils/desplegable';

// --- Mocks ---
// SongEditor arrastra Firebase, el router y SimpleMDE (que no funciona en
// jsdom). Aquí interesa el cableado con useSongVoices, no el editor en sí.

const mockGetSongById = vi.fn();
const mockCreateSong = vi.fn();
const mockUpdateSong = vi.fn();
const mockAddVoiceToSong = vi.fn();
const mockRemoveVoiceFromSong = vi.fn();
const mockNavigate = vi.fn();
const mockGetUserPreferences = vi.fn();
const mockBuscarDatos = vi.fn();

vi.mock('@notesheet/api', () => ({
  getSongById: (...a) => mockGetSongById(...a),
  createSong: (...a) => mockCreateSong(...a),
  updateSong: (...a) => mockUpdateSong(...a),
  addVoiceToSong: (...a) => mockAddVoiceToSong(...a),
  removeVoiceFromSong: (...a) => mockRemoveVoiceFromSong(...a),
  getUserPreferences: (...a) => mockGetUserPreferences(...a),
  updateUserPreferences: vi.fn().mockResolvedValue({}),
  buscarDatosDeCancion: (...a) => mockBuscarDatos(...a)
}));

const routeParams = { id: 'song-1' };
vi.mock('react-router-dom', () => ({
  useParams: () => routeParams,
  useNavigate: () => mockNavigate
}));

const mockAuth = { currentUser: { uid: 'user-1' }, canEditSongs: () => true };
vi.mock('../context/AuthContext', () => ({ useAuth: () => mockAuth }));

// SimpleMDE necesita un DOM real; lo sustituimos por un textarea.
// Se apunta qué `options` llega en cada render: la librería de verdad
// rehace el editor (y pierde el foco) cada vez que cambian de identidad.
const opcionesRecibidas = [];
vi.mock('react-simplemde-editor', () => ({
  default: ({ value, onChange, options }) => (
    opcionesRecibidas.push(options),
    <textarea
      aria-label="editor"
      value={value || ''}
      onChange={(e) => onChange?.(e.target.value)}
    />
  )
}));
vi.mock('easymde/dist/easymde.min.css', () => ({}));

const { default: SongEditor } = await import('../pages/SongEditor');

const SONG = {
  id: 'song-1',
  title: 'Cristo Vive',
  key: 'DO',
  type: 'Júbilo',
  version: 'v1',
  content: '## Intro\nDO SOL\n',
  voices: {
    bb_trumpet: { 1: '## Intro\nDO SOL\n', 2: '## Intro\nMI SI\n' }
  },
  primaryInstrument: 'bb_trumpet',
  primaryVoiceNumber: '1'
};

beforeEach(() => {
  vi.clearAllMocks();
  routeParams.id = 'song-1';
  mockAuth.currentUser = { uid: 'user-1' };
  mockAuth.canEditSongs = () => true;
  mockGetSongById.mockResolvedValue(SONG);
  mockAddVoiceToSong.mockResolvedValue({});
  mockRemoveVoiceFromSong.mockResolvedValue({});
  mockUpdateSong.mockResolvedValue({});
  mockGetUserPreferences.mockResolvedValue({});
  localStorage.clear();
  // handleRemoveVoice pide confirmación al usuario
  vi.stubGlobal('confirm', vi.fn(() => true));
});

const renderEditor = async () => {
  render(<SongEditor />);
  await screen.findByDisplayValue('Cristo Vive');
};

// Cada pestaña de voz son dos botones hermanos: el que la elige, que se
// llama como la voz, y el que la quita ("Quitar Trompeta en Sib 2").
// El selector de tonalidad de la canción (la barra del editor tiene también
// botones "RE", "C"…: hay que buscar dentro de él)
const selectorTonalidad = () => screen.getByText('Tonalidad', { selector: 'label' }).closest('.form-group-modern');

const pestana = (n) => screen.getByRole('button', { name: new RegExp(`^Trompeta.*${n}`) });
const botonQuitar = (n) => screen.queryByRole('button', { name: new RegExp(`^Quitar Trompeta.*${n}`) });

describe('SongEditor', () => {
  it('carga los datos de una canción existente', async () => {
    await renderEditor();
    expect(screen.getByDisplayValue('Cristo Vive')).toBeInTheDocument();
    expect(mockGetSongById).toHaveBeenCalledWith('song-1');
  });

  it('muestra una pestaña por voz más la de solo letra', async () => {
    await renderEditor();
    expect(pestana(1)).toBeInTheDocument();
    expect(pestana(2)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Solo letra/ })).toBeInTheDocument();
  });

  it('abre la voz primaria al cargar', async () => {
    await renderEditor();
    expect(screen.getByLabelText('editor')).toHaveValue('## Intro\nDO SOL\n');
  });

  it('cambia el contenido del editor al cambiar de pestaña', async () => {
    const user = userEvent.setup();
    await renderEditor();

    await user.click(pestana(2));

    await waitFor(() => {
      expect(screen.getByLabelText('editor')).toHaveValue('## Intro\nMI SI\n');
    });
  });

  it('escribe en la voz activa sin tocar las demás', async () => {
    const user = userEvent.setup();
    await renderEditor();

    const editor = screen.getByLabelText('editor');
    await user.clear(editor);
    await user.type(editor, 'LA');

    expect(editor).toHaveValue('LA');

    // La segunda voz sigue intacta
    await user.click(pestana(2));
    await waitFor(() => {
      expect(screen.getByLabelText('editor')).toHaveValue('## Intro\nMI SI\n');
    });
  });

  it('elimina una voz secundaria y persiste el cambio', async () => {
    const user = userEvent.setup();
    await renderEditor();

    await user.click(botonQuitar(2));

    await waitFor(() => {
      expect(mockRemoveVoiceFromSong).toHaveBeenCalledWith('song-1', 'bb_trumpet', '2');
    });
    expect(screen.queryByRole('button', { name: /^Trompeta.*2/ })).not.toBeInTheDocument();
  });

  it('no ofrece cerrar la voz primaria', async () => {
    await renderEditor();
    expect(botonQuitar(2)).toBeInTheDocument();
    expect(botonQuitar(1)).not.toBeInTheDocument();
  });

  it('respeta la cancelación del usuario al eliminar una voz', async () => {
    vi.stubGlobal('confirm', vi.fn(() => false));
    const user = userEvent.setup();
    await renderEditor();

    await user.click(botonQuitar(2));

    expect(mockRemoveVoiceFromSong).not.toHaveBeenCalled();
    expect(pestana(2)).toBeInTheDocument();
  });

  it('quitar una voz no la selecciona', async () => {
    // Se cancela para que la pestaña siga ahí: si el clic en quitar llegara
    // también al de elegir, el editor habría saltado a la voz 2.
    vi.stubGlobal('confirm', vi.fn(() => false));
    const user = userEvent.setup();
    await renderEditor();
    expect(pestana(1)).toHaveAttribute('aria-current', 'true');

    await user.click(botonQuitar(2));

    expect(confirm).toHaveBeenCalled();
    expect(screen.getByLabelText('editor')).toHaveValue('## Intro\nDO SOL\n');
    expect(pestana(1)).toHaveAttribute('aria-current', 'true');
    expect(pestana(2)).not.toHaveAttribute('aria-current');
  });

  it('el botón de quitar no va dentro del de elegir', async () => {
    // Un botón dentro de otro es HTML inválido y el de dentro no se
    // alcanza bien con teclado ni con lector de pantalla.
    await renderEditor();
    expect(pestana(2)).not.toContainElement(botonQuitar(2));
    expect(document.querySelector('button button')).toBeNull();
  });

  it('muestra un error si la canción no se puede cargar', async () => {
    mockGetSongById.mockRejectedValue(new Error('sin permisos'));
    render(<SongEditor />);
    expect(await screen.findByText(/Error al cargar la canción/i)).toBeInTheDocument();
  });
});

describe('SongEditor: sugerencia de tonalidad', () => {
  // Una melodía en RE que descansa en RE, con notas de sobra para opinar
  const EN_RE = '## Intro\nRE MI FA# SOL LA SI DO# RE\nLA FA# RE MI FA# RE\n\nRE FA# LA RE LA FA# MI RE\n';
  const aviso = () => screen.queryByRole('status');

  it('no aparece si la tonalidad encaja con las notas', async () => {
    mockGetSongById.mockResolvedValue({ ...SONG, key: 'RE', voices: { bb_trumpet: { 1: EN_RE } } });
    await renderEditor();
    expect(aviso()).not.toBeInTheDocument();
  });

  it('no aparece con pocas notas', async () => {
    await renderEditor();
    expect(aviso()).not.toBeInTheDocument();
  });

  it('aparece si la canción está en DO y las notas dicen RE', async () => {
    mockGetSongById.mockResolvedValue({ ...SONG, voices: { bb_trumpet: { 1: EN_RE } } });
    await renderEditor();
    expect(aviso()).toHaveTextContent('Por las notas parece RE');
  });

  it('usar la sugerida cambia el selector y el aviso se va, sin guardar', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({ ...SONG, voices: { bb_trumpet: { 1: EN_RE } } });
    await renderEditor();

    await user.click(screen.getByRole('button', { name: 'Usar RE' }));

    expect(aviso()).not.toBeInTheDocument();
    expect(within(selectorTonalidad()).getByRole('button', { name: /^RE$/ })).toBeInTheDocument();
    expect(mockUpdateSong).not.toHaveBeenCalled();
  });

  it('suma las notas de todas las voces, no solo la abierta', async () => {
    // Ninguna de las dos voces llega sola al mínimo de notas
    mockGetSongById.mockResolvedValue({
      ...SONG,
      voices: {
        bb_trumpet: {
          1: 'RE MI FA# SOL LA SI DO# RE\nLA FA# RE MI FA# RE',
          2: 'RE FA# LA RE LA FA# MI RE'
        }
      }
    });
    await renderEditor();
    expect(aviso()).toHaveTextContent('RE');
  });

  it('se actualiza mientras se escriben las notas', async () => {
    const user = userEvent.setup();
    await renderEditor();
    expect(aviso()).not.toBeInTheDocument();

    const editor = screen.getByLabelText('editor');
    await user.clear(editor);
    await user.type(editor, EN_RE);

    expect(aviso()).toHaveTextContent('Por las notas parece RE');
  });

  it('no aparece en una canción en PDF', async () => {
    mockGetSongById.mockResolvedValue({ ...SONG, format: 'pdf', voices: { bb_trumpet: { 1: EN_RE } } });
    await renderEditor();
    expect(aviso()).not.toBeInTheDocument();
  });
});

describe('SongEditor: el editor no pierde el foco al escribir', () => {
  it('le pasa siempre las mismas opciones, tecla tras tecla', async () => {
    const user = userEvent.setup();
    await renderEditor();
    opcionesRecibidas.length = 0;

    await user.type(screen.getByLabelText('editor'), 'RE MI');

    expect(opcionesRecibidas.length).toBeGreaterThan(1);
    expect(new Set(opcionesRecibidas).size).toBe(1);
  });
});

describe('SongEditor: letra de una canción que no la tiene guardada', () => {
  it('la saca sin las notas de la banda y sin comerse palabras', async () => {
    const user = userEvent.setup();
    const content = '## Coro\nRe# Mi Fa# Sol#\nA Dios sea la gloria\nE ahí viene el Rey\n';
    mockGetSongById.mockResolvedValue({
      ...SONG, content, lyricsOnly: '', voices: { bb_trumpet: { 1: content } }
    });
    await renderEditor();

    await user.click(screen.getByRole('button', { name: /Solo letra/ }));

    expect(screen.getByLabelText('editor')).toHaveValue(
      // La línea de notas deja un hueco, como en el resto de la app
      '## Coro\n\nA Dios sea la gloria\nE ahí viene el Rey'
    );
  });

  it('ya no ofrece el botón de generarla', async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(screen.getByRole('button', { name: /Solo letra/ }));
    expect(screen.queryByRole('button', { name: /Generar letra/ })).not.toBeInTheDocument();
  });
});

describe('SongEditor: varios "versión de"', () => {
  const nombres = () => [...document.querySelectorAll('.version-chip')].map((e) => e.textContent.trim());

  it('una canción antigua con dos nombres separados por coma los muestra como dos', async () => {
    mockGetSongById.mockResolvedValue({ ...SONG, version: 'Ebenezer San Francisco, Jorge Jaenz' });
    await renderEditor();
    expect(nombres()).toEqual(['Ebenezer San Francisco', 'Jorge Jaenz']);
  });

  it('guarda la lista y el texto de siempre, con lo que quedó escrito sin Enter', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({ ...SONG, version: 'Ebenezer San Francisco' });
    await renderEditor();

    await user.type(screen.getByLabelText('Versión de'), 'Jorge Jaenz');
    await user.click(screen.getByRole('button', { name: /^Guardar$/ }));

    await waitFor(() => expect(mockUpdateSong).toHaveBeenCalled());
    expect(mockUpdateSong.mock.calls.at(-1)[1]).toEqual(expect.objectContaining({
      versiones: ['Ebenezer San Francisco', 'Jorge Jaenz'],
      version: 'Ebenezer San Francisco, Jorge Jaenz'
    }));
  });

  it('sin ningún nombre guarda la lista vacía y el texto vacío', async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(screen.getByRole('button', { name: 'Quitar v1' }));
    await user.click(screen.getByRole('button', { name: /^Guardar$/ }));

    await waitFor(() => expect(mockUpdateSong).toHaveBeenCalled());
    expect(mockUpdateSong.mock.calls.at(-1)[1]).toEqual(expect.objectContaining({
      versiones: [], version: ''
    }));
  });
});

describe('SongEditor: tonalidades en C-D-E', () => {
  const EN_RE = '## Intro\nRE MI FA# SOL LA SI DO# RE\nLA FA# RE MI FA# RE\n\nRE FA# LA RE LA FA# MI RE\n';

  it('el selector y la sugerencia las nombran en C-D-E, y guarda en latina', async () => {
    const user = userEvent.setup();
    mockGetUserPreferences.mockResolvedValue({ defaultNotationSystem: 'english' });
    mockGetSongById.mockResolvedValue({ ...SONG, voices: { bb_trumpet: { 1: EN_RE } } });
    await renderEditor();

    await waitFor(() => expect(within(selectorTonalidad()).getByRole('button', { name: /^C$/ })).toBeInTheDocument());
    const usar = screen.getByRole('button', { name: 'Usar D' });

    await user.click(usar);
    expect(within(selectorTonalidad()).getByRole('button', { name: /^D$/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Guardar$/ }));
    await waitFor(() => expect(mockUpdateSong).toHaveBeenCalled());
    expect(mockUpdateSong.mock.calls.at(-1)[1].key).toBe('RE');
  });
});

describe('SongEditor: tempo, compás y datos de la grabación', () => {
  const ultimoGuardado = () => mockUpdateSong.mock.calls.at(-1)[1];
  const guardar = async (user) => {
    await user.click(screen.getByRole('button', { name: /^Guardar$/ }));
    await waitFor(() => expect(mockUpdateSong).toHaveBeenCalled());
    return ultimoGuardado();
  };

  it('carga y guarda el tempo como número, y el compás', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({ ...SONG, tempo: 72, compas: '3/4' });
    await renderEditor();
    expect(screen.getByLabelText(/Tempo \(BPM\)/)).toHaveValue(72);
    expect(valorDe(screen.getByLabelText(/Compás/))).toBe('3/4');

    await user.clear(screen.getByLabelText(/Tempo \(BPM\)/));
    await user.type(screen.getByLabelText(/Tempo \(BPM\)/), '96');
    await elegirEnDesplegable(user, screen.getByLabelText(/Compás/), '6/8');
    const guardado = await guardar(user);
    expect(guardado.tempo).toBe(96);
    expect(guardado.compas).toBe('6/8');
  });

  it('un tempo vacío o disparatado se guarda como null', async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.type(screen.getByLabelText(/Tempo \(BPM\)/), '5000');
    const guardado = await guardar(user);
    expect(guardado.tempo).toBeNull();
    expect(guardado.compas).toBeNull();
    expect(guardado.grabacion).toBeNull();
  });

  // Toca "Tap" en los instantes dados (ms). Solo se falsea el reloj de
  // `performance` y se avanza a mano entre toques: simular performance.now
  // con valores sueltos no sirve, porque React también lo llama al programar
  // sus renders y se come los valores.
  const tocarTap = (instantes) => {
    vi.useFakeTimers({ toFake: ['performance'] });
    try {
      let previo = instantes[0];
      for (const t of instantes) {
        vi.advanceTimersByTime(t - previo);
        previo = t;
        fireEvent.click(screen.getByRole('button', { name: 'Tap' }));
      }
    } finally {
      vi.useRealTimers();
    }
  };

  it('el botón Tap marca el tempo a toques', async () => {
    await renderEditor();
    tocarTap([0, 500, 1000, 1500]);
    expect(screen.getByLabelText(/Tempo \(BPM\)/)).toHaveValue(120);
  });

  it('tras una pausa larga el tap empieza de cero', async () => {
    await renderEditor();
    // Tres toques a 120 y, 4 s después, dos más: no bastan para un tempo
    // nuevo, y no se mezclan con los de antes (saldría 36)
    tocarTap([0, 500, 1000, 5000, 5500]);
    expect(screen.getByLabelText(/Tempo \(BPM\)/)).toHaveValue(120);
  });

  it('"Buscar datos" rellena el formulario con lo aceptado, y se guarda al pulsar Guardar', async () => {
    const user = userEvent.setup();
    mockBuscarDatos.mockResolvedValue({
      grabaciones: [{ fuente: 'itunes', id: '1', titulo: 'Cristo Vive', artista: 'Elim', album: 'En vivo', anio: 2010, duracion: 240, enlace: 'https://music.apple.com/x' }],
      tempos: [{ fuente: 'getsongbpm', id: 'g1', titulo: 'Cristo Vive', artista: 'Elim', tempo: 88, tonoConcierto: 'SOL', compas: '4/4', enlace: 'https://getsongbpm.com/song/g1' }],
      errores: {}
    });
    mockGetSongById.mockResolvedValue({ ...SONG, version: '' });
    await renderEditor();

    await user.click(screen.getByRole('button', { name: /Buscar datos/ }));
    await user.click(await screen.findByRole('radio', { name: /Cristo Vive — Elim\s*En vivo/ }));
    await user.click(within(screen.getByText('2. Tempo y tonalidad').closest('fieldset')).getByRole('radio'));
    await user.click(screen.getByRole('button', { name: 'Aplicar' }));

    expect(screen.getByLabelText(/Tempo \(BPM\)/)).toHaveValue(88);
    expect(screen.getByText('Elim · En vivo · 2010 · 4:00')).toBeInTheDocument();
    expect(mockUpdateSong).not.toHaveBeenCalled();

    const guardado = await guardar(user);
    expect(guardado.tempo).toBe(88);
    expect(guardado.compas).toBe('4/4');
    expect(guardado.versiones).toEqual(['Elim']);
    expect(guardado.grabacion).toMatchObject({ artista: 'Elim', tonoConcierto: 'SOL', bpm: 88 });
    // La tonalidad de la grabación no toca la de la canción
    expect(guardado.key).toBe('DO');
  });

  it('"Quitar" borra los datos de la grabación', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({ ...SONG, grabacion: { artista: 'Elim', album: 'En vivo', fuentes: {} } });
    await renderEditor();
    await user.click(screen.getByRole('button', { name: 'Quitar' }));
    expect(screen.getByText('Sin datos todavía.')).toBeInTheDocument();
    expect((await guardar(user)).grabacion).toBeNull();
  });
});

// Los acordes para guitarra y piano: su propia pestaña, en concierto, y se
// guardan tal cual se escriben (ver `renderChordChart`).
describe('SongEditor: acordes', () => {
  const pestanaAcordes = () => screen.getByRole('button', { name: /^Acordes$/ });

  it('tienen su pestaña, que explica que van en concierto', async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(pestanaAcordes());

    expect(screen.getByLabelText('editor')).toHaveValue('');
    expect(screen.getByText(/como suenan/)).toBeInTheDocument();
  });

  it('carga los que la canción ya tiene', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({ ...SONG, acordes: '## Coro\nSIb FA' });
    await renderEditor();
    await user.click(pestanaAcordes());

    expect(screen.getByLabelText('editor')).toHaveValue('## Coro\nSIb FA');
  });

  it('se guardan tal cual, sin tocar la voz principal', async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(pestanaAcordes());
    await user.type(screen.getByLabelText('editor'), 'SIb FA');
    await user.click(screen.getByRole('button', { name: /^Guardar$/ }));

    await waitFor(() => expect(mockUpdateSong).toHaveBeenCalled());
    const guardado = mockUpdateSong.mock.calls.at(-1)[1];
    expect(guardado.acordes).toBe('SIb FA');
    expect(guardado.content).toBe(SONG.voices.bb_trumpet[1]);
  });
});

// El texto guardado salía mezclado ("Do Re Mi" en unas, "DO RE MI" en otras)
// según quién lo hubiera escrito. Al guardar, las notas van en su forma única.
describe('SongEditor: las notas se guardan como DO RE MI', () => {
  it('normaliza las voces, el contenido y los acordes, sin tocar la letra', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({
      ...SONG,
      content: '## Solo\nDo Sol Sib\nMi alma se goza',
      voices: { bb_trumpet: { 1: '## Solo\nDo Sol Sib\nMi alma se goza', 2: 'Re# Mi' } },
      acordes: 'Sib Fa LAm',
      lyricsOnly: 'Mi alma se goza',
    });
    await renderEditor();
    await user.click(screen.getByRole('button', { name: /^Guardar$/ }));

    await waitFor(() => expect(mockUpdateSong).toHaveBeenCalled());
    const guardado = mockUpdateSong.mock.calls.at(-1)[1];
    expect(guardado.content).toBe('## Solo\nDO SOL SIb\nMi alma se goza');
    expect(guardado.voices.bb_trumpet[1]).toBe('## Solo\nDO SOL SIb\nMi alma se goza');
    expect(guardado.voices.bb_trumpet[2]).toBe('RE# MI');
    expect(guardado.acordes).toBe('SIb FA LAm');
    expect(guardado.lyricsOnly).toBe('Mi alma se goza');
  });
});

// La barra de botones: secciones, notas y modulación. Con el textarea de los
// tests (sin CodeMirror) se inserta al final del texto.
describe('SongEditor: barra para escribir', () => {
  const barra = () => screen.getByRole('toolbar', { name: 'Insertar en el texto' });
  const boton = (nombre) => within(barra()).getByRole('button', { name: nombre });

  it('inserta secciones en su línea y notas con su espacio', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({ ...SONG, voices: { bb_trumpet: { 1: 'DO SOL' } } });
    await renderEditor();

    await user.click(boton('Coro'));
    await user.click(boton('RE'));
    await user.click(boton('FA'));
    await user.click(boton('Sostenido'));
    await user.click(boton('SI'));
    await user.click(boton('Bemol'));

    expect(screen.getByLabelText('editor')).toHaveValue('DO SOL\n## Coro\nRE FA# SIb ');
  });

  it('"Fin de sección" pone el ## suelto', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({ ...SONG, voices: { bb_trumpet: { 1: 'DO' } } });
    await renderEditor();
    await user.click(boton('Fin de sección'));
    expect(screen.getByLabelText('editor')).toHaveValue('DO\n##\n');
  });

  it('la modulación pregunta la tonalidad, con la de la canción ya marcada', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({ ...SONG, key: 'LAm', voices: { bb_trumpet: { 1: 'LA SI DO' } } });
    await renderEditor();

    await user.click(boton(/Modulación/));
    const tonalidades = screen.getByRole('group', { name: 'Tonalidad de la modulación' });
    expect(within(tonalidades).getByRole('button', { name: 'LAm' })).toHaveClass('active');
    expect(tonalidades).toHaveTextContent('trompeta en Sib');

    await user.click(within(tonalidades).getByRole('button', { name: 'SIm' }));
    expect(screen.getByLabelText('editor')).toHaveValue('LA SI DO\n## Modulación [SIm]\n');
    expect(screen.queryByRole('group', { name: 'Tonalidad de la modulación' })).not.toBeInTheDocument();
  });

  it('tras una modulación, la siguiente arranca en esa tonalidad', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({ ...SONG, key: 'LAm', voices: { bb_trumpet: { 1: 'LA\n## Ascenso [SIm]\nSI' } } });
    await renderEditor();
    await user.click(boton(/Modulación/));
    const tonalidades = screen.getByRole('group', { name: 'Tonalidad de la modulación' });
    expect(within(tonalidades).getByRole('button', { name: 'SIm' })).toHaveClass('active');
  });

  it('en acordes la modulación va en concierto', async () => {
    const user = userEvent.setup();
    // La canción en RE de trompeta es DO de concierto
    mockGetSongById.mockResolvedValue({ ...SONG, key: 'RE' });
    await renderEditor();
    await user.click(screen.getByRole('button', { name: /^Acordes$/ }));
    await user.click(boton(/Modulación/));
    const tonalidades = screen.getByRole('group', { name: 'Tonalidad de la modulación' });
    expect(within(tonalidades).getByRole('button', { name: 'DO' })).toHaveClass('active');
    expect(tonalidades).toHaveTextContent('concierto');
  });

  it('en "Solo letra" solo hay secciones', async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(screen.getByRole('button', { name: /Solo letra/i }));
    expect(within(barra()).getByRole('button', { name: 'Coro' })).toBeInTheDocument();
    expect(within(barra()).queryByRole('button', { name: 'RE' })).not.toBeInTheDocument();
    expect(within(barra()).queryByRole('button', { name: /Modulación/ })).not.toBeInTheDocument();
  });

  it('las notas salen en la notación del músico', async () => {
    localStorage.setItem('notacionPreferida', 'english');
    mockGetUserPreferences.mockResolvedValue({ defaultNotationSystem: 'english' });
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({ ...SONG, voices: { bb_trumpet: { 1: '' } } });
    await renderEditor();
    await waitFor(() => expect(within(barra()).getByRole('button', { name: 'D' })).toBeInTheDocument());
    await user.click(boton('D'));
    expect(screen.getByLabelText('editor')).toHaveValue('D ');
  });

  it('la sugerencia de tonalidad no cuenta las notas de después de la modulación', async () => {
    // En DO hasta la modulación; después, una melodía larga en RE
    const EN_DO = 'DO RE MI FA SOL LA SI DO\nSOL MI DO RE MI DO\nDO MI SOL DO SOL MI RE DO\n';
    const EN_RE = 'RE MI FA# SOL LA SI DO# RE\nLA FA# RE MI FA# RE\nRE FA# LA RE LA FA# MI RE\n'.repeat(3);
    mockGetSongById.mockResolvedValue({ ...SONG, key: 'DO', voices: { bb_trumpet: { 1: `${EN_DO}## Modulación [RE]\n${EN_RE}` } } });
    await renderEditor();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('SongEditor: tonalidades para buscar', () => {
  it('guarda todas las tonalidades de una canción que modula', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({ ...SONG, key: 'SIm', voices: { bb_trumpet: { 1: 'SI\n## [DO#m]\nDO#' } } });
    await renderEditor();
    await user.click(screen.getByRole('button', { name: /^Guardar$/ }));
    await waitFor(() => expect(mockUpdateSong).toHaveBeenCalled());
    expect(mockUpdateSong.mock.calls.at(-1)[1].tonalidades).toEqual(['SIm', 'DO#m']);
  });

  it('sin modulaciones, el campo queda vacío (se busca por la tonalidad)', async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(screen.getByRole('button', { name: /^Guardar$/ }));
    await waitFor(() => expect(mockUpdateSong).toHaveBeenCalled());
    expect(mockUpdateSong.mock.calls.at(-1)[1].tonalidades).toBeNull();
  });
});

describe('SongEditor: cabeceras en mayúsculas', () => {
  it('al guardar, ## SOLO pasa a ## Solo en las voces, los acordes y la letra', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({
      ...SONG,
      content: '## SOLO\nDO RE',
      voices: { bb_trumpet: { 1: '## SOLO\nDO RE', 2: '## CORO [MI]\nMI' } },
      acordes: '## INTRO\nDO SOL',
      lyricsOnly: '## CORO\nAleluya',
    });
    await renderEditor();
    await user.click(screen.getByRole('button', { name: /^Guardar$/ }));

    await waitFor(() => expect(mockUpdateSong).toHaveBeenCalled());
    const guardado = mockUpdateSong.mock.calls.at(-1)[1];
    expect(guardado.content).toBe('## Solo\nDO RE');
    expect(guardado.voices.bb_trumpet[2]).toBe('## Coro [MI]\nMI');
    expect(guardado.acordes).toBe('## Intro\nDO SOL');
    expect(guardado.lyricsOnly).toBe('## Coro\nAleluya');
  });
});

// Las notas de la barra son un teclado de una octava. Las negras se nombran
// según la tonalidad del tramo donde está el cursor (con el textarea de los
// tests, el final del texto).
describe('SongEditor: teclado de notas', () => {
  const teclado = () => screen.getByRole('group', { name: 'Notas' });
  const negras = () => [...teclado().querySelectorAll('.tecla-negra')].map((b) => b.textContent);

  it('siete blancas y cinco negras, en la tonalidad de la canción', async () => {
    mockGetSongById.mockResolvedValue({ ...SONG, key: 'RE', voices: { bb_trumpet: { 1: 'RE MI' } } });
    await renderEditor();
    expect([...teclado().querySelectorAll('.tecla-blanca')].map((b) => b.textContent))
      .toEqual(['DO', 'RE', 'MI', 'FA', 'SOL', 'LA', 'SI']);
    expect(negras()).toEqual(['DO#', 'RE#', 'FA#', 'SOL#', 'LA#']);
  });

  it('en una tonalidad de bemoles, las negras son bemoles', async () => {
    mockGetSongById.mockResolvedValue({ ...SONG, key: 'FA', voices: { bb_trumpet: { 1: 'FA SOL' } } });
    await renderEditor();
    expect(negras()).toEqual(['REb', 'MIb', 'SOLb', 'LAb', 'SIb']);
  });

  it('en DO, las de banda', async () => {
    mockGetSongById.mockResolvedValue({ ...SONG, key: 'DO', voices: { bb_trumpet: { 1: 'DO' } } });
    await renderEditor();
    expect(negras()).toEqual(['DO#', 'MIb', 'FA#', 'LAb', 'SIb']);
  });

  it('tras una modulación, las de su tonalidad; y la tecla inserta lo que dice', async () => {
    const user = userEvent.setup();
    mockGetSongById.mockResolvedValue({ ...SONG, key: 'RE', voices: { bb_trumpet: { 1: 'RE\n## [MIb]\nMIb' } } });
    await renderEditor();
    expect(negras()).toEqual(['REb', 'MIb', 'SOLb', 'LAb', 'SIb']);

    await user.click(within(teclado()).getByRole('button', { name: 'LAb' }));
    expect(screen.getByLabelText('editor')).toHaveValue('RE\n## [MIb]\nMIb LAb ');
  });

  it('en C-D-E, con sus nombres', async () => {
    localStorage.setItem('notacionPreferida', 'english');
    mockGetUserPreferences.mockResolvedValue({ defaultNotationSystem: 'english' });
    mockGetSongById.mockResolvedValue({ ...SONG, key: 'FA', voices: { bb_trumpet: { 1: '' } } });
    await renderEditor();
    await waitFor(() => expect(negras()).toEqual(['Db', 'Eb', 'Gb', 'Ab', 'Bb']));
  });
});

describe('SongEditor: desde MuseScore', () => {
  // Dos partes: la trompeta en RE (con letra) y un piano
  const XML = `<?xml version="1.0"?><score-partwise version="4.0">
    <work><work-title>Del archivo</work-title></work>
    <identification><creator type="composer">Arreglista</creator></identification>
    <part-list>
      <score-part id="P1"><part-name>Piano</part-name></score-part>
      <score-part id="P2"><part-name>Trumpet in Bb 1</part-name></score-part>
    </part-list>
    <part id="P1"><measure number="1"><attributes><key><fifths>0</fifths></key></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note></measure></part>
    <part id="P2"><measure number="1"><attributes><key><fifths>2</fifths></key><transpose><chromatic>-2</chromatic></transpose></attributes>
      <direction><direction-type><rehearsal>Coro</rehearsal></direction-type></direction>
      <note><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration><lyric><text>Gloria</text></lyric></note>
      <note><pitch><step>F</step><alter>1</alter><octave>5</octave></pitch><duration>1</duration></note></measure></part>
  </score-partwise>`;

  const subir = async (user, contenido = XML, nombre = 'cancion.musicxml') => {
    await user.upload(screen.getByLabelText('Archivo MusicXML exportado de MuseScore'), new File([contenido], nombre));
  };

  it('escribe la parte de la voz (preelegida por el nombre) y pone la tonalidad, sin guardar', async () => {
    const user = userEvent.setup();
    await renderEditor();
    await subir(user);

    const panel = await screen.findByRole('group', { name: 'Importar de MuseScore' });
    expect(within(panel).getByText('Del archivo')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Escribir sus notas' }));

    expect(confirm).toHaveBeenCalled(); // la pestaña ya tenía notas
    const texto = screen.getByLabelText('editor').value;
    expect(texto).toMatch(/^## Coro\nGloria\nRE\s+FA#$/);
    expect(within(selectorTonalidad()).getByRole('button', { name: /^RE$/ })).toBeInTheDocument();
    // El título ya estaba: no se pisa
    expect(screen.getByDisplayValue('Cristo Vive')).toBeInTheDocument();
    expect(mockUpdateSong).not.toHaveBeenCalled();
  });

  it('si no se confirma, la pestaña se queda como estaba', async () => {
    const user = userEvent.setup();
    confirm.mockReturnValue(false);
    await renderEditor();
    await subir(user);
    await user.click(await screen.findByRole('button', { name: 'Escribir sus notas' }));
    expect(screen.getByLabelText('editor').value).toBe('## Intro\nDO SOL\n');
  });

  it('en una voz que no es la principal no cambia la tonalidad de la canción', async () => {
    const user = userEvent.setup();
    await renderEditor();
    await user.click(pestana(2));
    await subir(user);
    await user.click(await screen.findByRole('button', { name: 'Escribir sus notas' }));
    expect(screen.getByLabelText('editor').value).toContain('FA#');
    expect(within(selectorTonalidad()).getByRole('button', { name: /^DO$/ })).toBeInTheDocument();
  });

  it('el .mscz se rechaza explicando cómo exportar', async () => {
    const user = userEvent.setup({ applyAccept: false });
    await renderEditor();
    await subir(user, 'x', 'cancion.mscz');
    expect(await screen.findByRole('alert')).toHaveTextContent(/Exportar/);
  });
});
