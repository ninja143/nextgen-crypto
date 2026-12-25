//
// This file was previously importing Sequelize (not installed).
// Re-export the pg pool from database.js as the single source of truth.

export { default, query, initializeDatabase } from '../database.js';
