require("dotenv").config();

const express = require("express");
const db = require("./database");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");
const multer = require("multer");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true, limit: "100kb" }));

const categories = [
  "Fashion & Clothing",
  "Accessories",
  "Electronics & Gadgets",
  "Home & Living",
  "Beauty & Personal Care"
];

const allowedStatuses = [
  "Pending",
  "Confirmed",
  "Shipped",
  "Delivered",
  "Cancelled"
];

const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

if (
  !ADMIN_USERNAME ||
  !ADMIN_PASSWORD ||
  ADMIN_PASSWORD === "YahanApnaStrongPasswordLikho"
) {
  throw new Error("Set a real ADMIN_USERNAME and ADMIN_PASSWORD in .env");
}

// ==============================
// SECURITY HELPERS
// ==============================

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function verifyPassword(password, salt, storedHash) {
  const hash = Buffer.from(hashPassword(password, salt), "hex");
  const stored = Buffer.from(storedHash, "hex");

  return hash.length === stored.length &&
    crypto.timingSafeEqual(hash, stored);
}

function safeEqual(a, b) {
  const first = crypto.createHash("sha256").update(String(a)).digest();
  const second = crypto.createHash("sha256").update(String(b)).digest();

  return crypto.timingSafeEqual(first, second);
}

function getCookie(req, name) {
  const cookies = req.headers.cookie || "";

  const cookie = cookies
    .split(";")
    .map(item => item.trim())
    .find(item => item.startsWith(name + "="));

  if (!cookie) return null;

  try {
    return decodeURIComponent(cookie.substring(name.length + 1));
  } catch {
    return null;
  }
}

function setCookie(res, name, token) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";

  res.append(
    "Set-Cookie",
    `${name}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}${secure}`
  );
}

function clearCookie(res, name) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";

  res.append(
    "Set-Cookie",
    `${name}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`
  );
}

function createToken() {
  return crypto.randomBytes(32).toString("hex");
}

// ==============================
// PRODUCT IMAGE UPLOAD SETUP
// ==============================

const uploadDir = path.join(__dirname, "uploads");

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },

  filename: (req, file, cb) => {
    const extensions = {
      "image/jpeg": ".jpg",
      "image/png": ".png",
      "image/webp": ".webp"
    };

    const extension = extensions[file.mimetype];

    cb(null, crypto.randomBytes(16).toString("hex") + extension);
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp"
    ];

    if (!allowedTypes.includes(file.mimetype)) {
      return cb(
        new Error("Only JPG, PNG and WEBP images are allowed.")
      );
    }

    cb(null, true);
  }
});

// ==============================
// SAFE OLD IMAGE CLEANUP
// ==============================

function deleteUploadedImageIfUnused(imagePath) {
  if (typeof imagePath !== "string") return;

  const prefix = "/uploads/";

  if (!imagePath.startsWith(prefix)) return;

  const filename = imagePath.substring(prefix.length);

  if (!/^[a-f0-9]{32}\.(jpg|png|webp)$/i.test(filename)) {
    return;
  }

  const stillUsed = db.prepare(
    "SELECT id FROM products WHERE image = ? LIMIT 1"
  ).get(imagePath);

  if (stillUsed) return;

  const filePath = path.join(uploadDir, filename);

  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      console.log("Unused product image deleted:", filename);
    }
  } catch (error) {
    console.error("Image cleanup failed:", error);
  }
}

// Serve website files and uploaded images
app.use(express.static(__dirname));

// ==============================
// ADMIN SESSION TABLE
// ==============================

db.exec(`
  CREATE TABLE IF NOT EXISTS admin_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at INTEGER NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  )
`);

db.prepare("DELETE FROM admin_sessions WHERE expires_at <= ?")
  .run(Date.now());

// ==============================
// CUSTOMER AUTHENTICATION
// ==============================

