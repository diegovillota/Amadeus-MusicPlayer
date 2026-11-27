const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path'),
  Storage = require('../desktop/storage.cjs');
test('migración por streaming deduplica portadas y cambiar paneles no reescribe biblioteca', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amadeus-storage-'));
  try {
    const cover = 'data:image/png;base64,' + Buffer.alloc(600000, 3).toString('base64');
    await fs.writeFile(
      path.join(root, 'library.json'),
      JSON.stringify({
        tracks: Array.from({ length: 12 }, (_, i) => ({
          id: String(i),
          cover,
          title: 'Pista ' + i,
        })),
        settings: { leftVisible: true },
      }),
    );
    const storage = new Storage(root),
      state = await storage.load({ theme: 'dark' });
    assert.equal(state.tracks.length, 12);
    assert.equal((await fs.readdir(path.join(root, 'covers'))).length, 1);
    assert.ok(state.tracks.every((t) => t.cover.startsWith('amadeus://cover/')));
    assert.ok((await fs.stat(storage.db)).size < 10000);
    const before = await fs.readFile(storage.db);
    await storage.saveSettings({ ...state.settings, leftVisible: false });
    assert.deepEqual(await fs.readFile(storage.db), before);
    assert.ok((await fs.stat(storage.preferences)).size < 1000);
    assert.equal((await storage.load({})).settings.leftVisible, false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
