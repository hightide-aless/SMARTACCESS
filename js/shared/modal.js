(function (window) {
  function createModalController(modal, { closeOnBackdrop = true } = {}) {
    const element = typeof modal === 'string' ? document.getElementById(modal) : modal;
    if (!element) return null;
    const close = () => {
      element.style.display = 'none';
      element.setAttribute('aria-hidden', 'true');
    };
    const open = () => {
      element.style.display = 'block';
      element.setAttribute('aria-hidden', 'false');
    };
    if (closeOnBackdrop) element.addEventListener('click', event => { if (event.target === element) close(); });
    return { element, open, close };
  }

  window.SmartAccessModal = { createModalController };
})(window);
