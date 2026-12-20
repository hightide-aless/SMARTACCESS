// reset-step1.js - handles requesting and validating the reset code.
let sendCodeButton;
let sendCodeLabel;
let apiBaseUrl;
const showLocalToast = (...args) => window.showToast(...args);

function startCooldown(button, label, seconds) {
  if (!button || !label) return;
  let remaining = seconds;
  button.disabled = true;
  button.classList.add('cooldown');
  const defaultLabel = label.getAttribute('data-default') || label.textContent;
  label.setAttribute('data-default', defaultLabel);
  const interval = setInterval(() => {
    if (remaining <= 0) {
      clearInterval(interval);
      button.disabled = false;
      button.classList.remove('cooldown');
      label.textContent = defaultLabel;
      return;
    }
    label.textContent = `Reenviar código (${remaining}s)`;
    remaining -= 1;
  }, 1000);
}

async function requestResetCode(email) {
  if (!email) return { success: false, error: 'Email required' };
  try {
    sendCodeButton.disabled = true;
    sendCodeButton.classList.add('loading');
    const response = await fetch(`${apiBaseUrl}/password-reset/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    const data = await response.json();
    if (data && data.success) {
      showLocalToast(data.message || 'Se ha enviado el código de verificación al correo proporcionado.');
      document.querySelector('#token')?.focus();
      sendCodeLabel.textContent = 'Reenviar código';
      startCooldown(sendCodeButton, sendCodeLabel, 60);
    } else {
      showLocalToast(data?.error || 'Ocurrió un error. Inténtalo de nuevo.', 'error');
      startCooldown(sendCodeButton, sendCodeLabel, 2);
    }
    return data || { success: false };
  } catch (error) {
    console.error(error);
    showLocalToast('Se produjo un error. Revise la consola para detalles.', 'error');
    return { success: false, error: error.message };
  } finally {
    sendCodeButton.disabled = false;
    sendCodeButton.classList.remove('loading');
  }
}

function initializePage() {
  apiBaseUrl = window.SmartAccessApi.getApiBase();
  const form = document.querySelector('#resetPasswordForm');
  const emailInput = document.querySelector('#email');
  const tokenInput = document.querySelector('#token');
  sendCodeButton = document.getElementById('sendCodeBtn');
  sendCodeLabel = sendCodeButton?.querySelector('.btn-send-label');

  const linkParams = new URLSearchParams(window.location.hash.slice(1));
  if (linkParams.has('email') && linkParams.has('token')) {
    emailInput.value = linkParams.get('email') || '';
    tokenInput.value = linkParams.get('token') || '';
    tokenInput.focus();
  }

  form?.addEventListener('submit', async event => {
    event.preventDefault();
    const email = emailInput.value.trim();
    const token = tokenInput.value.trim();
    if (!email || !emailInput.checkValidity()) return showLocalToast('Por favor, introduzca un correo válido', 'error');
    if (!token) return requestResetCode(email);
    try {
      const response = await fetch(`${apiBaseUrl}/password-reset/validate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, token }) });
      const data = await response.json();
      if (!data?.success) return showLocalToast(data?.error || 'Código inválido', 'error');
      showLocalToast('Código validado. Redirigiendo...', 'success');
      setTimeout(() => { window.location.href = `/html/reset-pass-confirm.html#${new URLSearchParams({ email, token }).toString()}`; }, 700);
    } catch (error) {
      console.error(error);
      showLocalToast('Error validando el código', 'error');
    }
  });

  sendCodeButton?.addEventListener('click', () => {
    const email = emailInput.value.trim();
    if (!email || !emailInput.checkValidity()) return showLocalToast('Por favor, introduzca un correo válido', 'error');
    requestResetCode(email);
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initializePage();
});
