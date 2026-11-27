const { test } = require('node:test'),
  assert = require('node:assert/strict'),
  theme = require('../ui/theme.js');
test('los temas claro y oscuro tienen esquemas y contraste de texto coherentes', () => {
  const dark = theme.palette({ theme: 'dark' }),
    light = theme.palette({ theme: 'light' });
  assert.equal(dark.scheme, 'dark');
  assert.equal(light.scheme, 'light');
  assert.ok(theme.brightness(dark.text) > theme.brightness(dark.bg));
  assert.ok(theme.brightness(light.text) < theme.brightness(light.bg));
});
test('el tema personalizado conserva colores válidos y rechaza valores ajenos a colores', () => {
  const p = theme.normalize({
    theme: 'custom',
    customTheme: {
      background: '#123456',
      panel: 'red;display:none',
      text: '#ABCDEF',
      accent: '#123',
    },
  });
  assert.deepEqual(p, {
    theme: 'custom',
    customTheme: { background: '#123456', panel: '#101010', text: '#abcdef', accent: '#adc0c7' },
  });
});
test('cambiar de preajuste conserva la paleta personal y restaura temas desconocidos', () => {
  const p = theme.normalize({ theme: 'light', customTheme: { accent: '#00aabb' } });
  assert.equal(p.customTheme.accent, '#00aabb');
  assert.equal(theme.normalize({ theme: 'unexpected' }).theme, 'dark');
  assert.equal(
    theme.palette({ theme: 'custom', customTheme: { background: '#ffffff', accent: '#001122' } })
      .buttonText,
    '#ffffff',
  );
});
