"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const Database = require("better-sqlite3");

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "0.0.0.0";
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "crm.db");
// Change this! Set ADMIN_KEY in your environment for real use.
const ADMIN_KEY = process.env.ADMIN_KEY || "change-me-admin-key";

// ---------- Database ----------
if (DB_PATH !== ":memory:") fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS customers (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    email      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    phone      TEXT NOT NULL,
    city       TEXT NOT NULL,
    state      TEXT NOT NULL,
    country    TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_customers_country ON customers(country);
  CREATE INDEX IF NOT EXISTS idx_customers_created ON customers(created_at);
`);

const stmts = {
  insert: db.prepare(
    "INSERT INTO customers (email, phone, city, state, country) VALUES (@email, @phone, @city, @state, @country)"
  ),
  get: db.prepare("SELECT * FROM customers WHERE id = ?"),
  update: db.prepare(
    "UPDATE customers SET email=@email, phone=@phone, city=@city, state=@state, country=@country WHERE id=@id"
  ),
  remove: db.prepare("DELETE FROM customers WHERE id = ?"),
  count: db.prepare(
    `SELECT COUNT(*) AS n FROM customers
     WHERE (@q = '' OR email LIKE @like OR phone LIKE @like OR city LIKE @like OR state LIKE @like OR country LIKE @like)`
  ),
  list: db.prepare(
    `SELECT * FROM customers
     WHERE (@q = '' OR email LIKE @like OR phone LIKE @like OR city LIKE @like OR state LIKE @like OR country LIKE @like)
     ORDER BY id DESC LIMIT @limit OFFSET @offset`
  ),
  all: db.prepare("SELECT * FROM customers ORDER BY id DESC"),
  byCountry: db.prepare(
    "SELECT country, COUNT(*) AS n FROM customers GROUP BY country ORDER BY n DESC LIMIT 10"
  ),
};

// ---------- Validation ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^\+?[0-9 ()\-.]{7,20}$/;

function clean(body) {
  const b = body && typeof body === "object" ? body : {};
  const s = (v) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
  return {
    email: s(b.email).toLowerCase(),
    phone: s(b.phone),
    city: s(b.city),
    state: s(b.state),
    country: s(b.country),
  };
}

function validate(c) {
  const errors = {};
  if (!c.email) errors.email = "Email is required";
  else if (c.email.length > 254 || !EMAIL_RE.test(c.email)) errors.email = "Enter a valid email address";

  if (!c.phone) errors.phone = "Phone number is required";
  else if (!PHONE_RE.test(c.phone) || c.phone.replace(/\D/g, "").length < 7)
    errors.phone = "Enter a valid phone number (digits, +, spaces, dashes)";

  for (const f of ["city", "state", "country"]) {
    if (!c[f]) errors[f] = `${f[0].toUpperCase() + f.slice(1)} is required`;
    else if (c[f].length > 100) errors[f] = "Too long (max 100 characters)";
  }
  return errors;
}

// ---------- App ----------
const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet());
app.use(express.json({ limit: "10kb" }));
app.use(express.static(path.join(__dirname, "public")));

// Public signup limiter: 20 submissions / 15 min per IP
const signupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: process.env.NODE_ENV === "test" ? 1000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many submissions, please try again later." },
});

function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function requireAdmin(req, res, next) {
  const key = req.get("x-admin-key") || "";
  if (!key || !safeEqual(key, ADMIN_KEY)) return res.status(401).json({ error: "Unauthorized" });
  next();
}

app.get("/api/health", (req, res) => res.json({ status: "ok" }));

// Public: customer submits their details
app.post("/api/customers", signupLimiter, (req, res) => {
  const c = clean(req.body);
  const errors = validate(c);
  if (Object.keys(errors).length) return res.status(400).json({ error: "Validation failed", errors });
  try {
    const info = stmts.insert.run(c);
    res.status(201).json({ message: "Thank you! Your details have been saved.", id: info.lastInsertRowid });
  } catch (e) {
    if (e.code === "SQLITE_CONSTRAINT_UNIQUE")
      return res.status(409).json({ error: "This email is already registered.", errors: { email: "Already registered" } });
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

// Admin: list / search / paginate
app.get("/api/customers", requireAdmin, (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 100);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 200);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const params = { q, like: `%${q.replace(/[%_]/g, "\\$&")}%`, limit, offset: (page - 1) * limit };
  // LIKE escape handling
  const total = db
    .prepare(stmts.count.source.replace(/LIKE @like/g, "LIKE @like ESCAPE '\\'"))
    .get({ q: params.q, like: params.like }).n;
  const rows = db
    .prepare(stmts.list.source.replace(/LIKE @like/g, "LIKE @like ESCAPE '\\'"))
    .all(params);
  res.json({ total, page, limit, pages: Math.ceil(total / limit), data: rows });
});

app.get("/api/stats", requireAdmin, (req, res) => {
  const total = db.prepare("SELECT COUNT(*) AS n FROM customers").get().n;
  const today = db
    .prepare("SELECT COUNT(*) AS n FROM customers WHERE date(created_at) = date('now')")
    .get().n;
  res.json({ total, today, topCountries: stmts.byCountry.all() });
});

// Admin: CSV export
app.get("/api/customers/export.csv", requireAdmin, (req, res) => {
  const esc = (v) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // neutralise spreadsheet formula injection
    return `"${s.replace(/"/g, '""')}"`;
  };
  const header = ["id", "email", "phone", "city", "state", "country", "created_at"];
  const lines = [header.join(",")].concat(
    stmts.all.all().map((r) => header.map((h) => esc(r[h])).join(","))
  );
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="customers.csv"');
  res.send(lines.join("\n"));
});

app.get("/api/customers/:id", requireAdmin, (req, res) => {
  const row = stmts.get.get(req.params.id);
  if (!row) return res.status(404).json({ error: "Not found" });
  res.json(row);
});

app.put("/api/customers/:id", requireAdmin, (req, res) => {
  const existing = stmts.get.get(req.params.id);
  if (!existing) return res.status(404).json({ error: "Not found" });
  const c = clean({ ...existing, ...req.body });
  const errors = validate(c);
  if (Object.keys(errors).length) return res.status(400).json({ error: "Validation failed", errors });
  try {
    stmts.update.run({ ...c, id: existing.id });
    res.json(stmts.get.get(existing.id));
  } catch (e) {
    if (e.code === "SQLITE_CONSTRAINT_UNIQUE")
      return res.status(409).json({ error: "This email is already registered." });
    console.error(e);
    res.status(500).json({ error: "Server error" });
  }
});

app.delete("/api/customers/:id", requireAdmin, (req, res) => {
  const info = stmts.remove.run(req.params.id);
  if (!info.changes) return res.status(404).json({ error: "Not found" });
  res.status(204).end();
});

app.use("/api", (req, res) => res.status(404).json({ error: "Not found" }));

if (require.main === module) {
  if (ADMIN_KEY === "change-me-admin-key")
    console.warn("WARNING: using the default ADMIN_KEY. Set the ADMIN_KEY environment variable.");
  app.listen(PORT, HOST, () => console.log(`CRM running: http://${HOST}:${PORT}  (admin: /admin.html)`));
}

module.exports = { app, db };
