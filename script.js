const categories = [
  "All Products",
  "Fashion & Clothing",
  "Accessories",
  "Electronics & Gadgets",
  "Home & Living",
  "Beauty & Personal Care"
];

let allProducts = [];
let selectedCategory = "All Products";
let cart = [];
let productModal = null;
let currentCustomer = null;

const categoryList = document.getElementById("categoryList");
const productGrid = document.getElementById("productGrid");
const statusMessage = document.getElementById("statusMessage");
const productCount = document.getElementById("productCount");

const openCartButton = document.getElementById("openCart");
const cartCount = document.getElementById("cartCount");
const cartSection = document.getElementById("cartSection");
const cartItems = document.getElementById("cartItems");
const cartTotal = document.getElementById("cartTotal");
const cartSubtotal = document.getElementById("cartSubtotal");
const cartCodFee = document.getElementById("cartCodFee");

const checkoutForm = document.getElementById("checkoutForm");
const orderMessage = document.getElementById("orderMessage");
const placeOrderButton = document.getElementById("placeOrder");

const trackOrderForm = document.getElementById("trackOrderForm");
const trackOrderId = document.getElementById("trackOrderId");
const trackPhone = document.getElementById("trackPhone");
const trackOrderButton = document.getElementById("trackOrderBtn");
const trackOrderMessage = document.getElementById("trackOrderMessage");
const trackingResult = document.getElementById("trackingResult");

// CUSTOMER ACCOUNT ELEMENTS
const accountButton = document.getElementById("accountButton");
const accountAuthBox = document.getElementById("accountAuthBox");
const accountDashboard = document.getElementById("accountDashboard");
const accountAuthMessage = document.getElementById("accountAuthMessage");

const loginTab = document.getElementById("loginTab");
const signupTab = document.getElementById("signupTab");
const loginForm = document.getElementById("loginForm");
const signupForm = document.getElementById("signupForm");

const loginSubmit = document.getElementById("loginSubmit");
const signupSubmit = document.getElementById("signupSubmit");

const accountCustomerName = document.getElementById("accountCustomerName");
const accountCustomerPhone = document.getElementById("accountCustomerPhone");
const logoutButton = document.getElementById("logoutButton");

const customerAccount = document.getElementById("customerAccount");
const myOrdersSection = document.getElementById("myOrders");
const myOrdersContainer = document.getElementById("myOrdersContainer");
const refreshOrdersButton = document.getElementById("refreshOrders");
const ordersLoginButton = document.getElementById("ordersLoginButton");

// LOAD SAVED CART
try {
  cart = JSON.parse(localStorage.getItem("premiumStoreCart")) || [];

  if (!Array.isArray(cart)) {
    cart = [];
  }
} catch {
  cart = [];
}

function saveCart() {
  localStorage.setItem("premiumStoreCart", JSON.stringify(cart));
}

function formatPrice(price) {
  return "₹" + Number(price || 0).toLocaleString("en-IN");
}

function formatOrderDate(dateValue) {
  if (!dateValue) return "Not available";

  const date = new Date(dateValue);

  if (Number.isNaN(date.getTime())) {
    return String(dateValue);
  }

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

async function readResponse(response) {
  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(result.message || "Something went wrong.");
  }

  return result;
}

// CATEGORY SECTION
function renderCategories() {
  categoryList.innerHTML = "";

  categories.forEach(category => {
    const button = document.createElement("button");

    button.className =
      "category-btn" +
      (selectedCategory === category ? " active" : "");

    button.textContent = category;

    button.addEventListener("click", () => {
      selectedCategory = category;
      renderCategories();
      renderProducts();
    });

    categoryList.appendChild(button);
  });
}

// LOAD PRODUCTS FROM DATABASE
async function loadProducts() {
  statusMessage.textContent = "Loading products...";

  try {
    const response = await fetch("/api/products");
    allProducts = await readResponse(response);

    cart = cart.filter(item =>
      allProducts.some(product =>
        Number(product.id) === Number(item.id)
      )
    );

    cart = cart.map(item => {
      const product = allProducts.find(product =>
        Number(product.id) === Number(item.id)
      );

      const stock = Number(product.stock) || 0;

      return {
        ...item,
        quantity: Math.min(Number(item.quantity) || 1, stock)
      };
    }).filter(item => item.quantity > 0);

    saveCart();

    renderCategories();
    renderProducts();
    renderCart();

  } catch (error) {
    console.error(error);

    statusMessage.textContent =
      "Products could not be loaded. Please check the server.";

    productCount.textContent = "Unavailable";
  }
}

