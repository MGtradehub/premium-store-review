require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const database = require("../database");

function optionValue(argumentsList, name, fallback) {
  const index = argumentsList.indexOf(name);
  if (index === -1) return fallback;
  const value = argumentsList[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`Pass a value after ${name}.`);
  return value;
}

async function rollbackQuietly(client) {
  try {
    await client.query("ROLLBACK");
  } catch (error) {
    console.error("Migration rollback failed:", error.message);
  }
}

function sqliteTimestamp(value) {
  if (!value) return null;
  const timestamp = String(value).trim().replace(" ", "T");
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestamp) ? timestamp : `${timestamp}Z`;
}

function localUploadRelativePath(image) {
  if (typeof image !== "string") return null;
  const normalized = image.replace(/\\/g, "/");
  const prefixes = ["/uploads/", "uploads/", "./uploads/"];
  const prefix = prefixes.find(value => normalized.startsWith(value));
  if (!prefix) return null;
  const relative = normalized.slice(prefix.length);
  const segments = relative.split("/");
  if (!relative || segments.some(segment => !segment || segment === "." || segment === "..")) {
    throw new Error(`Invalid local upload reference in products.image: ${image}`);
  }
  return segments.join("/");
}

function listFilesRecursively(rootPath) {
  if (!fs.existsSync(rootPath)) return [];
  const files = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolutePath = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(absolutePath);
      else if (entry.isFile()) files.push(absolutePath);
    }
  }
  visit(rootPath);
  return files.sort();
}

function storagePublicUrl(storageUrl, bucket, objectPath) {
  const encodedPath = objectPath.split("/").map(encodeURIComponent).join("/");
  return `${storageUrl.replace(/\/$/, "")}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodedPath}`;
}

async function uploadLegacyFile(filePath, relativePath, options = {}) {
  const storageUrl = String(options.storageUrl || "").replace(/\/$/, "");
  const bucket = options.bucket || "product-images";
  const serviceRoleKey = options.serviceRoleKey || "";
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const objectPath = `legacy/uploads/${relativePath}`;
  const encodedPath = objectPath.split("/").map(encodeURIComponent).join("/");
  const extension = path.extname(filePath).toLowerCase();
  const contentType = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".avif": "image/avif",
    ".gif": "image/gif"
  }[extension] || "application/octet-stream";
  const result = await fetchImpl(
    `${storageUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`,
    {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
        "Content-Type": contentType,
        "Cache-Control": "max-age=31536000",
        "x-upsert": "true"
      },
      body: fs.readFileSync(filePath)
    }
  );
  if (!result.ok) {
    throw new Error(`Storage copy failed for ${relativePath} with status ${result.status}.`);
  }
  return storagePublicUrl(storageUrl, bucket, objectPath);
}

function readSqliteData(sqlitePath, BetterSqlite3) {
  const sqlite = new BetterSqlite3(sqlitePath, { readonly: true, fileMustExist: true });
  try {
    const integrity = sqlite.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") throw new Error(`SQLite integrity check failed: ${integrity}`);
    if (sqlite.pragma("foreign_key_check").length > 0) {
      throw new Error("SQLite contains broken foreign key references. Fix those before migrating.");
    }

    const tableNames = new Set(
      sqlite.prepare("SELECT name FROM sqlite_master WHERE type = ?").all("table").map(row => row.name)
    );
    for (const requiredTable of ["products", "customers", "orders", "order_items"]) {
      if (!tableNames.has(requiredTable)) throw new Error(`SQLite table ${requiredTable} is missing.`);
    }

    const orderColumns = new Set(sqlite.prepare("PRAGMA table_info(orders)").all().map(column => column.name));
    const customerIdColumn = orderColumns.has("customer_id") ? "customer_id" : "NULL AS customer_id";
    const customers = sqlite.prepare(
      "SELECT id, name, phone, password_hash, password_salt, created_at FROM customers ORDER BY id"
    ).all();
    const products = sqlite.prepare(
      "SELECT id, name, category, price, image, description, stock, created_at FROM products ORDER BY id"
    ).all();
    const orders = sqlite.prepare(
      `SELECT id, ${customerIdColumn}, customer_name, phone, address, total, status, created_at
       FROM orders ORDER BY id`
    ).all();
    const orderItems = sqlite.prepare(
      "SELECT id, order_id, product_id, quantity, price FROM order_items ORDER BY id"
    ).all();
    const customerSessions = tableNames.has("customer_sessions")
      ? sqlite.prepare("SELECT id, customer_id, token_hash, expires_at, created_at FROM customer_sessions ORDER BY id").all()
      : [];
    const adminSessions = tableNames.has("admin_sessions")
      ? sqlite.prepare("SELECT id, token_hash, expires_at, created_at FROM admin_sessions ORDER BY id").all()
      : [];

    return { customers, products, orders, orderItems, customerSessions, adminSessions };
  } finally {
    sqlite.close();
  }
}

async function assertEmptyTarget(db) {
  const result = await db.query(
    `SELECT
       (SELECT COUNT(*)::int FROM customers) AS customers,
       (SELECT COUNT(*)::int FROM products) AS products,
       (SELECT COUNT(*)::int FROM orders) AS orders,
       (SELECT COUNT(*)::int FROM order_items) AS order_items,
       (SELECT COUNT(*)::int FROM customer_sessions) AS customer_sessions,
       (SELECT COUNT(*)::int FROM admin_sessions) AS admin_sessions`
  );
  if (Object.values(result.rows[0]).some(count => Number(count) > 0)) {
    throw new Error("PostgreSQL already has rows. Migration stopped to protect existing data.");
  }
}

