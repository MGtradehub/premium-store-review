const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.PG_POOL_MAX) || 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  ssl: process.env.DATABASE_SSL === "disable"
    ? false
    : { rejectUnauthorized: true }
});

pool.on("error", error => {
  console.error("Unexpected PostgreSQL pool error:", error.message);
});

module.exports = pool;