// DISPLAY PRODUCTS
function renderProducts() {
  productGrid.innerHTML = "";

  const filteredProducts =
    selectedCategory === "All Products"
      ? allProducts
      : allProducts.filter(product =>
          product.category === selectedCategory
        );

  productCount.textContent = `${filteredProducts.length} Products`;

  if (filteredProducts.length === 0) {
    statusMessage.textContent = allProducts.length
      ? "No products in this category yet."
      : "No products available yet. Check back soon.";

    return;
  }

  statusMessage.textContent = "";

  filteredProducts.forEach(product => {
    const card = document.createElement("article");
    card.className = "product-card";

    const imageBox = document.createElement("div");
    imageBox.className = "product-image";

    if (product.image) {
      const image = document.createElement("img");
      image.src = product.image;
      image.alt = product.name;
      image.loading = "lazy";

      image.onerror = () => {
        imageBox.innerHTML = "";

        const fallback = document.createElement("span");
        fallback.className = "no-image";
        fallback.textContent = "Image unavailable";

        imageBox.appendChild(fallback);
      };

      imageBox.appendChild(image);
    } else {
      const fallback = document.createElement("span");
      fallback.className = "no-image";
      fallback.textContent = "No image available";
      imageBox.appendChild(fallback);
    }

    const info = document.createElement("div");
    info.className = "product-info";

    const category = document.createElement("p");
    category.className = "product-category";
    category.textContent = product.category;

    const name = document.createElement("h3");
    name.textContent = product.name;

    const price = document.createElement("p");
    price.className = "product-price";
    price.textContent = formatPrice(product.price);

    const stock = document.createElement("p");
    stock.className = "product-stock";

    const availableStock = Number(product.stock) || 0;

    stock.textContent = availableStock > 0
      ? "In stock"
      : "Currently unavailable";

    const detailsButton = document.createElement("button");
    detailsButton.className = "view-details-btn";
    detailsButton.textContent = "View Details";

    detailsButton.addEventListener("click", () => {
      openProductDetails(product);
    });

    const addButton = document.createElement("button");
    addButton.className = "add-cart-btn";

    addButton.textContent = availableStock > 0
      ? "Add to Cart"
      : "Out of Stock";

    addButton.disabled = availableStock <= 0;

    addButton.addEventListener("click", () => {
      addToCart(product.id);
    });

    info.append(
      category,
      name,
      price,
      stock,
      detailsButton,
      addButton
    );

    card.append(imageBox, info);
    productGrid.appendChild(card);
  });
}

