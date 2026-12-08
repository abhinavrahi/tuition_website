import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export async function openDatabase() {
  let query, close;
  if (process.env.DATABASE_URL) {
    const { Client } = await import('pg');
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    query = async (sql, params = []) => {
      let n = 0;
      return (await client.query(sql.replace(/\?/g, () => `$${++n}`), params)).rows;
    };
    close = () => client.end();
  } else {
    if (process.env.NODE_ENV === 'production') throw new Error('Production requires DATABASE_URL for persistent PostgreSQL storage.');
    const { DatabaseSync } = await import('node:sqlite');
    const path = process.env.DB_PATH || './data/rahi.sqlite';
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    const db = new DatabaseSync(path);
    db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;');
    query = async (sql, params = []) => {
      const stmt = db.prepare(sql);
      return /^\s*(SELECT|WITH|PRAGMA)/i.test(sql) || /RETURNING/i.test(sql) ? stmt.all(...params) : (stmt.run(...params), []);
    };
    close = () => db.close();
  }
  const schema = [
    `CREATE TABLE IF NOT EXISTS students (id TEXT PRIMARY KEY, name TEXT NOT NULL, grade TEXT NOT NULL, batch TEXT NOT NULL, parent_name TEXT NOT NULL, phone TEXT NOT NULL, subjects TEXT NOT NULL, joined TEXT NOT NULL, color TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL, student_id TEXT REFERENCES students(id) ON DELETE CASCADE, password_hash TEXT NOT NULL, must_change INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, csrf TEXT NOT NULL, expires TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS progress (id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE, subject TEXT NOT NULL, score REAL NOT NULL, goal REAL NOT NULL, updated TEXT NOT NULL, UNIQUE(student_id, subject))`,
    `CREATE TABLE IF NOT EXISTS attendance (id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE, date TEXT NOT NULL, status TEXT NOT NULL, UNIQUE(student_id, date))`,
    `CREATE TABLE IF NOT EXISTS homework (id TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL, instructions TEXT NOT NULL, due TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS submissions (id TEXT PRIMARY KEY, homework_id TEXT NOT NULL REFERENCES homework(id) ON DELETE CASCADE, student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE, answer TEXT NOT NULL, status TEXT NOT NULL, feedback TEXT NOT NULL, submitted_at TEXT NOT NULL, UNIQUE(homework_id, student_id))`,
    `CREATE TABLE IF NOT EXISTS tests (id TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL, date TEXT NOT NULL, max_marks REAL NOT NULL, syllabus TEXT NOT NULL, target TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS scores (id TEXT PRIMARY KEY, test_id TEXT NOT NULL REFERENCES tests(id) ON DELETE CASCADE, student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE, score REAL NOT NULL, feedback TEXT NOT NULL, UNIQUE(test_id, student_id))`,
    `CREATE TABLE IF NOT EXISTS remarks (id TEXT PRIMARY KEY, student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE, body TEXT NOT NULL, category TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS practice (id TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL, prompt TEXT NOT NULL, options TEXT NOT NULL, answer INTEGER NOT NULL, explanation TEXT NOT NULL, target TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, practice_id TEXT NOT NULL REFERENCES practice(id) ON DELETE CASCADE, student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE, selected INTEGER NOT NULL, correct INTEGER NOT NULL, attempted_at TEXT NOT NULL, UNIQUE(practice_id, student_id))`,
    `CREATE TABLE IF NOT EXISTS login_failures (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at TEXT NOT NULL)`
  ];
  for (const sql of schema) await query(sql);
  return { query, close };
}
