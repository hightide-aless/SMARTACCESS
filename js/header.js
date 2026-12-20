function initializeHeader() {
  if (document.body.classList.contains('has-site-header')) return;
  const header = document.createElement('header');
  header.className = 'site-header';
  header.innerHTML = `
    <div class="inner">
      <div class="title">
        <h1>Smart Access</h1>
        <p>Portal Administrativo</p>
      </div>
      <div class="user-menu site-user-menu">
        <button class="user-menu-toggle" id="headerUserMenuBtn" type="button" aria-expanded="false" aria-controls="headerUserDropdown">
          <div class="user-avatar">--</div>
          <span> Cargando usuario...</span>
          <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
        </button>
        <div class="user-dropdown" id="headerUserDropdown" role="menu" aria-hidden="true">
          <button type="button" id="headerLogoutBtn" role="menuitem"><i class="fa-solid fa-right-from-bracket" aria-hidden="true"></i> Cerrar Sesión</button>
        </div>
      </div>
    </div>
  `;
  document.body.insertBefore(header, document.body.firstChild);
  document.body.classList.add('has-site-header');

  const userName = header.querySelector('.user-menu-toggle span');
  const userAvatar = header.querySelector('.user-avatar');
  const renderUser = user => {
    if (!user || !user.name) return false;
    userName.textContent = user.name;
    userAvatar.textContent = user.name
      .trim()
      .split(/\s+/)
      .map(namePart => namePart[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
    return true;
  };

  (async () => {
    try {
      const apiBase = (window.API_BASE_URL || '/api').replace(/\/$/, '');
      const response = await fetch(`${apiBase}/session`, {
        credentials: 'include'
      });
      const session = response.ok ? await response.json() : null;
      if (session && session.authenticated && renderUser(session.user)) return;
    } catch (error) {
      console.warn('No se pudo cargar el usuario de la sesión:', error);
    }

    localStorage.removeItem('login_success');
    userName.textContent = 'Usuario';
  })();

  const userMenu = header.querySelector('.user-menu');
  const userMenuToggle = header.querySelector('#headerUserMenuBtn');
  const userDropdown = header.querySelector('#headerUserDropdown');
  const logoutBtn = header.querySelector('#headerLogoutBtn');
  const closeUserDropdown = () => {
    userDropdown.classList.remove('open');
    userMenuToggle.setAttribute('aria-expanded', 'false');
    userDropdown.setAttribute('aria-hidden', 'true');
  };
  userMenuToggle.addEventListener('click', () => {
    const isOpen = userDropdown.classList.toggle('open');
    userMenuToggle.setAttribute('aria-expanded', String(isOpen));
    userDropdown.setAttribute('aria-hidden', String(!isOpen));
  });

  const performLogout = async () => {
    const confirmed = typeof window.showConfirmToast === 'function'
      ? await new Promise(resolve => {
          window.showConfirmToast('¿Está seguro que desea cerrar sesión?', {
            confirmText: 'Cerrar sesión',
            cancelText: 'Cancelar',
            onConfirm: () => resolve(true),
            onCancel: () => resolve(false)
          });
        })
      : window.confirm('¿Está seguro que desea cerrar sesión?');

    if (!confirmed) return;

    try {
      await fetch((window.API_BASE_URL || '/api') + '/logout', {
        method: 'POST',
        credentials: 'same-origin'
      });
    } catch (error) {
      console.warn('Logout request failed:', error);
    }

    localStorage.removeItem('login_success');
    localStorage.removeItem('loggedIn');
    localStorage.removeItem('auth_token');

    if (typeof window.showToast === 'function') {
      window.showToast('Sesión cerrada. Redirigiendo al login...', 'success', 2000);
    }

    setTimeout(() => {
      window.location.href = '/html/login.html';
    }, 900);
  };

  if (logoutBtn) {
    logoutBtn.addEventListener('click', (event) => {
      event.preventDefault();
      closeUserDropdown();
      performLogout();
    });
  }

  document.addEventListener('click', event => {
    if (!userMenu.contains(event.target)) closeUserDropdown();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeUserDropdown();
  });
}

document.addEventListener('DOMContentLoaded', () => {
  initializeHeader();
});