// PRODUCT DETAILS MODAL
function openProductDetails(product) {
  if (!productModal) {
    productModal = document.createElement("div");
    productModal.className = "product-modal";

    productModal.innerHTML = `
      <div class="product-modal-content">
        <button class="modal-close" type="button">×</button>
        <div class="modal-product-image"></div>

        <div class="modal-product-info">
          <p class="modal-category"></p>
          <h2 class="modal-name"></h2>
          <p class="modal-price"></p>
          <p class="modal-description"></p>
          <p class="modal-stock"></p>

          <label for="modalQuantity">Quantity</label>
          <input id="modalQuantity" type="number" min="1" value="1">

          <button class="modal-add-btn" type="button">
            Add to Cart
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(productModal);

    productModal.querySelector(".modal-close")
      .addEventListener("click", closeProductDetails);

    productModal.addEventListener("click", event => {
      if (event.target === productModal) {
        closeProductDetails();
      }
    });

    document.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        closeProductDetails();
      }
    });
  }

  const imageBox = productModal.querySelector(".modal-product-image");
  imageBox.innerHTML = "";

  if (product.image) {
    const image = document.createElement("img");
    image.src = product.image;
    image.alt = product.name;

    image.onerror = () => {
      imageBox.textContent = "Image unavailable";
    };

    imageBox.appendChild(image);
  } else {
    imageBox.textContent = "No image available";
  }

  const stock = Number(product.stock) || 0;

  productModal.querySelector(".modal-category").textContent =
    product.category;

  productModal.querySelector(".modal-name").textContent =
    product.name;

  productModal.querySelector(".modal-price").textContent =
    formatPrice(product.price);

  productModal.querySelector(".modal-description").textContent =
    product.description || "Product details coming soon.";

  productModal.querySelector(".modal-stock").textContent =
    stock > 0 ? `${stock} available` : "Currently unavailable";

  const quantityInput = productModal.querySelector("#modalQuantity");

  quantityInput.value = 1;
  quantityInput.max = stock;
  quantityInput.disabled = stock <= 0;

  const addButton = productModal.querySelector(".modal-add-btn");

  addButton.disabled = stock <= 0;
  addButton.textContent = stock > 0 ? "Add to Cart" : "Out of Stock";

  addButton.onclick = () => {
    const quantity = Number(quantityInput.value);

    if (!Number.isInteger(quantity) || quantity < 1) {
      alert("Please enter a valid quantity.");
      return;
    }

    if (quantity > stock) {
      alert("Maximum available stock reached.");
      return;
    }

    if (addToCart(product.id, quantity)) {
      closeProductDetails();
    }
  };

  productModal.classList.add("active");
  document.body.style.overflow = "hidden";
}

function closeProductDetails() {
  if (productModal) {
    productModal.classList.remove("active");
    document.body.style.overflow = "";
  }
}

// ADD TO CART
function addToCart(id, amount = 1) {
  const product = allProducts.find(item =>
    Number(item.id) === Number(id)
  );

  if (!product) return false;

  const stock = Number(product.stock) || 0;

  if (!Number.isInteger(amount) || amount < 1 || stock < 1) {
    alert("This product is currently unavailable.");
    return false;
  }

  const existingItem = cart.find(item =>
    Number(item.id) === Number(id)
  );

  const currentQuantity = existingItem
    ? Number(existingItem.quantity)
    : 0;

  if (currentQuantity + amount > stock) {
    alert("Sorry! Maximum available stock reached.");
    return false;
  }

  if (existingItem) {
    existingItem.quantity += amount;
  } else {
    cart.push({
      id: Number(product.id),
      quantity: amount
    });
  }

  saveCart();
  renderCart();

  return true;
}

// CHANGE QUANTITY
function changeQuantity(id, amount) {
  const item = cart.find(item =>
    Number(item.id) === Number(id)
  );

  const product = allProducts.find(product =>
    Number(product.id) === Number(id)
  );

  if (!item || !product) return;

  const newQuantity = item.quantity + amount;
  const stock = Number(product.stock) || 0;

  if (newQuantity > stock) {
    alert("Maximum available stock reached.");
    return;
  }

  if (newQuantity <= 0) {
    removeFromCart(id);
    return;
  }

  item.quantity = newQuantity;

  saveCart();
  renderCart();
}

// REMOVE PRODUCT
function removeFromCart(id) {
  cart = cart.filter(item =>
    Number(item.id) !== Number(id)
  );

  saveCart();
  renderCart();
}

// DISPLAY CART
function renderCart() {
  cartItems.innerHTML = "";

  let total = 0;
  let totalQuantity = 0;

  cart.forEach(item => {
    const product = allProducts.find(product =>
      Number(product.id) === Number(item.id)
    );

    if (!product) return;

    const quantity = Number(item.quantity);
    const subtotal = Number(product.price) * quantity;

    total += subtotal;
    totalQuantity += quantity;

    const row = document.createElement("div");
    row.className = "cart-item";

    const details = document.createElement("div");

    const name = document.createElement("h3");
    name.textContent = product.name;

    const price = document.createElement("p");
    price.textContent = `${formatPrice(product.price)} × ${quantity}`;

    details.append(name, price);

    const controls = document.createElement("div");
    controls.className = "cart-controls";

    const decrease = document.createElement("button");
    decrease.textContent = "−";
    decrease.type = "button";
    decrease.addEventListener("click", () => {
      changeQuantity(item.id, -1);
    });

    const quantityText = document.createElement("span");
    quantityText.textContent = quantity;

    const increase = document.createElement("button");
    increase.textContent = "+";
    increase.type = "button";
    increase.addEventListener("click", () => {
      changeQuantity(item.id, 1);
    });

    const remove = document.createElement("button");
    remove.textContent = "Remove";
    remove.type = "button";
    remove.addEventListener("click", () => {
      removeFromCart(item.id);
    });

    controls.append(decrease, quantityText, increase, remove);
    row.append(details, controls);

    cartItems.appendChild(row);
  });

  if (cart.length === 0) {
    cartItems.textContent = "Your cart is empty.";
  }

  const codFee = totalQuantity === 0 ? 0 : (total >= 999 ? 0 : 40);
  const finalTotal = total + codFee;

  cartCount.textContent = totalQuantity;
  cartSubtotal.textContent = formatPrice(total);
  cartCodFee.textContent = codFee === 0 && totalQuantity > 0
    ? "FREE"
    : formatPrice(codFee);
  cartTotal.textContent = "Total: " + formatPrice(finalTotal);
}

// OPEN CART
openCartButton.addEventListener("click", () => {
  cartSection.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });

  renderCart();
});

// CUSTOMER ACCOUNT: SWITCH FORMS
function showLoginForm() {
  loginForm.hidden = false;
  signupForm.hidden = true;

  loginTab.classList.add("active");
  signupTab.classList.remove("active");

  accountAuthMessage.textContent = "";
}

function showSignupForm() {
  loginForm.hidden = true;
  signupForm.hidden = false;

  loginTab.classList.remove("active");
  signupTab.classList.add("active");

  accountAuthMessage.textContent = "";
}

loginTab.addEventListener("click", showLoginForm);
signupTab.addEventListener("click", showSignupForm);

// CUSTOMER ACCOUNT: UPDATE SCREEN
function showCustomerDashboard(customer) {
  currentCustomer = customer;

  accountAuthBox.hidden = true;
  accountDashboard.hidden = false;

  accountCustomerName.textContent = customer.name;
  accountCustomerPhone.textContent = customer.phone;

  accountAuthMessage.textContent = "";

  const nameInput = document.getElementById("customerName");
  const phoneInput = document.getElementById("customerPhone");

  nameInput.value = customer.name;
  phoneInput.value = customer.phone;

  nameInput.readOnly = true;
  phoneInput.readOnly = true;

  if (refreshOrdersButton) {
    refreshOrdersButton.hidden = false;
  }
}

function showCustomerLogin() {
  currentCustomer = null;

  accountAuthBox.hidden = false;
  accountDashboard.hidden = true;

  if (refreshOrdersButton) {
    refreshOrdersButton.hidden = true;
  }

  const nameInput = document.getElementById("customerName");
  const phoneInput = document.getElementById("customerPhone");

  nameInput.value = "";
  phoneInput.value = "";

  nameInput.readOnly = false;
  phoneInput.readOnly = false;

  myOrdersContainer.innerHTML = `
    <div class="orders-login-message">
      Please login to your account to see your orders.
    </div>
  `;
}

// CHECK CURRENT LOGIN
async function checkCurrentCustomer() {
  try {
    const response = await fetch("/api/auth/me", {
      credentials: "same-origin"
    });

    if (!response.ok) {
      showCustomerLogin();
      return;
    }

    const result = await response.json();

    if (result.customer) {
      showCustomerDashboard(result.customer);
      await loadMyOrders();
    } else {
      showCustomerLogin();
    }

  } catch (error) {
    console.error("Account check:", error);
    showCustomerLogin();
  }
}

// CUSTOMER SIGNUP
signupForm.addEventListener("submit", async event => {
  event.preventDefault();

  const name = document.getElementById("signupName").value.trim();
  const phone = document.getElementById("signupPhone").value.trim();
  const password = document.getElementById("signupPassword").value;
  const confirmPassword =
    document.getElementById("signupConfirmPassword").value;

  if (!name || !/^[0-9]{10}$/.test(phone)) {
    accountAuthMessage.textContent =
      "Please enter your name and a valid 10-digit mobile number.";
    return;
  }

  if (password.length < 8 || password.length > 128) {
    accountAuthMessage.textContent =
      "Password must contain 8 to 128 characters.";
    return;
  }

  if (password !== confirmPassword) {
    accountAuthMessage.textContent =
      "Passwords do not match.";
    return;
  }

  signupSubmit.disabled = true;
  signupSubmit.textContent = "Creating Account...";

  try {
    const response = await fetch("/api/auth/signup", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ name, phone, password })
    });

    const result = await readResponse(response);

    if (!result.customer) {
      throw new Error("Account created, but customer details were not returned.");
    }

    signupForm.reset();

    showCustomerDashboard(result.customer);
    await loadMyOrders();

    accountAuthMessage.textContent = "";

  } catch (error) {
    accountAuthMessage.textContent = error.message;

  } finally {
    signupSubmit.disabled = false;
    signupSubmit.textContent = "Create Account";
  }
});

// CUSTOMER LOGIN
loginForm.addEventListener("submit", async event => {
  event.preventDefault();

  const phone = document.getElementById("loginPhone").value.trim();
  const password = document.getElementById("loginPassword").value;

  if (!/^[0-9]{10}$/.test(phone) || !password) {
    accountAuthMessage.textContent =
      "Please enter a valid mobile number and password.";
    return;
  }

  loginSubmit.disabled = true;
  loginSubmit.textContent = "Logging In...";

  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ phone, password })
    });

    const result = await readResponse(response);

    if (!result.customer) {
      throw new Error("Login details could not be verified.");
    }

    loginForm.reset();

    showCustomerDashboard(result.customer);
    await loadMyOrders();

  } catch (error) {
    accountAuthMessage.textContent = error.message;

  } finally {
    loginSubmit.disabled = false;
    loginSubmit.textContent = "Login";
  }
});

// CUSTOMER LOGOUT
logoutButton.addEventListener("click", async () => {
  logoutButton.disabled = true;

  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "same-origin"
    });
  } catch (error) {
    console.error("Logout error:", error);
  }

  showCustomerLogin();
  showLoginForm();

  logoutButton.disabled = false;

  accountAuthMessage.textContent =
    "You have been logged out.";
});

// OPEN ACCOUNT
accountButton.addEventListener("click", () => {
  customerAccount.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
});

// MY ORDERS LOGIN BUTTON
ordersLoginButton.addEventListener("click", () => {
  customerAccount.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });

  showLoginForm();
});

// LOAD CUSTOMER ORDERS
async function loadMyOrders() {
  if (!currentCustomer) return;

  myOrdersContainer.textContent = "Loading your orders...";

  try {
    const response = await fetch("/api/my-orders", {
      credentials: "same-origin"
    });

    const result = await readResponse(response);

    renderMyOrders(result.orders || []);

  } catch (error) {
    console.error("My orders:", error);

    myOrdersContainer.textContent =
      error.message || "Could not load your orders.";
  }
}

// DISPLAY CUSTOMER ORDERS
function renderMyOrders(orders) {
  myOrdersContainer.innerHTML = "";

  if (!orders.length) {
    const empty = document.createElement("div");
    empty.className = "orders-empty";
    empty.textContent = "You have not placed any orders yet.";

    myOrdersContainer.appendChild(empty);
    return;
  }

  orders.forEach(order => {
    const card = document.createElement("div");
    card.className = "my-order-card";

    const header = document.createElement("div");
    header.className = "my-order-header";

    const heading = document.createElement("h3");
    heading.textContent = `Order #${order.id}`;

    const status = document.createElement("span");
    status.className = "order-status-badge";
    status.textContent = order.status || "Pending";

    header.append(heading, status);

    const meta = document.createElement("div");
    meta.className = "my-order-meta";

    const date = document.createElement("p");
    date.textContent = "Date: " + formatOrderDate(order.created_at);

    const total = document.createElement("p");
    total.textContent = "Total: " + formatPrice(order.total);

    const codBreakdown = document.createElement("p");
    codBreakdown.textContent =
      "Product Subtotal: " + (order.subtotal == null ? "Not recorded" : formatPrice(order.subtotal)) +
      " | COD Charge: " + (Number(order.cod_fee || 0) === 0 ? "FREE" : formatPrice(order.cod_fee)) +
      " | Payment: " + (order.payment_method || "COD");

    meta.append(date, codBreakdown, total);

    const itemsContainer = document.createElement("div");
    itemsContainer.className = "my-order-items";

    if (Array.isArray(order.items)) {
      order.items.forEach(item => {
        const itemRow = document.createElement("div");
        itemRow.className = "my-order-product";

        const itemName = document.createElement("span");
        itemName.textContent =
          `${item.name || item.product_name || "Product"} × ${Number(item.quantity) || 0}`;

        const itemPrice = document.createElement("span");
        itemPrice.textContent = formatPrice(
          Number(item.price) * Number(item.quantity)
        );

        itemRow.append(itemName, itemPrice);
        itemsContainer.appendChild(itemRow);
      });
    }

    const actions = document.createElement("div");
    actions.className = "my-order-actions";

    const trackButton = document.createElement("button");
    trackButton.className = "order-track-btn";
    trackButton.type = "button";
    trackButton.textContent = "Track My Order";

    trackButton.addEventListener("click", () => {
      trackCustomerOrder(order, card, trackButton);
    });

    actions.appendChild(trackButton);

    const trackingBox = document.createElement("div");
    trackingBox.className = "my-order-tracking";

    card.append(header, meta, itemsContainer, actions, trackingBox);
    myOrdersContainer.appendChild(card);
  });
}

