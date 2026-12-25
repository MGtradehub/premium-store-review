const { Pool } = require("pg");
const fs = require("fs");
const path = require("path");

const caCertificate = fs.readFileSync(
  path.join(__dirname, "certs", "prod-ca-2021.crt"),
  "utf8"
);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.PG_POOL_MAX) || 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  ssl: process.env.DATABASE_SSL === "disable"
    ? false
    : {
        ca: caCertificate,
        rejectUnauthorized: true
      }
});

pool.on("error", error => {
  console.error("Unexpected PostgreSQL pool error:", error.message);
});

module.exports = pool;