# Smart Access — Personnel Administration & Access Control Portal

Full-stack web application for personnel administration, request workflows, and optional facial verification. It includes JWT-based authentication, role-based access control, attendance and activity records, permission/leave/commission requests, Excel and PDF report generation, and browser-based facial verification.

## Main features

- JWT-based login and role-based page/API protection
- Personnel, attendance, and activity management
- Permission, leave, and commission requests
- Dashboard and Excel/PDF report generation
- Password reset by SMTP email
- Browser facial verification using face-api.js and local model assets
- Optional PostgreSQL/Supabase or local SQLite storage
- Optional standalone Python face-verification components

## Architecture: Implemented vs. Proposed Cloud Target

The repository runs locally as a single Node.js/Express process by default. The table below separates what is implemented today from the architectural adjustments proposed for a multi-container cloud deployment (not provisioned in this repo).

| Layer | Implemented Today (Local / Single Process) | Proposed Cloud Target (Not Deployed) |
| --- | --- | --- |
| **Core API & Auth** | Express server (`server/server.js`) serving static UI and REST APIs with JWT auth | Stateless containerized API behind HTTPS/reverse proxy with explicit CORS allowlist and token revocation strategy |
| **Database** | Local SQLite (`server/data/control_acceso.db`) or opt-in PostgreSQL/Supabase via env vars | Managed PostgreSQL (e.g., RDS/Supabase) with SSL (`PGSSLROOTCERT`) and versioned pre-deploy migrations |
| **Facial Verification** | Client-side `face-api.js` (`models/face-api/`) plus optional local Flask service (`:5001`) | Isolated optional microservice on private subnet; disabled by default when biometrics are not required |
| **Report Generation** | In-process Puppeteer/Chromium or LibreOffice conversion on the main server | Offloaded to an async worker/queue so heavy PDF/Office binaries do not bloat core API containers |

## GreenOps & Resource Discipline Notes

- **Optional heavy dependencies:** Keeping the Python/OpenCV stack (`server/face_auth_service/`, `face_verification/`), Chromium/Puppeteer, and LibreOffice as opt-in capabilities prevents unnecessary container image bloat, cold-start overhead, and idle RAM usage on core CRUD deployments.
- **Right-sized local baseline:** Defaulting to SQLite and a single Node.js process lets the full portal run for development and demos without burning idle managed database or cluster compute.
- **Biometric boundary & retention:** Browser-side `face-api.js` avoids shipping raw video streams to a backend server on every check. Any stored face templates, database backups, or audit logs should be paired with strict retention windows to limit both privacy risk and idle storage footprint.

## Repository layout

| Path | Purpose |
| --- | --- |
| `html/`, `css/`, `js/` | Browser application pages, styles, and client scripts |
| `models/face-api/` | Local face-api.js model weights |
| `vendor/` | Browser dependencies bundled with the project |
| `server/server.js` | Express server entry point and API routes |
| `server/routes/` | Personnel and request route modules |
| `server/migrations/init.sql` | SQL schema initialization/migration script |
| `server/data/` | Local SQLite database and backups |
| `server/templates/` | Report/document templates |
| `server/face_auth_service/` | Optional Flask face-authentication service |
| `face_verification/` | Standalone Python FaceVerifier/OpenCV utility |

## Requirements

- Node.js and npm
- A working native-build toolchain if npm must compile `sqlite3` on your platform
- Optional: PostgreSQL/Supabase for the PostgreSQL backend
- Optional: Python 3 for `face_verification/` or `server/face_auth_service/`
- Optional: LibreOffice or another configured PDF conversion toolchain for report features that require it

## Quick start (local SQLite)

From the project root:

```powershell
cd server
npm install
npm start
```

The server listens on `http://localhost:3000` by default and redirects `/` to the login page. The application is available at:

- Login: `http://localhost:3000/html/login.html`
- Signup: `http://localhost:3000/html/signup.html`

The main server serves the browser assets in `css/`, `js/`, `img/`, `fonts/`, `vendor/`, `models/`, and `html/`. It does not serve the repository root as static content.

### Database startup

By default, the server uses `server/data/control_acceso.db`. The database may be initialized automatically through the server bootstrap code. Use [server/migrations/init.sql](server/migrations/init.sql) when a manual schema initialization or migration is needed.

Set `DB_PATH` to use another SQLite file:

```env
DB_PATH=C:/absolute/path/control_acceso.db
```