// TRACK ORDER DIRECTLY FROM MY ORDERS
async function trackCustomerOrder(order, card, button) {
  if (!currentCustomer) return;

  const trackingBox = card.querySelector(".my-order-tracking");

  button.disabled = true;
  button.textContent = "Checking...";

  trackingBox.textContent = "Fetching latest order status...";

  try {
    const response = await fetch(
      `/api/orders/track?order_id=${encodeURIComponent(order.id)}&phone=${encodeURIComponent(currentCustomer.phone)}`,
      { credentials: "same-origin" }
    );

    const result = await readResponse(response);

    if (!result.success || !result.order) {
      throw new Error("Could not retrieve order details.");
    }

    trackingBox.innerHTML = "";

    const status = document.createElement("p");
    status.textContent =
      "Latest Status: " + (result.order.status || "Pending");

    const updated = document.createElement("p");
    updated.textContent =
      "Last checked: " + new Date().toLocaleString("en-IN");

    trackingBox.append(status, updated);

  } catch (error) {
    trackingBox.textContent = error.message;

  } finally {
    button.disabled = false;
    button.textContent = "Track My Order";
  }
}

// REFRESH MY ORDERS
refreshOrdersButton.addEventListener("click", loadMyOrders);

// PLACE COD ORDER
checkoutForm.addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentCustomer) {
    orderMessage.textContent =
      "Please login to your account before placing an order.";

    customerAccount.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });

    return;
  }

  if (cart.length === 0) {
    orderMessage.textContent = "Your cart is empty.";
    return;
  }

  const customerName = currentCustomer.name;
  const customerPhone = currentCustomer.phone;

  const customerAddress =
    document.getElementById("customerAddress").value.trim();

  if (!customerAddress) {
    orderMessage.textContent = "Please enter your delivery address.";
    return;
  }

  const orderData = {
    customer_name: customerName,
    phone: customerPhone,
    address: customerAddress,
    items: cart.map(item => ({
      product_id: item.id,
      quantity: item.quantity
    }))
  };

  placeOrderButton.disabled = true;
  placeOrderButton.textContent = "Placing Order...";
  orderMessage.textContent = "Please wait...";

  try {
    const response = await fetch("/api/orders", {
      method: "POST",
      credentials: "same-origin",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(orderData)
    });

    const result = await readResponse(response);

    const newOrderId = result.order_id;

    cart = [];
    saveCart();
    renderCart();

    document.getElementById("customerAddress").value = "";

    orderMessage.textContent = newOrderId
      ? `Order placed successfully! Order ID: #${newOrderId}\nProduct Subtotal: ${formatPrice(result.subtotal)}\nCOD Charge: ${Number(result.cod_fee) === 0 ? "FREE" : formatPrice(result.cod_fee)}\nFinal Payable: ${formatPrice(result.total)}`
      : "Your COD order has been placed successfully!";

    await loadProducts();
    await loadMyOrders();

    myOrdersSection.scrollIntoView({
      behavior: "smooth",
      block: "start"
    });

  } catch (error) {
    console.error(error);
    orderMessage.textContent = error.message;

  } finally {
    placeOrderButton.disabled = false;
    placeOrderButton.textContent = "Place COD Order";
  }
});

