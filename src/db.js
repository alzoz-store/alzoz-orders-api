// Opens the database and gives the rest of the code four small helpers:
// all(), get(), run() and tx(). Everything is async, so the same code works
// on SQLite (local development and tests) and on Postgres (the live server).
//
// - If DATABASE_URL starts with "postgres", it uses Postgres (the live server).
// - Otherwise it uses a SQLite file (ALZOZ_DB, default ./alzoz.db).
const fs = require('fs');
const path = require('path');

const DATABASE_URL = process.env.DATABASE_URL || '';
const isPostgres = DATABASE_URL.startsWith('postgres');

// Postgres wants $1, $2... where SQLite uses ?.
function toPostgres(sql) {
  let n = 0;
  return sql.replace(/\?/g, () => `$${++n}`);
}

function isInsert(sql) {
  return /^\s*insert\s/i.test(sql) && !/returning/i.test(sql);
}

let all;
let get;
let run;
let exec;
let beginTx;
let commitTx;
let rollbackTx;
let close;

if (isPostgres) {
  const { Pool } = require('pg');
  const pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: DATABASE_URL.includes('localhost') ? false : { rejectUnauthorized: false },
    max: 5,
  });

  all = async (sql, params = []) => (await pool.query(toPostgres(sql), params)).rows;
  get = async (sql, params = []) => (await pool.query(toPostgres(sql), params)).rows[0] || null;
  run = async (sql, params = []) => {
    const text = isInsert(sql) ? `${sql} RETURNING id` : sql;
    const result = await pool.query(toPostgres(text), params);
    return { changes: result.rowCount, lastInsertId: result.rows[0] ? result.rows[0].id : null };
  };
  exec = async (sql) => { await pool.query(sql); };
  beginTx = async () => { await pool.query('BEGIN'); };
  commitTx = async () => { await pool.query('COMMIT'); };
  rollbackTx = async () => { await pool.query('ROLLBACK'); };
  close = async () => { await pool.end(); };
} else {
  const Database = require('better-sqlite3');
  const DB_PATH = process.env.ALZOZ_DB || path.join(__dirname, '..', 'alzoz.db');
  const sqlite = new Database(DB_PATH);
  sqlite.pragma('foreign_keys = ON');

  const prepare = (sql) => sqlite.prepare(sql);
  all = async (sql, params = []) => prepare(sql).all(...params);
  get = async (sql, params = []) => prepare(sql).get(...params) || null;
  run = async (sql, params = []) => {
    const info = prepare(sql).run(...params);
    return { changes: info.changes, lastInsertId: info.lastInsertRowid };
  };
  exec = async (sql) => { sqlite.exec(sql); };
  beginTx = async () => { sqlite.exec('BEGIN'); };
  commitTx = async () => { sqlite.exec('COMMIT'); };
  rollbackTx = async () => { sqlite.exec('ROLLBACK'); };
  close = async () => { sqlite.close(); };
}

// Create the tables the first time the server starts.
async function migrate() {
  const file = isPostgres ? 'schema.pg.sql' : 'schema.sql';
  await exec(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
}

// Runs fn inside a transaction. fn gets the same helpers, bound to the transaction.
async function tx(fn) {
  await beginTx();
  try {
    const result = await fn({ all, get, run });
    await commitTx();
    return result;
  } catch (err) {
    await rollbackTx();
    throw err;
  }
}

module.exports = { all, get, run, exec, tx, migrate, close, isPostgres };
