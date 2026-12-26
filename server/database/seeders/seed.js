import pool, { query, ensureDatabase } from '../connections/database.js';
import { initializeDatabase } from '../migrations/001_init.js';
import bcrypt from 'bcryptjs';

const ACCOUNTS = [
  {
    name: 'Demo User',
    email: 'user@example.com',
    password: 'User@12345',
    role: 'user',
    referralCode: 'NGC-SEED-USER',
  },
  {
    name: 'Site Admin',
    email: 'admin@example.com',
    password: 'Admin@12345',
    role: 'admin',
    referralCode: 'NGC-SEED-ADMIN',
  },
];

async function upsertAccount(account) {
  const hash = await bcrypt.hash(account.password, 12);
  const result = await query(
    `INSERT INTO users
       (name, email, password, role, referral_code, balance, is_active, referral_stats, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
     ON CONFLICT (email) DO UPDATE
       SET role = EXCLUDED.role,
           is_active = EXCLUDED.is_active,
           updated_at = NOW()
     RETURNING id, email, role, is_active`,
    [account.name, account.email, hash, account.role, account.referralCode, 0, true, '{}']
  );
  return result.rows[0];
}

export const up = async () => {
  await ensureDatabase();
  await initializeDatabase();

  const rows = [];
  for (const account of ACCOUNTS) {
    const row = await upsertAccount(account);
    rows.push({ email: row.email, password: account.password, role: row.role, id: row.id });
    console.log(`Seeded ${row.role.padEnd(5)} | id=${row.id} | ${row.email} / ${account.password}`);
  }

  console.log('\nLogin credentials:');
  for (const r of rows) {
    console.log(`  ${r.role === 'admin' ? 'Dashboard/admin' : 'Regular user '} -> ${r.email} / ${r.password}`);
  }

  await pool.end();
};