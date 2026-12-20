(function (window) {
  function showToast(message, type = 'info', timeout = 4000) {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.textContent = message;
    document.body.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
    setTimeout(() => toast.classList.add('hide'), timeout);
    setTimeout(() => toast.remove(), timeout + 400);
    return toast;
  }

  function showConfirmToast(message, { confirmText = 'Confirmar', cancelText = 'Cancelar', onConfirm, onCancel } = {}) {
    const toast = showToast('', 'info', 60000);
    toast.classList.add('toast-confirm');
    toast.innerHTML = '';
    const messageEl = document.createElement('div');
    messageEl.className = 'message';
    messageEl.textContent = message;
    const actions = document.createElement('div');
    actions.className = 'actions';
    const close = (callback) => {
      toast.classList.add('hide');
      setTimeout(() => toast.remove(), 200);
      if (typeof callback === 'function') callback();
    };
    const cancel = document.createElement('button');
    cancel.className = 'btn-cancel';
    cancel.type = 'button';
    cancel.textContent = cancelText;
    cancel.addEventListener('click', () => close(onCancel));
    const confirm = document.createElement('button');
    confirm.className = 'btn-accept';
    confirm.type = 'button';
    confirm.textContent = confirmText;
    confirm.addEventListener('click', () => close(onConfirm));
    actions.append(cancel, confirm);
    toast.append(messageEl, actions);
    return toast;
  }

  window.SmartAccessToast = { showToast, showConfirmToast };
  if (!window.showToast) window.showToast = showToast;
  if (!window.showConfirmToast) window.showConfirmToast = showConfirmToast;
})(window);
