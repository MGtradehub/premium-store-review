const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const test = require("node:test");
const { createApp } = require("../server");
const { FakeDatabase } = require("../test-support/fake-database");

async function startApp(options = {}) {
  const uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), "premium-store-test-"));
  const sourceUploads = path.join(__dirname, "..", "uploads");
  const legacyImageName = fs.readdirSync(sourceUploads).find(name => name.toLowerCase().endsWith(".png"));
  if (legacyImageName) {
    fs.copyFileSync(path.join(sourceUploads, legacyImageName), path.join(uploadDir, legacyImageName));
  }
  const app = createApp({
    database: new FakeDatabase(),
    adminUsername: "test-admin",
    adminPassword: "a-long-test-password",
    storageConfig: {
      url: "https://unit-test.supabase.co",
      serviceRoleKey: "server-only-test-secret",
      bucket: "product-images"
    },
    uploadDir,
    fetchImpl: async () => ({ ok: true, status: 200 }),
    ...options
  });
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    app,
    database: options.database || app.locals.database,
    legacyImageName,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    close: async () => {
      await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      fs.rmSync(uploadDir, { recursive: true, force: true });
    }
  };
}

async function call(baseUrl, route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const body = await response.text();
  let json = null;
  try {
    json = body ? JSON.parse(body) : null;
  } catch {}
  return { response, body, json };
}

function cookieFrom(response, name) {
  const headers = response.headers.getSetCookie?.() || [response.headers.get("set-cookie") || ""];
  const header = headers.find(value => value.startsWith(`${name}=`));
  assert.ok(header, `${name} cookie should be set`);
  return header.split(";", 1)[0];
}

