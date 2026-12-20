# SMART ACCESS — Smart Access Control System

Comprehensive documentation for the Smart Access project. This repository implements a web-based secure access control system with facial verification support, role-based access, and an administrative dashboard for managing users and requests.

## Table of Contents
- Overview
- Key Features
- Architecture & Components
- Quick Start
- Configuration
- Development & Testing
- Data & Migrations
- Security Considerations
- Contributing
- License & Contact

## Overview
SMART ACCESS is a modular web application that centralizes user authentication, access control decisions, and facial verification for a secure entry/authorization workflow. The project combines a static frontend, Node.js server-side endpoints, and optional Python microservices for face authentication.

## Key Features
- Session-based user authentication and role-based access control.
- Face verification integration to augment identity checks.
- Administrative dashboard and request/permission management.
- Exportable reports and templated document generation.
- Lightweight SQLite data storage with migration/init scripts.

## Architecture & Components
The application is organized into clear components — frontend UI, server API, face verification utilities, and a small face-auth microservice. Key files and folders:

- Frontend pages and assets: [index.html](index.html), [html/dashboard.html](html/dashboard.html), [html/login.html](html/login.html), `css/`, `js/`.
- Client-side verification flow: [js/face-verify.js](js/face-verify.js), [js/login.js](js/login.js).
- Node.js backend and utilities: [server/server.js](server/server.js), [server/validation.js](server/validation.js), [server/inspect_db.js](server/inspect_db.js).
- Face verification helpers (Python): [face_verification/verifier.py](face_verification/verifier.py), [face_verification/example_usage.py](face_verification/example_usage.py).
- Optional face-auth microservice: [face_auth_service/app.py](face_auth_service/app.py), [face_auth_service/requirements.txt](face_auth_service/requirements.txt).
- Database and templates: [server/migrations/init.sql](server/migrations/init.sql), [server/templates/](server/templates/).

## Quick Start (Development)
Prerequisites:
- Node.js (14+)
- Python 3.8+ for optional face verification
- SQLite3 (for local DB files)

1. Install server dependencies (server-side):

	npm install --prefix server

2. (Optional) Prepare Python environment for face-auth:

	python -m venv .venv
	.venv\Scripts\activate
	pip install -r face_auth_service/requirements.txt

3. Initialize or inspect the database:

	- Review and apply SQL in [server/migrations/init.sql](server/migrations/init.sql) if you need to create a fresh schema.

4. Start the Node.js server (development):

	npm start --prefix server

5. Open the frontend in a browser (for local dev):

	- Open [index.html](index.html) or run a static server to serve the root.

6. (Optional) Start the face-auth microservice:

	python face_auth_service/app.py

The frontend and server are loosely coupled; the front-end calls server endpoints for auth and requests, and the server will call the face-auth microservice when configured.

## Configuration
- Server environment variables and settings are in `server/README.md` and `server/package.json` for scripts. Typical configuration items:
  - Server port and base URL
  - SMTP settings for reset emails (see [server/test-smtp.js](server/test-smtp.js))
  - Database path for the SQLite DB (default location under `server/data/`)

If you add secrets or credentials, do not commit them to the repository — use environment variables or a protected config file ignored by git.

## Development & Testing
- Client: static HTML/CSS/JS located at the repository root. Use the browser dev tools to trace network calls to the server endpoints in `server/`.
- Server: Node.js endpoints are in [server/server.js](server/server.js). Use `console` logs or a debugger for runtime inspection.
- Face verification: [face_verification/verifier.py](face_verification/verifier.py) contains helper functions used by the optional microservice. Example usage is in [face_verification/example_usage.py](face_verification/example_usage.py).

Unit/integration tests are not included; consider adding tests for server endpoints and face verification logic if you plan to harden this for production.

## Data & Migrations
- Database initialization SQL: [server/migrations/init.sql](server/migrations/init.sql)
- Backup files: `server/data/` includes DB backups that can be used to restore previous states.
- Report templates and generated HTML are under [server/templates/](server/templates/).

## Security Considerations
- Use HTTPS in production; never deploy with plain HTTP when transmitting credentials or biometric data.
- Passwords must be hashed and verified using secure functions (e.g., `bcrypt`, `password_hash` / `password_verify` in PHP; for Node.js use `bcrypt` or `argon2`).
- Validate and sanitize all incoming data on the server-side — do not trust client-side validation alone.
- Implement CSRF protection for state-changing endpoints and enable proper CORS configuration for any cross-origin services.
- Face/biometric data is sensitive. If storing face templates or embeddings, encrypt them at rest and ensure proper retention policies and user consent.

## Deployment Notes
- For small deployments, a single VM running the Node.js server with a reverse proxy (NGINX) is sufficient.
- If using the face-auth microservice, host it separately and secure its endpoints with mutual TLS or token-based authentication.

## Contributing
- Fork the repository and open a pull request with a clear description of changes.
- Add migration steps for any schema changes and keep changes focused and minimal.

## Useful Files (quick reference)
- [index.html](index.html) — public landing page and client entry.
- [html/login.html](html/login.html) — login UI.
- [server/server.js](server/server.js) — main Node.js server entry.
- [face_verification/verifier.py](face_verification/verifier.py) — Python face verification utilities.
- [face_auth_service/app.py](face_auth_service/app.py) — optional Flask microservice for face authentication.

---