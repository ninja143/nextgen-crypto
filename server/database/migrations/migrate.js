import { readdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { pathToFileURL } from 'url';
import pool, { ensureDatabase } from '../connections/database.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function initSchemaMigrationsTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL UNIQUE,
      applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

async function getAppliedMigrations() {
  const result = await pool.query('SELECT name FROM schema_migrations ORDER BY name');
  return new Set(result.rows.map((r) => r.name));
}

async function markMigrationApplied(name) {
  await pool.query('INSERT INTO schema_migrations (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [name]);
}

async function runMigration(file) {
  const migration = await import(pathToFileURL(join(__dirname, file)).href);
  if (typeof migration.up === 'function') {
    await migration.up(pool);
  } else if (typeof migration.default === 'function') {
    await migration.default(pool);
  } else {
    throw new Error(`Migration "${file}" must export a up(pool) function or a default export`);
  }
}

// Discover and apply every .js migration in this directory in filename order.
// Already-applied migrations (tracked in schema_migrations) are skipped.
export async function runAllMigrations() {
  await ensureDatabase();
  await initSchemaMigrationsTable();

  const applied = await getAppliedMigrations();
  const files = readdirSync(__dirname)
    .filter((f) => f.endsWith('.js') && !['run.js', 'migrate.js'].includes(f))
    .sort();

  if (files.length === 0) {
    console.log('No migration files found');
    return;
  }

  let ranCount = 0;
  for (const file of files) {
    if (applied.has(file)) {
      console.log(`Skipping already applied migration: ${file}`);
      continue;
    }
    console.log(`Running migration: ${file}`);
    await runMigration(file);
    await markMigrationApplied(file);
    ranCount += 1;
    console.log(`Applied migration: ${file}`);
  }

  console.log(ranCount === 0 ? 'All migrations are up to date' : `Applied ${ranCount} new migration(s)`);
}
