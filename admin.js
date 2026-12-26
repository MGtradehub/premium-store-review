const loginScreen = document.getElementById("loginScreen");
const dashboardScreen = document.getElementById("dashboardScreen");

const loginForm = document.getElementById("loginForm");
const loginMessage = document.getElementById("loginMessage");
const loginButton = document.getElementById("loginButton");

const logoutButton = document.getElementById("logoutButton");

const productForm = document.getElementById("productForm");
const productList = document.getElementById("productList");
const message = document.getElementById("message");

const ordersList = document.getElementById("ordersList");
const orderMessage = document.getElementById("orderMessage");

const productsTab = document.getElementById("productsTab");
const ordersTab = document.getElementById("ordersTab");

const productsSection = document.getElementById("productsSection");
const ordersSection = document.getElementById("ordersSection");

const imageFile = document.getElementById("imageFile");
const imageInput = document.getElementById("image");
const imagePreviewBox = document.getElementById("imagePreviewBox");
const imagePreview = document.getElementById("imagePreview");
const imageUploadStatus = document.getElementById("imageUploadStatus");

let editingId = null;
let products = [];
let orders = [];
let previewObjectURL = null;

const categories = [
  "Fashion & Clothing",
  "Accessories",
  "Electronics & Gadgets",
  "Home & Living",
  "Beauty & Personal Care"
];

const statuses = [
  "Pending",
  "Confirmed",
  "Shipped",
  "Delivered",
  "Cancelled"
];

const allowedImageTypes = [
  "image/jpeg",
  "image/png",
  "image/webp"
];

const MAX_IMAGE_SIZE = 5 * 1024 * 1024;

// ==============================
// API HELPER
// ==============================

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...options.headers
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401 && url !== "/api/admin/auth/login") {
      showLogin("Your admin session expired. Please login again.");
    }

    throw new Error(data.error || data.message || "Request failed.");
  }

  return data;
}

// ==============================
// COMMON FUNCTIONS
// ==============================

function money(value) {
  return "₹" + Number(value || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2
  });
}

function showLogin(error = "") {
  dashboardScreen.classList.add("hidden");
  loginScreen.classList.remove("hidden");

  loginMessage.textContent = error;
  loginMessage.classList.remove("success-text");
}

function showDashboard() {
  loginScreen.classList.add("hidden");
  dashboardScreen.classList.remove("hidden");

  loadDashboard();
}

// ==============================
// IMAGE PREVIEW
// ==============================

function clearImagePreview() {
  if (previewObjectURL) {
    URL.revokeObjectURL(previewObjectURL);
    previewObjectURL = null;
  }

  imagePreview.src = "";
  imagePreviewBox.classList.add("hidden");
  imageUploadStatus.textContent = "";
}

function showImagePreview(source, status) {
  imagePreview.src = source;
  imagePreviewBox.classList.remove("hidden");
  imageUploadStatus.textContent = status;
}

imageFile.addEventListener("change", () => {
  const file = imageFile.files[0];

  message.textContent = "";
  message.classList.remove("success-text");

  if (!file) {
    if (imageInput.value) {
      showImagePreview(imageInput.value, "Current product image");
    } else {
      clearImagePreview();
    }
    return;
  }

  if (!allowedImageTypes.includes(file.type)) {
    imageFile.value = "";
    message.textContent = "Only JPG, PNG and WEBP images are allowed.";
    message.classList.remove("success-text");
    return;
  }

  if (file.size > MAX_IMAGE_SIZE) {
    imageFile.value = "";
    message.textContent = "Image size must be less than 5 MB.";
    message.classList.remove("success-text");
    return;
  }

  if (previewObjectURL) {
    URL.revokeObjectURL(previewObjectURL);
  }

  previewObjectURL = URL.createObjectURL(file);

  showImagePreview(
    previewObjectURL,
    `${file.name} · ${(file.size / (1024 * 1024)).toFixed(2)} MB · Ready to upload`
  );
});

// ==============================
// UPLOAD IMAGE TO SERVER
// ==============================