function requireCustomer(req, res, next) {
  const token = getCookie(req, "customer_session");

  if (!token) {
    return res.status(401).json({
      success: false,
      error: "Please login to continue."
    });
  }

  const session = db.prepare(`
    SELECT customers.id, customers.name, customers.phone,
           customer_sessions.id AS session_id
    FROM customer_sessions
    JOIN customers ON customers.id = customer_sessions.customer_id
    WHERE customer_sessions.token_hash = ?
      AND customer_sessions.expires_at > ?
  `).get(hashToken(token), Date.now());

  if (!session) {
    return res.status(401).json({
      success: false,
      error: "Your session has expired. Please login again."
    });
  }

  req.customer = {
    id: session.id,
    name: session.name,
    phone: session.phone
  };

  req.sessionId = session.session_id;
  next();
}

// ==============================
// ADMIN AUTHENTICATION
// ==============================

function requireAdmin(req, res, next) {
  const token = getCookie(req, "admin_session");

  if (!token) {
    return res.status(401).json({
      success: false,
      error: "Admin login required."
    });
  }

  const session = db.prepare(`
    SELECT id FROM admin_sessions
    WHERE token_hash = ? AND expires_at > ?
  `).get(hashToken(token), Date.now());

  if (!session) {
    return res.status(401).json({
      success: false,
      error: "Admin session expired. Please login again."
    });
  }

  req.adminSessionId = session.id;
  next();
}

// ==============================
// STATUS
// ==============================

app.get("/api/status", (req, res) => {
  res.json({
    success: true,
    message: "Premium Store backend is running!"
  });
});

// ==============================
// ADMIN LOGIN
// ==============================

app.post("/api/admin/auth/login", (req, res) => {
  const { username, password } = req.body;

  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    !safeEqual(username, ADMIN_USERNAME) ||
    !safeEqual(password, ADMIN_PASSWORD)
  ) {
    return res.status(401).json({
      success: false,
      error: "Incorrect admin username or password."
    });
  }

  const token = createToken();

  db.prepare(`
    INSERT INTO admin_sessions (token_hash, expires_at)
    VALUES (?, ?)
  `).run(hashToken(token), Date.now() + SESSION_MS);

  setCookie(res, "admin_session", token);

  res.json({
    success: true,
    message: "Admin login successful!"
  });
});

// ==============================
// ADMIN CURRENT SESSION
// ==============================

app.get("/api/admin/auth/me", requireAdmin, (req, res) => {
  res.json({
    success: true,
    admin: { username: ADMIN_USERNAME }
  });
});

// ==============================
// ADMIN LOGOUT
// ==============================

app.post("/api/admin/auth/logout", (req, res) => {
  const token = getCookie(req, "admin_session");

  if (token) {
    db.prepare("DELETE FROM admin_sessions WHERE token_hash = ?")
      .run(hashToken(token));
  }

  clearCookie(res, "admin_session");

  res.json({
    success: true,
    message: "Admin logged out."
  });
});

// ==============================
// CUSTOMER SIGNUP
// ==============================

app.post("/api/auth/signup", (req, res) => {
  const { name, phone, password } = req.body;

  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 80 ||
    !/^[0-9]{10}$/.test(String(phone || "")) ||
    typeof password !== "string" ||
    password.length < 8 ||
    password.length > 128
  ) {
    return res.status(400).json({
      success: false,
      error: "Enter a valid name, 10-digit phone number and password of at least 8 characters."
    });
  }

  if (db.prepare("SELECT id FROM customers WHERE phone = ?").get(phone)) {
    return res.status(409).json({
      success: false,
      error: "An account with this phone number already exists."
    });
  }

  try {
    const salt = crypto.randomBytes(16).toString("hex");
    const passwordHash = hashPassword(password, salt);

    const result = db.prepare(`
      INSERT INTO customers (name, phone, password_hash, password_salt)
      VALUES (?, ?, ?, ?)
    `).run(name.trim(), phone, passwordHash, salt);

    const customerId = Number(result.lastInsertRowid);
    const token = createToken();

    db.prepare(`
      INSERT INTO customer_sessions (customer_id, token_hash, expires_at)
      VALUES (?, ?, ?)
    `).run(customerId, hashToken(token), Date.now() + SESSION_MS);

    setCookie(res, "customer_session", token);

    res.status(201).json({
      success: true,
      message: "Account created successfully!",
      customer: {
        id: customerId,
        name: name.trim(),
        phone
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: "Unable to create account."
    });
  }
});

