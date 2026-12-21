const f = document.getElementById("f");
const msg = document.getElementById("msg");
const btn = document.getElementById("btn");
const fields = ["email", "phone", "city", "state", "country"];

function setErrors(errors = {}) {
  fields.forEach((k) => {
    f.querySelector(`[data-for="${k}"]`).textContent = errors[k] || "";
    f.elements[k].setAttribute("aria-invalid", errors[k] ? "true" : "false");
  });
}

f.addEventListener("submit", async (e) => {
  e.preventDefault();
  msg.className = ""; msg.textContent = "";
  const data = Object.fromEntries(fields.map((k) => [k, f.elements[k].value]));
  setErrors();
  btn.disabled = true;
  try {
    const res = await fetch("/api/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      f.reset();
      msg.className = "ok"; msg.textContent = body.message || "Saved!";
    } else {
      setErrors(body.errors);
      msg.className = "bad"; msg.textContent = body.error || "Something went wrong.";
    }
  } catch {
    msg.className = "bad"; msg.textContent = "Network error. Please try again.";
  } finally {
    btn.disabled = false;
  }
});
