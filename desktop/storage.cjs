const fs = require('node:fs/promises'),
  path = require('node:path'),
  crypto = require('node:crypto');
class Storage {
  constructor(root) {
    this.root = root;
    this.db = path.join(root, 'library.json');
    this.preferences = path.join(root, 'settings.json');
    this.queue = Promise.resolve();
  }
  async artwork(track) {
    if (!track.cover?.startsWith('data:')) return track;
    const match = /^data:([^;]+);base64,(.+)$/s.exec(track.cover);
    if (!match) {
      delete track.cover;
      return track;
    }
    const data = Buffer.from(match[2], 'base64'),
      id = crypto.createHash('sha256').update(data).digest('hex');
    const ext = match[1] === 'image/png' ? 'png' : match[1] === 'image/webp' ? 'webp' : 'jpg';
    await fs.mkdir(path.join(this.root, 'covers'), { recursive: true });
    try {
      await fs.writeFile(path.join(this.root, 'covers', id + '.' + ext), data, { flag: 'wx' });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    track.cover = 'amadeus://cover/' + id + '.' + ext;
    return track;
  }
  async load(defaults) {
    await fs.mkdir(this.root, { recursive: true });
    let value = { tracks: [], playlists: [], settings: defaults },
      legacy = false;
    try {
      const stat = await fs.stat(this.db);
      if (stat.size > 8 * 1048576) {
        const { default: chain } = await import('stream-chain');
        const { parser } = await import('stream-json');
        const { pick } = await import('stream-json/filters/pick.js');
        const { streamArray } = await import('stream-json/streamers/stream-array.js');
        const { streamValues } = await import('stream-json/streamers/stream-values.js');
        const native = require('node:fs');
        for await (const item of chain([
          native.createReadStream(this.db),
          parser(),
          pick({ filter: 'tracks' }),
          streamArray(),
        ]))
          value.tracks.push(await this.artwork(item.value));
        for await (const item of chain([
          native.createReadStream(this.db),
          parser(),
          pick({ filter: 'settings' }),
          streamValues(),
        ]))
          value.settings = { ...defaults, ...item.value };
        legacy = true;
      } else {
        value = { ...value, ...JSON.parse(await fs.readFile(this.db, 'utf8')) };
        value.settings = { ...defaults, ...value.settings };
        for (const t of value.tracks) {
          if (t.cover?.startsWith('data:')) legacy = true;
          await this.artwork(t);
        }
      }
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    try {
      value.settings = {
        ...value.settings,
        ...JSON.parse(await fs.readFile(this.preferences, 'utf8')),
      };
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
    }
    if (legacy) {
      await fs
        .copyFile(
          this.db,
          this.db + '.before-cover-migration.bak',
          require('node:fs').constants.COPYFILE_EXCL,
        )
        .catch((e) => {
          if (e.code !== 'EEXIST') throw e;
        });
      await this.saveLibrary(value);
      await this.saveSettings(value.settings);
    }
    return value;
  }
  write(file, value) {
    const json = JSON.stringify(value);
    this.queue = this.queue
      .catch(() => {})
      .then(async () => {
        await fs.writeFile(file + '.tmp', json);
        await fs.rename(file + '.tmp', file);
      });
    return this.queue;
  }
  saveLibrary(state) {
    return this.write(this.db, {
      version: 4,
      tracks: state.tracks,
      playlists: state.playlists || [],
    });
  }
  saveSettings(settings) {
    return this.write(this.preferences, settings);
  }
}
module.exports = Storage;