// ==============================
// CUSTOMER LOGIN
// ==============================

app.post("/api/auth/login", (req, res) => {
  const { phone, password } = req.body;

  if (
    !/^[0-9]{10}$/.test(String(phone || "")) ||
    typeof password !== "string" ||
    !password
  ) {
    return res.status(400).json({
      success: false,
      error: "Enter your registered phone number and password."
    });
  }

  const customer = db.prepare(
    "SELECT * FROM customers WHERE phone = ?"
  ).get(phone);

  if (
    !customer ||
    !verifyPassword(password, customer.password_salt, customer.password_hash)
  ) {
    return res.status(401).json({
      success: false,
      error: "Incorrect phone number or password."
    });
  }

  const token = createToken();

  db.prepare(`
    INSERT INTO customer_sessions (customer_id, token_hash, expires_at)
    VALUES (?, ?, ?)
  `).run(customer.id, hashToken(token), Date.now() + SESSION_MS);

  setCookie(res, "customer_session", token);

  res.json({
    success: true,
    message: "Login successful!",
    customer: {
      id: customer.id,
      name: customer.name,
      phone: customer.phone
    }
  });
});

// ==============================
// CUSTOMER LOGOUT
// ==============================

app.post("/api/auth/logout", (req, res) => {
  const token = getCookie(req, "customer_session");

  if (token) {
    db.prepare("DELETE FROM customer_sessions WHERE token_hash = ?")
      .run(hashToken(token));
  }

  clearCookie(res, "customer_session");

  res.json({
    success: true,
    message: "Logged out successfully."
  });
});

// ==============================
// CURRENT CUSTOMER
// ==============================

app.get("/api/auth/me", requireCustomer, (req, res) => {
  res.json({
    success: true,
    customer: req.customer
  });
});

// ==============================
// CUSTOMER ORDERS
// ==============================

app.get("/api/my-orders", requireCustomer, (req, res) => {
  const orders = db.prepare(`
    SELECT id, customer_name, total, status, created_at
    FROM orders WHERE customer_id = ?
    ORDER BY id DESC
  `).all(req.customer.id);

  const getItems = db.prepare(`
    SELECT oi.product_id, oi.quantity, oi.price,
           p.name AS product_name
    FROM order_items oi
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ?
  `);

  res.json({
    success: true,
    orders: orders.map(order => ({
      ...order,
      items: getItems.all(order.id)
    }))
  });
});

// ==============================
// PUBLIC PRODUCTS
// ==============================

app.get("/api/products", (req, res) => {
  res.json(
    db.prepare("SELECT * FROM products ORDER BY id DESC").all()
  );
});

// ==============================
// ADMIN IMAGE UPLOAD
// ==============================

app.post("/api/upload", requireAdmin, (req, res) => {
  upload.single("image")(req, res, (error) => {
    if (error) {
      return res.status(400).json({
        success: false,
        error: error.message
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: "Please select an image."
      });
    }

    res.json({
      success: true,
      image: "/uploads/" + req.file.filename,
      message: "Image uploaded successfully!"
    });
  });
});

// ==============================
// ADMIN PRODUCT MANAGEMENT
// ==============================

