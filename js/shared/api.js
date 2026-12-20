(function (window) {
  try {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('login_success');
  } catch (error) { /* Storage may be disabled by browser policy. */ }

  function getApiBase() {
    return (window.API_BASE_URL || '/api').replace(/\/$/, '');
  }

  function apiUrl(path) {
    return getApiBase() + (path.startsWith('/') ? path : `/${path}`);
  }

  function sessionFetch(path, options) {
    const requestOptions = Object.assign({ credentials: 'include' }, options || {});
    return fetch(apiUrl(path), requestOptions);
  }

  function formatDate(value, locale = 'es-VE', options) {
    if (!value) return '—';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString(locale, options || { day: '2-digit', month: '2-digit', year: 'numeric' });
  }

  window.SmartAccessApi = { getApiBase, apiUrl, sessionFetch, formatDate };
})(window);
