const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const { Client } = require('pg');

const state = {
  db: null,
  pgClient: null,
  useSupabaseDb: Boolean(process.env.SUPABASE_DATABASE_URL || process.env.DATABASE_URL),
};

function openDbWithRetry(filePath, flags, maxAttempts = 10, delayBaseMs = 200) {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    function attemptOpen() {
      attempts += 1;
      const candidate = new sqlite3.Database(filePath, flags, (err) => {
        if (!err) return resolve(candidate);
        if (err && (err.code === 'SQLITE_BUSY' || err.errno === 5) && attempts < maxAttempts) {
          const backoff = delayBaseMs * attempts;
          console.log(`Database locked; retrying in ${backoff}ms (attempt ${attempts}/${maxAttempts})`);
          setTimeout(attemptOpen, backoff);
        } else {
          return reject(err);
        }
      });
    }
    attemptOpen();
  });
}

function convertSqlitePlaceholders(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

function convertSqlForPostgres(sql) {
  let converted = sql;
  if (/INSERT OR IGNORE INTO/ig.test(converted)) {
    converted = converted.replace(/INSERT OR IGNORE INTO/ig, 'INSERT INTO');
    converted = `${converted} ON CONFLICT DO NOTHING`;
  }
  if (/^\s*INSERT\s+/i.test(converted) && !/\bRETURNING\b/i.test(converted)) {
    converted = `${converted} RETURNING id`;
  }
  return convertSqlitePlaceholders(converted);
}

function createPostgresClientConfig(connectionString) {
  const parsedUrl = new URL(connectionString);
  for (const option of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat']) {
    parsedUrl.searchParams.delete(option);
  }

  const ssl = { rejectUnauthorized: true };
  if (process.env.PGSSLROOTCERT) {
    ssl.ca = fs.readFileSync(path.resolve(process.env.PGSSLROOTCERT), 'utf8');
  }

  return { connectionString: parsedUrl.toString(), ssl };
}

function openPostgresDb(connectionString) {
  return new Promise(async (resolve, reject) => {
    try {
      state.pgClient = new Client(createPostgresClientConfig(connectionString));
      await state.pgClient.connect();

      const wrapper = {
        run(sql, params, callback) {
          if (typeof params === 'function') {
            callback = params;
            params = [];
          }
          const convertedSql = convertSqlForPostgres(sql);
          state.pgClient.query(convertedSql, params || [])
            .then(result => {
              const resultObj = {
                lastID: result.rows && result.rows[0] ? result.rows[0].id || null : null,
                changes: result.rowCount,
              };
              callback(null, resultObj);
            })
            .catch(err => callback(err));
        },
        get(sql, params, callback) {
          if (typeof params === 'function') {
            callback = params;
            params = [];
          }
          const convertedSql = convertSqlForPostgres(sql);
          state.pgClient.query(convertedSql, params || [])
            .then(result => callback(null, result.rows[0] || null))
            .catch(err => callback(err));
        },
        all(sql, params, callback) {
          if (typeof params === 'function') {
            callback = params;
            params = [];
          }
          const convertedSql = convertSqlForPostgres(sql);
          state.pgClient.query(convertedSql, params || [])
            .then(result => callback(null, result.rows))
            .catch(err => callback(err));
        },
        close(callback) {
          if (state.pgClient) {
            state.pgClient.end().then(() => callback && callback()).catch(() => callback && callback());
          } else if (callback) callback();
        },
      };

      resolve(wrapper);
    } catch (err) {
      reject(err);
    }
  });
}

function getTableInfo(table, callback) {
  if (!state.useSupabaseDb) {
    return state.db.all(`PRAGMA table_info(${table})`, callback);
  }
  const sql = `SELECT column_name as name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`;
  return state.db.all(sql, [table], callback);
}

function getDatabase() {
  return state.db;
}

function getPgClient() {
  return state.pgClient;
}

function setDatabase(db) {
  state.db = db;
}

function setUseSupabaseDb(value) {
  state.useSupabaseDb = Boolean(value);
}

module.exports = {
  state,
  openDbWithRetry,
  openPostgresDb,
  getTableInfo,
  getDatabase,
  getPgClient,
  setDatabase,
  setUseSupabaseDb,
  convertSqlForPostgres,
  convertSqlitePlaceholders,
  createPostgresClientConfig,
};