app.post("/api/products", requireAdmin, (req, res) => {
  const { name, category, price, image, description, stock } = req.body;

  const productPrice = Number(price);
  const productStock = Number(stock);

  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 150 ||
    !categories.includes(category) ||
    !Number.isFinite(productPrice) ||
    productPrice <= 0 ||
    !Number.isInteger(productStock) ||
    productStock < 0 ||
    typeof image !== "string" ||
    typeof description !== "string"
  ) {
    return res.status(400).json({
      error: "Invalid product details."
    });
  }

  const result = db.prepare(`
    INSERT INTO products (name, category, price, image, description, stock)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    name.trim(),
    category,
    productPrice,
    image.trim(),
    description.trim(),
    productStock
  );

  res.status(201).json({
    success: true,
    id: result.lastInsertRowid,
    message: "Product added successfully!"
  });
});

// ==============================
// UPDATE PRODUCT + OLD IMAGE CLEANUP
// ==============================

app.put("/api/products/:id", requireAdmin, (req, res) => {
  const { name, category, price, image, description, stock } = req.body;

  const productPrice = Number(price);
  const productStock = Number(stock);

  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.trim().length > 150 ||
    !categories.includes(category) ||
    !Number.isFinite(productPrice) ||
    productPrice <= 0 ||
    !Number.isInteger(productStock) ||
    productStock < 0 ||
    typeof image !== "string" ||
    typeof description !== "string"
  ) {
    return res.status(400).json({
      error: "Invalid product details."
    });
  }

  const productId = Number(req.params.id);

  if (!Number.isInteger(productId) || productId < 1) {
    return res.status(400).json({
      error: "Invalid product ID."
    });
  }

  const oldProduct = db.prepare(
    "SELECT image FROM products WHERE id = ?"
  ).get(productId);

  if (!oldProduct) {
    return res.status(404).json({
      error: "Product not found."
    });
  }

  const newImage = image.trim();

  const result = db.prepare(`
    UPDATE products
    SET name=?, category=?, price=?, image=?, description=?, stock=?
    WHERE id=?
  `).run(
    name.trim(),
    category,
    productPrice,
    newImage,
    description.trim(),
    productStock,
    productId
  );

  if (!result.changes) {
    return res.status(404).json({
      error: "Product not found."
    });
  }

  if (oldProduct.image !== newImage) {
    deleteUploadedImageIfUnused(oldProduct.image);
  }

  res.json({
    success: true,
    message: "Product updated!"
  });
});

// ==============================
// DELETE PRODUCT + IMAGE CLEANUP
// ==============================

app.delete("/api/products/:id", requireAdmin, (req, res) => {
  try {
    const productId = Number(req.params.id);

    if (!Number.isInteger(productId) || productId < 1) {
      return res.status(400).json({
        error: "Invalid product ID."
      });
    }

    const product = db.prepare(
      "SELECT image FROM products WHERE id = ?"
    ).get(productId);

    if (!product) {
      return res.status(404).json({
        error: "Product not found."
      });
    }

    const result = db.prepare(
      "DELETE FROM products WHERE id = ?"
    ).run(productId);

    if (!result.changes) {
      return res.status(404).json({
        error: "Product not found."
      });
    }

    deleteUploadedImageIfUnused(product.image);

    res.json({
      success: true,
      message: "Product deleted!"
    });

  } catch (error) {
    res.status(409).json({
      error: "This product is linked to an existing order and cannot be deleted."
    });
  }
});

// ==============================
// PLACE CUSTOMER ORDER
// ==============================

app.post("/api/orders", requireCustomer, (req, res) => {
  const { customer_name, phone, address, items } = req.body;

  if (
    typeof customer_name !== "string" ||
    !customer_name.trim() ||
    String(phone) !== req.customer.phone ||
    typeof address !== "string" ||
    !address.trim() ||
    address.trim().length > 1000 ||
    !Array.isArray(items) ||
    items.length === 0 ||
    items.length > 100
  ) {
    return res.status(400).json({
      error: "Invalid order details or customer phone mismatch."
    });
  }

  const createOrder = db.transaction(() => {
    const quantities = new Map();

    for (const item of items) {
      const id = Number(item.product_id);
      const quantity = Number(item.quantity);

      if (
        !Number.isInteger(id) ||
        id < 1 ||
        !Number.isInteger(quantity) ||
        quantity < 1
      ) {
        throw new Error("Invalid product or quantity.");
      }

      quantities.set(id, (quantities.get(id) || 0) + quantity);
    }

    let total = 0;
    const orderProducts = [];

    for (const [id, quantity] of quantities) {
      const product = db.prepare(
        "SELECT id, price, stock FROM products WHERE id=?"
      ).get(id);

      if (!product) {
        throw new Error("Product not found: " + id);
      }

      if (product.stock < quantity) {
        throw new Error("Insufficient stock for product ID " + id);
      }

      total += product.price * quantity;
      orderProducts.push({ product, quantity });
    }

    const order = db.prepare(`
      INSERT INTO orders (customer_id, customer_name, phone, address, total)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      req.customer.id,
      customer_name.trim(),
      req.customer.phone,
      address.trim(),
      total
    );

    for (const item of orderProducts) {
      db.prepare(`
        INSERT INTO order_items (order_id, product_id, quantity, price)
        VALUES (?, ?, ?, ?)
      `).run(
        order.lastInsertRowid,
        item.product.id,
        item.quantity,
        item.product.price
      );

      db.prepare(
        "UPDATE products SET stock = stock - ? WHERE id = ?"
      ).run(item.quantity, item.product.id);
    }

    return order.lastInsertRowid;
  });

  try {
    const orderId = createOrder();

    res.status(201).json({
      success: true,
      order_id: orderId,
      message: "COD order placed successfully!"
    });
  } catch (error) {
    res.status(400).json({
      error: error.message
    });
  }
});

