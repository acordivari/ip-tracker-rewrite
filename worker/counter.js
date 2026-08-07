import { DurableObject } from 'cloudflare:workers';

// A single Durable Object instance owns the crawl tallies.
//
// A Durable Object rather than KV because crawlers arrive in bursts: a dozen
// requests in the same second all incrementing the same key. KV is eventually
// consistent and rate-limits writes to a key, so concurrent increments would be
// silently lost — which is fatal for something whose entire job is to be a
// correct count. A DO serialises calls to one instance, so increments can't race.
//
// Deliberately absent: IP addresses. We store the *verdict* of the IP check and
// throw the address away. Logging visitor IPs on a site about the privacy cost
// of IP logging would be a poor look.

const RECENT_KEPT = 100; // rows retained
const RECENT_SHOWN = 25; // rows returned to the UI

export class AgentCounter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);

    // blockConcurrencyWhile defers every RPC call until the schema exists, so
    // no request can observe a half-initialised database.
    ctx.blockConcurrencyWhile(async () => {
      ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS totals (
          bot_id    TEXT PRIMARY KEY,
          count     INTEGER NOT NULL DEFAULT 0,
          verified  INTEGER NOT NULL DEFAULT 0,
          spoofed   INTEGER NOT NULL DEFAULT 0,
          last_seen TEXT
        );
        CREATE TABLE IF NOT EXISTS hits (
          id     INTEGER PRIMARY KEY AUTOINCREMENT,
          bot_id TEXT NOT NULL,
          status TEXT NOT NULL,
          path   TEXT NOT NULL,
          at     TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS meta (
          key   TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `);
    });
  }

  // `status` is one of verified | spoofed | unverified, from verify.js.
  record({ botId, status, path, at }) {
    const sql = this.ctx.storage.sql;

    sql.exec(
      `INSERT INTO totals (bot_id, count, verified, spoofed, last_seen)
       VALUES (?, 1, ?, ?, ?)
       ON CONFLICT(bot_id) DO UPDATE SET
         count     = count + 1,
         verified  = verified + excluded.verified,
         spoofed   = spoofed + excluded.spoofed,
         last_seen = excluded.last_seen`,
      botId,
      status === 'verified' ? 1 : 0,
      status === 'spoofed' ? 1 : 0,
      at
    );

    sql.exec(
      `INSERT INTO hits (bot_id, status, path, at) VALUES (?, ?, ?, ?)`,
      botId,
      status,
      path,
      at
    );

    // Keep the recent-activity log bounded; lifetime counts live in `totals`.
    sql.exec(
      `DELETE FROM hits WHERE id <= (SELECT MAX(id) FROM hits) - ?`,
      RECENT_KEPT
    );

    sql.exec(
      `INSERT INTO meta (key, value) VALUES ('since', ?)
       ON CONFLICT(key) DO NOTHING`,
      at
    );
  }

  // Returns raw rows. Naming and vendor metadata are joined on in the Worker so
  // that editing the agent registry never requires migrating stored data.
  stats() {
    const sql = this.ctx.storage.sql;

    return {
      totals: sql.exec(`SELECT * FROM totals ORDER BY count DESC`).toArray(),
      recent: sql
        .exec(
          `SELECT bot_id, status, path, at FROM hits
           ORDER BY id DESC LIMIT ?`,
          RECENT_SHOWN
        )
        .toArray(),
      since:
        sql.exec(`SELECT value FROM meta WHERE key = 'since'`).toArray()[0]
          ?.value ?? null,
    };
  }
}
