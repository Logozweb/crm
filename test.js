"use strict";
// Run with: npm test   (uses a throwaway in-memory database)
process.env.DB_PATH = ":memory:";
process.env.ADMIN_KEY = "testkey";
process.env.NODE_ENV = "test";
const assert = require("assert");
const { app } = require("./server");

const server = app.listen(0, async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, body, key) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(key ? { "x-admin-key": key } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, body: json };
  };
  const good = { email: "Ada@Example.com", phone: "+234 801 234 5678", city: "Lagos", state: "Lagos", country: "Nigeria" };
  let n = 0; const ok = (name) => console.log(`  ✓ ${++n}. ${name}`);

  try {
    let r = await call("POST", "/api/customers", good);
    assert.equal(r.status, 201); ok("valid signup -> 201");

    r = await call("POST", "/api/customers", { ...good, email: "ada@example.com" });
    assert.equal(r.status, 409); ok("duplicate email (case-insensitive) -> 409");

    r = await call("POST", "/api/customers", { email: "bad", phone: "12", city: "", state: "", country: "" });
    assert.equal(r.status, 400);
    assert.deepEqual(Object.keys(r.body.errors).sort(), ["city", "country", "email", "phone", "state"]); ok("invalid input -> 400 with per-field errors");

    r = await call("GET", "/api/customers");
    assert.equal(r.status, 401); ok("list without key -> 401");

    r = await call("GET", "/api/customers", null, "wrong");
    assert.equal(r.status, 401); ok("list with wrong key -> 401");

    r = await call("GET", "/api/customers", null, "testkey");
    assert.equal(r.status, 200); assert.equal(r.body.total, 1);
    assert.equal(r.body.data[0].email, "ada@example.com"); ok("admin list works, email normalised");

    await call("POST", "/api/customers", { ...good, email: "bob@example.com", city: "Abuja", state: "FCT" });
    r = await call("GET", "/api/customers?q=abuja", null, "testkey");
    assert.equal(r.body.total, 1); ok("search by city");

    r = await call("GET", "/api/customers?q=%25", null, "testkey");
    assert.equal(r.body.total, 0); ok("wildcard chars are escaped in search");

    const id = r.status && (await call("GET", "/api/customers", null, "testkey")).body.data[0].id;
    r = await call("PUT", `/api/customers/${id}`, { city: "Ibadan" }, "testkey");
    assert.equal(r.status, 200); assert.equal(r.body.city, "Ibadan"); ok("update customer");

    r = await call("GET", "/api/stats", null, "testkey");
    assert.equal(r.body.total, 2); ok("stats");

    r = await call("POST", "/api/customers", { ...good, email: "evil@example.com", city: "=HYPERLINK(\"x\")" });
    r = await call("GET", "/api/customers/export.csv", null, "testkey");
    assert.equal(r.status, 200); assert.ok(r.body.includes("'=HYPERLINK")); ok("CSV export neutralises formulas");

    r = await call("DELETE", `/api/customers/${id}`, null, "testkey");
    assert.equal(r.status, 204);
    r = await call("GET", `/api/customers/${id}`, null, "testkey");
    assert.equal(r.status, 404); ok("delete customer");

    console.log("\nAll tests passed.");
    server.close(); process.exit(0);
  } catch (e) {
    console.error("\nTEST FAILED:", e.message); server.close(); process.exit(1);
  }
});
