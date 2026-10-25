# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

NoteSheet is a multiplataform music application for church musicians built as a monorepo. It features song management, playlists, metronome, chromatic tuner, and music transposition tools.

**Tech Stack:** React 19, Vite 6.2, Bootstrap 5.3, React Router 7, Firebase (Auth, Firestore, Storage), npm workspaces

## Las partituras en PDF

Parte del repertorio no está en texto sino como **partituras de verdad en PDF**.
Está implementado y **en producción**, probado de punta a punta con una
partitura real: subirla, guardarla en Storage y verla pintada. El plan que lo
guió es `PLAN-PARTITURAS-PDF.md`, que sirve ya solo para saber **por qué** está
así y con qué se tropezó al ponerlo en marcha.

Abrir una partitura **desde otra cuenta** (lo que el dueño nunca ve desde la suya)
está probado en los emuladores con las reglas de verdad: `e2e/partituraOtraCuenta.spec.js`
(otro músico ve pintada la de una canción publicada y no abre la de una privada) y dos
tests de Storage en `reglas.test.mjs`; los dos validados rompiendo la regla de lectura.
Lo propio de producción (el permiso entre servicios, el CORS) es lo mismo que usa el
dueño cada vez que abre una suya.

- De cada canción **no hay un PDF, hay una matriz**: instrumento × nº de voz ×
  variante (`partitura` y `conNotas`, esta última con los nombres de las notas
  encima para quien aún no lee partitura). Vive en el campo `pdfs`.
- **Un PDF es una canción con el cuerpo en otro formato** (`format: "pdf"`), no
  un tipo nuevo de elemento en las listas. Por eso entra en cualquier posición
  sin tocar el modelo de listas ni migrar nada. La ausencia de `format` cuenta
  como `"chords"`, igual que la de `public` cuenta como privada.
- La lógica de "qué archivo toca" vive en `packages/core/src/music/scores.js` y
  no toca Firebase: `resolveScore` elige voz y variante. En una canción de texto
  `defaultInstrument` sirve para transponer; en un PDF **elige el archivo**, que
  es lo que hace que el trombonista abra el popurrí y le salga la de trombón.
- Se muestra con **pdf.js** (`apps/web/src/lib/pdfjs.js`, build `legacy` de la
  4.x). Probado en una tab Samsung: `iframe`, `object` y `embed` salen **en
  blanco** en Android, y la sección mezcla tabs Samsung, iPads y otras marcas,
  así que no cabe ramificar por dispositivo. Se carga con `import()` dinámico y
  queda **fuera del precache** (`globIgnores` en `vite.config.js`): son 400 KB
  más 1,4 MB de worker que no tiene por qué tragarse quien solo lee texto.
- El visor pinta **solo las páginas cercanas a la vista**. Cada página es un
  canvas a tamaño completo; un popurrí largo pintado entero tumba la tablet más
  barata de la sección. En una lista el PDF se despliega en la voz del músico,
  pero `PdfEnLista` solo monta el visor mientras la canción está cerca de la
  pantalla, y al alejarse lo desmonta dejando reservado su alto y guardando el
  zoom (si no, volvía al 100%). La lista espera a las preferencias para elegir
  la voz: si no, bajaba la principal y luego otra vez la del instrumento. En la sesión en
  vivo igual: `useLiveSetlistContent` no pasa un PDF por el pipeline de texto
  (saldrían los títulos de sección vacíos), elige el archivo con `resolveScore`
  por la voz elegida o el instrumento, y la tarjeta enseña la tonalidad como
  dato, sin selector.
- Las páginas se apuntan al observador de visibilidad en **sus** efectos, que
  corren antes que el del visor que lo crea. Por eso el observador va en
  estado y no en una ref: con una ref se apuntaban al viejo, que se
  desconectaba, y solo se pintaba la página 1 (las demás, con su número en
  medio). Lo vigila `PdfScoreViewer.test.jsx`.
- El zoom del visor se hace **desde el centro** de lo que se ve: se apunta en
  proporción qué punto está en el centro y, tras pintar (`useLayoutEffect`), se
  desplaza para que siga ahí. Las páginas no llevan `max-width`: con zoom el
  contenedor se desplaza de lado (antes se recortaban y solo se veía la parte
  izquierda), y ese arrastre no llega al deslizamiento acordes/letra. Cada
  clic es un 5%, redondeado a centésimas: sin redondear, 40 sumas de 0,05
  dan 2,9999… y el tope de 300% no llega a desactivar el botón.

**CORS del bucket**: sin él, el visor no puede descargar el PDF. El archivo
sube bien, el servidor responde 200, y el navegador tira la respuesta porque no
trae `Access-Control-Allow-Origin`; en la consola solo se ve un
`UnknownErrorException` que no explica nada. La configuración vive en
`cors.json`, que es una **lista pelada** de configuraciones. La documentación de
Google la enseña envuelta en `{"cors": [...]}`, pero eso es el formato de la API
REST: a `gcloud --cors-file` hay que darle el array y con el objeto falla con un
críptico `'str' object has no attribute 'items'`. Se aplica con:

```bash
gcloud storage buckets update gs://notesheet-d63e8.firebasestorage.app --cors-file=cors.json
```

**Hay que añadir ahí cada origen nuevo** desde el que se sirva la app, o las
partituras dejan de verse solo en ese dominio. Hoy están producción
(`notesheet-app.netlify.app`) y los puertos de desarrollo. Ojo con las ramas de
previsualización de Netlify: tienen dominio propio y no están en la lista, así
que en ellas las partituras no se verán. Además, el visor pide el PDF
entero (`disableRange`): a trozos, las cabeceras `Range` obligan a un
*preflight* que Cloud Storage tampoco admite.

**Dos órdenes que no se pueden invertir**, y cada uno tiene su test porque el
código por sí solo no lo delata: al quitar una partitura y al borrar una
canción, primero el **archivo** de Storage y después el documento de Firestore.
`storage.rules` consulta la canción en Firestore para decidir el permiso, así
que sin documento el archivo queda inaccesible y sin forma de borrarlo.

**Subir muchos de golpe**, por el nombre de los archivos, como los guarda la banda
(`Autor--Título--Bb_Trumpet_2--NN.pdf`: instrumento con su número de voz, sin número
la 1, y `NN` la versión con nombres de notas). La lectura es pura, en
`packages/core/src/music/importarPdfs.js` (`interpretarNombrePdf`, `repartirPdfs`,
`agruparPorCancion`, `buscarCancionParaPdfs`); la subida, en
`packages/api/src/services/importarPartituras.js`, que guarda la canción **tras cada
archivo** (si se cae la red a mitad, lo subido queda apuntado) y le crea a cada voz
su casilla en `voices`, de donde el editor saca las pestañas. Dos entradas:
"Subir varios PDF" en el editor de una canción en PDF, y la página **Importar
partituras** (`/partituras/importar`, acceso en el Dashboard), que toma la carpeta
entera, con los botones o **arrastrándola** a la página (`utils/archivosSoltados.js`
entra en las subcarpetas; las entradas hay que pedirlas dentro del evento, antes de
cualquier `await`, y `readEntries` devuelve por tandas): una canción por autor y título, añadida a la propia del mismo título si la
hay (solo propias: las reglas no dejan escribir las ajenas) o creada nueva. La
`Score` (partitura completa) no se sube. Siempre se enseña el reparto antes de subir.
Cada canción nueva trae **abiertos sus datos** (el mismo formulario que el editor,
`components/cancion/CamposCancion.jsx`, que el editor usa también); los de una que ya
existe no se tocan.
Añadir PDF a una canción de texto la pasa a `format: "pdf"`: se abre en la partitura, y
sus notas escritas siguen en una pestaña **Notas** aparte (Partitura · Notas · Letra ·
Acordes), de la misma voz que la partitura elegida (`pintarTextoDePdf` en `SongView`). Una canción con texto **y** PDF: el PDF
es el cuerpo y la letra se queda como segunda vista.

## Commands

Se usa **npm**, no pnpm: los scripts de la raíz llaman a npm por dentro y
Netlify instala con `npm ci`. Aquí no hay pnpm instalado, así que `pnpm web`
falla con "term not recognized".

```bash
# Development
npm install                   # Install all dependencies (npm workspaces)
npm run web                   # Start web dev server (localhost:5173)
npm run web:red               # El mismo, en la red local y con HTTPS: para probar en la tablet
npm run test:run              # Run the test suite
npm run test:reglas           # Reglas de Firestore y Storage contra los emuladores (pide Java)
npm run test:e2e              # De punta a punta (Playwright) contra los emuladores (pide Java)
npm run lint --workspace=web  # ESLint check

# From apps/web/
npm run dev           # Start Vite dev server with HMR
npm run build         # Production build to dist/
npm run lint          # ESLint check
npm run preview       # Preview production build

# Mobile (planned)
npm run mobile        # Start React Native
npm run android       # Android build
npm run ios           # iOS build
```

