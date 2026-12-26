require("dotenv").config();

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const multer = require("multer");
const rateLimit = require("express-rate-limit").rateLimit;
const database = require("./database");
const { calculateOrderTotal, calculateCodFee } = require("./lib/money");
const {
  allowedStatuses,
  positiveId,
  validateCheckout,
  validateProduct
} = require("./lib/validation");

const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;
const PORT = Number(process.env.PORT) || 3000;
const websiteFiles = new Set([
  "/",
  "/index.html",
  "/admin.html",
  "/style.css",
  "/script.js",
  "/admin.js"
]);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(request, file, callback) {
    const acceptedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!acceptedTypes.has(file.mimetype)) {
      callback(new Error("Only JPG, PNG and WEBP images are allowed."));
      return;
    }
    callback(null, true);
  }
});

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function verifyPassword(password, salt, storedHash) {
  if (typeof salt !== "string" || typeof storedHash !== "string") return false;
  const hash = Buffer.from(hashPassword(password, salt), "hex");
  const stored = Buffer.from(storedHash, "hex");
  return hash.length === stored.length && crypto.timingSafeEqual(hash, stored);
}

function safeEqual(firstValue, secondValue) {
  const first = crypto.createHash("sha256").update(String(firstValue)).digest();
  const second = crypto.createHash("sha256").update(String(secondValue)).digest();
  return crypto.timingSafeEqual(first, second);
}

function getCookie(request, name) {
  const cookies = request.headers.cookie || "";
  const cookie = cookies
    .split(";")
    .map(value => value.trim())
    .find(value => value.startsWith(`${name}=`));
  if (!cookie) return null;
  try {
    return decodeURIComponent(cookie.substring(name.length + 1));
  } catch {
    return null;
  }
}

function setCookie(response, name, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.append(
    "Set-Cookie",
    `${name}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${secure}`
  );
}

function clearCookie(response, name) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.append(
    "Set-Cookie",
    `${name}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`
  );
}

function createToken() {
  return crypto.randomBytes(32).toString("hex");
}

async function rollbackQuietly(client) {
  try {
    await client.query("ROLLBACK");
  } catch (error) {
    console.error("Transaction rollback failed:", error.message);
  }
}

function imageContentType(extension) {
  return {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp"
  }[extension.toLowerCase()] || "application/octet-stream";
}

function encodeStoragePath(storagePath) {
  return storagePath.split("/").map(encodeURIComponent).join("/");
}

