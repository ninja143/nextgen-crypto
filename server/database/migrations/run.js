import { runAllMigrations } from './migrate.js';

async function main() {
  try {
    await runAllMigrations();
    console.log('Migrations completed successfully');
    process.exit(0);
  } catch (err) {
    console.error('Migration failed:', err);
    process.exit(1);
  }
}

main();