**Probar en la tablet o el móvil** (`npm run web:red`, modo `red` en `vite.config.js`).
`npm run web` solo escucha en `localhost`. Además, el navegador **solo da el micrófono en
https o en localhost**: por `http://192.168.x.x` el afinador no arrancaría. Por eso este
modo escucha en todas las interfaces y sirve HTTPS con un certificado autofirmado
(`@vitejs/plugin-basic-ssl`); la primera vez el navegador avisa y hay que aceptarlo.
Entrar con Google pide añadir la IP del PC en Firebase → Authentication → Settings →
Authorized domains (con correo y contraseña no hace falta). El service worker no se
registra con un certificado autofirmado: offline no se puede probar así.

## Architecture

### Monorepo Structure

```
apps/web/             # Vite + React web application
packages/api/         # Firebase services (auth, songs, playlists, sessions, scores, user, preferences) y datos de fuera (datosCanciones)
packages/core/        # Music theory, audio utilities (metronome, tuner, pitch detection)
packages/ui/          # Shared UI components (planned)
```

### Web App Structure (apps/web/src/)

- **pages/** - Route-level components (Dashboard, SongEditor, SongView, PlaylistEditor, Metronome, Tuner, etc.)
- **components/** - Reusable components organized by feature (metronome/, tuner/, live/, datos/, herramientas/, Navbar, Modal, ProtectedRoute, selectores de tonalidad, VersionesInput, visor de PDF)
- **hooks/** - Custom hooks (useMetronome, useTuner, useTheme, useThemeWithAuth, useModal, usePitchHistory,
  useTempoTrainer, useSwipeViews, useFontSizePreference, useSongVoices, useSelectedSongs,
  useLiveSession, useLiveSetlistContent, usePdfDocument, useNotacionPreferida, usePreferenciaLocal,
  useAlineacionTexto, useHerramientas, useValorSuave)
- **context/** - React Context (AuthContext for user state)
- **styles/** - Modular CSS (base/, components/, pages/, utilities/)

### Key Patterns

**Authentication:** Firebase Auth via AuthContext. Protected routes use `ProtectedRoute` wrapper. Access user state via `useAuth()` hook.

**State Management:** React Context API only, no Redux/Zustand. Feature-specific logic lives in custom hooks.

**Services:** Firebase SDK used directly via service functions in `packages/api/src/services/`. Components import and call these functions directly.

**Styling:** Bootstrap 5.3 base + custom CSS organized in modules. CSS variables for light/dark theming.

**Temas.** Hay veinte, en diez familias con versión clara y oscura: Clásicos
(`light`, `dark`), Bosque (`rainforest-*`), Periódico (`newspaper-*`), Alto contraste
(`contraste-*`, todo a 7:1: sol en la pantalla o poca vista), Escenario (`escenario-*`,
el oscuro en negro puro y ámbar para cultos con poca luz), Latón, Madera, Púrpura, Vino y
Océano. La lista está en `useThemeWithAuth.js` (`AVAILABLE_THEMES` y `THEME_FAMILIES`) y
cada uno define las mismas variables en `base/_variables.css`. Todos son **solo
variables**: los componentes (menú, cuenta, campos, desplegables…) tienen sus reglas una
sola vez, con variables, al final de ese archivo. Antes cada uno de los seis primeros
temas las repetía con sus colores a mano (unas 940 líneas); se quitaron comparando antes y
después los estilos calculados de esos componentes en los seis. Para añadir uno: sus
variables (con contraste comprobado), su miniatura y su familia; `temas.test.js` falla si
falta algo. El id acaba en `-light` o `-dark`: de eso cuelgan las reglas comunes de los
claros (`$="light"`) y el `color-scheme`. **No escribas colores a mano** en una regla
general: el turquesa del oscuro o el azul de Bootstrap acaban saliendo en todos. Usa las
variables:
- `--color-primary`, `--color-primary-dark` y `rgba(var(--color-primary-rgb), a)`
  para el acento; `--on-primary` para el texto que va encima.
- `rgba(var(--overlay-rgb), a)` para fondos y textos translúcidos: es blanco
  en los temas oscuros y negro en los claros.
- `--surface-raised` / `--surface-hover` / `--border-strong` para menús y
  desplegables; `--color-danger` para borrar o salir y `--color-success` para lo
  que está bien o publicado ("Pública", en línea). Cada tema tiene los suyos con
  4,5:1 sobre sus fondos y tarjetas: el `#dc3545` y el verde fijos bajaban de 2:1.
- **Contraste**: el texto normal pide 4,5:1 en los seis temas (medido con la skill
  ui-ux-pro-max). El acento como texto sobre su propio fondo tintado no llega: lo
  activo de un selector va con `--text-light-primary` y lo marca el fondo.
  `.text-secondary`, `.text-muted` y `<code>` de Bootstrap están conectados al tema
  en `_bootstrap-theme.css`.
- Lo que solo aparece al pasar el ratón va con `@media (hover: hover) and (pointer:
  fine)`, no por ancho: en una tablet de más de 768 px no hay ratón, y el botón de
  borrar del Dashboard era invisible pero se podía tocar.
- **44 px** como mínimo en lo que se toca en la canción, la lista, la sesión en vivo,
  la barra de herramientas y sus paneles (piano y afinador y metrónomo mini incluidos):
  se usa en el atril, de pie y con el instrumento en la otra mano. Los desplegables
  compactos miden 36: dentro de esas vistas se suben con un selector más específico
  (`.mi-voz .desplegable--compacto .desplegable-boton`), porque con la misma
  especificidad gana el de `_desplegable.css`.
- `prefers-reduced-motion` (`base/_reset.css`) quita animaciones y transiciones,
  salvo los indicadores de carga. Un estado que importe (el pulso del metrónomo)
  tiene que ser una clase, no solo una animación.
- `--accent-on-dark` para lo que va sobre las dos tarjetas que son oscuras en
  todos los temas (el login y la demo de la portada).
- Una corrección solo para temas claros va con
  `:where([data-bs-theme$="light"])`, que cubre los tres y no pisa los ajustes
  propios de `newspaper-light` o `rainforest-light` en `_variables.css`.
- `base/_bootstrap-theme.css` conecta Bootstrap (`.dropdown-menu`,
  `.btn-primary`, el foco, interruptores y deslizadores) con el tema.
- Las miniaturas de Preferencias sí llevan colores fijos: enseñan cada tema
  aunque esté puesto otro. Si cambias una paleta, cámbiala también allí.
- Un `var()` no funciona en un atributo SVG (`stroke="..."`): va en `style`.
- **No uses `<select>` nativo**: su lista abierta la pinta el sistema y en Windows
  marca la opción en azul en todos los temas. Usa `components/Desplegable.jsx`
  (combobox ARIA, teclado, grupos como `<optgroup>`, se abre hacia arriba si no
  cabe). La lista abierta va en un **portal en `body`** con posición fija: dentro
  de un contenedor con scroll (el panel del metrónomo) quedaba recortada, y un
  `position: fixed` sin portal lo descoloca cualquier antepasado con `transform`
  (las animaciones de entrada del Dashboard). Variantes de tamaño: `desplegable--compacto`, `--pildora`, `--live`,
  `--ancho`. En los tests, `test/utils/desplegable.js` (`elegirEnDesplegable`,
  `valorDe`, `opcionesDe`) sustituye a `selectOptions` / `toHaveValue`.
- Los deslizadores (`.form-range`) pintan la barra con el tema en
  `_bootstrap-theme.css`; Bootstrap no reconoce nuestros temas y la dejaba
  blanca. La parte recorrida necesita `style={rellenoDeslizador(valor, min, max)}`
  (`utils/rellenoDeslizador.js`): Chromium no tiene pseudoelemento para ella.
- Las barras de desplazamiento toman el tema con un solo `scrollbar-color` en
  `:root` (`base/_reset.css`), que se hereda a todo. El carril es transparente,
  así que html y body llevan el fondo del tema (`--bg-dark-primary`): cada vista
  pinta el suyo en su contenedor y el body de Bootstrap seguía blanco, y la
  barra de la página salía como una franja blanca. Los temas oscuros declaran
  además `color-scheme: dark`.

**Íconos:** [Phosphor](https://phosphoricons.com) (`@phosphor-icons/react`), no Bootstrap
Icons: esta no tiene nada musical (ni metrónomo, ni guitarra, ni piano). Se usan con
`<Icono nombre="metronome" />` (`components/Icono.jsx`), por el nombre de Phosphor, y
`peso` (`bold` por defecto: el `regular` quedaba fino junto a las etiquetas en negrita;
`fill` para lo activo y para reproducir o parar). El SVG va dentro de un `<i>` de 1em con
el color del texto, como iban los de la fuente, así que el CSS que ya les daba tamaño o
margen (`.x i`, `me-2`) sigue valiendo. **Solo entra en el paquete lo que está en
`components/iconos.js`**: para usar uno nuevo, añádelo ahí (se importa cada uno por su
ruta, no desde el índice del paquete, que obliga a Vite y a Vitest a procesar los 1500).
Un nombre que no esté pinta un hueco sin error; `Icono.test.jsx` comprueba todos los que
aparecen en el código. Las vistas llevan el ícono de quien las lee: Notas `music-notes`,
Letra `microphone-stage`, Acordes `guitar`. Lo que Phosphor no tiene se dibuja a su
estilo en `components/iconosPropios.jsx` (rejilla de 256, trazo redondo, el grosor de cada
peso): hoy, los tres de ordenar del Dashboard (`orden-nuevas`, `orden-az`, `orden-za`), la
misma flecha con lo que va arriba y abajo, y tres sonidos del metrónomo (`claves`, `bombo`,
`cencerro`). Los nombres que van en un mapa (como los de los sonidos) no los ve el test que
busca `nombre="…"`: esos llevan su propio test en `Icono.test.jsx`. Ninguna librería seria tiene trompeta ni
vientos: si hace falta, va ahí.

**Audio:** Web Audio API via `packages/core/src/audio/` for metronome synthesis and pitch detection.

## Modelo de datos

**songs**: `userId` (dueño), `public` (repertorio compartido), `album`, `title`, `key`,
`type`, `version`, `versiones`, `tempo`, `compas`, `grabacion`, `content`, `lyricsOnly`, `acordes`, `voices` (mapa instrumento → nº de voz →
contenido), `primaryInstrument`, `primaryVoiceNumber`, `format` (`"chords"` por
ausencia, o `"pdf"`), `pdfs` (mapa instrumento → nº de voz → variante → **ruta**
en Storage, nunca la URL de descarga).

- Una canción **sin** campo `public` cuenta como privada. Las nuevas nacen públicas.
- **MusicXML (en curso, sin visor todavía)**: `format: "musicxml"` y
  `musicxml: { path, partes: { idParte: { instrumentId, voiceNumber } } }`. Es **un archivo
  por canción** con todas las partes (lo que exporta MuseScore), no una matriz como `pdfs`:
  cada músico ve la suya transportada a su instrumento y a la tonalidad de la lista. La
  lógica pura está en `packages/core/src/music/partituraXml.js`: `repartoInicialXml` (cada
  parte a su instrumento por el nombre), `resolverParteXml` (el mismo orden que
  `resolveScore`) y `transposicionXml` (tonalidad de la entrada + diferencia de
  instrumentos, conservando la octava). Se sube con `uploadMusicXml`, que pone el tipo a
  mano (el navegador lo da vacío para `.mxl`); `storage.rules` admite PDF y los dos tipos
  de MusicXML. Al borrar la canción, `rutasDeArchivos` incluye el XML (Storage primero).
- **Modulaciones** (`packages/core/src/music/modulaciones.js`): una cabecera puede llevar
  la tonalidad entre corchetes, `## Coro [SIm]` o `## [SIm]`, y desde ahí (hasta la
  siguiente con corchetes) el texto está escrito en ella, en la misma referencia que el
  resto (Sib en notas y voces, concierto en `acordes`). Así lo escribía ya la banda: las
  notas de después van en la tonalidad nueva. `key` sigue siendo la del principio.
  `renderSongContent` / `renderChordChart` mueven **cada tramo por su cuenta**, con la
  armadura de su tonalidad, y la sección sale con `tonalidad` aparte del título
  (`TituloSeccion`: "Ascenso · SIm"); `tonalidadesLeidas` da "LAm → SIm". Sin corchetes
  el resultado es el de siempre (lo vigila el repertorio, más una propiedad que compara
  cada tramo con pintarlo suelto). Lo que va entre corchetes y no es tonalidad
  (`## Solo [2 veces]`) es título. Al guardar, el editor escribe `tonalidades` (todas, si
  modula; si no, null) para el filtro y la búsqueda (`tonalidadesDeCancion`). El
  sugeridor de tonalidad solo mira el primer tramo. Las canciones en PDF no modulan.
- Una entrada de lista o de sesión puede llevar `modulaciones` (nº de modulación →
  semitonos), con un selector por modulación (`SelectorModulacion`) junto al de la
  tonalidad. El ajuste se cuenta **desde donde iría moviéndose con la canción**, no desde
  la del principio: conserva el modo y "sin modulación" lo sigue siendo si luego se
  cambia `key`. Pasa siempre por `limpiarModulaciones` (sin ceros, acotado a ±6); en vivo,
  `setModulacion`, que sube `version` como las demás.
- "Versión de" puede ser **varios nombres**: se guardan en `versiones` (lista) y,
  unidos por comas, en `version`, que es lo que leen las tarjetas, el visor y la
  búsqueda. Las canciones anteriores solo tienen `version`: `leerVersiones`
  (`packages/core/src/music/versiones.js`) saca la lista de ahí, separando por
  comas, así que no hay que migrar nada. Al guardar, escribe siempre los dos.
- `tempo` (número) y `compas` ("4/4") son los **de la banda**: con ellos arranca el
  metrónomo al abrirlo desde la canción. `grabacion` son los datos de la grabación
  original traídos con "Buscar datos" (artista, álbum, año, duración, `tonoConcierto`,
  `bpm`, `compas`, y sus `fuentes`). **Está en concierto** y nunca pisa `key`.
- `acordes` es la hoja de acordes para guitarra y piano (texto, con `##` secciones y la
  letra debajo si se quiere). Va **en concierto**, no en la referencia de Sib como
  `content` y `voices`: se guarda tal cual la escribe el guitarrista. Convertirla a Sib y
  deshacerlo al abrir cambiaba la ortografía (SIb → DO → LA#), porque el transpositor
  conserva el bemol o el sostenido de cada nota. `renderChordChart` (`songRendering.js`)
  la pasa por lo mismo que las notas (tonalidad, instrumento, cejilla, notación) con
  `CHORDS_SOURCE_INSTRUMENT` como origen. En el visor es la tercera vista, "Acordes",
  junto a Notas y Letra. Está **siempre** (salvo en un PDF sin acordes), aunque la
  canción no los tenga: así se sabe dónde van, y a quien puede editarla le ofrece
  "Añadir acordes" (Notas y Letra avisan igual cuando están vacías). La canción se
  abre en la vista del instrumento de las preferencias (`vistaPreferida`, en
  `instruments.js`): los vientos en Notas, la voz en Letra, guitarra, piano y bajo en
  Acordes; nunca en una vista vacía. En el editor, pestaña "Acordes" junto a "Solo Letra".
- En la **lista** y la **sesión en vivo** se leen todas seguidas, así que ahí la vista
  es una para todas: un selector Notas · Letra · Acordes (`SelectorVista`) que arranca
  en la del instrumento. La canción que no tenga la elegida enseña sus notas (o su
  partitura) con una línea que lo dice, en vez de un hueco (`elegirVista`,
  `AvisoVista`). Y si tampoco tiene notas (una que la banda no toca y solo canta),
  **su letra**, en la lista, la sesión en vivo y al abrir la canción. La letra de una
  canción de texto es la que va entre las notas y, si ahí no hay, la de "Solo letra"
  del editor (`letraDeLaCancion`): antes una canción con solo ese campo no enseñaba nada. La lista pinta ya **en el instrumento del músico**, como la canción y
  la sesión (antes las notas iban siempre en la referencia de Sib y la etiqueta de
  tonalidad no casaba con los acordes en concierto).
- En un PDF la tonalidad que se enseña es **la de la parte que se ve**
  (`tonalidadDeLaParte`): el saxo que abre su parte ve la suya. En la canción, la lista
  y la sesión en vivo (ahí como la insignia "Tú").
- **Qué voz lee cada músico.** Cada uno dice qué número es en su sección ("soy la
  trompeta 2") en "Mi voz", en la sesión en vivo y en la lista; se guarda en el
  dispositivo (`useNumeroDeVoz`, clave `numeroDeVoz`) porque cambia de un servicio a
  otro, y la canción suelta lo usa igual. Cada canción se ajusta a las voces que tiene
  (`numeroDeVozAsignado` / `vozParaMusico`, `packages/core/src/music/voces.js`): si tu
  número no está, la más alta por debajo (tres trompetas y dos voces: 1, 2, 2; cuatro y
  tres: 1, 2, 3, 3). Si tu instrumento no tiene voces escritas, el número se aplica a
  las del instrumento principal, que se te transponen. La voz elegida a mano en una
  canción manda sobre el número. Vale igual para los PDF (`resolveScore`, opción
  `voiceNumber`) y para el texto (`resolveVoiceForMusician`). En vivo el número viaja a
  la presencia (`voiceNumber` del participante) y se avisa si otro de tu instrumento
  dice tener el tuyo.
- `getAllSongs(userId)` devuelve las propias **más** las públicas de otros, y marca cada
  una con `isOwn`. Son dos consultas porque Firestore no hace OR entre campos distintos.
- La interfaz solo debe ofrecer editar o borrar cuando `isOwn`; las reglas lo imponen
  igual, pero no conviene ofrecer lo que va a fallar.

**playlists**: `creatorId`, `creatorName`, `public`, `date`, `songs[]`, `mensajeDirector`.

Las públicas de otros músicos salen en "Mis listas", en el apartado **"De la banda"**
(`getPublicPlaylists`, solo para abrir: editar y borrar son del creador). `creatorName` es
para enseñar quién la hizo, porque las reglas no dejan leer el perfil de otro: se guarda al
guardar la lista, solo el `displayName` de la cuenta (nunca algo sacado del correo); las
anteriores no lo tienen hasta que su creador las vuelva a guardar. Cada entrada de
`songs` lleva su propia `key` y `originalKey`: una canción dentro de una lista se puede
transponer para esa ocasión sin tocar la del repertorio.

`mensajeDirector` es `{ texto, enlaces }` o null: el mensaje de WhatsApp tal cual se pegó
al armar la lista, y `enlaces` (nº de línea → id de canción) son las coincidencias que el
músico **confirmó** al importar; no se vuelven a adivinar. Es lo que enseña el panel
"Lista" (`PanelLista.jsx`); las canciones añadidas a la lista después, que no salen en el
mensaje, se intercalan en su sitio (tras la que las precede en la lista), sin cabecera. Pasa siempre por `limpiarMensajeDirector` (`setlist.js`) al guardar y al abrir
una sesión, que lo copia como copia las canciones.

Al guardar una lista como pública se publican sus canciones propias privadas
(`publicarCancionesDeLaLista`). Sin eso, la lista le aparecería vacía al resto de la banda,
porque la regla de lectura solo deja ver lo propio o lo publicado.

Borrar una canción **no** la quita de las listas: queda una entrada apuntando a un
documento inexistente. Desde el cliente eso no se distingue de una canción que no está
compartida, y no es un descuido de la regla: `resource.data.userId` sobre un documento
que no existe no se puede evaluar, así que deniega, y sale `permission-denied` en vez de
`not-found` — una regla que devolviera `not-found` estaría filtrando qué ids existen.

Por eso se avisa **al borrar**, que es el único momento en que aún se sabe qué pasa:
`getPlaylistsWithSong` busca las listas afectadas, el aviso las nombra y
`removeSongFromPlaylists` limpia las que son del usuario. No se limpian las de otros
músicos porque las reglas no dejan escribirlas, y el recuento es un mínimo: una lista
privada ajena no se puede ni leer. El borrado va **antes** de la limpieza; al revés, un
borrado fallido dejaría las listas vaciadas de una canción que sigue existiendo, y cada
entrada lleva su propia tonalidad.

Para ver cuántas listas arrastran ya referencias muertas hay un script de solo lectura:
`scripts/listas-con-canciones-huerfanas.js` (se pega en la consola del navegador).

**sessions** (sesiones en vivo, `packages/api/src/services/sessions.js`):

```
sessions/{code}                     songs[], activeSongId, version, status, hostId, expiresAt
sessions/{code}/participants/{uid}  name, instrumentId, voiceNumber, lastSeen, expiresAt
```

- Una sesión **copia** la lista al nacer y luego vive sola: lo que se cambia durante el
  servicio no reescribe el repertorio. Las reglas de `playlists` solo dejan escribir al
  creador, y en vivo el que baja una tonalidad suele ser otro.
- **El código es la llave.** Es el id del documento, 6 caracteres Crockford base32 de
  `crypto.getRandomValues`. Por eso las reglas permiten `get` pero **no `list`**: con
  `list` abierto cualquiera se descargaría la colección y el código no protegería nada.
- **`version` sube exactamente en uno** por cambio, con el número calculado por el cliente,
  y la regla comprueba `version == resource.version + 1`. Es el guardia contra la escritura
  que Firestore encola sin red y reenvía minutos después: sin él, un cambio viejo pisa el
  actual. No sirve `increment()`: lo calcularía el servidor y la comparación se cumpliría
  siempre.
- La canción activa se guarda por **id**, no por posición, para que quitar o reordenar no
  cambie cuál se está tocando.
- El contador ("2 de 3") y Anterior/Siguiente van con la canción **que este músico tiene
  delante**, no con la de la banda: la última tarjeta cuyo principio pasó bajo la
  cabecera fija (o, al final de la página, la última que asoma). Antes iban con la de la
  banda y, tras bajar a mano hasta la última, "Siguiente" subía a la segunda. Los botones
  **siempre desplazan** a la canción y además mueven a la banda si iba en otra: si solo
  movieran a la banda, cuando el destino ya es la suya no cambiaría nada y no se
  movería la pantalla. Durante el desplazamiento animado se ignoran las lecturas de las
  canciones de en medio (`saltoEnCurso`).
- La tonalidad compartida es la **de concierto**. Cada cliente la pasa por
  `renderSongContent` con su instrumento local (`useLiveSongContent`). Instrumento, voz,
  notación y tamaño de letra **no viajan**: son de cada dispositivo.

Tres cosas hay que habilitar a mano en la consola de Firebase, y sin ellas la función
no funciona o deja basura:
1. **Auth anónima** — el enlace llega por WhatsApp a músicos sin cuenta (`signInAsGuest`).
2. **Política TTL sobre `expiresAt` en `sessions`**.
3. **Otra política TTL sobre el grupo de colecciones `participants`** — la del padre no
   alcanza a la subcolección, y sin esta los documentos de presencia quedan huérfanos.
Las dos (y la de `invitados`) están ya en `firestore.indexes.json` (ver Security Rules).

## Security Rules

Firestore rules live in `firestore.rules` (deploy with `npx firebase-tools deploy --only firestore`).
Las de Storage, en `storage.rules` (`npx firebase-tools deploy --only storage`).
Estas últimas **leen la canción en Firestore** con las reglas entre servicios
(`firestore.get`), para que el criterio sea exactamente el mismo que el de
`songs` y no haya que acordarse de cambiarlo en dos sitios. Dos consecuencias:
hay un tope de **dos** documentos por evaluación, y hoy consultan **uno**, la
canción (antes miraban también el usuario, para el rol, y quedaban justo en el
límite); y el primer despliegue pide conceder el permiso entre servicios.
The `role` field on `users/{uid}` is **not** writable by the user — assign roles from the Firebase
console or the Admin SDK. Client-side `EditorRoute` / `canEditSongs` are UX only; the rules are the
actual permission boundary.

Lectura de `songs`: solo las propias o las publicadas. Si cambias esto, revisa antes qué
listas compartidas dependen de ello.

**Los invitados** (sesión anónima, la de los enlaces de las sesiones en vivo) no cuentan
como una cuenta: la sesión anónima la abre cualquiera con la clave pública que va en el
JavaScript de la web. Un invitado solo lee las canciones **publicadas que están en su
sesión** (y sus partituras): al entrar, `joinSession` escribe `invitados/{uid}` con el
código, y las reglas miran `songIds` de esa sesión (`invitadoLaTiene`). No lee listas, no
abre sesiones y no puede **añadir** ids a `songIds` (sí quitar); por eso la pantalla le
esconde "Añadir canción" y no pide las canciones hasta haber entrado. `songIds` va siempre
junto con `songs` (`conSongIds` en `sessions.js`): las reglas no pueden sacar ids de una
lista de objetos. En Storage el tope de dos documentos lo ocupan justo el invitado y su
sesión, así que ahí no se mira además la canción.

Las reglas se prueban con **`npm run test:reglas`** (`scripts/reglas/reglas.test.mjs`,
`@firebase/rules-unit-testing` 4, que es la que casa con `firebase` 11: la 5 trae la 12
y duplica el SDK). Por esa cadena llega `@grpc/grpc-js` (el transporte de Firestore en
Node, no el del navegador): el `overrides` del `package.json` de la raíz lo sube a la
versión parcheada, que la 1.9 de Firestore 11 tenía dos avisos de Dependabot. Validado con mutaciones: quitar cualquiera de los guardias rompe algún
test.

Las **políticas TTL** (sobre `expiresAt` en `sessions`, `participants` e `invitados`)
viven en `firestore.indexes.json`, en `fieldOverrides`, y se despliegan con
`npx firebase-tools deploy --only firestore:indexes --project notesheet-d63e8`. Antes
solo estaban en la consola: si alguien despliega los índices sin ellas en el archivo,
el CLI puede quitarlas.

Los índices compuestos viven en `firestore.indexes.json` y hay que desplegarlos **antes**
de subir código que dependa de una consulta nueva, o la app falla al cargar.

## Pruebas de punta a punta y CI

`npm run test:e2e` arranca los emuladores de Firebase (Auth, Firestore y Storage, con las
reglas de verdad) y luego Playwright (`playwright.config.mjs`, tests en `e2e/`), que levanta
su propio servidor de Vite en el puerto 5199 con `VITE_EMULADORES=1` y un proyecto
`demo-notesheet`. `packages/api/src/firebase/config.js` solo se conecta a los emuladores
con esa variable, y **se niega** si el proyecto no es `demo-…`: así un `.env` real nunca
acaba recibiendo datos de prueba. Los datos se siembran por la API REST de los emuladores
(`e2e/emuladores.js`, con `Bearer owner`, que se salta las reglas) y se vacían antes de
cada test. Hoy cubren la portada, el domingo entero con dos navegadores (el director abre
la sesión desde su lista, un músico sin cuenta entra con el código y, cuando el director
cambia la tonalidad, a él le cambia sola; validado rompiendo el cambio de tonalidad) y las
partituras desde otra cuenta. Los PDF se suben al emulador de Storage con `subirArchivo`,
y `pdfDePrueba` genera uno mínimo que pdf.js pinta. Ojo: `npx playwright test` a secas no
arranca los emuladores (sale `fetch failed`); hay que pasar por `npm run test:e2e`.

`.github/workflows/pruebas.yml` corre en cada push y PR: lint, Vitest, reglas y punta a
punta. Si falla, deja el informe de Playwright (capturas y traza) como artefacto.
**En CI no hay `.env`**: un test que monte un componente que acabe importando
`@notesheet/api` (aunque sea de lejos, como la tarjeta en vivo por el visor de PDF)
inicializa Firebase y el archivo entero falla con `auth/invalid-api-key`, aunque en local
pase. Hay que mockear `@notesheet/api` en ese test. Para comprobarlo antes de subir: apartar
el `.env` un momento y pasar `npm run test:run`. Publicar no acaba en el deploy: también
hay que mirar que CI queda en verde (Netlify despliega aunque CI falle).

## Registro de errores (Sentry)

`lib/sentry.js`. Solo se activa con `VITE_SENTRY_DSN` (variable de Netlify; el DSN va en el
JavaScript público y está en `SECRETS_SCAN_OMIT_KEYS`). Sin él no hace nada: desarrollo,
tests y CI. React 19 le pasa sus errores con los ganchos de `createRoot`
(`opcionesDeRaiz`). **Sin datos personales**: `dataCollection: { userInfo: false }` (en la v11 `sendDefaultPii` ya no cuenta, y sin esto se guardaba la IP) y del usuario solo
el uid (`ponerUsuarioEnSentry`), nunca correo ni nombre. La versión es el commit
(`COMMIT_REF` de Netlify, `__VERSION__` en el código). Con `SENTRY_AUTH_TOKEN`,
`SENTRY_ORG` y `SENTRY_PROJECT` en Netlify, el build sube los source maps y los borra del
sitio publicado; sin token no se generan.

`VITE_SENTRY_DSN` ya está en Netlify (todos los contextos; la organización de Sentry es
`notesheet`). Ojo con el conector de Netlify: al crear una variable pidiendo un contexto y
un alcance concretos (`production` + `builds`) respondió "upserted" y no guardó nada; con
los valores por defecto sí. Comprueba siempre con la lista de variables, y recuerda que una
variable nueva no llega a producción hasta el siguiente deploy.

## Environment Variables

Vite requires `VITE_` prefix. Firebase credentials go in the **repo-root** `.env` (see `.env.example`);
`apps/web/vite.config.js` sets `envDir` to the monorepo root so Vite picks it up:

```
VITE_FIREBASE_API_KEY
VITE_FIREBASE_AUTH_DOMAIN
VITE_FIREBASE_PROJECT_ID
VITE_FIREBASE_STORAGE_BUCKET
VITE_FIREBASE_MESSAGING_SENDER_ID
VITE_FIREBASE_APP_ID
VITE_FIREBASE_MEASUREMENT_ID
```

## Deployment

Netlify auto-deploys from `master` branch. Configuration in `netlify.toml`:
- Builds from the **monorepo root**, no base directory: Netlify instala con
  `npm ci` contra el `package-lock.json` de la raíz, así los deploys son
  reproducibles y un cambio solo en el lockfile también dispara build.
- Build command: `npm run build --workspace=web`
- Publish directory: `apps/web/dist`
- Node 22 (`NODE_VERSION`, y `engines` en ambos package.json)
- SPA redirect rule configured
- **Escaneo de secretos**: Netlify para el build ("Exposed secrets detected") si el
  valor de una variable marcada como secreta aparece en el resultado. Las `VITE_*`
  acaban siempre en el JavaScript de la web, así que una clave pensada para usarse
  desde el navegador (la de GetSongBPM) va en `SECRETS_SCAN_OMIT_KEYS` en
  `netlify.toml`. No desactives el escaneo entero: sigue protegiendo el resto.
  Un deploy fallido no se nota en la web, que sigue sirviendo el anterior: si algo
  no aparece en producción, mira primero la lista de deploys en Netlify.

**Cada ruta viaja en su propio archivo con hash, y al desplegar los anteriores
desaparecen.** Quien tuviera la app abierta se queda con el `index.html` viejo,
así que al entrar en una vista que aún no había visitado pide un archivo que ya
no existe. Por eso las rutas usan **`lazyConRecarga`** y no `lazy` a secas
(`apps/web/src/lib/lazyConRecarga.js`): detecta ese fallo y recarga una vez.
Si alguien vuelve a poner `lazy`, reaparece la pantalla en blanco en cada
despliegue, y encima con un error sobre tipos MIME que no señala a ninguna
parte, porque la regla del SPA devuelve `index.html` con estado 200 donde el
navegador esperaba JavaScript. Para que al menos el fallo sea honesto,
`/assets/*` inexistente da **404** con una regla propia **antes** de la del
SPA (el orden importa).

## Notes

- No TypeScript - pure JavaScript
- Vitest configured; 2179 tests in `apps/web/src/test/` (run with `npm run test:run`)
- Los tests se validan con **mutaciones**: se rompe el código a propósito y se comprueba
  que algún test falla. Ha destapado cuatro tests que pasaban por la razón equivocada,
  y un bug de verdad en `scores.js` (las voces se ordenaban como texto, así que la 10
  iba antes que la 2). Merece la pena hacerlo con cualquier lógica no trivial que añadas.
  `scripts/mutantes-scores.sh` es un ejemplo de cómo automatizarlo, y
  `scripts/mutantes-paneles-ortografia.py` otro (22 mutantes; los 3 que sobreviven
  son equivalentes y el script explica por qué). **Stryker no encaja**: `@notesheet/core`
  llega por un enlace del workspace, así que solo ve los mutantes en modo "en el sitio",
  y en ese modo copia todo el proyecto, lo restaura al terminar (pisa lo que se edite
  mientras corre), deja `// @ts-nocheck` en cada archivo si se corta, y tarda horas.
- **Tests de propiedades** (`propiedades.test.js`, con `fast-check`): en vez de ejemplos,
  una regla que vale para cualquier entrada, y el generador busca la que la rompe. Hoy:
  la transposición (ida y vuelta, dos saltos = uno, cada nota sube n, la letra no se
  toca), la ortografía (cada nombre suena en su tecla, la escala usa las siete letras,
  la tonalidad transpuesta tiene su nombre habitual) y los paneles flotantes. En estos
  encontró al primer intento un bug de verdad: si caben todos, ninguno se pisa, y no se
  cumplía (soltado arriba del todo, el panel de encima se quedaba solapado). Un fallo
  imprime el caso mínimo y la semilla para repetirlo; `FC_RUNS=5000` para una pasada
  larga. Encajan donde hay ida y vuelta, invariantes o un comprobador barato. También
  cubren la notación (DO-RE-MI ↔ C-D-E), qué voz lee cada músico, "Versión de", los
  nombres de los PDF y el mensaje del director.
- Cuidado con `waitFor` para comprobar que algo **no** pasa: `waitFor(() =>
  expect(fn).toHaveBeenCalledTimes(1))` se da por bueno nada más empezar, antes de que
  llegara la segunda llamada, así que pasa igual aunque el bug exista. Hay que esperar
  y **luego** comprobar. Una mutación lo destapó en `lazyConRecarga.test.jsx`.
- The song rendering pipeline (transposición → instrumento → notación → formato)
  lives in `packages/core/src/music/songRendering.js`. Úsalo en vez de encadenar
  `transposeContent` / `transposeForInstrument` / `convertNotationSystem` a mano.
- **Ortografía** (`packages/core/src/music/ortografia.js`): cómo se escribe cada nota, SIb o
  LA#. Sale de la **tonalidad en la que se lee**, no de la nota de partida: bemoles en las
  de bemoles, sostenidos en las de sostenidos, y en DO (o sin tonalidad, como el afinador)
  la de banda: DO#, MIb, FA#, LAb, SIb. **Estricta**: cada nota de la escala con su letra,
  como la pide la armadura (FA# mayor lleva MI#, SOLb mayor DOb, DO# mayor MI# y SI#); las
  que no son de la escala, según la armadura. En las menores, la sensible sube la séptima
  letra (DO# en REm, SOL# en LAm). Nunca dobles alteraciones: donde harían falta (la
  sensible de SOL#m es FA##) va el nombre sencillo (SOL). Una tonalidad transpuesta toma su nombre
  habitual, el de menos alteraciones (`transposeKeyBySemitones`: DO de trompeta es SIb de
  concierto, no LA#); en los empates FA#/SOLb y RE#m/MIbm decide la armadura de partida.
  `renderSongContent` y `renderChordChart` mueven el contenido **de una vez** (tonalidad +
  instrumento − cejilla) con la ortografía de `displayKey`, así que la etiqueta y la
  primera nota casan siempre; antes eran tres pasos y cada uno conservaba la alteración que
  recibía. Sin movimiento (o a una octava) no se reescribe: se lee lo que escribió la banda.
  `ortografia.test.js` lo comprueba en todas las tonalidades, instrumentos y cejillas.
- Un acorde solo se reconoce dentro de una **línea de acordes**
  (`packages/core/src/music/chords.js`). No amplíes los regex de notas para
  cubrir sufijos: la letra en español se destroza ("Amor" -> "LAmor"). Usa
  `isChordLine` / `splitChordSegment` / `mapChordLine`.
- El repositorio es **público a propósito** (portafolio), y el repertorio (`repertorio.json`,
  con las 118 melodías) **se queda en él**: está decidido, no es un pendiente. En la app
  está cerrado (los invitados solo leen su sesión, ver Security Rules).
- El repertorio de la banda (118 canciones sacadas de las partituras) vive en
  `scripts/repertorio/repertorio.json` y lo comprueba
  `apps/web/src/test/repertorio.test.js` contra el pipeline real. Si tocas
  `chords.js` o `transposition.js`, ese test es el que avisa. `KEY_TO_INDEX`
  necesita también las enarmónicas raras (`MI#`, `SI#`, `FAb`): si falta una,
  `transposeNote` devuelve la nota **sin transponer** y en silencio.
- Secciones (`parseSongSections`, `notation.js`): `## Título` abre una, y un
  `##` suelto la cierra sin abrir otra con nombre (lo que sigue va en un
  bloque sin título). Es lo que usa quien quiere que lo que viene tras la
  intro no se pinte como intro. `##Coro` sin espacio y `###` no son cabeceras.
- El editor sugiere la tonalidad por las notas escritas
  (`packages/core/src/music/keySuggestion.js`). **No** cuenta alteraciones:
  se probó y las partes de la banda no son de libro (RE con Do natural, SOLm
  escrito con RE#), y solo acertaba el par mayor/relativa en 87 de 112. Usa
  Krumhansl-Schmuckler con perfiles de Aarden y solo avisa si la elegida
  encaja 0,3 peor que la mejor. `keySuggestion.test.js` fija contra el
  repertorio las cifras con que se eligió el margen: si tocas el perfil o el
  margen y empeoran, salta ahí.
- **Barra del editor** (`components/cancion/BarraEditor.jsx`): botones para las
  secciones (`## Coro`…, "Fin de sección" = `##`), un **teclado de una octava** para las
  notas (en la notación del músico, sin sonido) con `#` y `b` aparte que se pegan a la
  anterior, y "Modulación" (elige la tonalidad, preelegida la del tramo del cursor). Las
  blancas llevan siempre su nombre natural; las negras, el de la ortografía de la
  tonalidad del tramo donde está el cursor (DO# en RE, REb en LAb, las de banda en DO),
  así que cambian al pasar una modulación: el editor repinta en cada `cursorActivity`.
  Marfil y negro en todos los temas, como el piano de las herramientas. Insertan donde está el cursor de CodeMirror
  (`getCodemirrorInstance`, callback estable) sin quitarle el foco (`mousedown`
  con `preventDefault`); la lógica es pura, en `utils/insertarEnEditor.js`.
  **Al guardar**, las notas se escriben en su forma única (`normalizarNotas`: "Re" →
  "RE", "Sib" → "SIb"), solo en las líneas de notas, y una cabecera escrita entera en
  mayúsculas pasa a mayúscula inicial (`normalizarCabeceras`, en `notation.js`:
  `## SOLO` → `## Solo`, `## CORO [SIm]` → `## Coro [SIm]`; las que ya mezclan y las
  de letras sueltas como `## A B` no se tocan). En "Solo letra", solo las cabeceras. El 1-10-2026 se pasó lo mismo por
  las 120 canciones ya guardadas (y las cabeceras en mayúsculas, `## SOLO` → `## Solo`):
  las copias de antes están en `copias/`, que git ignora (el repositorio es público).
- **Desde MuseScore** (editor, pestañas de notas, `components/cancion/ImportarMuseScore.jsx`):
  abre un MusicXML exportado de MuseScore (`.mxl` o `.musicxml`; el `.mscz` no lo lee nada
  fuera de MuseScore y se rechaza explicando cómo exportar), deja elegir la parte
  (preelegida por su nombre con `interpretarParte`, `utils/parteSugerida.js`) y escribe sus
  notas en la pestaña, **sin guardar**. La lectura es pura, en
  `packages/core/src/music/musicxml.js` (`leerMusicXml`, `parteATexto`): una línea por
  sistema de MuseScore (o cada 4 compases), `## Título` por cada marca de ensayo o texto de
  sección, `## [KEY]` donde cambia la armadura, la letra encima con cada nota bajo su
  sílaba, y todo pasado a la referencia de la trompeta en Sib con el `<transpose>` de la
  parte (y la ortografía de la tonalidad de destino). Solo la voz 1 del pentagrama 1; de un
  acorde, la primera nota; las ligadas no se repiten. El `.mxl` (un zip) lo abre
  `lib/abrirMusicXml.js` con fflate, cargado al usarlo; `Blob.arrayBuffer` no está en los
  Safari anteriores al 14 ni en jsdom, de ahí el FileReader. Si es la voz principal, pone
  la tonalidad de la canción; título y autor, solo si están vacíos.
- Los títulos de sección se ven **como se escribieron**: `.song-section-title` ya no
  lleva `text-transform: uppercase`.
- `SimpleMDE` (`react-simplemde-editor`) necesita `options` **estables**:
  una constante fuera del componente o `useMemo`. Si cambian de identidad
  rehace el editor, y como cada tecla provoca un render, se perdía el foco al
  escribir. Lo vigila un test de `SongEditor.test.jsx`.
- La notación (DO-RE-MI / C-D-E) es **del perfil** (`defaultNotationSystem`)
  y la usan todas las vistas que muestran notas, con `useNotacionPreferida`:
  arranca con una copia en el dispositivo (sin parpadeo y sin red), la del
  perfil manda al llegar, y cambiarla desde un interruptor de la vista la
  guarda en el perfil. Los invitados de una sesión en vivo solo guardan la
  copia local. Si una vista guarda la notación por otro camino, que llame a
  `recordarNotacionEnDispositivo` o la siguiente vista enseñará un instante
  la vieja. Las instancias del hook abiertas a la vez se avisan entre sí.
  Las tonalidades también se **muestran** en la notación elegida
  (`nombrarTonalidad`: "SIm" → "Bm"), pero se guardan y se comparan siempre en
  latina: pasa solo el texto por `nombrarTonalidad`, nunca el valor.
- Datos de fuera ("Buscar datos" en el editor): la red va en
  `packages/api/src/services/datosCanciones.js` (MusicBrainz, iTunes y GetSongBPM,
  las tres desde el navegador) y la traducción y las cuentas en
  `packages/core/src/music/datosCancion.js`. Nada se aplica solo: el músico elige
  grabación y tempo y marca cada dato. **GetSongBPM exige el enlace visible a su
  web**, y su comprobador lee el HTML sin JavaScript: el enlace está en el pie y en
  un `<noscript>` de `index.html`, y un test vigila los dos. La clave va en
  `VITE_GETSONGBPM_API_KEY` (`.env` local y variables de entorno de Netlify).
- Alineación del texto de las canciones (izquierda, centro, derecha): botones
  junto al tamaño de letra en la canción, la lista y la sesión en vivo, con
  `useAlineacionTexto` (del dispositivo). Arranca **centrado** porque
  `.song-section-modern` ya centraba; por eso las tres alineaciones llevan su
  regla explícita en `_song-viewer.css`, o la izquierda no haría nada.
- `Metronome.jsx` y `Tuner.jsx` cargan las preferencias y **solo entonces** montan
  el cuerpo que llama a `useMetronome` / `useTuner`, porque esos hooks toman sus
  valores iniciales con `useState`. Antes arrancaban siempre con los valores por
  defecto (120 BPM; 440 Hz y trompeta) y los guardaban encima de los del usuario.
  Si añades otra herramienta con preferencias, sigue el mismo patrón.
  `useMetronome` **no guarda al montar**, solo cuando algo cambia: abierto desde
  una canción, guardaba el tempo de la canción como el preferido del músico.
- Para comparar tonalidades usa `mismaTonalidad` / `identificarTonalidad`
  (`transposition.js`), no el texto: "RE#m" y "MIbm" son la misma, y "RE" y
  "REm" no. El filtro de tonalidad del Dashboard se apoya en eso.
- **Buscar canciones** es una sola función para toda la app (`busqueda.js` en core:
  `buscarCanciones`, `puntuarCancion`): sin tildes, por título, "Versión de", álbum,
  tipo, tonalidad (en C-D-E también) o un verso de la letra (desde 4 letras: los
  nombres de nota están dentro de cualquier palabra). Puntúa para poner primero lo más
  probable: título igual, que empiece así, una palabra del título, el artista... El
  Dashboard filtra con ella; el editor de listas la usa en "Añadir canciones"
  (`components/listas/SelectorDeCanciones.jsx`), donde **Enter** añade la primera que
  no esté ya en la lista y vacía el buscador, para armar una lista sin soltar el
  teclado. Antes era el repertorio entero y había que bajar hasta cada canción.
- **Reordenar canciones arrastrando** (editor de listas, `@hello-pangea/dnd`): la fila
  arrastrada va con `position: fixed` y su sitio en la pantalla. Dos cosas la mandaban
  abajo a la derecha: un `position: relative` en línea encima del estilo de la librería
  (ahora `utils/estiloCancionArrastrable.js` no toca nada mientras se arrastra) y el
  `backdrop-filter` de la tarjeta, que hace que `fixed` se mida desde ella. Ningún
  antepasado de la lista puede llevar `transform`, `filter` ni `backdrop-filter`.
- La lista que el director manda por WhatsApp se interpreta en
  `packages/core/src/music/setlist.js`. Las líneas sueltas tipo "Mi m" son la tonalidad
  del bloque, no canciones; y el director suele nombrar la canción por un fragmento de la
  letra, no por el título. El emparejador puntúa varias señales y se queda con la mejor.
  Las líneas con asterisco (`*Intro`, `*Lentas`) son **bloques**, no canciones. Lo que va
  entre paréntesis se prueba por separado ("(yo tengo gozo)" puede ser el título bueno y
  "(Coalo)" ruido); si coincide con el "Versión de" de la canción ("Coalo" → Coalo
  Zamorano) desempata entre dos con el mismo título, sin subir la puntuación.
- **El metrónomo** (`metronomeEngine.js` en core): cada subdivisión es un **patrón** de
  dónde suena cada click dentro del tiempo (`pattern`), así caben el saltillo
  (`[0, 3/4]`) y la galopa (`[0, 1/2, 3/4]`), no solo partes iguales. Cada click es
  'acento', 'pulso' o 'subdivision' (`nivelDelClick`); el acento es el tiempo que elige
  el músico (1 por defecto, **0 = sin acento**), guardado como `metronomeAcento`. Todo
  se cambia **sonando** (compás, acento, sonidos, tempos): el motor lo aplica desde el
  siguiente click. Tempo de **15 a 500** (`temposClasicos.js`, aparte del motor porque
  los tests de pantalla lo sustituyen entero), con el deslizador en escala logarítmica y
  el nombre clásico debajo del número (`tempoClasico`: tramos seguidos, sin solapes).
  Los compases compuestos van **como Soundcorset**: 6/8, 9/8 y 12/8 son 2, 3 y 4
  tiempos de negra con puntillo, el BPM los cuenta ("♩. =") y al elegirlos las negras
  pasan a tresillo; 7/8 son 7 corcheas ("♪ ="). Antes cada tiempo de x/8 duraba una
  negra con puntillo. Los clicks van ×2,2 con un limitador a la salida. Las figuras de las subdivisiones
  están dibujadas en SVG (`FiguraRitmica.jsx`). El Entrenador de tempo arranca el
  metrónomo si está parado, y se corta solo cuando el metrónomo **pasa** de sonar a
  parar (con "no suena" se cortaba al empezar).
- Herramientas flotantes (`components/herramientas/`): lista, afinador, metrónomo,
  círculo de quintas y piano en la lista, la sesión en vivo y la canción. Son paneles, **no
  modales**: no tapan ni bloquean el scroll. Cada uno va pegado a un lado y a una altura
  (se recuerdan por dispositivo), se arrastran por la cabecera y al soltar se pegan al
  lado más cercano; si pisan a otro, se aparta el otro (`colocarPaneles.js`, puro y con
  tests). Si la ventana encoge (girar la tablet), se vuelven a meter dentro. En un
  móvil sale uno cada vez, abajo, sin arrastre. El afinador y el metrónomo
  del panel son **versiones simplificadas** (`mini` en `Tuner.jsx` / `Metronome.jsx`, con
  el mismo motor y preferencias). El círculo de quintas es solo una imagen de referencia,
  sin interacción; la armadura de cada tonalidad va en un pentagrama en clave de sol
  (dos en las tres de abajo: el de sostenidos y el de bemoles), dibujado con trazos y no
  con caracteres, porque el de la clave no viene en todas las tablets. El **piano** (`Piano.jsx`) es el único anclado **abajo y centrado**
  (no se arrastra; los laterales se quedan encima de él): dos octavas (una en el
  móvil), suena mientras se mantiene la tecla y admite varios dedos. Suena con
  **grabaciones reales** (`lib/pianoMuestras.js`, archivos en `public/audio/`, créditos
  en `public/audio/LEEME.txt` y en el pie): piano Salamander (CC BY 3.0, 29 muestras de
  DO1 a DO8) o trompeta VSCO 2 CE (CC0, 10 muestras de FA3 a DO6; esa librería nombra
  las octavas una más abajo, ya corregido). Una muestra cada 3–4 semitonos y las teclas
  de en medio se afinan con `playbackRate`. Se descargan al elegir el instrumento la
  primera vez (mientras, suena un sintetizador) y el service worker las guarda para
  usarlas sin conexión (`runtimeCaching` en `vite.config.js`; no van en el precache).
  Con la trompeta, las teclas fuera de su registro se atenúan y no suenan.
  En la sesión en vivo, tocar una canción del panel mueve **solo** la
  pantalla de ese músico; el índice de arriba es el que mueve a la banda. Ahí el
  panel enseña la tonalidad **en la que lee ese músico** (la "Tú" de la tarjeta),
  no la de la banda.
- **El afinador** va en tres capas, y cada una arregla una causa de que "no se viera
  smooth" (medido con tonos sintéticos: antes 20 ms por cuadro en un PC, la mitad de las
  lecturas una octava abajo y otro tanto perdidas, y a escalones de ~16 cents):
  1. **Detección** (`pitchDetection.js`, `DetectorDeTono`): método de McLeod (NSDF) con
     la autocorrelación por FFT, el **primer** pico que llega al 93% del mayor (el
     periodo, no sus múltiplos) y parábola para afinar el pico. Ventana de 4096
     muestras (dos periodos del FA grave de la tuba); ~1 ms por cuadro.
  2. **Seguimiento** (`seguimientoTono.js`, puro y con el tiempo como argumento): una
     nota nueva tiene que repetirse 3 lecturas (un golpe de lengua o una octava suelta
     no mueven nada), se suaviza con un filtro "1 €" (firme quieta, rápida al
     corregir: parámetros elegidos por simulación, anotados en el archivo) y se
     **mantiene** 400 ms al cortarse el sonido. La nota y el "Afinado" tienen
     histéresis para no parpadear en la frontera (`notaConHisteresis`,
     `estadoAfinacion`).
  3. **Pantalla**: la aguja y la marca del panel se deslizan con `useValorSuave`, que
     escribe en el DOM en cada fotograma sin renders de React; el historial es un
     canvas con el eje X en tiempo, que corre a velocidad constante.
  Las notas se ven **como las lee el instrumento** que elija el músico ("Ver las notas
  como", por defecto el de su perfil) o en concierto: `semitonosAEscrito`
  (`instruments.js`) da lo que se escribe por encima de lo que suena, con la octava real
  (saxo tenor +14, barítono +21, guitarra +12); cuando no coinciden, sale también la de
  concierto ("· suena SIb3"). Antes había un interruptor "tono de concierto" que se
  guardaba y no se aplicaba. Los tonos de referencia van en esas mismas notas y **no
  necesitan el micrófono**: el engine se crea al primer uso (antes solo existía tras
  pulsar Iniciar, y sin eso el tono no sonaba): las doce notas una vez, las alteradas
  oscuras como teclas negras, y la octava aparte (recordada en el dispositivo). El modo
  cuerdas se quitó.
  **Escucha sin pulsar nada** (`useTuner`): al abrirse (página o panel flotante) arranca
  solo si el micrófono **ya** tiene permiso (`utils/permisoMicrofono.js`; con 'prompt'
  el aviso saltaría sin pedirlo, así que queda el botón). Con la página oculta (otra
  pestaña, pantalla apagada) **suelta el micrófono** (`liberarMicrofono` del engine: se
  apaga el indicador del sistema) y al volver escucha otra vez, salvo que se detuviera a
  mano. Si el navegador deja el audio en pausa (se abrió recargando, sin ningún toque),
  sale "Toca la pantalla para empezar a escuchar" y el primer toque lo reanuda. En
  iPhone, con el micrófono abierto el metrónomo y el piano pueden sonar más bajo: es
  cosa del sistema.
  Los tests (`afinadorDeteccion.test.js`) usan señales sintéticas con armónicos y
  están validados con mutaciones. Para verlo sin micrófono, en la consola antes de
  pulsar Iniciar: sustituir `navigator.mediaDevices.getUserMedia` por una función que
  devuelva el `stream` de un `createMediaStreamDestination` alimentado por un
  oscilador `sawtooth` (y `navigator.permissions` por uno que diga 'granted' para ver el
  arranque solo). El panel del navegador de Claude cuenta como página oculta cuando no
  está a la vista: ahí el afinador se para solo, y es lo correcto.
- **Tablet en vertical no es un móvil.** La banda usa sobre todo tablets (iPad de 768 px,
  Samsung de 800). Lo que apila de uno en uno (una canción por fila, botones en columna,
  datos en tarjetas sueltas) va con `@media (max-width: 575.98px)`, no con 768: con 768
  la tablet en vertical recibía el diseño de teléfono y en la canción la música empezaba
  casi dos pantallas más abajo. En 768 solo se ajustan tamaños. Entre 768 y 991 px el
  `.container` ocupa el ancho (`_bootstrap-theme.css`): Bootstrap lo dejaba en 720, y en
  una Tab S8 Ultra en vertical (~924 px) sobraban más de 100 px a cada lado. Las
  acciones rápidas del Dashboard van 4 por fila o 2×2, nunca `auto-fit` (salían 3 y una
  sola). El menú va desplegado
  desde 768 px (`navbar-expand-md`; la hamburguesa, solo en el móvil) y entre 768 y
  1399 px enseña solo los íconos: con la cuenta abierta son seis enlaces y con sus
  nombres solo caben en el contenedor de 1320 px (si no, se partían o aplastaban el
  logo, que lleva `white-space: nowrap` y no se encoge). Por debajo de 992, del usuario
  solo las iniciales.
- **Textos de la interfaz en español normal**: mayúscula solo al principio ("Mis listas",
  "Nueva canción", "Sistema de notación"), no en cada palabra. Los nombres propios
  (Dashboard, NoteSheet, Hz) se quedan igual.
- **Fechas** (`utils/fechas.js`): la de una lista es un día, guardado como medianoche UTC,
  así que se lee y se enseña en UTC (`formatearDiaLista`, `diaParaInput`); en hora local
  en Honduras salía el día anterior. `hoyParaInput` da el hoy del reloj del músico (con
  `toISOString` era mañana a partir de las 18:00). Todas las fechas, en `es-ES`.
- **La portada** (`/home`, `pages/Home.jsx`) es para músicos de **otras iglesias**: lo
  primero es lo que la distingue, cada instrumento lee su parte en su tonalidad, y se
  enseña con el motor de verdad (`components/home/DemoInstrumentos.jsx`: un trozo de
  «Grande es el Señor» del repertorio, solo notas, pasado por `renderSongContent` para
  trompeta, saxo alto, corno y flauta). Después, el domingo en tres pasos (numerados
  porque son una secuencia) y lo que hay en el atril. Sin ejemplos en inglés ni cifras de
  plantilla ("12+ · ∞ · 100%"): `Home.test.jsx` lo vigila.
- **Navegación con teclado** (`components/NavegacionAccesible.jsx`): el primer Tab lleva a
  "Saltar al contenido" (`#contenido`, el `<main>`), y al cambiar de pantalla el foco pasa
  al contenido; si no, se quedaba en el enlace del menú. Compara con la ruta anterior y
  no con "la primera vez": en desarrollo React monta los efectos dos veces.
- **El Dashboard pinta por tandas**: 24 canciones y el resto al acercarse al final
  (`IntersectionObserver`; sin él, todas). Crear las 120 tarjetas de golpe eran ~100 ms
  de pantalla trabada en un PC. Buscar y filtrar miran todas. Al cambiar la búsqueda, el
  filtro o el orden se vuelve a la primera tanda **durante el render**, no en un
  `useEffect`: el efecto llegaba después del aviso del observador (con 1200 px de margen
  el centinela suele estar ya a la vista), pisaba su tanda y la lista se quedaba en 24. Las tarjetas llevan
  `content-visibility: auto`, y la rejilla ya no anima cada tarjeta al entrar.
- **Toda vista tiene un acceso**: `rutasAccesibles.test.js` comprueba que cada ruta fija
  de `App.jsx` tiene un enlace en algún sitio. `/live` (entrar con el código) está en el
  menú ("En vivo") y en la portada, para quien no tiene cuenta.
- El tema guardado se pone en `index.html` antes de cargar la app; si no, cada carga
  enseñaba un instante el tema por defecto (azul marino).
- Offline: Firestore usa `persistentLocalCache` y la app es una PWA instalable
  (`vite-plugin-pwa`). El service worker **no** debe interceptar Firebase: Firestore ya
  tiene su caché y la autenticación necesita red. El service worker lo registra la app
  (`lib/registrarServiceWorker.js`, `injectRegister: false`), con un catch: el script que
  inyectaba el plugin no gestionaba el rechazo, y un WebView de Android que no admitía el
  registro dejó un error sin gestionar en Sentry. No se usa `registerSW` de
  `virtual:pwa-register`: con `autoUpdate` recarga la página al activarse una versión
  nueva, en mitad del culto.
- `packages/ui` sigue vacío a propósito (ver el comentario en su `index.js`)
- Spanish comments appear in some files
- En la interfaz, el formato de texto se llama **"Notas"** (no "Acordes"): el
  repertorio son notas de la melodía. En el código sigue siendo `format: "chords"`.
- Mobile app (React Native) is planned but not yet implemented

## Pendientes

Trabajo acordado que **todavía no está hecho**. Cada punto se aborda por
separado; lo que lleva una nota es porque ya se comprobó en el código y
ahorra volver a buscarlo.

### Datos

- **Marcar las modulaciones del repertorio.** Hecha la primera desde la app
  (Regocíjate oh moradora de Sión, LA → DO). Las marca la banda desde el editor, al
  auditar el repertorio canción por canción. Quedan las claras por sus notas:
  Regocíjate Sión (`## Ascenso [SIm]`), Venid aclamemos (`[FA#m]`), Yo me alegro en tu
  poder (`## Cambio [FA#m]`) y Mas tú, Jehová (`## Do# menor` → `## Modulación [DO#m]`).
  Cristo vive hoy: su "Ascenso" sigue en FA, no es modulación.

### Música

- **Algo parecido a chordify.net** y **traer datos de las canciones**
  (tonalidad original, tempo, duración, artista). Ya está pensado, sin
  implementar: el diseño, lo descartado y las preguntas para decidir están en
  **`PLAN-ACORDES-Y-DATOS.md`**. Lo que hay que saber antes de tocar nada:
  - Tunebat, songbpm, Cifra Club, LaCuerda y MultiTracks/Secuencias **no tienen
    API y sus términos prohíben el scraping** (o copiar). Los metadatos salen de
    MusicBrainz (CC0) y de iTunes; tonalidad y tempo, de GetSongBPM (exige un
    enlace visible a su web). Esas tres son las elegidas; a las demás solo se
    **enlaza** ("Ver en Cifra Club…"). Lo importado se **sugiere campo a
    campo**, nunca se aplica solo.
  - Las fuentes dan la tonalidad **en concierto**; `key` y `content` están en la
    referencia de la trompeta en Sib. Un importador que no suba 2 semitonos lo
    marca todo como discrepante.
  - La vista tipo Chordify es **para practicar, no para el escenario, y para
    guitarra y piano, no para los vientos**. Casi toda sale **sin
    reconocimiento automático**: YouTube embebido con marcas puestas a mano.
    **Bajar el audio de YouTube está prohibido** por sus términos.
  - **Hecho el paso 1**: `tempo` y `compas` de la canción (el metrónomo arranca con
    ellos), "Buscar datos" en el editor, el recuadro "Datos de la grabación
    original" en el visor y los enlaces "Ver en…". Sigue el paso 2 (YouTube para
    practicar).
### Acordes: el sitio ya está, falta el contenido

Las canciones ya pueden llevar su hoja de acordes (`acordes`, ver Modelo de datos),
que escribe la banda de oído en concierto. Pero **ninguna de las 118 canciones del
repertorio tiene todavía**: su `content` son líneas de notas sueltas ("Re# Mi Fa#
Sol# La# Si"), la melodía del viento. Queda escribirlos, canción por canción.
