(function (window) {
  function passwordRules(password) {
    return {
      length: password.length >= 8,
      lower: /[a-z]/.test(password),
      upper: /[A-Z]/.test(password),
      digit: /[0-9]/.test(password),
      special: /[@$!%*?&]/.test(password)
    };
  }

  function isValidPassword(password) {
    return Object.values(passwordRules(password)).every(Boolean);
  }

  function bindPasswordRules(passwordInput, confirmInput, rulesContainer) {
    if (!passwordInput || !rulesContainer) return () => {};
    const ruleEls = {};
    rulesContainer.querySelectorAll('.password-rule').forEach(element => {
      ruleEls[element.getAttribute('data-rule')] = element;
      element.classList.add('invalid');
    });
    const update = () => {
      const password = passwordInput.value || '';
      const confirm = confirmInput ? confirmInput.value || '' : '';
      Object.entries(passwordRules(password)).forEach(([rule, valid]) => {
        const element = ruleEls[rule];
        if (element) element.classList.toggle('valid', valid), element.classList.toggle('invalid', !valid);
      });
      const match = ruleEls.match;
      if (match) {
        const valid = Boolean(password && confirm && password === confirm);
        match.classList.toggle('valid', valid);
        match.classList.toggle('invalid', !valid);
      }
      return { ...passwordRules(password), match: Boolean(password && confirm && password === confirm) };
    };
    passwordInput.addEventListener('input', update);
    if (confirmInput) confirmInput.addEventListener('input', update);
    update();
    return update;
  }

  window.SmartAccessValidation = { passwordRules, isValidPassword, bindPasswordRules };
})(window);
