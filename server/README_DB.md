Database (SQLite) setup for Smart Access
=========================================

This document shows how to create and populate the SQLite database using DB Browser for SQLite, or via the CLI, and how to connect it to the sample Express server.

Files
- `server/migrations/init.sql`: SQL migration created for DB schema and sample data.
- `server/data/personal.db`: DB file (created when server runs if missing).

1) Create DB in DB Browser
---------------------------

- Open "DB Browser for SQLite".
- File > New Database
- Save the DB as `server/data/personal.db` (create `server/data/` folder if not present).  This is the same location used by `server/server.js` in this project.
- Choose "Execute SQL" tab, paste the content of `server/migrations/init.sql`, and run to create the schema and seed data.
- Save the DB.

2) CLI option (sqlite3)
-------------------------

If you prefer the sqlite CLI (Windows PowerShell or Git Bash if installed):

```powershell
# from the project root (where server/ folder is)
mkdir server\data -Force
sqlite3 server/data/personal.db < server/migrations/init.sql
```

3) Run the server
------------------
Make sure dependencies are installed and run the server from `server/`:

```powershell
cd server
npm install
npm start
```

To use a Supabase/Postgres copy of the database instead of local SQLite, set `SUPABASE_DATABASE_URL` or `DATABASE_URL` in your environment before starting the server. The Supabase database must already have the same schema and table structure.

Default server URL is http://localhost:3000. The site sits under `html/` so your dashboard will be at http://localhost:3000/html/dashboard.html

4) How the server queries categories and personal
-------------------------------------------------
The server endpoints expect a `category` slug (like `personal-g-1`) on `/api/personal/category/:category`. That slug maps to `categories.slug` which is joined with `personal.categoria_id` to return personal for that category.

If you use the front-end's data-section values such as `tropa-profesional` or `personal-g-1`, they should match `categories.slug`. If you have `data-section` values without `g-1` etc, make a slug for each category and map appropriately.

5) Data and fields
-------------------
- `personal` table fields:
  - `id`, `grado`, `nombres`, `apellidos`, `cedula`, `direccion`, `categoria_id`, `status`, `created_by`, `created_at`, `updated_at`
- `users` table fields:
  - `id`, `name`, `email`, `password_hash`, `role`, `created_at`, `updated_at`
- `categories`: `id`, `slug`, `name`, `group_code`, `parent_id`, `sort_order`

6) Security & Production Notes
-------------------------------
- Store password hashes (bcrypt) and never plaintext. Replace `password_hash` placeholder with a real hashed value.
- Use migrations for production; check `server/migrations/init.sql` into version control and remove the seed data for production.
- Add auth to the endpoints and input validation (server currently is a demo).

7) Troubleshooting
------------------
- Make sure the server path `server/data/personal.db` is accessible by Node (permission).
- If categories are not returning personal, check `categories.slug` matches the `data-section` values used in the HTML.

If you'd like, I can add:
- A small `server/migrate.js` script that runs the SQL from `init.sql` programmatically when the server starts.
- Add server-side user registration/secure login flow (bcrypt + sessions or JWT).