// OLD TRACK ORDER FORM
trackOrderForm.addEventListener("submit", async event => {
  event.preventDefault();

  const orderId = trackOrderId.value.trim();
  const phone = trackPhone.value.trim();

  trackingResult.innerHTML = "";
  trackOrderMessage.textContent = "";

  if (!/^[1-9][0-9]*$/.test(orderId)) {
    trackOrderMessage.textContent = "Please enter a valid Order ID.";
    return;
  }

  if (!/^[0-9]{10}$/.test(phone)) {
    trackOrderMessage.textContent =
      "Please enter a valid 10-digit mobile number.";
    return;
  }

  trackOrderButton.disabled = true;
  trackOrderButton.textContent = "Checking Order...";
  trackOrderMessage.textContent = "Fetching your order details...";

  try {
    const response = await fetch(
      `/api/orders/track?order_id=${encodeURIComponent(orderId)}&phone=${encodeURIComponent(phone)}`
    );

    const result = await readResponse(response);

    if (!result.success || !result.order) {
      throw new Error("Invalid tracking response.");
    }

    displayTrackingResult(result.order);

    trackOrderMessage.textContent =
      "Your order details are up to date.";

  } catch (error) {
    console.error(error);
    trackOrderMessage.textContent = error.message;
    trackingResult.innerHTML = "";

  } finally {
    trackOrderButton.disabled = false;
    trackOrderButton.textContent = "Track Order";
  }
});

