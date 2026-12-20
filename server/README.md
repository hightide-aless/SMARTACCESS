# Server (Express + SQLite)

This server exposes a simple REST API for `personal` backed by SQLite and serves static files from the project root.

## Quick start

1. Install dependencies (already done in your environment):

```powershell
cd server
npm install
```

2. Start the server:

```powershell
npm start
```

3. Open the frontend (served by the same server):

- Dashboard: http://localhost:3000/html/dashboard.html
- Signup/Login pages: http://localhost:3000/html/signup.html

### Notes
- The server exposes the API under `/api/personal` (GET/POST/PUT/DELETE) and `/api/personal/stats`.
- On first run, the server will create `server/data/personal.db` and seed sample data if the table is empty.
- If you prefer to serve the front-end from another server, change the `personalAPI` base URL in `js/dashboard.js` by setting `window.API_BASE_URL` or by modifying the default base.

Example (serve front-end from another origin):
```html
<script>window.API_BASE_URL = 'http://localhost:3000/api'</script>
<script src="/js/dashboard.js"></script>
```

Security
- This example is intentionally simple and insecure for demo purposes. In production, add authentication, input validation, and proper error handling.

Password reset (email)
- The password reset flow creates a token and sends it through SMTP. Configure these variables in the project-root `.env` file to deliver messages to real inboxes:
	- SMTP_HOST
	- SMTP_PORT
	- SMTP_SECURE (true|false)
	- SMTP_USER
	- SMTP_PASS
	- SMTP_FROM (optional)

For Gmail, enable 2-Step Verification, create a Google App Password, and use the generated 16-character value as `SMTP_PASS`. Do not use the normal Gmail account password. Example:

```env
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-account@gmail.com
SMTP_PASS=your-google-app-password
SMTP_FROM=your-account@gmail.com
```

When these variables are absent, the server deliberately uses a temporary Ethereal test mailbox. The reset request can still succeed, but the message is only available through the `previewUrl` logged by the server and will not arrive in the requested Gmail inbox.

Install additional dependencies for password reset and hashing:
```powershell
cd server
npm install bcrypt nodemailer
```

Endpoints:
- `POST /api/password-reset/request` { email } - create a token and email it if the user exists.
- `POST /api/password-reset/confirm` { email, token, newPassword } - validate token and set new password.

Remember to migrate your DB and seed the `users` table; also set real password hashes using bcrypt for secure login.