async function uploadProductImage(file) {
  const formData = new FormData();
  formData.append("image", file);

  const response = await fetch("/api/upload", {
    method: "POST",
    credentials: "same-origin",
    body: formData
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401) {
      showLogin("Your admin session expired. Please login again.");
    }

    throw new Error(data.error || data.message || "Image upload failed.");
  }

  if (!data.image) {
    throw new Error("Server did not return an image URL.");
  }

  return data.image;
}

// ==============================
// ADMIN LOGIN
// ==============================

loginForm.addEventListener("submit", async event => {
  event.preventDefault();

  const username = document.getElementById("adminUsername").value.trim();
  const password = document.getElementById("adminPassword").value;

  loginButton.disabled = true;
  loginButton.textContent = "Logging in...";
  loginMessage.textContent = "";

  try {
    await api("/api/admin/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password })
    });

    loginForm.reset();
    loginMessage.textContent = "";
    showDashboard();

  } catch (error) {
    loginMessage.textContent = error.message;
  } finally {
    loginButton.disabled = false;
    loginButton.textContent = "Login to Dashboard";
  }
});

// ==============================
// ADMIN LOGOUT
// ==============================

logoutButton.addEventListener("click", async () => {
  logoutButton.disabled = true;

  try {
    await api("/api/admin/auth/logout", {
      method: "POST",
      body: JSON.stringify({})
    });
  } catch (error) {
    console.error(error);
  }

  logoutButton.disabled = false;
  showLogin("You have been logged out.");
});

// ==============================
// DASHBOARD STATISTICS
// ==============================

async function loadDashboard() {
  try {
    const results = await Promise.all([
      api("/api/products"),
      api("/api/orders")
    ]);

    products = results[0];
    orders = results[1];

    const revenue = orders
      .filter(order => order.status !== "Cancelled")
      .reduce((sum, order) => sum + Number(order.total || 0), 0);

    const pending = orders.filter(
      order => order.status === "Pending"
    ).length;

    document.getElementById("totalProducts").textContent =
      products.length;

    document.getElementById("totalOrders").textContent =
      orders.length;

    document.getElementById("totalRevenue").textContent =
      money(revenue);

    document.getElementById("pendingOrders").textContent =
      pending;

    renderProducts();

    if (!ordersSection.classList.contains("hidden")) {
      renderOrders();
    }

  } catch (error) {
    console.error("Dashboard error:", error);
  }
}

// ==============================
// TAB SWITCHING
// ==============================

productsTab.addEventListener("click", () => {
  productsTab.classList.add("active");
  ordersTab.classList.remove("active");

  productsSection.classList.remove("hidden");
  ordersSection.classList.add("hidden");

  loadDashboard();
});

ordersTab.addEventListener("click", () => {
  ordersTab.classList.add("active");
  productsTab.classList.remove("active");

  ordersSection.classList.remove("hidden");
  productsSection.classList.add("hidden");

  loadOrders();
});

// ==============================
// LOAD PRODUCTS
// ==============================

async function loadProducts() {
  productList.innerHTML =
    '<tr><td colspan="5">Loading products...</td></tr>';

  try {
    products = await api("/api/products");
    renderProducts();
  } catch (error) {
    productList.innerHTML = "";

    const row = document.createElement("tr");
    const cell = document.createElement("td");

    cell.colSpan = 5;
    cell.textContent = error.message;

    row.appendChild(cell);
    productList.appendChild(row);
  }
}

function renderProducts() {
  productList.innerHTML = "";

  if (!products.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");

    cell.colSpan = 5;
    cell.textContent = "No products found.";

    row.appendChild(cell);
    productList.appendChild(row);
    return;
  }

  products.forEach(product => {
    const tr = document.createElement("tr");

    const name = document.createElement("td");
    name.textContent = product.name;

    const category = document.createElement("td");
    category.textContent = product.category;

    const price = document.createElement("td");
    price.textContent = money(product.price);

    const stock = document.createElement("td");
    stock.textContent = product.stock;

    const actions = document.createElement("td");

    const edit = document.createElement("button");
    edit.textContent = "Edit";
    edit.className = "edit";
    edit.addEventListener("click", () => editProduct(product.id));

    const remove = document.createElement("button");
    remove.textContent = "Delete";
    remove.className = "delete";
    remove.addEventListener("click", () => deleteProduct(product.id));

    actions.append(edit, remove);
    tr.append(name, category, price, stock, actions);

    productList.appendChild(tr);
  });
}