// DISPLAY TRACKING DETAILS
function displayTrackingResult(order) {
  trackingResult.innerHTML = "";

  const card = document.createElement("div");
  card.className = "tracking-result-card";

  const heading = document.createElement("h3");
  heading.textContent = `Order #${order.id}`;

  const status = document.createElement("span");
  status.className = "tracking-status";
  status.textContent = order.status || "Pending";

  const details = document.createElement("div");

  function addDetail(label, value) {
    const row = document.createElement("div");
    row.className = "tracking-detail";

    const title = document.createElement("span");
    title.textContent = label;

    const text = document.createElement("strong");
    text.textContent = value;

    row.append(title, text);
    details.appendChild(row);
  }

  addDetail("Customer", order.customer_name || "N/A");
  addDetail("Order Date", formatOrderDate(order.created_at));
  addDetail("Product Subtotal", order.subtotal == null ? "Not recorded" : formatPrice(order.subtotal));
  addDetail("COD Charge", Number(order.cod_fee || 0) === 0 ? "FREE" : formatPrice(order.cod_fee));
  addDetail("Payment Method", order.payment_method || "COD");
  addDetail("Final Payable", formatPrice(order.total));

  const itemsHeading = document.createElement("h4");
  itemsHeading.textContent = "Ordered Products";

  const itemsContainer = document.createElement("div");
  itemsContainer.className = "tracking-items";

  if (Array.isArray(order.items) && order.items.length > 0) {
    order.items.forEach(item => {
      const row = document.createElement("div");
      row.className = "tracking-product";

      const name = document.createElement("span");
      name.textContent =
        `${item.name || item.product_name || "Product"} × ${Number(item.quantity) || 0}`;

      const price = document.createElement("span");
      price.textContent = formatPrice(
        Number(item.price) * Number(item.quantity)
      );

      row.append(name, price);
      itemsContainer.appendChild(row);
    });
  } else {
    const empty = document.createElement("p");
    empty.textContent = "No product details available.";
    itemsContainer.appendChild(empty);
  }

  itemsContainer.prepend(itemsHeading);

  card.append(heading, status, details, itemsContainer);
  trackingResult.appendChild(card);
}

// START WEBSITE
renderCategories();
renderCart();
loadProducts();
checkCurrentCustomer();

// CART COUNT ANIMATION
if (cartCount) {
  const cartObserver = new MutationObserver(() => {
    cartCount.classList.remove("bump");
    void cartCount.offsetWidth;
    cartCount.classList.add("bump");
  });

  cartObserver.observe(cartCount, {
    childList: true,
    characterData: true,
    subtree: true
  });
}