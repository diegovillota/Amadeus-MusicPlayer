const fs = require('node:fs/promises'),
  path = require('node:path');
class ArtistProfiles {
  constructor(root) {
    this.file = path.join(root, 'artists.json');
    this.cache = {};
    this.queue = Promise.resolve();
    this.ready = fs
      .readFile(this.file, 'utf8')
      .then((s) => (this.cache = JSON.parse(s)))
      .catch(() => {});
  }
  get(names, online) {
    const task = this.queue
      .catch(() => {})
      .then(async () => {
        await this.ready;
        const unique = [...new Set(names)]
            .filter((n) => typeof n === 'string' && n.length < 200)
            .slice(0, 50),
          result = {};
        for (const name of unique) result[name] = this.cache[name] || {};
        if (!online) return result;
        const pending = unique.filter(
          (name) =>
            name !== 'Artista desconocido' &&
            (!this.cache[name] ||
              Date.now() - Date.parse(this.cache[name].checkedAt) >
                (this.cache[name].image ? 30 : 1) * 86400000),
        );
        let cursor = 0,
          changed = false;
        const worker = async () => {
          while (cursor < pending.length) {
            const name = pending[cursor++];
            let failed = false;
            for (const lang of ['es', 'en']) {
              try {
                const response = await fetch(
                  'https://' +
                    lang +
                    '.wikipedia.org/api/rest_v1/page/summary/' +
                    encodeURIComponent(name.replace(/ /g, '_')),
                  {
                    headers: { 'User-Agent': 'Amadeus/0.5 (local music player)' },
                    signal: AbortSignal.timeout(7000),
                  },
                );
                if (response.status === 404) continue;
                if (!response.ok) throw Error('Wikipedia ' + response.status);
                const data = await response.json(),
                  image = data.thumbnail?.source;
                if (
                  image &&
                  data.type !== 'disambiguation' &&
                  ['upload.wikimedia.org', 'thumb.wikimedia.org'].includes(new URL(image).hostname)
                ) {
                  result[name] = {
                    image,
                    source: data.content_urls?.desktop?.page,
                    checkedAt: new Date().toISOString(),
                  };
                  this.cache[name] = result[name];
                  changed = true;
                  break;
                }
              } catch {
                failed = true;
              }
            }
            if (!result[name]?.image) {
              result[name] = { checkedAt: new Date().toISOString(), unavailable: failed };
              if (!failed) {
                this.cache[name] = result[name];
                changed = true;
              }
            }
          }
        };
        await Promise.all([worker(), worker()]);
        if (changed) {
          await fs.writeFile(this.file + '.tmp', JSON.stringify(this.cache));
          await fs.rename(this.file + '.tmp', this.file);
        }
        return result;
      });
    this.queue = task;
    return task;
  }
}
module.exports = ArtistProfiles;
