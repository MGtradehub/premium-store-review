const Database = require("better-sqlite3");
const path = require("path");

const db = new Database(
  path.join(__dirname, "store.db")
);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// ==============================
// PRODUCTS TABLE
// ==============================

db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    price REAL NOT NULL,
    image TEXT DEFAULT '',
    description TEXT DEFAULT '',
    stock INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

// ==============================
// CUSTOMERS TABLE
// ==============================

db.exec(`
  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

// ==============================
// ORDERS TABLE
// ==============================

db.exec(`
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    address TEXT NOT NULL,
    total REAL NOT NULL,
    status TEXT DEFAULT 'Pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

// ==============================
// EXISTING DATABASE MIGRATION
// Add customer_id without deleting old orders
// ==============================

const orderColumns = db
  .prepare("PRAGMA table_info(orders)")
  .all()
  .map(column => column.name);

if (!orderColumns.includes("customer_id")) {
  db.exec(`
    ALTER TABLE orders
    ADD COLUMN customer_id INTEGER
    REFERENCES customers(id)
  `);
}

// ==============================
// ORDER ITEMS TABLE
// ==============================

db.exec(`
  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL,
    price REAL NOT NULL,
    FOREIGN KEY(order_id) REFERENCES orders(id),
    FOREIGN KEY(product_id) REFERENCES products(id)
  )
`);

// ==============================
// CUSTOMER LOGIN SESSIONS
// ==============================

db.exec(`
  CREATE TABLE IF NOT EXISTS customer_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(customer_id)
      REFERENCES customers(id)
      ON DELETE CASCADE
  )
`);

// ==============================
// INDEXES
// ==============================

db.exec(`
  CREATE INDEX IF NOT EXISTS idx_orders_customer
  ON orders(customer_id);

  CREATE INDEX IF NOT EXISTS idx_orders_phone
  ON orders(phone);

  CREATE INDEX IF NOT EXISTS idx_sessions_customer
  ON customer_sessions(customer_id);

  CREATE INDEX IF NOT EXISTS idx_sessions_expiry
  ON customer_sessions(expires_at);
`);

console.log("Database initialized successfully!");

module.exports = db;