// ==============================
// ADD / UPDATE PRODUCT
// ==============================

productForm.addEventListener("submit", async event => {
  event.preventDefault();

  const wasEditing = editingId !== null;

  const saveButton = document.getElementById("saveButton");

  const selectedFile = imageFile.files[0];

  const product = {
    name: document.getElementById("name").value.trim(),
    category: document.getElementById("category").value,
    price: Number(document.getElementById("price").value),
    stock: Number(document.getElementById("stock").value),
    image: imageInput.value.trim(),
    description: document.getElementById("description").value.trim()
  };

  if (
    !product.name ||
    !categories.includes(product.category) ||
    !Number.isFinite(product.price) ||
    product.price <= 0 ||
    !Number.isInteger(product.stock) ||
    product.stock < 0
  ) {
    message.textContent = "Please enter valid product details.";
    message.classList.remove("success-text");
    return;
  }

  if (selectedFile) {
    if (!allowedImageTypes.includes(selectedFile.type)) {
      message.textContent = "Only JPG, PNG and WEBP images are allowed.";
      return;
    }

    if (selectedFile.size > MAX_IMAGE_SIZE) {
      message.textContent = "Image size must be less than 5 MB.";
      return;
    }
  }

  const url = wasEditing
    ? `/api/products/${editingId}`
    : "/api/products";

  const method = wasEditing ? "PUT" : "POST";

  saveButton.disabled = true;
  saveButton.textContent = selectedFile
    ? "Uploading image..."
    : wasEditing ? "Updating..." : "Adding...";

  message.textContent = "";
  message.classList.remove("success-text");

  try {
    // Upload image first, if a new image was selected.
    if (selectedFile) {
      const uploadedImage = await uploadProductImage(selectedFile);
      product.image = uploadedImage;
      imageInput.value = uploadedImage;

      imageUploadStatus.textContent = "Image uploaded successfully.";
    }

    // Save product details.
    saveButton.textContent = wasEditing ? "Updating..." : "Adding...";

    const result = await api(url, {
      method,
      body: JSON.stringify(product)
    });

    message.textContent = result.message || "Product saved successfully.";
    message.classList.add("success-text");

    resetProductForm();
    await loadDashboard();

  } catch (error) {
    message.textContent = error.message;
    message.classList.remove("success-text");
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = editingId !== null
      ? "Update Product"
      : "Add Product";
  }
});

// ==============================
// EDIT PRODUCT
// ==============================

