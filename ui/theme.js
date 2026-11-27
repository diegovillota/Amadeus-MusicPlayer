(function (root, factory) {
  const value = factory();
  if (typeof module === 'object' && module.exports) module.exports = value;
  else root.AmadeusTheme = value;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const defaults = { background: '#080808', panel: '#101010', text: '#bcbcbc', accent: '#adc0c7' };
  const presets = {
    dark: defaults,
    light: { background: '#eef0f2', panel: '#fafbfc', text: '#28323b', accent: '#395e75' },
  };
  const color = (x, fallback) => (/^#[0-9a-f]{6}$/i.test(x || '') ? x.toLowerCase() : fallback);
  function normalize(input = {}) {
    const mode = ['dark', 'light', 'custom'].includes(input.theme) ? input.theme : 'dark',
      raw = input.customTheme || {},
      custom = {};
    for (const k of Object.keys(defaults)) custom[k] = color(raw[k], defaults[k]);
    return { theme: mode, customTheme: custom };
  }
  function rgb(hex) {
    return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  }
  function mix(a, b, amount) {
    return (
      '#' +
      rgb(a)
        .map((v, i) =>
          Math.round(v * (1 - amount) + rgb(b)[i] * amount)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    );
  }
  function brightness(c) {
    const v = rgb(c).map((x) => {
      x /= 255;
      return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
    });
    return v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722;
  }
  function palette(input) {
    const normalized = normalize(input),
      p = normalized.theme === 'custom' ? normalized.customTheme : presets[normalized.theme],
      light = brightness(p.background) > 0.4,
      target = light ? '#000000' : '#ffffff';
    return {
      bg: p.background,
      panel: p.panel,
      surface: mix(p.panel, target, 0.025),
      raised: mix(p.panel, target, 0.055),
      line: mix(p.panel, p.text, 0.17),
      text: p.text,
      heading: mix(p.text, target, 0.4),
      muted: mix(p.panel, p.text, 0.65),
      faint: mix(p.panel, p.text, 0.43),
      accent: p.accent,
      selected: mix(p.panel, p.accent, 0.18),
      hover: mix(p.panel, p.text, 0.07),
      cover: mix(p.panel, p.accent, 0.08),
      spectrumDim: mix(p.background, p.accent, 0.5),
      spectrumBright: mix(p.accent, target, 0.25),
      buttonText: brightness(p.accent) > 0.4 ? '#101416' : '#ffffff',
      scheme: light ? 'light' : 'dark',
    };
  }
  return { normalize, palette, defaults, brightness };
});
