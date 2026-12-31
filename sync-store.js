// Holds each person's encrypted saves in one SQLite file.
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export function openStore(dir, maxBytes = 500e6) {
  if (dir !== ':memory:') mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(dir === ':memory:' ? dir : path.join(dir, 'magpie.db'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS box (id TEXT PRIMARY KEY, version INTEGER NOT NULL, body BLOB NOT NULL, updated INTEGER NOT NULL)`);
  const q = {
    get: db.prepare('SELECT version, body FROM box WHERE id=?'),
    size: db.prepare('SELECT COALESCE(SUM(LENGTH(body)),0) AS n FROM box WHERE id<>?'),
    add: db.prepare('INSERT INTO box (id,version,body,updated) VALUES (?,1,?,?) ON CONFLICT DO NOTHING'),
    set: db.prepare('UPDATE box SET version=version+1, body=?, updated=? WHERE id=? AND version=?'),
    del: db.prepare('DELETE FROM box WHERE id=?'),
  };
  // Addresses are hashed, so a leaked database can't be used to overwrite anyone's saves.
  const row = (id) => createHash('sha256').update(id).digest('hex');
  return {
    get: (id) => q.get.get(row(id)) || null,
    /** Returns the new version, 0 if another device saved first, or -1 if the server is full. */
    put(id, body, version) {
      const key = row(id);
      if (q.size.get(key).n + body.length > maxBytes) return -1;
      const done = version ? q.set.run(body, Date.now(), key, version) : q.add.run(key, body, Date.now());
      return done.changes ? version + 1 : 0;
    },
    remove: (id) => q.del.run(row(id)).changes > 0,
    close: () => db.close(),
  };
}