function editProduct(id) {
  const product = products.find(
    item => Number(item.id) === Number(id)
  );

  if (!product) return;

  editingId = id;

  document.getElementById("name").value = product.name;
  document.getElementById("category").value = product.category;
  document.getElementById("price").value = product.price;
  document.getElementById("stock").value = product.stock;

  imageInput.value = product.image || "";
  imageFile.value = "";

  clearImagePreview();

  if (product.image) {
    showImagePreview(product.image, "Current product image. Select a new image to replace it.");
  }

  document.getElementById("description").value =
    product.description || "";

  document.getElementById("formTitle").textContent = "Edit Product";
  document.getElementById("saveButton").textContent = "Update Product";
  document.getElementById("cancelButton").hidden = false;

  message.textContent = "";
  message.classList.remove("success-text");

  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ==============================
// RESET PRODUCT FORM
// ==============================

function resetProductForm() {
  editingId = null;

  productForm.reset();

  imageInput.value = "";
  imageFile.value = "";

  clearImagePreview();

  document.getElementById("stock").value = 1;
  document.getElementById("formTitle").textContent = "Add New Product";
  document.getElementById("saveButton").textContent = "Add Product";
  document.getElementById("cancelButton").hidden = true;
}

document.getElementById("cancelButton").addEventListener("click", () => {
  resetProductForm();
  message.textContent = "";
  message.classList.remove("success-text");
});

// ==============================
// DELETE PRODUCT
// ==============================

async function deleteProduct(id) {
  const confirmed = confirm(
    "Are you sure you want to delete this product?"
  );

  if (!confirmed) return;

  try {
    const result = await api(`/api/products/${id}`, {
      method: "DELETE"
    });

    message.textContent = result.message;
    message.classList.add("success-text");

    await loadDashboard();

  } catch (error) {
    message.textContent = error.message;
    message.classList.remove("success-text");
  }
}

// ==============================
// LOAD CUSTOMER ORDERS
// ==============================

async function loadOrders() {
  ordersList.textContent = "Loading customer orders...";
  orderMessage.textContent = "";

  try {
    orders = await api("/api/orders");
    renderOrders();
    await updateOrderStats();

  } catch (error) {
    ordersList.textContent = error.message;
  }
}

function renderOrders() {
  ordersList.innerHTML = "";

  if (!orders.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "No customer orders yet.";

    ordersList.appendChild(empty);
    return;
  }

  orders.forEach(order => {
    const card = document.createElement("article");
    card.className = "order-card";

    const top = document.createElement("div");
    top.className = "order-top";

    const heading = document.createElement("h3");
    heading.textContent = `Order #${order.id}`;

    const date = document.createElement("span");
    date.textContent = order.created_at || "";

    top.append(heading, date);

    const customer = document.createElement("p");
    customer.textContent = `Customer: ${order.customer_name}`;

    const phone = document.createElement("p");
    phone.textContent = `Phone: ${order.phone}`;

    const address = document.createElement("p");
    address.textContent = `Address: ${order.address}`;

    const itemsBox = document.createElement("div");
    itemsBox.className = "order-items";

    const itemsHeading = document.createElement("strong");
    itemsHeading.textContent = "Ordered Products";
    itemsBox.appendChild(itemsHeading);

    (order.items || []).forEach(item => {
      const line = document.createElement("p");

      line.textContent =
        `${item.product_name || "Product #" + item.product_id} × ${item.quantity} — ${money(item.price * item.quantity)}`;

      itemsBox.appendChild(line);
    });

    const total = document.createElement("h3");
    total.className = "order-total";
    total.textContent = `Subtotal: ${order.subtotal == null ? "Not recorded" : money(order.subtotal)} | COD: ${money(order.cod_fee || 0)} | Final Payable: ${money(order.total)} (${order.payment_method || "COD"})`;

    const statusLabel = document.createElement("p");
    statusLabel.textContent = "Order Status";

    const statusSelect = document.createElement("select");
    statusSelect.className = "order-status";

    statuses.forEach(status => {
      const option = document.createElement("option");

      option.value = status;
      option.textContent = status;
      option.selected = order.status === status;

      statusSelect.appendChild(option);
    });

    const updateButton = document.createElement("button");
    updateButton.textContent = "Update Order Status";
    updateButton.className = "primary-btn order-update";

    updateButton.addEventListener("click", async () => {
      updateButton.disabled = true;
      updateButton.textContent = "Updating...";

      try {
        const result = await api(`/api/orders/${order.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            status: statusSelect.value
          })
        });

        orderMessage.textContent = result.message;
        orderMessage.classList.add("success-text");

        await loadOrders();

      } catch (error) {
        orderMessage.textContent = error.message;
        orderMessage.classList.remove("success-text");
      } finally {
        updateButton.disabled = false;
        updateButton.textContent = "Update Order Status";
      }
    });

    card.append(
      top,
      customer,
      phone,
      address,
      itemsBox,
      total,
      statusLabel,
      statusSelect,
      updateButton
    );

    ordersList.appendChild(card);
  });
}

// ==============================
// UPDATE ORDER STATISTICS
// ==============================

async function updateOrderStats() {
  document.getElementById("totalOrders").textContent = orders.length;

  document.getElementById("pendingOrders").textContent =
    orders.filter(order => order.status === "Pending").length;

  const revenue = orders
    .filter(order => order.status !== "Cancelled")
    .reduce((sum, order) => sum + Number(order.total || 0), 0);

  document.getElementById("totalRevenue").textContent = money(revenue);
}

// ==============================
// REFRESH ORDERS
// ==============================

document.getElementById("refreshOrders").addEventListener(
  "click",
  loadOrders
);

// ==============================
// CHECK EXISTING ADMIN SESSION
// ==============================

async function checkAdminSession() {
  try {
    await api("/api/admin/auth/me");
    showDashboard();
  } catch (error) {
    showLogin();
  }
}

checkAdminSession();