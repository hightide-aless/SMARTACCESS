function initializePage() {
  const form = document.getElementById('settingsForm');
  const nameEl = document.getElementById('name');
  const emailEl = document.getElementById('email');
  const passEl = document.getElementById('password');
  const passConfEl = document.getElementById('passwordConfirm');
  const confirmModal = document.getElementById('confirmModal');
  const confirmBtn = document.getElementById('confirmBtn');
  const discardBtn = document.getElementById('discardBtn');

  // store original values to allow discard/reset
  let original = { name: '', email: '' };

  // Load current user and store original values
  window.SmartAccessApi.sessionFetch('/user/me')
    .then(r => r.json())
    .then(data => {
      if (data && data.success && data.user) {
        nameEl.value = data.user.name || '';
        emailEl.value = data.user.email || '';
        original = { name: nameEl.value, email: emailEl.value };
      } else {
        console.warn('Could not load user info', data);
      }
    }).catch(err => console.warn('Could not fetch current user', err));

  // When submitting, show confirmation modal to Confirm or Discard
  form.addEventListener('submit', function(e) {
    e.preventDefault();
    // show modal
    if (confirmModalController) confirmModalController.open();
  });

  const confirmModalController = window.SmartAccessModal.createModalController(confirmModal);

  // Confirm: perform update
  if (confirmBtn) confirmBtn.addEventListener('click', function() {
    if (confirmModalController) confirmModalController.close();
    const name = nameEl.value.trim();
    const email = emailEl.value.trim();
    const password = passEl.value;

    if (!name || !email) { alert('Nombre y correo son obligatorios'); return; }
    if (password && password.length > 0 && password.length < 6) { alert('La contraseña debe tener al menos 6 caracteres'); return; }

    const payload = { name, email };
    if (password) payload.password = password;

    window.SmartAccessApi.sessionFetch('/user/me', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(r => r.json()).then(res => {
      if (res && res.success) {
        alert('Datos actualizados correctamente');
        // update original and clear password fields
        original = { name: name, email: email };
        passEl.value = '';
        passConfEl.value = '';
        // redirect back to dashboard
        window.location.href = '/html/dashboard.html';
      } else {
        alert('Error al actualizar: ' + (res && res.error ? res.error : 'Error desconocido'));
      }
    }).catch(err => {
      console.error('Update failed', err);
      alert('Error al actualizar la cuenta');
    });
  });

  // Discard: reset fields to original values
  if (discardBtn) discardBtn.addEventListener('click', function() {
    if (confirmModalController) confirmModalController.close();
    nameEl.value = original.name || '';
    emailEl.value = original.email || '';
    passEl.value = '';
    passConfEl.value = '';
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initializePage();
});
