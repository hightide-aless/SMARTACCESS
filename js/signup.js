function initializeFormControls() {
    // Cargo / nivel options are defined by the corporate signup form.

    const documentoInput = document.getElementById('documento');

    // Normalize alphanumeric employee IDs.
    documentoInput.addEventListener('input', function(e) {
        this.value = this.value.replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
    });

    // Normalize pasted employee IDs.
    documentoInput.addEventListener('paste', function(e) {
        e.preventDefault();
        const pastedText = (e.clipboardData || window.clipboardData).getData('text');
        this.value = pastedText.replace(/[^A-Za-z0-9-]/g, '').toUpperCase();
    });

    // Phone number input handling
    const telefonoInput = document.getElementById('telefono');
    telefonoInput.addEventListener('input', function(e) {
        let value = this.value.replace(/[^0-9]/g, ''); // only digits
        if (value.length > 11) value = value.slice(0, 11); // limit to 11 digits
        // format: after 4 digits, add -
        if (value.length > 4) {
            value = value.slice(0, 4) + '-' + value.slice(4);
        }
        this.value = value;
    });
    // Prevent non-numeric characters from being pasted in phone
    telefonoInput.addEventListener('paste', function(e) {
        e.preventDefault();
        const pastedText = (e.clipboardData || window.clipboardData).getData('text');
        let value = pastedText.replace(/[^0-9]/g, '');
        if (value.length > 11) value = value.slice(0, 11);
        if (value.length > 4) {
            value = value.slice(0, 4) + '-' + value.slice(4);
        }
        this.value = value;
    });
    // Password rules live check
    const passwordInput = document.getElementById('contrasena');
    const confirmInput = document.getElementById('confirmar-contrasena');
    const rulesContainer = document.getElementById('password-rules');
    if (passwordInput && rulesContainer) {
        const ruleEls = {};
        rulesContainer.querySelectorAll('.password-rule').forEach(el => {
            const r = el.getAttribute('data-rule');
            ruleEls[r] = el;
            el.classList.add('invalid');
        });

        function updateRules() {
            const pw = passwordInput.value || '';
            const conf = confirmInput ? (confirmInput.value || '') : '';
            const r = window.SmartAccessValidation.passwordRules(pw);
            Object.keys(r).forEach(k => {
                const el = ruleEls[k];
                if (!el) return;
                if (r[k]) { el.classList.remove('invalid'); el.classList.add('valid'); }
                else { el.classList.remove('valid'); el.classList.add('invalid'); }
            });
            // match rule
            const matchEl = ruleEls['match'];
            if (matchEl) {
                if (pw && conf && pw === conf) { matchEl.classList.remove('invalid'); matchEl.classList.add('valid'); }
                else { matchEl.classList.remove('valid'); matchEl.classList.add('invalid'); }
            }
        }

        passwordInput.addEventListener('input', updateRules);
        if (confirmInput) confirmInput.addEventListener('input', updateRules);
        // initial update
        updateRules();
    }

    // Password visibility toggle
    document.querySelectorAll('.toggle-password').forEach(button => {
        button.addEventListener('click', function() {
            const input = this.parentElement.querySelector('input');
            const showPassword = input.type === 'password';
            input.type = showPassword ? 'text' : 'password';
            this.classList.toggle('visible', showPassword);
            this.setAttribute('aria-label', showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña');
        });
    });
}

function initializeRegistration() {
const registerButton = document.querySelector('.btn-register');
if (registerButton) {
    registerButton.addEventListener('click', async (e) => {
        e.preventDefault();
        // Collect user inputs
        const emailInput = document.querySelector('#email');
        const firstNameInput = document.querySelector('#primer-nombre');
        const lastNameInput = document.querySelector('#primer-apellido');
        const contrasenaInput = document.querySelector('#contrasena');
        const confirmarInput = document.querySelector('#confirmar-contrasena');
        const email = emailInput ? emailInput.value.trim() : '';
        const contrasena = contrasenaInput ? contrasenaInput.value : '';
        const confirmar = confirmarInput ? confirmarInput.value : '';
        let grado = document.getElementById('grado') ? document.getElementById('grado').value : '';
        const documentoEl = document.getElementById('documento');
        const cedula = documentoEl ? documentoEl.value.trim() : '';
        const sexo = document.getElementById('sexo') ? document.getElementById('sexo').value : '';
        const telefono = document.getElementById('telefono') ? document.getElementById('telefono').value.trim() : '';
        const direccion = document.getElementById('direccion') ? document.getElementById('direccion').value.trim() : '';
        const apiBaseUrl = window.SmartAccessApi.getApiBase();

        // Basic validation: email and password are required; name is optional
        if (!email || !contrasena) {
            showToast('Por favor complete todos los campos requeridos', 'error');
            return;
        }
        if (contrasena !== confirmar) {
            showToast('Las contraseñas no coinciden', 'error');
            return;
        }

        // POST to server API to create user
        try {
            // Build a display name from first/last name, or from email local-part
            const firstName = firstNameInput ? firstNameInput.value.trim() : '';
            const lastName = lastNameInput ? lastNameInput.value.trim() : '';
            let nameForRequest = '';
            if (firstName && lastName) nameForRequest = `${firstName} ${lastName}`;

            // Build payload and only include `name` when user provided a name.
            const payload = {
                email,
                password: contrasena,
                firstName: firstName,
                lastName: lastName,
                grado: grado,
                cedula: cedula,
                sexo: sexo,
                telefono: telefono,
                direccion: direccion
            };
            if (nameForRequest) payload.name = nameForRequest;

            const res = await fetch(`${apiBaseUrl}/signup`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await (async () => {
                try { return await res.json(); } catch(e) { return null; }
            })();
            if (!res.ok) {
                // If server returned JSON with error, show it, otherwise use status text
                return showToast((data && data.error) || `Error: ${res.status} ${res.statusText}`, 'error');
            }
            // success
            showToast('Registro exitoso. Redirigiendo a inicio de sesión...', 'success');
            // Save transient success for login page to show
            try { localStorage.setItem('signup_success', 'Registro exitoso'); } catch(e) {}
            setTimeout(() => { window.location.href = '/html/login.html'; }, 1200);
        } catch (err) {
            console.error('Signup error', err);
            showToast('Error en el servidor. Inténtalo de nuevo.', 'error');
        }
    });
}

}

function initializePage() {
    initializeFormControls();
    initializeRegistration();
}

document.addEventListener('DOMContentLoaded', () => {
    initializePage();
});

// Invite validation UI removed: invite codes are optional for registration


