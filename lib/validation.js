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

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function validateProduct(input) {
  if (!input || typeof input !== "object") return null;

  const name = typeof input.name === "string" ? input.name.trim() : "";
  const price = Number(input.price);
  const stock = Number(input.stock);
  const image = typeof input.image === "string" ? input.image.trim() : null;
  const description = typeof input.description === "string"
    ? input.description.trim()
    : null;

  if (!name || name.length > 150 || !categories.includes(input.category)) return null;
  if (!Number.isFinite(price) || price <= 0) return null;
  if (!Number.isSafeInteger(stock) || stock < 0) return null;
  if (image === null || image.length > 2048 || description === null || description.length > 10000) return null;

  return {
    name,
    category: input.category,
    price,
    image,
    description,
    stock
  };
}

function validateCheckout(input, customer) {
  if (!input || typeof input !== "object") return { error: "Invalid order details." };
  const customerName = typeof input.customer_name === "string" ? input.customer_name.trim() : "";
  const phone = String(input.phone ?? "");
  const address = typeof input.address === "string" ? input.address.trim() : "";

  if (!customerName || customerName.length > 80 || phone !== customer?.phone || !address || address.length > 1000) {
    return { error: "Invalid order details or customer phone mismatch." };
  }
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 100) {
    return { error: "Invalid order details." };
  }

  const quantities = new Map();
  for (const item of input.items) {
    const id = positiveId(item?.product_id);
    const quantity = Number(item?.quantity);
    if (!id || !Number.isSafeInteger(quantity) || quantity < 1) {
      return { error: "Invalid product or quantity." };
    }
    const combined = (quantities.get(id) || 0) + quantity;
    if (!Number.isSafeInteger(combined)) return { error: "Invalid product quantity." };
    quantities.set(id, combined);
  }

  return { customerName, phone, address, quantities };
}

module.exports = {
  allowedStatuses,
  categories,
  positiveId,
  validateCheckout,
  validateProduct
};
