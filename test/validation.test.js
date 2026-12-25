const assert = require("node:assert/strict");
const test = require("node:test");
const {
  positiveId,
  validateCheckout,
  validateProduct
} = require("../lib/validation");
const { calculateOrderTotal } = require("../lib/money");
const {
  localUploadRelativePath,
  sqliteTimestamp,
  storagePublicUrl
} = require("../scripts/migrate-sqlite-to-postgres");

test("product input is validated and normalized", () => {
  assert.equal(validateProduct({ name: " ", category: "Fashion & Clothing" }), null);
  assert.equal(validateProduct({
    name: " Shirt ", category: "Fashion & Clothing", price: 30, image: "/uploads/a.png",
    description: " Basic ", stock: 3
  }).name, "Shirt");
  assert.equal(validateProduct({
    name: "Shirt", category: "Unknown", price: 30, image: "/uploads/a.png",
    description: "Basic", stock: 3
  }), null);
});

test("checkout rejects invalid customer details and aggregates duplicate product lines", () => {
  const customer = { id: 1, name: "Customer", phone: "9876543210" };
  assert.match(validateCheckout({ customer_name: "Customer", phone: "0000000000", address: "Road", items: [] }, customer).error, /phone mismatch/);
  const valid = validateCheckout({
    customer_name: "Customer", phone: customer.phone, address: "Road",
    items: [{ product_id: 2, quantity: 1 }, { product_id: "2", quantity: 3 }]
  }, customer);
  assert.equal(valid.quantities.get(2), 4);
});

test("IDs and SQLite upload references reject unsafe values", () => {
  assert.equal(positiveId("4"), 4);
  assert.equal(positiveId("4 OR 1=1"), null);
  assert.equal(localUploadRelativePath("/uploads/nested/picture.png"), "nested/picture.png");
  assert.throws(() => localUploadRelativePath("/uploads/../secret.png"), /Invalid local upload reference/);
});

test("migration date and public URL conversion are stable", () => {
  assert.equal(sqliteTimestamp("2025-01-02 03:04:05"), "2025-01-02T03:04:05Z");
  assert.equal(sqliteTimestamp("2025-01-02T03:04:05+00:00"), "2025-01-02T03:04:05+00:00");
  assert.equal(
    storagePublicUrl("https://project.supabase.co", "product-images", "legacy/uploads/a b.png"),
    "https://project.supabase.co/storage/v1/object/public/product-images/legacy/uploads/a%20b.png"
  );
});

test("checkout totals retain exact decimal prices", () => {
  const total = calculateOrderTotal([
    { product: { price: "0.1" }, quantity: 3 },
    { product: { price: "0.20" }, quantity: 3 }
  ]);
  assert.equal(total, "0.9");
  assert.equal(calculateOrderTotal([{ product: { price: "not-a-price" }, quantity: 1 }]), null);
});
