function copy(value) {
  return structuredClone(value);
}

class FakeDatabase {
  constructor() {
    this.state = {
      customers: [],
      products: [],
      orders: [],
      order_items: [],
      customer_sessions: [],
      admin_sessions: []
    };
    this.next = {
      customers: 1,
      products: 1,
      orders: 1,
      order_items: 1,
      customer_sessions: 1,
      admin_sessions: 1
    };
    this.queries = [];
    this.snapshot = null;
  }

  async query(sql, values = []) {
    return this.run(sql, values);
  }

  async connect() {
    return {
      query: (sql, values = []) => this.run(sql, values),
      release() {}
    };
  }

  async end() {}

  run(sql, values) {
    const statement = sql.replace(/\s+/g, " ").trim();
    this.queries.push({ sql: statement, values: copy(values) });

    if (statement === "BEGIN") {
      this.snapshot = { state: copy(this.state), next: copy(this.next) };
      return { rows: [], rowCount: 0 };
    }
    if (statement === "COMMIT") {
      this.snapshot = null;
      return { rows: [], rowCount: 0 };
    }
    if (statement === "ROLLBACK") {
      if (this.snapshot) {
        this.state = this.snapshot.state;
        this.next = this.snapshot.next;
      }
      this.snapshot = null;
      return { rows: [], rowCount: 0 };
    }
    if (statement === "SELECT 1") return { rows: [{ "?column?": 1 }], rowCount: 1 };

    if (statement.startsWith("INSERT INTO admin_sessions")) {
      const row = { id: this.next.admin_sessions++, token_hash: values[0], expires_at: values[1] };
      this.state.admin_sessions.push(row);
      return { rows: [], rowCount: 1 };
    }
    if (statement.startsWith("SELECT id FROM admin_sessions WHERE token_hash")) {
      const row = this.state.admin_sessions.find(item => item.token_hash === values[0] && item.expires_at > values[1]);
      return { rows: row ? [{ id: String(row.id) }] : [], rowCount: row ? 1 : 0 };
    }
    if (statement.startsWith("DELETE FROM admin_sessions WHERE token_hash")) {
      return this.remove("admin_sessions", row => row.token_hash === values[0]);
    }
    if (statement.startsWith("INSERT INTO customers")) {
      const [name, phone, password_hash, password_salt] = values;
      if (this.state.customers.some(customer => customer.phone === phone)) {
        return { rows: [], rowCount: 0 };
      }
      const row = { id: this.next.customers++, name, phone, password_hash, password_salt };
      this.state.customers.push(row);
      return { rows: [{ id: String(row.id), name, phone }], rowCount: 1 };
    }
    if (statement.startsWith("INSERT INTO customer_sessions")) {
      const [customer_id, token_hash, expires_at] = values;
      const row = { id: this.next.customer_sessions++, customer_id, token_hash, expires_at };
      this.state.customer_sessions.push(row);
      return { rows: [], rowCount: 1 };
    }
    if (statement.startsWith("SELECT c.id, c.name, c.phone, s.id AS session_id")) {
      const session = this.state.customer_sessions.find(item => item.token_hash === values[0] && item.expires_at > values[1]);
      const customer = session && this.state.customers.find(item => item.id === Number(session.customer_id));
      const row = customer && { id: String(customer.id), name: customer.name, phone: customer.phone, session_id: String(session.id) };
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (statement.startsWith("SELECT id, name, phone, password_hash, password_salt FROM customers")) {
      const row = this.state.customers.find(customer => customer.phone === values[0]);
      return { rows: row ? [{ ...copy(row), id: String(row.id) }] : [], rowCount: row ? 1 : 0 };
    }
    if (statement.startsWith("DELETE FROM customer_sessions WHERE token_hash")) {
      return this.remove("customer_sessions", row => row.token_hash === values[0]);
    }
    if (statement.startsWith("SELECT id, customer_name, subtotal, cod_fee, payment_method, total, status, created_at FROM orders WHERE customer_id")) {
      const rows = this.state.orders.filter(order => String(order.customer_id) === String(values[0])).sort((a, b) => b.id - a.id);
      return { rows: rows.map(row => ({ ...copy(row), id: String(row.id) })), rowCount: rows.length };
    }
    if (statement.startsWith("SELECT oi.order_id, oi.product_id, oi.quantity, oi.price")) {
      const ids = values[0].map(Number);
      const rows = this.state.order_items.filter(item => ids.includes(Number(item.order_id))).map(item => ({
        order_id: item.order_id,
        product_id: item.product_id,
        quantity: item.quantity,
        price: item.price,
        product_name: this.state.products.find(product => product.id === Number(item.product_id))?.name || null
      }));
      return { rows: rows.map(row => ({ ...copy(row), order_id: String(row.order_id), product_id: String(row.product_id) })), rowCount: rows.length };
    }
    if (statement === "SELECT * FROM products ORDER BY id DESC") {
      const rows = [...this.state.products].sort((a, b) => b.id - a.id);
      return { rows: rows.map(row => ({ ...copy(row), id: String(row.id) })), rowCount: rows.length };
    }
    if (statement.startsWith("INSERT INTO products")) {
      const [name, category, price, image, description, stock] = values;
      const row = { id: this.next.products++, name, category, price: String(price), image, description, stock };
      this.state.products.push(row);
      return { rows: [{ id: String(row.id) }], rowCount: 1 };
    }
    if (statement.startsWith("UPDATE products SET name")) {
      const [name, category, price, image, description, stock, id] = values;
      const row = this.state.products.find(product => product.id === id);
      if (!row) return { rows: [], rowCount: 0 };
      Object.assign(row, { name, category, price: String(price), image, description, stock });
      return { rows: [{ id }], rowCount: 1 };
    }
    if (statement.startsWith("DELETE FROM products WHERE id")) {
      const id = values[0];
      if (this.state.order_items.some(item => Number(item.product_id) === Number(id))) {
        const error = new Error("product is referenced by an order item");
        error.code = "23503";
        throw error;
      }
      return this.remove("products", product => product.id === Number(id));
    }
    if (statement.startsWith("SELECT id, price, stock FROM products WHERE id = ANY")) {
      const ids = values[0].map(Number);
      const rows = this.state.products.filter(product => ids.includes(product.id)).map(({ id, price, stock }) => ({ id: String(id), price, stock }));
      return { rows: copy(rows), rowCount: rows.length };
    }
    if (statement.startsWith("INSERT INTO orders (customer_id")) {
      const [customer_id, customer_name, phone, address, subtotal, cod_fee, total] = values;
      const row = {
        id: this.next.orders++, customer_id, customer_name, phone, address,
        subtotal: String(subtotal), cod_fee: String(cod_fee), payment_method: "COD",
        total: String(total), status: "Pending", created_at: new Date().toISOString()
      };
      this.state.orders.push(row);
      return { rows: [{ id: String(row.id) }], rowCount: 1 };
    }
    if (statement.startsWith("INSERT INTO order_items")) {
      const [order_id, product_id, quantity, price] = values;
      const row = { id: this.next.order_items++, order_id, product_id, quantity, price: String(price) };
      this.state.order_items.push(row);
      return { rows: [], rowCount: 1 };
    }
    if (statement.startsWith("UPDATE products SET stock = stock -")) {
      const [quantity, id] = values;
      const row = this.state.products.find(product => product.id === Number(id) && product.stock >= quantity);
      if (!row) return { rows: [], rowCount: 0 };
      row.stock -= quantity;
      return { rows: [{ id: row.id }], rowCount: 1 };
    }
    if (statement.startsWith("SELECT id, customer_name, subtotal, cod_fee, payment_method, total, status, created_at FROM orders WHERE id")) {
      const [id, phone] = values;
      const row = this.state.orders.find(order => order.id === id && order.phone === phone);
      return { rows: row ? [{ ...copy(row), id: String(row.id) }] : [], rowCount: row ? 1 : 0 };
    }
    if (statement.startsWith("SELECT oi.product_id, oi.quantity, oi.price, p.name AS product_name")) {
      const rows = this.state.order_items.filter(item => Number(item.order_id) === Number(values[0])).map(item => ({
        product_id: item.product_id,
        quantity: item.quantity,
        price: item.price,
        product_name: this.state.products.find(product => product.id === Number(item.product_id))?.name || null
      }));
      return { rows: rows.map(row => ({ ...copy(row), product_id: String(row.product_id) })), rowCount: rows.length };
    }
    if (statement === "SELECT * FROM orders ORDER BY id DESC") {
      const rows = [...this.state.orders].sort((a, b) => b.id - a.id);
      return { rows: rows.map(row => ({ ...copy(row), id: String(row.id) })), rowCount: rows.length };
    }
    if (statement.startsWith("UPDATE orders SET status")) {
      const [status, id] = values;
      const row = this.state.orders.find(order => order.id === id);
      if (!row) return { rows: [], rowCount: 0 };
      row.status = status;
      return { rows: [{ id: String(id) }], rowCount: 1 };
    }
    throw new Error(`FakeDatabase does not support SQL: ${statement}`);
  }

  remove(tableName, predicate) {
    const before = this.state[tableName].length;
    this.state[tableName] = this.state[tableName].filter(row => !predicate(row));
    const rowCount = before - this.state[tableName].length;
    return { rows: [], rowCount };
  }
}

module.exports = { FakeDatabase };
