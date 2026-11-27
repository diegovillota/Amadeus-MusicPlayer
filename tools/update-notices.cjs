const fs = require('fs'),
  path = require('path');
const root = path.resolve(__dirname, '..'),
  lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'))),
  rows = [];
for (const [location, item] of Object.entries(lock.packages)) {
  if (!location || item.dev) continue;
  const file = path.join(root, location, 'package.json');
  if (!fs.existsSync(file)) continue;
  const p = JSON.parse(fs.readFileSync(file));
  rows.push(
    '| ' +
      p.name +
      ' | ' +
      p.version +
      ' | ' +
      (typeof p.license === 'string'
        ? p.license
        : JSON.stringify(p.license || 'Consultar paquete')) +
      ' |',
  );
}
const lines = [
  '# Dependencias de terceros',
  '',
  'Generado con `node tools/update-notices.cjs`. Estas licencias pertenecen a las dependencias, no al código original de Amadeus.',
  '',
  '## Dependencias de producción',
  '',
  '| Paquete | Versión | Licencia declarada |',
  '| --- | --- | --- |',
  ...rows.sort(),
  '',
  '## Motor y herramientas',
  '',
  'Electron incorpora componentes con licencias diferentes. La distribución conserva los avisos LICENSE y LICENSES.chromium.html suministrados por Electron. Fuente: https://github.com/electron/electron.',
  '',
  'electron-builder y NSIS se usan para empaquetar; sus archivos de licencia permanecen en las distribuciones oficiales y los paquetes de desarrollo. La lista completa de dependencias está fijada en package-lock.json.',
  '',
  '## Proveedores y contenidos',
  '',
  'MusicBrainz: https://musicbrainz.org/doc/MusicBrainz_API',
  'LRCLIB: https://lrclib.net/docs',
  'Wikipedia/Wikimedia: https://www.wikimedia.org/',
  '',
  'Las letras, biografías y fotos conservan los derechos y términos de sus proveedores. Los enlaces de fuente se muestran en la interfaz. Estos contenidos y las bibliotecas de los usuarios no se distribuyen en el repositorio.',
  '',
];
fs.writeFileSync(path.join(root, 'docs/THIRD-PARTY.md'), lines.join('\n'));