async function insertLegacyData(client, data, imageUrls) {
  for (const customer of data.customers) {
    await client.query(
      `INSERT INTO customers (id, name, phone, password_hash, password_salt, created_at)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6::timestamptz, NOW()))`,
      [customer.id, customer.name, customer.phone, customer.password_hash, customer.password_salt, sqliteTimestamp(customer.created_at)]
    );
  }

  for (const product of data.products) {
    const localPath = localUploadRelativePath(product.image);
    const image = localPath ? imageUrls.get(localPath) : (product.image || "");
    if (localPath && !image) throw new Error(`Image file for ${product.image} is missing from uploads/.`);
    await client.query(
      `INSERT INTO products (id, name, category, price, image, description, stock, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, NOW()))`,
      [product.id, product.name, product.category, String(product.price), image, product.description || "", product.stock, sqliteTimestamp(product.created_at)]
    );
  }

  for (const order of data.orders) {
    await client.query(
      `INSERT INTO orders (id, customer_id, customer_name, phone, address, total, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8::timestamptz, NOW()))`,
      [order.id, order.customer_id, order.customer_name, order.phone, order.address, String(order.total), order.status || "Pending", sqliteTimestamp(order.created_at)]
    );
  }

  for (const item of data.orderItems) {
    await client.query(
      "INSERT INTO order_items (id, order_id, product_id, quantity, price) VALUES ($1, $2, $3, $4, $5)",
      [item.id, item.order_id, item.product_id, item.quantity, String(item.price)]
    );
  }

  for (const session of data.customerSessions) {
    await client.query(
      "INSERT INTO customer_sessions (id, customer_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, NOW()))",
      [session.id, session.customer_id, session.token_hash, session.expires_at, sqliteTimestamp(session.created_at)]
    );
  }

  for (const session of data.adminSessions) {
    await client.query(
      "INSERT INTO admin_sessions (id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, COALESCE($4::timestamptz, NOW()))",
      [session.id, session.token_hash, session.expires_at, sqliteTimestamp(session.created_at)]
    );
  }

  const identityTables = ["customers", "products", "orders", "order_items", "customer_sessions", "admin_sessions"];
  for (const tableName of identityTables) {
    await client.query(
      `SELECT setval(pg_get_serial_sequence('${tableName}', 'id'),
        COALESCE((SELECT MAX(id) FROM ${tableName}), 1),
        EXISTS (SELECT 1 FROM ${tableName}))`
    );
  }
}

async function migrate(options = {}) {
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before running the migration.");
  let BetterSqlite3 = options.BetterSqlite3;
  if (!BetterSqlite3) {
    try {
      BetterSqlite3 = require("better-sqlite3");
    } catch {
      throw new Error("Install the temporary SQLite reader with `npm install --no-save better-sqlite3`, then retry.");
    }
  }

  const argumentsList = options.argumentsList || process.argv.slice(2);
  const defaultDbPath = process.env.DB_PATH || path.join(__dirname, "store.db");
  const sqlitePath = path.resolve(optionValue(argumentsList, "--sqlite", defaultDbPath));
  const uploadsPath = path.resolve(optionValue(
    argumentsList,
    "--uploads",
    process.env.UPLOAD_DIR || path.join(__dirname, "uploads")
  ));
  const data = readSqliteData(sqlitePath, BetterSqlite3);
  const uploadFiles = listFilesRecursively(uploadsPath);
  const referencedUploads = data.products
    .map(product => localUploadRelativePath(product.image))
    .filter(Boolean);
  const storageUrl = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || "product-images";
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  if ((uploadFiles.length > 0 || referencedUploads.length > 0) && (!storageUrl || !serviceRoleKey)) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required to preserve local uploads in Storage.");
  }

  const db = options.database || database;
  await assertEmptyTarget(db);

  const imageUrls = new Map();
  for (const filePath of uploadFiles) {
    const relativePath = path.relative(uploadsPath, filePath).split(path.sep).join("/");
    const publicUrl = await uploadLegacyFile(filePath, relativePath, {
      storageUrl,
      serviceRoleKey,
      bucket,
      fetchImpl
    });
    imageUrls.set(relativePath, publicUrl);
  }
  for (const reference of referencedUploads) {
    if (!imageUrls.has(reference)) throw new Error(`Referenced image is missing from uploads/: ${reference}`);
  }

  const client = await db.connect();
  try {
    await client.query("BEGIN");
    await insertLegacyData(client, data, imageUrls);
    await client.query("COMMIT");
  } catch (error) {
    await rollbackQuietly(client);
    throw error;
  } finally {
    client.release();
  }

  console.log(
    `Migrated ${data.customers.length} customers, ${data.products.length} products, ` +
    `${data.orders.length} orders, ${data.orderItems.length} order items, and ${uploadFiles.length} uploads.`
  );
}

if (require.main === module) {
  migrate().catch(error => {
    console.error("SQLite migration failed:", error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  insertLegacyData,
  listFilesRecursively,
  localUploadRelativePath,
  migrate,
  readSqliteData,
  sqliteTimestamp,
  storagePublicUrl,
  uploadLegacyFile
};
