# Amadeus

Amadeus es un reproductor de música local para Windows 10/11 de 64 bits, construido con Electron. La música permanece en tus carpetas; la aplicación lee sus metadatos y portadas.

## Instalacion

El instalador de Windows permite elegir la carpeta de instalación, acceso en el escritorio y menú Inicio. No requiere Node.js en el equipo del usuario. La desinstalación conserva los datos de la biblioteca y no elimina tus canciones.

## Funciones

- Biblioteca completa, álbumes, artistas, favoritos y playlists.
- Miniaturas de portada, búsqueda y filtrado de pistas.
- Lectura de etiquetas locales
- Letras y biografías, fotos de artistas con atribución y caché.
- Espectro de audio, onda completa de la canción y crossfade
- Reproductor pantalla completa y paneles laterales ajustables. El panel central permanece visible en el modo normal.
- Menú de clic derecho y enlaces al artista y álbum.
- Temas oscuro, claro y personalizado.

## Desarrollo

Requiere Windows x64 y Node.js 24. Desde la raíz del repositorio:

```sh
npm ci
npm start
```

Comprueba el proyecto y genera el instalador:

```sh
npm run format:check
npm test
npm run dist:win
```

El instalador se escribe en `release/`. El archivo `package-lock.json` fija las dependencias. El flujo `.github/workflows/windows.yml` ejecuta las pruebas y genera el instalador en Windows.

## Datos y privacidad

Los datos se guardan en `%APPDATA%/Amadeus`, fuera del repositorio y de la carpeta de instalación. Ajustes, biblioteca, portadas y fotos se almacenan por separado.

Las consultas externas pueden desactivarse en Ajustes. MusicBrainz y LRCLIB reciben títulos, artistas y datos de las etiquetas; Wikipedia recibe los nombres de artistas. No se suben archivos de audio. Las respuestas externas pueden fallar o ser ambiguas.

La forma de onda se omite cuando el archivo supera 100 MiB o su audio decodificado estimado supera 256 MiB. La reproducción continúa.

## Organización de archivos

Permite elegir una carpeta y detectar sus cambios. La importación añade canciones y marca los archivos ausentes; no borra los originales ni modifica sus etiquetas.

«Crear copia organizada» muestra un plan y copia la colección a `Artista/Álbum/Pista`. Conserva los originales y omite destinos existentes. Los datos que no puedan inferirse con seguridad permanecen sin identificar.

## Estructura

- `desktop/`: ventana, bandeja, almacenamiento, lectura de archivos y proveedores.
- `ui/`: interfaz y audio.
- `tests/`: pruebas automatizadas.
- `tools/`: iconos y página personalizada del instalador.
- `docs/`: publicación, dependencias y decisiones de licencia.