### PostgreSQL/Supabase

Set `DATABASE_URL` or `SUPABASE_DATABASE_URL` to use the PostgreSQL backend. SSL behavior may also be configured with `PGSSLROOTCERT`; consult [server/db.js](server/db.js) for the implemented connection options.

```env
DATABASE_URL=postgresql://user:password@host:5432/database
# or
SUPABASE_DATABASE_URL=postgresql://user:password@host:5432/database
```

Do not commit real database URLs or credentials.

## Configuration

Create a project-root `.env` file for local configuration. The file is ignored by Git.

| Variable | Purpose |
| --- | --- |
| `JWT_SECRET` | Secret used by the JWT implementation; required for normal operation |
| `PORT` | HTTP port; defaults to `3000` |
| `DB_PATH` | SQLite database file path |
| `DATABASE_URL` or `SUPABASE_DATABASE_URL` | PostgreSQL/Supabase connection URL |
| `PGSSLROOTCERT` | Optional PostgreSQL SSL root certificate path |
| `PUBLIC_URL` | Public application URL; production password-reset validation requires HTTPS |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Password-reset email configuration |
| `PUPPETEER_EXECUTABLE_PATH` | Optional browser executable used by Puppeteer |
| `LIBREOFFICE_PATH` or `SOFFICE_PATH` | Optional LibreOffice executable used for report conversion |
| `NODE_ENV=production` | Enables production checks and secure cookie behavior where implemented |

Production password-reset startup requires `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, and an HTTPS `PUBLIC_URL`.

Example local SMTP configuration:

```env
JWT_SECRET=replace-with-a-long-random-secret
PORT=3000
PUBLIC_URL=http://localhost:3000

SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-user
SMTP_PASS=your-password
SMTP_FROM=your-user@example.com
```

Never use a committed or shared real secret. Generate separate development and production values.

## Facial verification

The primary browser flow is implemented by [js/face-verify.js](js/face-verify.js) and [face-api.min.js](vendor/js/face-api.min.js). It uses face-api.js models in [models/face-api/](models/face-api/), with remote fallbacks defined in the client if local models cannot be loaded.

The project also contains two optional/standalone Python approaches:

1. [face_verification/](face_verification/) is an OpenCV LBPH FaceVerifier helper.
2. [server/face_auth_service/](server/face_auth_service/) is a Flask service on port `5001` by default.

The Flask service is not started by `npm start`. To run it separately:

```powershell
cd server\face_auth_service
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt

$env:MAIN_SERVER_URL="http://localhost:3000"
python app.py
```

The Flask endpoint is `POST http://localhost:5001/verify`. It expects JSON containing `image` and `cedula`, and fetches person data from `MAIN_SERVER_URL`. It can be configured with `FACE_THRESHOLD` and `PORT`.

The Python FaceVerifier helper requires its own OpenCV/NumPy dependencies; see [face_verification/README.md](face_verification/README.md). Confirm which face-verification integration is appropriate for a deployment before enabling it.

## Reports and document generation

The server includes Excel and PDF/report-generation features. Depending on the selected report and environment, they may require:

- The dependencies in `server/package.json`
- Puppeteer and a usable Chromium/Chrome executable
- LibreOffice/Soffice for conversion workflows
- Templates under [server/templates/](server/templates/)

Set `PUPPETEER_EXECUTABLE_PATH` if Puppeteer cannot locate the browser executable in your environment.

## Development notes

- The Express entry point is [server/server.js](server/server.js).
- Personnel and request APIs are split into [server/routes/personal.js](server/routes/personal.js) and [server/routes/requests.js](server/routes/requests.js).
- Browser code is plain HTML/CSS/JavaScript; there is no separate frontend build step.
- Run the server from `server/` for the included npm scripts and default relative database path.
- The checked-in package manifests contain placeholder `test` scripts and do not currently provide a complete automated test suite.

## Security

- Use a strong, unique `JWT_SECRET` and keep it outside source control.
- Run production deployments over HTTPS and set `PUBLIC_URL` correctly.
- Configure SMTP credentials securely and use app-specific credentials where required.
- Keep database files and backups out of public static directories.
- Validate all deployments and access policies for biometric data, access logging, retention, and user consent.
- `CORS` is enabled by the application; restrict allowed origins and review authentication/authorization middleware for production deployments.

## License

This project is licensed under the [MIT License](LICENSE).