function createApp(options = {}) {
  const db = options.database || database;
  const adminUsername = options.adminUsername ?? process.env.ADMIN_USERNAME ?? "";
  const adminPassword = options.adminPassword ?? process.env.ADMIN_PASSWORD ?? "";
  const uploadDir = path.resolve(
    options.uploadDir || process.env.UPLOAD_DIR || path.join(__dirname, "uploads")
  );
  const storageConfig = options.storageConfig || {
    url: process.env.SUPABASE_URL || "",
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
    bucket: process.env.SUPABASE_STORAGE_BUCKET || "product-images"
  };
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  fs.mkdirSync(uploadDir, { recursive: true });

  const app = express();
  app.disable("x-powered-by");
  if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { success: false, error: "Too many attempts. Please try again later." }
  });
  const orderLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { success: false, error: "Too many checkout attempts. Please try again later." }
  });

  app.use((request, response, next) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });
  app.use(express.json({ limit: "100kb" }));
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));

  async function requireCustomer(request, response, next) {
    const token = getCookie(request, "customer_session");
    if (!token) {
      return response.status(401).json({ success: false, error: "Please login to continue." });
    }

    try {
      const result = await db.query(
        `SELECT c.id, c.name, c.phone, s.id AS session_id
         FROM customer_sessions s
         JOIN customers c ON c.id = s.customer_id
         WHERE s.token_hash = $1 AND s.expires_at > $2
         LIMIT 1`,
        [hashToken(token), Date.now()]
      );
      const session = result.rows[0];
      if (!session) {
        return response.status(401).json({
          success: false,
          error: "Your session has expired. Please login again."
        });
      }
      request.customer = {
        id: session.id,
        name: session.name,
        phone: session.phone
      };
      request.sessionId = session.session_id;
      return next();
    } catch (error) {
      return next(error);
    }
  }

  async function requireAdmin(request, response, next) {
    const token = getCookie(request, "admin_session");
    if (!token) {
      return response.status(401).json({ success: false, error: "Admin login required." });
    }

    try {
      const result = await db.query(
        "SELECT id FROM admin_sessions WHERE token_hash = $1 AND expires_at > $2 LIMIT 1",
        [hashToken(token), Date.now()]
      );
      if (!result.rows[0]) {
        return response.status(401).json({
          success: false,
          error: "Admin session expired. Please login again."
        });
      }
      request.adminSessionId = result.rows[0].id;
      return next();
    } catch (error) {
      return next(error);
    }
  }

  app.get("/api/status", async (request, response) => {
    await db.query("SELECT 1");
    response.json({ success: true, message: "Premium Store backend is running!" });
  });

  app.post("/api/admin/auth/login", authLimiter, async (request, response) => {
    const { username, password } = request.body || {};
    if (!adminUsername || !adminPassword) {
      return response.status(503).json({ success: false, error: "Admin credentials are not configured." });
    }
    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      !safeEqual(username, adminUsername) ||
      !safeEqual(password, adminPassword)
    ) {
      return response.status(401).json({
        success: false,
        error: "Incorrect admin username or password."
      });
    }

    const token = createToken();
    await db.query(
      "INSERT INTO admin_sessions (token_hash, expires_at) VALUES ($1, $2)",
      [hashToken(token), Date.now() + SESSION_MS]
    );
    setCookie(response, "admin_session", token);
    return response.json({ success: true, message: "Admin login successful!" });
  });

  app.get("/api/admin/auth/me", requireAdmin, (request, response) => {
    response.json({ success: true, admin: { username: adminUsername } });
  });

  app.post("/api/admin/auth/logout", async (request, response) => {
    const token = getCookie(request, "admin_session");
    if (token) {
      await db.query("DELETE FROM admin_sessions WHERE token_hash = $1", [hashToken(token)]);
    }
    clearCookie(response, "admin_session");
    response.json({ success: true, message: "Admin logged out." });
  });

  app.post("/api/auth/signup", authLimiter, async (request, response) => {
    const { name, phone, password } = request.body || {};
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length > 80 ||
      !/^[0-9]{10}$/.test(String(phone || "")) ||
      typeof password !== "string" ||
      password.length < 8 ||
      password.length > 128
    ) {
      return response.status(400).json({
        success: false,
        error: "Enter a valid name, 10-digit phone number and password of at least 8 characters."
      });
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const passwordHash = hashPassword(password, salt);
    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const customerResult = await client.query(
        `INSERT INTO customers (name, phone, password_hash, password_salt)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (phone) DO NOTHING
         RETURNING id, name, phone`,
        [name.trim(), phone, passwordHash, salt]
      );
      const customer = customerResult.rows[0];
      if (!customer) {
        await client.query("ROLLBACK");
        return response.status(409).json({
          success: false,
          error: "An account with this phone number already exists."
        });
      }

      const token = createToken();
      await client.query(
        "INSERT INTO customer_sessions (customer_id, token_hash, expires_at) VALUES ($1, $2, $3)",
        [customer.id, hashToken(token), Date.now() + SESSION_MS]
      );
      await client.query("COMMIT");
      setCookie(response, "customer_session", token);
      return response.status(201).json({
        success: true,
        message: "Account created successfully!",
        customer: {
          id: customer.id,
          name: customer.name,
          phone: customer.phone
        }
      });
    } catch (error) {
      await rollbackQuietly(client);
      if (error.code === "23505") {
        return response.status(409).json({
          success: false,
          error: "An account with this phone number already exists."
        });
      }
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/auth/login", authLimiter, async (request, response) => {
    const { phone, password } = request.body || {};
    if (!/^[0-9]{10}$/.test(String(phone || "")) || typeof password !== "string" || !password || password.length > 128) {
      return response.status(400).json({
        success: false,
        error: "Enter your registered phone number and password."
      });
    }

    const customerResult = await db.query(
      "SELECT id, name, phone, password_hash, password_salt FROM customers WHERE phone = $1 LIMIT 1",
      [phone]
    );
    const customer = customerResult.rows[0];
    const dummySalt = "00000000000000000000000000000000";
    const dummyHash = hashPassword("invalid-account-password", dummySalt);
    const validPassword = verifyPassword(
      password,
      customer?.password_salt || dummySalt,
      customer?.password_hash || dummyHash
    );
    if (!customer || !validPassword) {
      return response.status(401).json({
        success: false,
        error: "Incorrect phone number or password."
      });
    }

    const token = createToken();
    await db.query(
      "INSERT INTO customer_sessions (customer_id, token_hash, expires_at) VALUES ($1, $2, $3)",
      [customer.id, hashToken(token), Date.now() + SESSION_MS]
    );
    setCookie(response, "customer_session", token);
    return response.json({
      success: true,
      message: "Login successful!",
      customer: { id: customer.id, name: customer.name, phone: customer.phone }
    });
  });

  app.post("/api/auth/logout", async (request, response) => {
    const token = getCookie(request, "customer_session");
    if (token) {
      await db.query("DELETE FROM customer_sessions WHERE token_hash = $1", [hashToken(token)]);
    }
    clearCookie(response, "customer_session");
    response.json({ success: true, message: "Logged out successfully." });
  });

  app.get("/api/auth/me", requireCustomer, (request, response) => {
    response.json({ success: true, customer: request.customer });
  });

  app.get("/api/my-orders", requireCustomer, async (request, response) => {
    const ordersResult = await db.query(
      `SELECT id, customer_name, subtotal, cod_fee, payment_method, total, status, created_at
       FROM orders WHERE customer_id = $1 ORDER BY id DESC`,
      [request.customer.id]
    );
    if (ordersResult.rows.length === 0) return response.json({ success: true, orders: [] });

    const orderIds = ordersResult.rows.map(order => order.id);
    const itemsResult = await db.query(
      `SELECT oi.order_id, oi.product_id, oi.quantity, oi.price,
              p.name AS product_name
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ANY($1::bigint[])
       ORDER BY oi.id`,
      [orderIds]
    );
    const itemsByOrder = new Map();
    for (const item of itemsResult.rows) {
      const key = String(item.order_id);
      if (!itemsByOrder.has(key)) itemsByOrder.set(key, []);
      itemsByOrder.get(key).push({
        product_id: item.product_id,
        quantity: item.quantity,
        price: item.price,
        product_name: item.product_name
      });
    }
    response.json({
      success: true,
      orders: ordersResult.rows.map(order => ({
        ...order,
        items: itemsByOrder.get(String(order.id)) || []
      }))
    });
  });

  app.get("/api/products", async (request, response) => {
    const result = await db.query("SELECT * FROM products ORDER BY id DESC");
    response.json(result.rows);
  });

  app.post("/api/upload", requireAdmin, upload.single("image"), async (request, response) => {
    const storageUrl = String(storageConfig.url || "").replace(/\/$/, "");
    const serviceRoleKey = storageConfig.serviceRoleKey || "";
    const bucket = storageConfig.bucket || "product-images";
    if (!storageUrl || !serviceRoleKey) {
      return response.status(503).json({ success: false, error: "Supabase Storage is not configured on the server." });
    }
    if (!request.file) {
      return response.status(400).json({ success: false, error: "Please select an image." });
    }

    const extension = {
      "image/jpeg": ".jpg",
      "image/png": ".png",
      "image/webp": ".webp"
    }[request.file.mimetype];
    const objectPath = `products/${new Date().toISOString().slice(0, 7)}/${crypto.randomBytes(16).toString("hex")}${extension}`;
    const encodedObjectPath = encodeStoragePath(objectPath);
    const uploadResponse = await fetchImpl(
      `${storageUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedObjectPath}`,
      {
        method: "POST",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          "Content-Type": request.file.mimetype,
          "Cache-Control": "max-age=3600",
          "x-upsert": "false"
        },
        body: request.file.buffer
      }
    );
    if (!uploadResponse.ok) {
      console.error("Supabase Storage upload failed with status", uploadResponse.status);
      return response.status(502).json({ success: false, error: "Image upload failed. Check the Storage bucket configuration." });
    }

    const image = `${storageUrl}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodedObjectPath}`;
    return response.status(201).json({
      success: true,
      image,
      message: "Image uploaded successfully!"
    });
  });

  app.post("/api/products", requireAdmin, async (request, response) => {
    const product = validateProduct(request.body);
    if (!product) return response.status(400).json({ error: "Invalid product details." });

    const result = await db.query(
      `INSERT INTO products (name, category, price, image, description, stock)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [product.name, product.category, product.price, product.image, product.description, product.stock]
    );
    return response.status(201).json({
      success: true,
      id: result.rows[0].id,
      message: "Product added successfully!"
    });
  });

  app.put("/api/products/:id", requireAdmin, async (request, response) => {
    const productId = positiveId(request.params.id);
    const product = validateProduct(request.body);
    if (!productId || !product) return response.status(400).json({ error: "Invalid product details." });

    const result = await db.query(
      `UPDATE products
       SET name = $1, category = $2, price = $3, image = $4, description = $5, stock = $6
       WHERE id = $7 RETURNING id`,
      [product.name, product.category, product.price, product.image, product.description, product.stock, productId]
    );
    if (result.rowCount === 0) return response.status(404).json({ error: "Product not found." });
    return response.json({ success: true, message: "Product updated!" });
  });

  app.delete("/api/products/:id", requireAdmin, async (request, response) => {
    const productId = positiveId(request.params.id);
    if (!productId) return response.status(400).json({ error: "Invalid product ID." });

    try {
      const result = await db.query("DELETE FROM products WHERE id = $1 RETURNING id", [productId]);
      if (result.rowCount === 0) return response.status(404).json({ error: "Product not found." });
      return response.json({ success: true, message: "Product deleted!" });
    } catch (error) {
      if (error.code === "23503") {
        return response.status(409).json({
          error: "This product is linked to an existing order and cannot be deleted."
        });
      }
      throw error;
    }
  });

  app.post("/api/orders", requireCustomer, orderLimiter, async (request, response) => {
    const checkout = validateCheckout(request.body, request.customer);
    if (checkout.error) return response.status(400).json({ error: checkout.error });

    const client = await db.connect();
    try {
      await client.query("BEGIN");
      const productIds = [...checkout.quantities.keys()];
      const productResult = await client.query(
        "SELECT id, price, stock FROM products WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE",
        [productIds]
      );
      const productsById = new Map(productResult.rows.map(product => [Number(product.id), product]));
      const orderProducts = [];

      for (const [id, quantity] of checkout.quantities) {
        const product = productsById.get(id);
        if (!product) {
          const error = new Error(`Product not found: ${id}`);
          error.statusCode = 400;
          throw error;
        }
        if (Number(product.stock) < quantity) {
          const error = new Error(`Insufficient stock for product ID ${id}`);
          error.statusCode = 400;
          throw error;
        }
        orderProducts.push({ product, quantity });
      }

      const subtotal = calculateOrderTotal(orderProducts);
      const codFee = calculateCodFee(subtotal);

      if (subtotal === null || codFee === null) {
        const error = new Error("Order total is invalid.");
        error.statusCode = 400;
        throw error;
      }

      const total = calculateOrderTotal([
        ...orderProducts,
        { product: { price: codFee }, quantity: 1 }
      ]);

      if (total === null) {
        const error = new Error("Final order total is invalid.");
        error.statusCode = 400;
        throw error;
      }

      const orderResult = await client.query(
        `INSERT INTO orders
          (customer_id, customer_name, phone, address, subtotal, cod_fee, payment_method, total)
         VALUES ($1, $2, $3, $4, $5, $6, 'COD', $7) RETURNING id`,
        [request.customer.id, checkout.customerName, request.customer.phone, checkout.address, subtotal, codFee, total]
      );
      const orderId = orderResult.rows[0].id;

      for (const item of orderProducts) {
        await client.query(
          "INSERT INTO order_items (order_id, product_id, quantity, price) VALUES ($1, $2, $3, $4)",
          [orderId, item.product.id, item.quantity, item.product.price]
        );
        const stockUpdate = await client.query(
          "UPDATE products SET stock = stock - $1 WHERE id = $2 AND stock >= $1 RETURNING id",
          [item.quantity, item.product.id]
        );
        if (stockUpdate.rowCount !== 1) {
          const error = new Error("Stock changed while placing the order. Please try again.");
          error.statusCode = 409;
          throw error;
        }
      }

      await client.query("COMMIT");
      return response.status(201).json({
        success: true,
        order_id: orderId,
        subtotal,
        cod_fee: codFee,
        payment_method: "COD",
        total,
        message: "COD order placed successfully!"
      });
    } catch (error) {
      await rollbackQuietly(client);
      if (error.statusCode) return response.status(error.statusCode).json({ error: error.message });
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/api/orders/track", async (request, response) => {
    const orderId = positiveId(request.query.order_id);
    const phone = String(request.query.phone || "").trim();
    if (!orderId || !/^[0-9]{10}$/.test(phone)) {
      return response.status(400).json({
        success: false,
        error: "Please enter a valid Order ID and 10-digit phone number."
      });
    }

    const orderResult = await db.query(
      `SELECT id, customer_name, subtotal, cod_fee, payment_method, total, status, created_at
       FROM orders WHERE id = $1 AND phone = $2 LIMIT 1`,
      [orderId, phone]
    );
    const order = orderResult.rows[0];
    if (!order) {
      return response.status(404).json({
        success: false,
        error: "Order not found. Please check your Order ID and phone number."
      });
    }

    const itemsResult = await db.query(
      `SELECT oi.product_id, oi.quantity, oi.price, p.name AS product_name
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = $1 ORDER BY oi.id`,
      [orderId]
    );
    return response.json({ success: true, order: { ...order, items: itemsResult.rows } });
  });

  app.get("/api/orders", requireAdmin, async (request, response) => {
    const ordersResult = await db.query("SELECT * FROM orders ORDER BY id DESC");
    if (ordersResult.rows.length === 0) return response.json([]);

    const orderIds = ordersResult.rows.map(order => order.id);
    const itemsResult = await db.query(
      `SELECT oi.order_id, oi.product_id, oi.quantity, oi.price,
              p.name AS product_name
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ANY($1::bigint[])
       ORDER BY oi.id`,
      [orderIds]
    );
    const itemsByOrder = new Map();
    for (const item of itemsResult.rows) {
      const key = String(item.order_id);
      if (!itemsByOrder.has(key)) itemsByOrder.set(key, []);
      itemsByOrder.get(key).push({
        product_id: item.product_id,
        quantity: item.quantity,
        price: item.price,
        product_name: item.product_name
      });
    }
    return response.json(ordersResult.rows.map(order => ({
      ...order,
      items: itemsByOrder.get(String(order.id)) || []
    })));
  });

  app.patch("/api/orders/:id", requireAdmin, async (request, response) => {
    const orderId = positiveId(request.params.id);
    const status = request.body?.status;
    if (!orderId || !allowedStatuses.includes(status)) {
      return response.status(400).json({ error: "Invalid order status." });
    }

    const result = await db.query(
      "UPDATE orders SET status = $1 WHERE id = $2 RETURNING id",
      [status, orderId]
    );
    if (result.rowCount === 0) return response.status(404).json({ error: "Order not found." });
    return response.json({ success: true, message: "Order status updated!" });
  });

  app.use((request, response, next) => {
    if (
      request.path.startsWith("/api/") ||
      request.path.startsWith("/uploads/") ||
      websiteFiles.has(request.path)
    ) return next();
    return response.sendStatus(404);
  });
  app.use("/uploads", express.static(uploadDir, { dotfiles: "deny", index: false }));
  app.use(express.static(__dirname, { dotfiles: "deny" }));
  app.use((request, response) => response.status(404).json({ success: false, error: "Not found." }));
  app.use((error, request, response, next) => {
    if (response.headersSent) return next(error);
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      return response.status(413).json({ success: false, error: "Image must be 5 MB or smaller." });
    }
    if (error.type === "entity.too.large") {
      return response.status(413).json({ success: false, error: "Request body is too large." });
    }
    if (error.message?.startsWith("Only JPG, PNG and WEBP")) {
      return response.status(400).json({ success: false, error: error.message });
    }
    console.error("Request failed:", error.message);
    return response.status(500).json({ success: false, error: "Something went wrong on the server." });
  });

  return app;
}

async function startServer() {
  for (const key of [
    "DATABASE_URL",
    "ADMIN_USERNAME",
    "ADMIN_PASSWORD",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY"
  ]) {
    if (!process.env[key]) throw new Error(`Set ${key} in the server environment.`);
  }

  await database.query("SELECT 1");
  const tables = await database.query(
    `SELECT to_regclass('public.products') AS products,
            to_regclass('public.customers') AS customers,
            to_regclass('public.orders') AS orders,
            to_regclass('public.order_items') AS order_items`
  );
  if (Object.values(tables.rows[0]).some(value => value === null)) {
    throw new Error("PostgreSQL tables are missing. Run supabase/schema.sql first.");
  }
  await database.query("DELETE FROM customer_sessions WHERE expires_at <= $1", [Date.now()]);
  await database.query("DELETE FROM admin_sessions WHERE expires_at <= $1", [Date.now()]);

  const app = createApp({ database });
  const server = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Premium Store running on port ${PORT}`);
    console.log("Legacy upload directory:", process.env.UPLOAD_DIR || path.join(__dirname, "uploads"));
  });

  const shutdown = () => {
    server.close(async () => {
      await database.end();
      process.exit(0);
    });
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

if (require.main === module) {
  startServer().catch(error => {
    console.error("Premium Store could not start:", error.message);
    process.exitCode = 1;
  });
}

module.exports = {
  createApp,
  calculateOrderTotal,
  hashPassword,
  hashToken,
  safeEqual,
  verifyPassword
};
