function initializePage() {
    const apiBaseUrl = window.SmartAccessApi.getApiBase();

    // If localStorage indicates logged in, verify server session before redirecting
    async function checkSessionAndRedirect() {
        if (localStorage.getItem('loggedIn') === 'true') {
            try {
                const resp = await fetch(`${apiBaseUrl}/session`, { method: 'GET', credentials: 'include' });
                if (resp.ok) {
                    const j = await resp.json();
                    if (j && j.authenticated) {
                        window.location.href = '/html/dashboard.html';
                        return;
                    }
                }
            } catch (e) {
                // ignore network errors and fall through to clear local flag
            }
            localStorage.removeItem('loggedIn');
        }
    }
    checkSessionAndRedirect();
    const loginForm = document.querySelector('#loginForm');
    
    async function handleLogin(event) {
        event.preventDefault();
        const email = document.querySelector('#email').value;
        const password = document.querySelector('#password').value;
        try {
            const res = await fetch(`${apiBaseUrl}/login`, {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, password })
            });
            // If the server returned a non-2xx status, try to parse JSON for a helpful message
            if (!res.ok) {
                // Try to parse JSON error body (most API errors return JSON)
                try {
                    const errBody = await res.json();
                    return showToast(errBody.error || 'Usuario y/o contraseña incorrectos!', 'error');
                } catch (err) {
                    // Not JSON - fallback to status text
                    const txt = await res.text().catch(() => null);
                    return showToast(`Error en el servidor (${res.status}): ${txt || res.statusText}`, 'error');
                }
            }
            // Parse success JSON
            const data = await res.json();
            if (!data.success) return showToast(data.error || 'Usuario y/o contraseña incorrectos!', 'error');
            const validUser = data.user;
            showToast(`Bienvenido ${validUser.name}`, 'success');
            localStorage.removeItem('login_success');
            // Remove any token left by older versions; authentication now uses the HttpOnly cookie.
            localStorage.removeItem('auth_token');
            localStorage.setItem('loggedIn', 'true');
            // Redirect to the dashboard instead of the public index.html
            setTimeout(() => { window.location.href = '/html/dashboard.html'; }, 700);
        } catch (error) {
            console.error('Login error', error);
            // Network errors or JSON parsing errors land here
            if (error instanceof TypeError) {
                // A TypeError is commonly thrown when fetch() cannot reach the server
                showToast('No se pudo conectar al servidor. Asegúrese de que la API esté en ejecución.', 'error');
            } else {
                showToast('Error en el servidor. Inténtalo de nuevo.', 'error');
            }
        }
    }

    if (loginForm) loginForm.addEventListener('submit', handleLogin);

    // -- Show signup success toast if user was redirected here after signing up --
    const signupSuccess = localStorage.getItem('signup_success');
    if (signupSuccess) {
        showToast(signupSuccess, 'success');
        localStorage.removeItem('signup_success');
    }

}

document.addEventListener('DOMContentLoaded', () => {
    initializePage();
});
