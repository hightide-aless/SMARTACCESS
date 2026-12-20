// reset-step2.js - handles setting the new password.
function getQueryParams() {
  const fragmentParams = new URLSearchParams(window.location.hash.slice(1));
  if (fragmentParams.has('email') && fragmentParams.has('token')) {
    return { email: fragmentParams.get('email') || '', token: fragmentParams.get('token') || '' };
  }
  return {};
}

function initializePage() {
  const apiBaseUrl = window.SmartAccessApi.getApiBase();
  const params = getQueryParams();
  const email = params.email || '';
  const token = params.token || '';
  const emailInput = document.querySelector('#email');
  const tokenInput = document.querySelector('#token');
  const newPasswordInput = document.querySelector('#newPassword');
  const confirmPasswordInput = document.querySelector('#confirmPassword');
  const rulesContainer = document.querySelector('#password-rules');
  const form = document.querySelector('#confirmPasswordForm');

  if (!email || !token) {
    setTimeout(() => { window.location.href = '/html/reset-pass.html'; }, 700);
    return;
  }

  if (emailInput) emailInput.value = email;
  if (tokenInput) tokenInput.value = token;
  if (rulesContainer) window.SmartAccessValidation.bindPasswordRules(newPasswordInput, confirmPasswordInput, rulesContainer);

  form?.addEventListener('submit', async event => {
    event.preventDefault();
    const newPassword = newPasswordInput?.value || '';
    const confirmPassword = confirmPasswordInput?.value || '';
    if (!newPassword) return window.SmartAccessToast.showToast('Introduzca la nueva contraseña', 'error');
    const rules = window.SmartAccessValidation.passwordRules(newPassword);
    if (!Object.values(rules).every(Boolean)) return window.SmartAccessToast.showToast('La contraseña debe cumplir los requisitos de seguridad.', 'error');
    if (newPassword !== confirmPassword) return window.SmartAccessToast.showToast('Las contraseñas no coinciden', 'error');

    try {
      const response = await fetch(`${apiBaseUrl}/password-reset/confirm`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, token, newPassword }) });
      const data = await response.json();
      if (!data?.success) return window.SmartAccessToast.showToast(data?.error || 'No se pudo restablecer la contraseña', 'error');
      window.SmartAccessToast.showToast('Contraseña restablecida con éxito. Redirigiendo a inicio de sesión...', 'success');
      setTimeout(() => { window.location.href = '/html/login.html'; }, 1500);
    } catch (error) {
      console.error(error);
      window.SmartAccessToast.showToast('Se produjo un error. Revise la consola para detalle', 'error');
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initializePage();
});