test("existing storefront and all customer/admin commerce routes work together", async () => {
  const database = new FakeDatabase();
  let uploadRequest;
  const service = await startApp({
    database,
    fetchImpl: async (url, options) => {
      uploadRequest = { url, options };
      return { ok: true, status: 200 };
    }
  });

  try {
    const home = await call(service.baseUrl, "/");
    assert.equal(home.response.status, 200);
    assert.match(home.body, /Premium Store/i);
    assert.equal((await call(service.baseUrl, "/style.css")).response.status, 200);
    assert.equal((await call(service.baseUrl, "/admin.html")).response.status, 200);
    assert.equal((await call(service.baseUrl, "/admin.js")).response.status, 200);
    if (service.legacyImageName) {
      const legacyImage = await fetch(`${service.baseUrl}/uploads/${service.legacyImageName}`);
      assert.equal(legacyImage.status, 200);
      assert.equal(Buffer.from(await legacyImage.arrayBuffer()).length, fs.statSync(path.join(__dirname, "..", "uploads", service.legacyImageName)).size);
    }
    assert.equal((await call(service.baseUrl, "/server.js")).response.status, 404);
    assert.equal((await call(service.baseUrl, "/api/status")).json.success, true);
    assert.deepEqual((await call(service.baseUrl, "/api/products")).json, []);
    assert.equal((await call(service.baseUrl, "/api/orders")).response.status, 401);
    assert.equal((await call(service.baseUrl, "/api/products", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}"
    })).response.status, 401);

    const deniedAdmin = await call(service.baseUrl, "/api/admin/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "wrong", password: "wrong" })
    });
    assert.equal(deniedAdmin.response.status, 401);
    const adminLogin = await call(service.baseUrl, "/api/admin/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "test-admin", password: "a-long-test-password" })
    });
    assert.equal(adminLogin.response.status, 200);
    const adminCookie = cookieFrom(adminLogin.response, "admin_session");
    assert.equal((await call(service.baseUrl, "/api/admin/auth/me", { headers: { Cookie: adminCookie } })).json.admin.username, "test-admin");

    const product = {
      name: "Test Shirt", category: "Fashion & Clothing", price: 24.5,
      image: "https://images.example/shirt.jpg", description: "Test product", stock: 4
    };
    const created = await call(service.baseUrl, "/api/products", {
      method: "POST", headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify(product)
    });
    assert.equal(created.response.status, 201);
    const productId = created.json.id;
    assert.equal((await call(service.baseUrl, "/api/products")).json[0].name, product.name);
    const edited = await call(service.baseUrl, `/api/products/${productId}`, {
      method: "PUT", headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ ...product, price: 25, stock: 4 })
    });
    assert.equal(edited.response.status, 200);
    const disposable = await call(service.baseUrl, "/api/products", {
      method: "POST", headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ ...product, name: "Temporary product" })
    });
    assert.equal(disposable.response.status, 201);
    assert.equal((await call(service.baseUrl, `/api/products/${disposable.json.id}`, {
      method: "DELETE", headers: { Cookie: adminCookie }
    })).response.status, 200);

    const uploadForm = new FormData();
    uploadForm.append("image", new Blob([Buffer.from("fake-png")], { type: "image/png" }), "shirt.png");
    const uploaded = await call(service.baseUrl, "/api/upload", {
      method: "POST", headers: { Cookie: adminCookie }, body: uploadForm
    });
    assert.equal(uploaded.response.status, 201);
    assert.match(uploaded.json.image, /^https:\/\/unit-test\.supabase\.co\/storage\/v1\/object\/public\//);
    assert.equal(uploadRequest.options.headers.Authorization, "Bearer server-only-test-secret");
    assert.equal(uploaded.body.includes("server-only-test-secret"), false);

    const signup = await call(service.baseUrl, "/api/auth/signup", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "A Customer", phone: "9876543210", password: "good-password-1" })
    });
    assert.equal(signup.response.status, 201);
    const customerCookie = cookieFrom(signup.response, "customer_session");
    assert.equal((await call(service.baseUrl, "/api/auth/me", { headers: { Cookie: customerCookie } })).json.customer.name, "A Customer");
    const duplicateSignup = await call(service.baseUrl, "/api/auth/signup", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Another Name", phone: "9876543210", password: "good-password-1" })
    });
    assert.equal(duplicateSignup.response.status, 409);
    const customerLogin = await call(service.baseUrl, "/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: "9876543210", password: "good-password-1" })
    });
    assert.equal(customerLogin.response.status, 200);
    const signedInCookie = cookieFrom(customerLogin.response, "customer_session");
    assert.equal((await call(service.baseUrl, "/api/auth/me", { headers: { Cookie: signedInCookie } })).response.status, 200);

    const order = await call(service.baseUrl, "/api/orders", {
      method: "POST", headers: { Cookie: signedInCookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        customer_name: "A Customer", phone: "9876543210", address: "10 Test Road",
        items: [{ product_id: productId, quantity: 2 }]
      })
    });
    assert.equal(order.response.status, 201);
    assert.equal(database.state.products[0].stock, 2);
    assert.equal(Number(database.state.orders[0].subtotal), 50);
    assert.equal(Number(database.state.orders[0].cod_fee), 40);
    assert.equal(database.state.orders[0].payment_method, "COD");
    assert.equal(Number(database.state.orders[0].total), 90);
    assert.equal(Number(order.json.subtotal), 50);
    assert.equal(Number(order.json.cod_fee), 40);
    assert.equal(Number(order.json.total), 90);
    const insufficient = await call(service.baseUrl, "/api/orders", {
      method: "POST", headers: { Cookie: signedInCookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        customer_name: "A Customer", phone: "9876543210", address: "10 Test Road",
        items: [{ product_id: productId, quantity: 3 }]
      })
    });
    assert.equal(insufficient.response.status, 400);
    assert.equal(database.state.products[0].stock, 2);
    assert.equal(database.state.orders.length, 1);

    const myOrders = await call(service.baseUrl, "/api/my-orders", { headers: { Cookie: signedInCookie } });
    assert.equal(myOrders.json.orders.length, 1);
    assert.equal(myOrders.json.orders[0].items[0].product_name, "Test Shirt");
    assert.equal((await call(service.baseUrl, `/api/orders/track?order_id=${order.json.order_id}&phone=9876543210`)).json.order.id, order.json.order_id);
    assert.equal((await call(service.baseUrl, "/api/orders", { headers: { Cookie: adminCookie } })).json.length, 1);
    const status = await call(service.baseUrl, `/api/orders/${order.json.order_id}`, {
      method: "PATCH", headers: { Cookie: adminCookie, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "Shipped" })
    });
    assert.equal(status.response.status, 200);
    assert.equal(database.state.orders[0].status, "Shipped");
    assert.equal((await call(service.baseUrl, `/api/products/${productId}`, {
      method: "DELETE", headers: { Cookie: adminCookie }
    })).response.status, 409);

    const sqlWithValues = database.queries.filter(({ sql }) => /9876543210|Test Shirt/.test(sql));
    assert.equal(sqlWithValues.length, 0, "customer and product values must not be interpolated into SQL text");
    assert.ok(database.queries.some(({ sql, values }) => /phone = \$\d+/.test(sql) && values.includes("9876543210")));

    await call(service.baseUrl, "/api/auth/logout", { method: "POST", headers: { Cookie: signedInCookie } });
    assert.equal((await call(service.baseUrl, "/api/auth/me", { headers: { Cookie: signedInCookie } })).response.status, 401);
    await call(service.baseUrl, "/api/auth/logout", { method: "POST", headers: { Cookie: customerCookie } });
    await call(service.baseUrl, "/api/admin/auth/logout", { method: "POST", headers: { Cookie: adminCookie } });
    assert.equal((await call(service.baseUrl, "/api/admin/auth/me", { headers: { Cookie: adminCookie } })).response.status, 401);
  } finally {
    await service.close();
  }
});
