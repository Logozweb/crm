# Simple CRM

A customer signup form (Email, Phone, City, State, Country) with a Node.js + SQLite backend and an admin dashboard.

## Run it

```bash
npm install
ADMIN_KEY="pick-a-long-secret" npm start
```

- Customer form: http://localhost:3000
- Admin dashboard: http://localhost:3000/admin.html (sign in with your `ADMIN_KEY`)

Environment variables: `PORT` (default 3000), `ADMIN_KEY` (**set this**), `DB_PATH` (default `./crm.db`).

Run the tests: `npm test`

## API

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/customers` | public (rate-limited) | Submit a customer. JSON: `email, phone, city, state, country` |
| GET | `/api/customers?q=&page=&limit=` | admin | List / search |
| GET | `/api/customers/:id` | admin | One customer |
| PUT | `/api/customers/:id` | admin | Update |
| DELETE | `/api/customers/:id` | admin | Delete |
| GET | `/api/customers/export.csv` | admin | CSV download |
| GET | `/api/stats` | admin | Totals and top countries |
| GET | `/api/health` | public | Health check |

Admin routes need the header `x-admin-key: <ADMIN_KEY>`.

Example:
```bash
curl -X POST localhost:3000/api/customers -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.com","phone":"+234 801 234 5678","city":"Lagos","state":"Lagos","country":"Nigeria"}'
```

## Notes

- Emails are unique (case-insensitive); duplicates return 409.
- Data lives in `crm.db` (SQLite). Back this file up.
- Put it behind HTTPS (e.g. Nginx, Caddy, or a host like Render/Railway/Fly) before going public, since the admin key is sent in a header.
- Embedding the form on another site? Add the `cors` package and restrict it to your domain.