// ==============================
// CUSTOMER ORDER TRACKING
// ==============================

app.get("/api/orders/track", (req, res) => {
  const orderId = Number(req.query.order_id);
  const phone = String(req.query.phone || "").trim();

  if (
    !Number.isInteger(orderId) ||
    orderId < 1 ||
    !/^[0-9]{10}$/.test(phone)
  ) {
    return res.status(400).json({
      success: false,
      error: "Please enter a valid Order ID and 10-digit phone number."
    });
  }

  const order = db.prepare(`
    SELECT id, customer_name, total, status, created_at
    FROM orders WHERE id = ? AND phone = ?
  `).get(orderId, phone);

  if (!order) {
    return res.status(404).json({
      success: false,
      error: "Order not found. Please check your Order ID and phone number."
    });
  }

  const items = db.prepare(`
    SELECT oi.product_id, oi.quantity, oi.price,
           p.name AS product_name
    FROM order_items oi
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ?
  `).all(orderId);

  res.json({
    success: true,
    order: { ...order, items }
  });
});

// ==============================
// ADMIN: GET ALL ORDERS
// ==============================

app.get("/api/orders", requireAdmin, (req, res) => {
  const orders = db.prepare(
    "SELECT * FROM orders ORDER BY id DESC"
  ).all();

  const getItems = db.prepare(`
    SELECT oi.product_id, oi.quantity, oi.price,
           p.name AS product_name
    FROM order_items oi
    LEFT JOIN products p ON p.id = oi.product_id
    WHERE oi.order_id = ?
  `);

  res.json(orders.map(order => ({
    ...order,
    items: getItems.all(order.id)
  })));
});

// ==============================
// ADMIN: UPDATE ORDER STATUS
// ==============================

app.patch("/api/orders/:id", requireAdmin, (req, res) => {
  const { status } = req.body;

  if (!allowedStatuses.includes(status)) {
    return res.status(400).json({
      error: "Invalid order status."
    });
  }

  const result = db.prepare(
    "UPDATE orders SET status=? WHERE id=?"
  ).run(status, req.params.id);

  if (!result.changes) {
    return res.status(404).json({
      error: "Order not found."
    });
  }

  res.json({
    success: true,
    message: "Order status updated!"
  });
});

// ==============================
// CLEAN EXPIRED SESSIONS
// ==============================

db.prepare("DELETE FROM customer_sessions WHERE expires_at <= ?")
  .run(Date.now());

db.prepare("DELETE FROM admin_sessions WHERE expires_at <= ?")
  .run(Date.now());

// ==============================
// SERVER ERROR HANDLER
// ==============================

app.use((error, req, res, next) => {
  console.error(error);

  if (res.headersSent) {
    return next(error);
  }

  res.status(500).json({
    success: false,
    error: "Something went wrong on the server."
  });
});

// ==============================
// START SERVER
// ==============================

app.listen(PORT, () => {
  console.log("Database initialized successfully!");
  console.log(`Premium Store running at http://localhost:${PORT}`);
});