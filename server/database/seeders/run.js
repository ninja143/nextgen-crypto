import { runAllMigrations } from '../migrations/migrate.js';
import pool, { ensureDatabase } from '../connections/database.js';
import { readdirSync } from 'fs';
import { fileURLToPath, pathToFileURL } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

async function initSchemaSeedersTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_seeders (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL UNIQUE,
      applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `);
}

async function getAppliedSeeders() {
  const result = await pool.query('SELECT name FROM schema_seeders ORDER BY name');
  return new Set(result.rows.map((r) => r.name));
}

async function markSeederApplied(name) {
  await pool.query('INSERT INTO schema_seeders (name) VALUES ($1) ON CONFLICT (name) DO NOTHING', [name]);
}

async function runSeeder(file) {
  const seeder = await import(pathToFileURL(join(__dirname, file)).href);
  const fn = seeder.up || seeder.default || seeder.main;
  if (typeof fn === 'function') {
    await fn(pool);
  } else {
    throw new Error(`Seeder "${file}" must export an up(pool), default(pool), or main(pool) function`);
  }
}

// Ensure the DB exists, run pending migrations first, then run every pending seeder.
export async function runAllSeeders() {
  await ensureDatabase();
  await runAllMigrations();
  await initSchemaSeedersTable();

  const applied = await getAppliedSeeders();
  const files = readdirSync(__dirname)
    .filter((f) => f.endsWith('.js') && f !== 'run.js')
    .sort();

  if (files.length === 0) {
    console.log('No seeder files found');
    return;
  }

  let ranCount = 0;
  for (const file of files) {
    if (applied.has(file)) {
      console.log(`Skipping already applied seeder: ${file}`);
      continue;
    }
    console.log(`Running seeder: ${file}`);
    await runSeeder(file);
    await markSeederApplied(file);
    ranCount += 1;
    console.log(`Applied seeder: ${file}`);
  }

  console.log(
    ranCount === 0 ? 'All seeders are up to date' : `Applied ${ranCount} new seeder(s)`,
  );
}

async function main() {
  try {
    await runAllSeeders();
    console.log('Seed completed successfully');
    process.exit(0);
  } catch (err) {
    console.error('Seed failed:', err);
    process.exit(1);
  }
}

main();
