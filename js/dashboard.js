function initializePage() {
    document.querySelectorAll('.user-info').forEach(element => element.remove());

    // Client-side protection: if user is not logged in, redirect to login page
    try {
        if (localStorage.getItem('loggedIn') !== 'true') {
            // Allow some public pages (login/signup/reset) to continue
            if (!window.location.pathname.includes('/html/login.html') && !window.location.pathname.includes('/html/signup.html') && !window.location.pathname.includes('/html/reset-pass')) {
                window.location.href = '/html/login.html';
                return;
            }
        }
    } catch (e) { /* ignore storage errors */ }

    const apiBaseUrl = window.API_BASE_URL || '/api';

    // Load current session user and update UI (sidebar name, header name, avatar)
    (async function loadUserDisplay() {
        try {
            const resp = await fetch(`${apiBaseUrl}/session`, { method: 'GET', credentials: 'include' });
            const json = await resp.json();
            if (json && json.authenticated && json.user) {
                const user = json.user;
                const fullName = (user.name || (user.email || '').split('@')[0] || '').trim();
                const parts = fullName.split(/\s+/).filter(Boolean);
                const first = parts[0] || '';
                const second = parts[1] || '';
                const display = (first && second) ? `${first} ${second}` : fullName || 'Usuario';

                const headerSpan = document.querySelector('.site-header .user-menu-toggle span, .header .user-menu-toggle span');
                if (headerSpan) headerSpan.textContent = display;

                const avatar = document.querySelector('.site-header .user-menu-toggle .user-avatar, .header .user-menu-toggle .user-avatar');
                if (avatar) {
                    const initials = ((first[0] || '') + (second[0] || '')).toUpperCase();
                    avatar.textContent = initials || (fullName.slice(0,2).toUpperCase());
                }
            }
        } catch (e) { /* ignore session fetch errors */ }
    })();
    // Mobile menu toggle functionality
    const menuToggle = document.getElementById('menuToggle');
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('overlay');
    const menuEl = document.querySelector('.menu');

    // Scroll hint helpers: show subtle gradient at top/bottom when overflow exists
    function updateMenuScrollHints() {
        if (!menuEl) return;
        const st = menuEl.scrollTop;
        const ch = menuEl.clientHeight;
        const sh = menuEl.scrollHeight;
        if (st > 8) menuEl.classList.add('has-top'); else menuEl.classList.remove('has-top');
        if (st + ch < sh - 8) menuEl.classList.add('has-bottom'); else menuEl.classList.remove('has-bottom');
    }
    if (menuEl) {
        menuEl.addEventListener('scroll', updateMenuScrollHints);
        window.addEventListener('resize', updateMenuScrollHints);
        // initialize on load
        setTimeout(updateMenuScrollHints, 120);
    }
    // slugs of menu items that should show the overlay (dim background)
    const overlayTargets = new Set([
        'plana-mayor', 'oficiales-almirantes', 'oficiales-superiores', 'oficiales-subalternos', 'tropa-profesional', 'tropa-alistada'
    ]);
    // Mapping of subsection -> allowed ranks
    const RANKS_BY_SUBSECTION = {
        'oficiales-superiores': [
            'Capitán de Navío', 'Capitán de Fragata', 'Capitán de Corbeta'
        ],
        'oficiales-almirantes': [
            'Almirante', 'Vicealmirante', 'Contralmirante'
        ],
        'oficiales-subalternos': [
            'Teniente de Navío', 'Teniente de Fragata', 'Teniente de Corbeta'
        ],
        'tropa-profesional': [
            'Sargento Ayudante', 'Sargento Supervisor', 'Sargento Mayor de Primera', 'Sargento Mayor de Segunda', 'Sargento Mayor de Tercera', 'Sargento Primero', 'Sargento Segundo'
        ],
        'tropa-alistada': [
            'Cabo Primero', 'Cabo Segundo', 'Infante Distinguido', 'Infante de Marina'
        ]
    };

    function normalizeCategoryForLookup(raw) {
        if (!raw) return '';
        let s = raw.toString().toLowerCase().trim();
        s = s.normalize('NFD').replace(/\p{Diacritic}/gu, '');
        s = s.replace(/\(.*?\)/g, '').trim();
        s = s.replace(/[_\-]+/g, ' ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
        s = s.replace(/^(int|op|log|des)[\s_-]*/i, '').trim();

        const hasOficial = /\boficial(es)?\b/.test(s);
        const hasSuperior = /\bsuperior(es)?\b/.test(s);
        const hasSubalterno = /\bsubalterno(s)?\b/.test(s);
        const hasTropa = /\btropa\b/.test(s);
        const hasProfesional = /\bprofesional\b/.test(s);
        const hasAlistada = /\balistada\b/.test(s);

        if (hasOficial && hasSuperior) return 'oficiales-superiores';
        if (hasOficial && hasSubalterno) return 'oficiales-subalternos';
        if (hasTropa && hasProfesional) return 'tropa-profesional';
        if (hasTropa && hasAlistada) return 'tropa-alistada';
        if (hasProfesional) return 'tropa-profesional';
        if (hasAlistada) return 'tropa-alistada';
        if (hasSuperior) return 'oficiales-superiores';
        if (hasSubalterno) return 'oficiales-subalternos';

        s = s.replace(/\s+/g, '-');
        return s;
    }

    function inferCategorySlugFromGrade(grade) {
        if (!grade) return '';
        const value = grade.toString().toLowerCase().trim();
        if (/oficial(es)?\s*superior(es)?/.test(value) || /(capit[aá]n|corbeta|fragata)/.test(value)) return 'oficiales-superiores';
        if (/oficial(es)?\s*subalternos?/.test(value) || /teniente/.test(value)) return 'oficiales-subalternos';
        if (/tropa\s*profesional/.test(value) || /sargento/.test(value)) return 'tropa-profesional';
        if (/tropa\s*alistada/.test(value) || /(cabo|infante)/.test(value)) return 'tropa-alistada';
        return '';
    }

    function getActiveMenuCategory() {
        let active = document.querySelector('.menu li.active[data-section]');
        if (!active) {
            active = document.querySelector('.menu li.active');
        }
        if (!active) {
            // fallback: if no active li exists, use the last known current category stored globally
            const fallbackSlug = window.__currentCategory || '';
            const fallbackRaw = window.__currentCategoryRaw || '';
            const slug = resolveCategorySlug(fallbackSlug || fallbackRaw || '');
            const human = (fallbackRaw || fallbackSlug || '').toString().toUpperCase().replace(/[-_]/g, ' ').trim();
            return { slug: slug || '', human };
        }

        let raw = active.getAttribute('data-section') || '';
        if (!raw) {
            const activeChild = active.querySelector('li.active[data-section]');
            if (activeChild) raw = activeChild.getAttribute('data-section') || '';
        }
        if (!raw) {
            raw = getMenuLabel(active) || '';
        }

        const slug = resolveCategorySlug(raw || '');
        const human = (raw || '').toString().toUpperCase().replace(/[-_]/g, ' ').trim();
        return { slug: slug || raw.toString(), human };
    }

    // Wire category select change to populate ranks
    try {
        const categoriaSel = document.getElementById('categoria');
        if (categoriaSel) {
            categoriaSel.addEventListener('change', function (e) {
                const val = (this.value || '').toString();
                try {
                    // update globals
                    window.__currentCategory = normalizeCategoryForLookup(val) || val;
                    window.__currentCategoryRaw = this.options[this.selectedIndex] ? this.options[this.selectedIndex].text : '';
                } catch (e) {}
                if (val) {
                    // populate ranks for selected category
                    populateGradoOptions(val, '');
                } else {
                    // clear grades
                    const g = document.getElementById('grado'); if (g) { g.innerHTML = '<option value="" disabled selected>-- Seleccione Grado --</option>'; try { g.disabled = true; } catch (e) {} }
                }
            });
        }
    } catch (e) {}

    function resolveCategorySlug(value) {
        if (!value) return '';
        const normalized = normalizeCategoryForLookup(value);
        if (normalized && getGradesForCategory(normalized).length) {
            return normalized;
        }

        const inferred = inferCategorySlugFromGrade(value);
        if (inferred && getGradesForCategory(inferred).length) {
            return inferred;
        }

        if (normalized.includes('superiores')) return 'oficiales-superiores';
        if (normalized.includes('subalternos')) return 'oficiales-subalternos';
        if (normalized.includes('tropa') && normalized.includes('profesional')) return 'tropa-profesional';
        if (normalized.includes('tropa') && normalized.includes('alistada')) return 'tropa-alistada';

        for (const key of Object.keys(RANKS_BY_SUBSECTION)) {
            if (normalized.indexOf(key) !== -1 || value.toString().toLowerCase().indexOf(key.replace(/-/g, ' ')) !== -1) {
                return key;
            }
        }

        return '';
    }

    function getGradesForCategory(slug) {
        const normalized = normalizeCategoryForLookup(slug || '');
        if (!normalized) return [];

        console.debug('[getGradesForCategory] normalized slug:', normalized);
        for (const key of Object.keys(RANKS_BY_SUBSECTION)) {
            const normalizedKey = normalizeCategoryForLookup(key);
            if (!normalizedKey) continue;
            if (normalized === normalizedKey || normalized.indexOf(normalizedKey) !== -1 || normalizedKey.indexOf(normalized) !== -1) {
                return RANKS_BY_SUBSECTION[key];
            }
        }
        return [];
    }

    // Prepare and populate the person modal's category and grado select.
    // currentCategorySlug: value of this.currentCategory from the caller (may be human or slug)
    // rawCategory: fallback textual category (e.g. person's categoria)
    // selectedGrado: currently selected grado to set (optional)
    function preparePersonModalCategory(currentCategorySlug, rawCategory, selectedGrado) {
        const catEl = document.getElementById('categoria');
        const activeCategory = getActiveMenuCategory();
        let slug = '';

        try {
            slug = resolveCategorySlug(currentCategorySlug) || '';
        } catch (e) {
            slug = '';
        }

        if (!slug) {
            try {
                slug = resolveCategorySlug(rawCategory) || '';
            } catch (e) {
                slug = '';
            }
        }

        if (!slug && catEl && catEl.value) {
            try {
                slug = resolveCategorySlug(catEl.value) || '';
            } catch (e) {
                slug = '';
            }
        }

        if (!slug) {
            try {
                slug = resolveCategorySlug(window.__currentCategoryRaw || '') || '';
            } catch (e) {
                slug = '';
            }
        }

        if (!slug) {
            try {
                slug = resolveCategorySlug(selectedGrado || '') || '';
            } catch (e) {
                slug = '';
            }
        }

        if (!slug && activeCategory.slug) {
            slug = activeCategory.slug;
        }

        try { window.__currentCategoryRaw = rawCategory || activeCategory.human || window.__currentCategoryRaw || ''; } catch (e) {}
        try { window.__currentCategory = slug || window.__currentCategory || ''; } catch (e) {}

        if (catEl) {
            try {
                const slugVal = slug || '';
                catEl.value = slugVal;
            } catch (e) { try { catEl.selectedIndex = 0; } catch(e) {} }
            try { catEl.removeAttribute('readonly'); } catch (e) {}
        }

        try { populateGradoOptions(slug || '', selectedGrado || ''); } catch (e) {}
        setTimeout(() => { try { populateGradoOptions(slug || '', selectedGrado || ''); } catch (e) {} }, 120);
    }

    function populateGradoOptions(categorySlug, selectedValue) {
        const sel = document.getElementById('grado');
        if (!sel) return;
        sel.innerHTML = '<option value="" disabled selected>-- Seleccione Grado --</option>';
        // disable by default until categories populate options
        try { sel.disabled = true; } catch (e) {}
        const targetValue = (selectedValue || '').toString().trim();

        let slug = resolveCategorySlug(categorySlug) || resolveCategorySlug(window.__currentCategory) || '';
        let grades = getGradesForCategory(slug || '');

        if ((!grades || grades.length === 0)) {
            const rawSlug = resolveCategorySlug(window.__currentCategoryRaw || '');
            if (rawSlug) {
                slug = rawSlug;
                grades = getGradesForCategory(slug);
            }
        }

        if ((!grades || grades.length === 0)) {
            try {
                const active = document.querySelector('.menu li.active');
                if (active) {
                    slug = resolveCategorySlug(active.getAttribute('data-section') || getMenuLabel(active) || '') || slug;
                    grades = getGradesForCategory(slug);
                }
            } catch (e) {}
        }

        if ((!grades || grades.length === 0)) {
            try {
                const hdr = document.getElementById('sectionCategoryTitle') || document.getElementById('gradeCategoryTitle');
                if (hdr && hdr.textContent) {
                    slug = resolveCategorySlug(hdr.textContent || '') || slug;
                    grades = getGradesForCategory(slug);
                }
            } catch (e) {}
        }

        if ((!grades || grades.length === 0)) {
            try {
                const catEl = document.getElementById('categoria');
                if (catEl && catEl.value) {
                    slug = resolveCategorySlug(catEl.value || '') || slug;
                    grades = getGradesForCategory(slug);
                }
            } catch (e) {}
        }

        if ((!grades || grades.length === 0) && targetValue) {
            const inferredSlug = resolveCategorySlug(targetValue);
            if (inferredSlug && getGradesForCategory(inferredSlug).length) {
                slug = inferredSlug;
                grades = getGradesForCategory(slug);
            }
        }

        // No local canonical mapping found — attempt to fetch server-side `grades` table and filter by slug.
        // This is asynchronous: populate the select when the data arrives.
        (async function fetchAndPopulate() {
            try {
            console.debug('[populateGradoOptions] fetching /api/grades for slug=', slug);
            const resp = await fetch((window.API_BASE_URL || '/api') + '/grades', { credentials: 'same-origin' });
                if (!resp.ok) throw new Error('Failed to fetch grades');
                const rows = await resp.json();
            console.debug('[populateGradoOptions] /api/grades returned rows=', (rows && rows.length) || 0);
                if (!rows || !Array.isArray(rows) || rows.length === 0) {
                    if (selectedValue) {
                        const opt = document.createElement('option'); opt.value = selectedValue; opt.textContent = selectedValue; sel.appendChild(opt); sel.value = selectedValue;
                    }
                    return;
                }

                // normalize lookup key
                const key = (slug || '').toString().toLowerCase().replace(/\s+/g, '-').replace(/_+/g, '-').replace(/^(int|op|log|des)[-_]?/, '');

                // prefer rows whose slug contains the key or whose name contains the key words
                const matched = rows.filter(r => {
                    const rslug = (r.slug || '').toString().toLowerCase();
                    const rname = (r.name || '').toString().toLowerCase();
                    if (key && key.length > 0) {
                        if (rslug.indexOf(key) !== -1) return true;
                        if (rname.indexOf(key.replace(/-/g,' ')) !== -1) return true;
                    }
                    return false;
                });

                const finalRows = (matched && matched.length > 0) ? matched : rows;
                console.debug('[populateGradoOptions] matchedCount=', (matched && matched.length) || 0, 'useCount=', (finalRows && finalRows.length) || 0);
                // Append unique grade names
                const seen = new Set();
                finalRows.forEach(r => {
                    const name = (r.name || r.slug || '').toString().trim();
                    if (!name) return;
                    if (seen.has(name)) return; seen.add(name);
                    const opt = document.createElement('option'); opt.value = name; opt.textContent = name; sel.appendChild(opt);
                });

                try { sel.disabled = sel.options.length <= 1; } catch (e) {}

                if (selectedValue) {
                    let found = false;
                    for (let i = 0; i < sel.options.length; i++) if (((sel.options[i].value || '').toString().trim()) === targetValue) { found = true; break; }
                    if (!found) {
                        const opt = document.createElement('option'); opt.value = targetValue; opt.textContent = targetValue; sel.appendChild(opt);
                    }
                    try { sel.value = targetValue; } catch (e) { sel.selectedIndex = sel.options.length - 1; }
                }
                console.debug('[populateGradoOptions] appended options total=', sel.options.length);
            } catch (e) {
                if (selectedValue) {
                    const opt = document.createElement('option'); opt.value = selectedValue; opt.textContent = selectedValue; sel.appendChild(opt); sel.value = selectedValue;
                }
            }
        })();
    }

    // Expose for debugging / console access
    try { window.populateGradoOptions = populateGradoOptions; } catch (e) {}
    try { window.getActiveMenuCategory = getActiveMenuCategory; } catch (e) {}
    try { window.resolveCategorySlug = resolveCategorySlug; } catch (e) {}
    try { window.inferCategorySlugFromGrade = inferCategorySlugFromGrade; } catch (e) {}
    try { window.normalizeCategoryForLookup = normalizeCategoryForLookup; } catch (e) {}
    try { window.getGradesForCategory = getGradesForCategory; } catch (e) {}
    try { window.preparePersonModalCategory = preparePersonModalCategory; } catch (e) {}
    
    // Helper function to ensure an element is visible in the scrollable menu
    function scrollToVisible(element) {
        if (!menuEl || !element) return;
        if (typeof element.scrollIntoView === 'function') {
            element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            return;
        }

        const elementRect = element.getBoundingClientRect();
        const menuRect = menuEl.getBoundingClientRect();
        const elementTop = elementRect.top - menuRect.top;
        const elementBottom = elementRect.bottom - menuRect.top;

        if (elementTop < 0) {
            menuEl.scrollTop += elementTop - 10;
        } else if (elementBottom > menuRect.height) {
            menuEl.scrollTop += elementBottom - menuRect.height + 10;
        }
    }
    
    if (menuToggle && sidebar) {
        menuToggle.addEventListener('click', function() {
            sidebar.classList.toggle('active');
        });
    }

    // Helper to get a short label for a menu item (avoids grabbing nested textcontent)
    function getMenuLabel(el) {
        if (!el) return '';
        // Prefer anchor text
        const a = el.querySelector('a');
        if (a && a.textContent.trim()) return a.textContent.trim();
        // Prefer category toggle button text
        const btn = el.querySelector('.menu-category-toggle');
        if (btn && btn.textContent.trim()) return btn.textContent.trim();
        // Otherwise return only the element's direct text nodes (avoid nested children)
        let text = '';
        for (const node of el.childNodes) {
            if (node.nodeType === Node.TEXT_NODE) text += node.textContent.trim() + ' ';
        }
        return text.trim() || el.textContent.trim();
    }

    // Menu item selection (works for nested items too)
    const menuItemsAll = document.querySelectorAll('.menu li');
    menuItemsAll.forEach(item => {
        item.addEventListener('click', function(e) {
            // Stop click bubbling from category toggles if nested items
            e.stopPropagation();
            // If this menu item has submenu children, treat the click as a toggle only
            if (this.querySelector && this.querySelector('.menu-items')) {
                const toggleBtn = this.querySelector('.menu-category-toggle');
                if (toggleBtn) toggleBtn.click();
                return;
            }
            menuItemsAll.forEach(i => i.classList.remove('active'));
            this.classList.add('active');

            // Ensure the clicked item is visible
            scrollToVisible(this);

            const label = getMenuLabel(this);
            console.log('Selected menu: ' + label);
            updateContentHeader(label);

            // Optionally close the sidebar on mobile for better UX
            if (window.innerWidth <= 992) {
                sidebar.classList.remove('active');
            }

            // Show overlay only when the clicked menu item is in the target list
            if (overlay) {
                const slug = this.getAttribute('data-section');
                if (slug && overlayTargets.has(slug)) {
                    overlay.classList.add('active');
                    overlay.setAttribute('aria-hidden', 'false');
                } else {
                    overlay.classList.remove('active');
                    overlay.setAttribute('aria-hidden', 'true');
                }
            }

            // If the person modal is open, update its category and grado options to match the newly selected menu
            try {
                const rawSlug = (this.getAttribute && this.getAttribute('data-section')) ? this.getAttribute('data-section') : '';
                const resolvedSlug = normalizeCategoryForLookup(rawSlug || '');
                try { window.__currentCategory = resolvedSlug || window.__currentCategory || ''; } catch(e) {}
                try { window.__currentCategoryRaw = rawSlug || window.__currentCategoryRaw || ''; } catch(e) {}
                const personModalEl = document.getElementById('personModal');
                if (personModalEl && personModalEl.style.display && personModalEl.style.display !== 'none') {
                    // update visible categoria input
                    const catEl = document.getElementById('categoria');
                    if (catEl) {
                        try { catEl.value = resolvedSlug || ''; } catch (e) { catEl.selectedIndex = 0; }
                    }
                    // repopulate grado select
                    populateGradoOptions(resolvedSlug || '', '');
                }
            } catch (e) { /* ignore */ }
        });
    });

    // Set initial page header from the currently active menu item
    const activeMenuItem = document.querySelector('.menu li.active');
    if (activeMenuItem) {
        updateContentHeader(getMenuLabel(activeMenuItem));
        // initial overlay visibility based on active item
        if (overlay) {
            const s = activeMenuItem.getAttribute('data-section');
            if (s && overlayTargets.has(s)) { overlay.classList.add('active'); overlay.setAttribute('aria-hidden','false'); }
            else { overlay.classList.remove('active'); overlay.setAttribute('aria-hidden','true'); }
        }
    }

    // Header user dropdown and logout functionality
    const userMenu = document.querySelector('.site-header .user-menu, .header .user-menu');
    const userMenuToggle = document.getElementById('headerUserMenuBtn');
    const userDropdown = document.getElementById('headerUserDropdown');
    const logoutBtn = document.getElementById('headerLogoutBtn');
    const closeUserDropdown = () => {
        if (!userDropdown || !userMenuToggle) return;
        userDropdown.classList.remove('open');
        userMenuToggle.setAttribute('aria-expanded', 'false');
        userDropdown.setAttribute('aria-hidden', 'true');
    };
    if (logoutBtn) {
        logoutBtn.addEventListener('click', function() {
            closeUserDropdown();
            showConfirmToast('¿Está seguro que desea cerrar sesión?', {
                confirmText: 'Cerrar sesión',
                cancelText: 'Cancelar',
                    onConfirm: () => {
                        // Call server logout endpoint to clear auth cookie
                        try { fetch((window.API_BASE_URL || '/api') + '/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {}); } catch(e) {}
                        // Perform logout actions: clear session flags, show toast, redirect
                        localStorage.removeItem('login_success');
                        localStorage.removeItem('loggedIn');
                        showToast('Sesión cerrada. Redirigiendo al login...', 'success', 2000);
                        setTimeout(() => { window.location.href = '/html/login.html'; }, 900);
                    }
            });
        });
    }

    // Settings button: open settings page
    const settingsBtn = document.getElementById('settingsBtn');
    if (settingsBtn) {
        settingsBtn.addEventListener('click', function() {
            window.location.href = '/html/settings.html';
        });
    }

    // Close sidebar when clicking outside on mobile
    document.addEventListener('click', function(event) {
        if (window.innerWidth <= 992 && 
            !sidebar.contains(event.target) && 
            !menuToggle.contains(event.target) &&
            sidebar.classList.contains('active')) {
            sidebar.classList.remove('active');
            if (overlay) { overlay.classList.remove('active'); overlay.setAttribute('aria-hidden', 'true'); }
        }
    });

    // Category toggle behavior: clicking on the .menu-category-toggle will expand/collapse the group
    const categoryToggles = document.querySelectorAll('.menu-category-toggle');
    categoryToggles.forEach(toggle => {
        toggle.addEventListener('click', function(e) {
            e.stopPropagation();
            const parent = this.closest('.menu-category');
            if (!parent) return;

            // Enforce sequential opening: ensure all ancestor menu-category items are already open
            let anc = parent.parentElement;
            const closedAncestors = [];
            while (anc) {
                const ancCat = anc.closest ? anc.closest('.menu-category') : null;
                if (!ancCat) break;
                if (ancCat !== parent && !ancCat.classList.contains('open')) closedAncestors.push(ancCat);
                anc = ancCat.parentElement ? ancCat.parentElement.parentElement : null;
            }
            if (closedAncestors.length > 0) {
                const firstClosed = closedAncestors[closedAncestors.length - 1];
                const titleBtn = firstClosed ? (firstClosed.querySelector('.menu-category-toggle') || {}).textContent || 'categoría padre' : 'categoría padre';
                if (window.showToast) showToast('Abra primero la categoría padre: ' + titleBtn.trim(), 'info', 2200);
                return;
            }

            const isOpen = !parent.classList.contains('open');
            // Close only siblings at the same nesting level
            const container = parent.parentElement; // usually <ul class="menu-items"> or <div>
            if (container) {
                Array.from(container.children).forEach(child => {
                    // child may be <li> wrapping a .menu-category, or the .menu-category itself
                    const sibling = child.querySelector && child.querySelector('.menu-category') ? child.querySelector('.menu-category') : (child.classList && child.classList.contains('menu-category') ? child : null);
                    if (sibling && sibling !== parent) {
                        sibling.classList.remove('open');
                        const btn = sibling.querySelector('.menu-category-toggle');
                        if (btn) btn.setAttribute('aria-expanded', 'false');
                    }
                });
            }

            // toggle this one
            parent.classList.toggle('open', isOpen);
            this.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
            
            // Update scroll hints after content height changes
            setTimeout(() => {
                updateMenuScrollHints();
                
                // Ensure the toggled item remains visible after expansion/collapse
                scrollToVisible(this);
            }, 100); // Increased timeout to allow for CSS transitions
            
            // no overlay changes here: overlay is handled when clicking a menu item
        });
    });

    // the overlay sits behind content and is non-interactive (`pointer-events: none`)

    // Add hover effects to table rows
    const tableRows = document.querySelectorAll('.data-table tr');
    tableRows.forEach(row => {
        row.addEventListener('mouseenter', function() {
            this.style.transition = 'background-color 0.2s ease';
        });
    });

    // Function to update content header based on menu selection
    function updateContentHeader(menuText) {
        const header = document.querySelector('.header h1');
        if (header) {
            header.textContent = menuText;
        }
    }

    // Add search functionality to the table (example)
    function addTableSearch() {
        // This would be implemented based on requirements
        console.log('Table search functionality can be added here');
    }

    // Initialize any additional functionality
    addTableSearch();

    // Export table / page to PDF using print dialog (user can choose Save as PDF)
        // PDF export: preview and download (customized to include only table + header/footer)
        const previewBtn = document.getElementById('previewPdfBtn');
        const exportBtn = document.getElementById('exportPdfBtn');
        if (previewBtn) previewBtn.addEventListener('click', (e) => { e.preventDefault(); openPdfPreview(false); });
        if (exportBtn) exportBtn.addEventListener('click', (e) => { e.preventDefault(); openPdfPreview(true); });

        function getCurrentPersonalReportCategory() {
            const candidate = (window.__currentCategory || window.__currentCategoryRaw || '').toString().trim();
            const resolved = resolveCategorySlug(candidate || '');
            if (resolved) return resolved;
            return (candidate || '').replace(/\s+/g, '-').replace(/_+/g, '-');
        }

        // Helper: build a clean element that contains header text, the table only, and footer text
        async function buildExportElement(headerText, footerText) {
            const wrapper = document.createElement('div');
            wrapper.style.fontFamily = 'Arial, Helvetica, sans-serif';
            wrapper.style.padding = '8mm';
            // header
            if (headerText && headerText.trim()) {
                const h = document.createElement('div');
                h.style.textAlign = 'center';
                h.style.marginBottom = '8px';
                h.style.fontSize = '14px';
                h.style.fontWeight = '600';
                h.textContent = headerText;
                wrapper.appendChild(h);
                const hr = document.createElement('hr'); hr.style.border = 'none'; hr.style.borderTop = '1px solid #ddd'; hr.style.margin = '6px 0 10px 0'; wrapper.appendChild(hr);
            }

            // clone the table element and remove actions column if present
            const originalTable = document.querySelector('.data-table');
            if (!originalTable) {
                const p = document.createElement('div'); p.textContent = 'No hay datos para exportar'; wrapper.appendChild(p); return wrapper;
            }
            const tableClone = originalTable.cloneNode(true);
            // remove any action buttons column so PDF only includes the data columns
            try {
                // Remove last column header if labelled 'Acciones'
                const ths = tableClone.querySelectorAll('thead th');
                if (ths.length && ths[ths.length-1].textContent.trim().toLowerCase().includes('accion')) ths[ths.length-1].remove();
                // Remove action cells from each row
                tableClone.querySelectorAll('tbody tr').forEach(tr => {
                    const cells = tr.querySelectorAll('td');
                    if (cells.length) {
                        // If last cell contains buttons, remove it
                        const last = cells[cells.length-1];
                        if (last && last.querySelector('button')) last.remove();
                    }
                });
            } catch (e) { console.warn('Could not strip actions from table clone', e); }

            // Detect if this table corresponds to the personnel list (headers include 'Grado' or 'Cédula')
            let looksLikePersonal = false;
            try {
                const headerTexts = Array.from(tableClone.querySelectorAll('thead th')).map(t => (t.textContent||'').trim().toLowerCase());
                if (headerTexts.some(t => /grado|c[eé]dula|nombres/.test(t))) looksLikePersonal = true;
            } catch (e) { /* ignore */ }

            // If personnel table, generate Excel report from server
            if (looksLikePersonal) {
                try {
                    const categoryForReport = getCurrentPersonalReportCategory();

                    const resp = await fetch(`${apiBaseUrl}/reports/personal`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ limit: 1000, category: categoryForReport })
                    });
                    if (resp && resp.ok) {
                        const blob = await resp.blob();
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a');
                        a.href = url;
                        a.download = 'reporte_personal.xlsx';
                        document.body.appendChild(a);
                        a.click();
                        a.remove();
                        return null; // Exit the function, no PDF generation
                    } else {
                        console.warn('Failed to generate Excel report, falling back to simple export', resp.status);
                    }
                } catch (e) {
                    console.warn('Failed to generate Excel report, falling back to simple export', e);
                }
            }

            // Make sure table looks decent in export: add simple styles
            tableClone.style.borderCollapse = 'collapse';
            tableClone.querySelectorAll('th, td').forEach(cell => {
                cell.style.border = '1px solid #ddd';
                cell.style.padding = '6px 8px';
                cell.style.fontSize = '12px';
            });

            wrapper.appendChild(tableClone);

            // footer
            if (footerText && footerText.trim()) {
                const hr2 = document.createElement('hr'); hr2.style.border = 'none'; hr2.style.borderTop = '1px solid #ddd'; hr2.style.margin = '10px 0 6px 0'; wrapper.appendChild(hr2);
                const f = document.createElement('div');
                f.style.textAlign = 'center';
                f.style.marginTop = '6px';
                f.style.fontSize = '11px';
                f.style.color = '#555';
                f.textContent = footerText;
                wrapper.appendChild(f);
            }
            return wrapper;
        }

        // Generate PDF blob and show preview; if downloadDirect is true, download immediately instead of showing preview
        async function openPdfPreview(downloadDirect = false) {
            // Detect if this table corresponds to the personnel list (headers include 'Grado' or 'Cédula')
            let looksLikePersonal = false;
            try {
                const originalTable = document.querySelector('.data-table');
                if (originalTable) {
                    const headerTexts = Array.from(originalTable.querySelectorAll('thead th')).map(t => (t.textContent||'').trim().toLowerCase());
                    if (headerTexts.some(t => /grado|c[eé]dula|nombres/.test(t))) looksLikePersonal = true;
                }
            } catch (e) { /* ignore */ }

            if (looksLikePersonal) {
                const personalRows = Array.from(document.querySelectorAll('#personal-table-body tr'));
                const hasPersonalEntries = personalRows.some(row => {
                    const cells = row.querySelectorAll('td');
                    const text = (row.textContent || '').trim();
                    return cells.length > 1 || (cells.length === 1 && cells[0].colSpan === 1 && text.length > 0);
                });
                if (!hasPersonalEntries) {
                    const listName = (document.getElementById('gradeCategoryTitle')?.textContent || 'seleccionada').trim();
                    const message = `No hay entradas en la lista ${listName} para generar el PDF.`;
                    if (window.SmartAccessToast && typeof window.SmartAccessToast.showToast === 'function') {
                        window.SmartAccessToast.showToast(message, 'error');
                    } else if (typeof window.showToast === 'function') {
                        window.showToast(message, 'error');
                    }
                    return;
                }

                // For personnel, preview the server-generated PDF inside the site
                try {
                    const categoryForReport = getCurrentPersonalReportCategory();
                    if (!downloadDirect) {
                        sessionStorage.setItem('pdf_preview_source', 'personal');
                        sessionStorage.setItem('pdf_preview_category', categoryForReport);
                        sessionStorage.setItem('pdf_preview_filename', 'reporte_personal.pdf');
                        window.location.replace('/html/pdf-preview.html');
                        return;
                    }

                    const resp = await fetch(`${apiBaseUrl}/reports/personal`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ limit: 1000, preview: true, category: categoryForReport })
                    });
                    if (!resp.ok) {
                        console.warn('Failed to generate personal report for download', resp.status);
                        return;
                    }
                    if (!(resp.headers.get('content-type') || '').toLowerCase().includes('application/pdf')) {
                        console.warn('Personal report endpoint did not return a PDF');
                        return;
                    }
                    const blob = await resp.blob();
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'reporte_personal.pdf';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 10000);
                    return;
                } catch (e) {
                    console.warn('Error generating personnel report', e);
                    return;
                }
            }

            const header = '';
            const footer = '';
            const exportEl = await buildExportElement(header, footer);

            if (!exportEl) return;

            // If user requested an in-site preview (not direct download), save the prepared HTML into sessionStorage
            // and navigate to the dedicated preview page where the PDF will be rendered inside the site.
            if (!downloadDirect) {
                try {
                    console.log("WE ARE NOT DIRECTLY DOWNLOADING")
                    sessionStorage.setItem('pdf_export_html', exportEl.innerHTML || exportEl.outerHTML || '');

                    sessionStorage.setItem('pdf_export_filename', 'personal_export.pdf');
                    //window.location.href = '/html/pdf-preview.html';\                
                    window.location.replace('/html/pdf-preview.html');
                    return;
                } catch (e) {
                    console.warn('Could not store export HTML for preview, falling back to inline preview.', e);
                    // continue to inline generation as fallback
                }
            }

            // Use html2pdf to build a PDF blob for direct download or fallback preview
            try {
                const opt = {
                    margin: [8, 8, 12, 8], // mm [top,right,bottom,left]
                    filename: 'personal_export.pdf',
                    image: { type: 'jpeg', quality: 0.95 },
                    html2canvas: { scale: 2, useCORS: true },
                    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
                };

                const worker = html2pdf().set(opt).from(exportEl.innerHTML);
                const pdfBlob = await worker.outputPdf('blob');

                if (downloadDirect) {
                    const url = URL.createObjectURL(pdfBlob);
                    const a = document.createElement('a'); a.href = url; a.download = opt.filename; document.body.appendChild(a); a.click(); a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 10000);
                    return;
                }

                // fallback: open in new tab
                const url = URL.createObjectURL(pdfBlob);
                window.open(url, '_blank');
                setTimeout(() => URL.revokeObjectURL(url), 15000);
                return;
            } catch (err) {
                console.error('PDF generation failed', err);
                alert('No se pudo generar el PDF. Revise la consola para más detalles.');
            }
        }

    // Simple report progress overlay (spinner + message)
    function showReportProgress(message = 'Generando reporte, por favor espere...') {
        try {
            // if already present, update message
            let existing = document.getElementById('report-progress-overlay');
            if (existing) {
                const msg = existing.querySelector('.rmsg'); if (msg) msg.textContent = message;
                return;
            }
            const overlay = document.createElement('div');
            overlay.id = 'report-progress-overlay';
            overlay.style.position = 'fixed';
            overlay.style.top = '0'; overlay.style.left = '0'; overlay.style.right = '0'; overlay.style.bottom = '0';
            overlay.style.background = 'rgba(0,0,0,0.35)';
            overlay.style.display = 'flex'; overlay.style.alignItems = 'center'; overlay.style.justifyContent = 'center';
            overlay.style.zIndex = '9999';
            overlay.innerHTML = `
                <div style="background:#fff; padding:18px 22px; border-radius:8px; box-shadow:0 8px 30px rgba(0,0,0,0.2); display:flex; gap:12px; align-items:center;">
                    <div class="rspinner" style="width:36px; height:36px; border-radius:50%; border:4px solid #eee; border-top-color:#3498db; animation:spin 1s linear infinite"></div>
                    <div style="font-family:Segoe UI, Tahoma, Geneva, Verdana, sans-serif; color:#222; font-size:14px;"><span class="rmsg">${escapeHtml(message)}</span></div>
                </div>
                <style>#report-progress-overlay .rspinner{box-sizing:border-box}@keyframes spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}</style>
            `;
            document.body.appendChild(overlay);
        } catch (e) { console.warn('Could not show report progress overlay', e); }
    }

    function hideReportProgress() {
        try {
            const el = document.getElementById('report-progress-overlay');
            if (el) el.remove();
        } catch (e) { console.warn('Could not hide report progress overlay', e); }
    }

    window.showReportProgress = showReportProgress;
    window.hideReportProgress = hideReportProgress;
    initializeDashboardApp();
    initializeScheduledRequests();
}

// SQLite Database Manager
class personalAPI {
    constructor(baseURL = '/api') {
        this.baseURL = baseURL; // Your API endpoint (e.g., 'http://localhost:3000/api')
    }

    async getAllpersonal() {
        const response = await fetch(`${this.baseURL}/personal`);
        return await response.json();
    }

    async getpersonalByCategory(category) {
        // Try fetching by category slug first, if returns 404 fall back to raw-text match
        const tryUrl = `${this.baseURL}/personal/category/${encodeURIComponent(category)}`;
        try {
            const response = await fetch(tryUrl);
            if (response.status === 404) {
                // fallback: raw textual match on categoria column
                const rawUrl = `${this.baseURL}/personal/category/${encodeURIComponent(category)}/raw`;
                const rawRes = await fetch(rawUrl);
                return await rawRes.json();
            }
            return await response.json();
        } catch (err) {
            // On network error, try raw fallback
            const rawUrl = `${this.baseURL}/personal/category/${encodeURIComponent(category)}/raw`;
            const rawRes = await fetch(rawUrl);
            return await rawRes.json();
        }
    }

    async searchpersonal(query) {
        const response = await fetch(`${this.baseURL}/personal/search?q=${encodeURIComponent(query)}`);
        return await response.json();
    }

    async addpersonal(person) {
        const response = await fetch(`${this.baseURL}/personal`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(person)
        });
        return await response.json();
    }

    async updatepersonal(id, person) {
        const response = await fetch(`${this.baseURL}/personal/${id}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(person)
        });
        return await response.json();
    }

    async deletepersonal(id) {
        const response = await fetch(`${this.baseURL}/personal/${id}`, {
            method: 'DELETE'
        });
        return await response.json();
    }

    async getStats() {
        const response = await fetch(`${this.baseURL}/personal/stats`, { credentials: 'same-origin' });
        return await response.json();
    }

    async getInactive() {
        const response = await fetch(`${this.baseURL}/personal/inactive`);
        return await response.json();
    }

    async getCurrentUser() {
        const response = await fetch(`${this.baseURL}/user/me`, { credentials: 'same-origin' });
        return await response.json();
    }
}

// Application instance
class personalApp {
    constructor() {
        // configurable API base; default to same origin '/api', or set window.API_BASE_URL for custom host
        this.apiBaseURL = window.API_BASE_URL || '/api';
        this.db = new personalAPI(this.apiBaseURL);
        this.currentCategory = 'PLANA MAYOR';
        this.currentEditingId = null;
        // Pagination state
        this.currentPage = 1;
        this.pageSize = 10; // default show 10 entries per page
    }

    async init() {
        // If personalAPI needs initialization it can expose initPromise, otherwise proceed
        if (this.db.initPromise) await this.db.initPromise;

        // Hide main content initially
        const mainContent = document.querySelector('.main-content');
        if (mainContent) {
            mainContent.style.display = 'none';
            document.body.classList.add('initial-view');
              // Ensure initial dashboard is visible and back button hidden
              const initial = document.getElementById('initialDashboard');
              if (initial) initial.style.display = '';
              const backBtnInit = document.getElementById('sidebarBackBtn');
              if (backBtnInit) backBtnInit.style.display = 'none';
              // Show overlay for initial dashboard (same as other categories)
              if (overlay) {
                  overlay.classList.add('active');
                  overlay.setAttribute('aria-hidden', 'false');
              }
              // Render initial charts on the white page (when no submenu is selected)
              try { if (typeof renderInitialCharts === 'function') renderInitialCharts(); } catch (e) { console.warn('renderInitialCharts failed', e); }
        }
        
        // Setup event listeners
        this.setupEventListeners();
        this.attachViewMoreButtons();
        // Ensure initial category titles are shown
        try { this.updateDisplayedCategoryTitles('', this.currentCategory); } catch(e) {}
        
        // Load stats initially
        this.updateStats();
        // Load recent permisos/reposos into the dashboard panel
        try { this.fetchAndRenderRecentPermisos && this.fetchAndRenderRecentPermisos(); } catch(e) {}
        try { this.fetchAndRenderRecentReposos && this.fetchAndRenderRecentReposos(); } catch(e) {}
        try { this.fetchAndRenderActivity && this.fetchAndRenderActivity(); } catch(e) {}
        this.loadCurrentUser();
        document.body.classList.remove('dashboard-loading');
        document.body.classList.add('dashboard-ready');
    }

    // Centralized method to show the initial dashboard view
    showInitialDashboard() {
        const main = document.querySelector('.main-content');
        if (main) main.style.display = 'none';
        const initial = document.getElementById('initialDashboard');
        if (initial) initial.style.display = '';
        document.body.classList.add('initial-view');
        // Deselect menu items
        document.querySelectorAll('.menu li').forEach(i => i.classList.remove('active'));
        // Show overlay for initial dashboard (same behavior as other categories)
        const overlayEl = document.getElementById('overlay');
        if (overlayEl) { overlayEl.classList.add('active'); overlayEl.setAttribute('aria-hidden','false'); }
        // Hide sidebar back button
        const backBtn = document.getElementById('sidebarBackBtn');
        if (backBtn) backBtn.style.display = 'none';
        // Re-render charts if available
        try { if (typeof renderInitialCharts === 'function') renderInitialCharts(); } catch (e) { console.warn('renderInitialCharts failed', e); }
    }

    async loadpersonal(category = null) {
        const tbody = document.getElementById('personal-table-body');
        tbody.innerHTML = '<tr><td colspan="8" style="text-align: center;">Cargando datos...</td></tr>';
        // sequence token to avoid race conditions when multiple loadpersonal calls happen
        this._loadSeq = (this._loadSeq || 0) + 1;
        const seq = this._loadSeq;
        
        try {
            let personal;
            let queryForApi = null;
            if (category) {
                // If category looks like a slug (contains dashes) keep it as slug when requesting; but set a human readable currentCategory
                const isSlug = category.includes('-') || category.includes('_');
                queryForApi = category;
                // Create a human readable grade label: replace dashes/underscores and strip known prefixes (int/op/log/des)
                let human = isSlug ? category.toString().toUpperCase().replace(/[-_]/g, ' ') : category;
                human = human.replace(/^(INT|OP|LOG|DES)\s*/i, '').trim();
                personal = await this.db.getpersonalByCategory(queryForApi);
                // If server-side category lookup returned no results (or was not specific enough),
                // fetch all and filter locally by checking whether all words from the slug
                // occur in the person's categoria/categoria_name (robust against singular/plurals and diacritics).
                if (!personal || (Array.isArray(personal) && personal.length === 0)) {
                    const all = await this.db.getAllpersonal();
                    const slugWords = queryForApi.toUpperCase().replace(/-/g, ' ').split(/\s+/).filter(Boolean);
                    const normalize = s => (s || '').toString().toUpperCase().normalize('NFD').replace(/\p{Diacritic}/gu,'');
                    personal = (all || []).filter(p => {
                        const cat = normalize(p.categoria || p.categoria_name || '');
                        // Ensure each slug word appears somewhere in the category text, allow singular/plural variations
                        return slugWords.every(w => {
                            const wNorm = w.replace(/(ES|S)$/, '');
                            return cat.indexOf(w) !== -1 || cat.indexOf(wNorm) !== -1;
                        });
                    });
                }
                // store the slug/key as currentCategory for data operations, keep `human` for UI
                this.currentCategory = queryForApi;
                // Update displayed titles for current section and grade
                try { this.updateDisplayedCategoryTitles(category, human); } catch(e) {}
                // Adjust the list header label if the current category is a troopa group
                try { this.updateGradoColumnHeader(queryForApi); } catch (e) {}
            } else {
                personal = await this.db.getAllpersonal();
                try { this.updateGradoColumnHeader(''); } catch (e) {}
            }
            
            // if another loadpersonal started meanwhile, ignore this result
            if (this._loadSeq !== seq) {
                console.debug('Stale loadpersonal result ignored (seq)', seq);
                return;
            }
            // reset to first page whenever we load a new list
            this.currentPage = 1;
            // cache last loaded list for client-side live search (table data)
            this._lastPersonalData = personal || [];

            // Determine stats source: when a subsection or category is selected, prefer aggregated counts for the full G-2..G-5 set
            let statsSource = this._lastPersonalData;
            try {
                const aggPrefix = this.getAggregatePrefixFromCategory(queryForApi);
                if (aggPrefix) {
                    const aggregated = await this.getAggregateListForPrefix(aggPrefix);
                    if (aggregated && aggregated.length) statsSource = aggregated;
                }
            } catch (aggErr) {
                console.warn('Aggregate fetch failed, falling back to subsection list', aggErr);
            }

            // update stat cards from the chosen stats source and render table
            try { this.updateStatsFromList(statsSource); } catch (e) { console.warn('updateStatsFromList failed', e); }
            this.renderpersonalTable(personal);
        } catch (error) {
            console.error('Error loading personal:', error);
            tbody.innerHTML = '<tr><td colspan="8" style="text-align: center;">Error cargando los datos</td></tr>';
        }
    }

    // Update the section (PERSONAL / INTELIGENCIA / OPERACIONES / LOGISTICA / DESARROLLO NACIONAL)
    // and the grade/category title shown under the stat cards.
    updateDisplayedCategoryTitles(slugOrCategory, gradeHumanReadable) {
        // Determine top-level section from slug or category and include the G-# suffix
        let slug = (slugOrCategory || '').toString().toLowerCase();
        let top = 'PERSONAL (G-1)';
        if (slug.startsWith('int_') || slug === 'inteligencia') top = 'INTELIGENCIA (G-2)';
        else if (slug.startsWith('op_') || slug === 'operaciones') top = 'OPERACIONES (G-3)';
        else if (slug.startsWith('log_') || slug === 'logistica') top = 'LOGÍSTICA (G-4)';
        else if (slug.startsWith('des_') || slug.startsWith('desarrollo')) top = 'DESARROLLO NACIONAL (G-5)';

        const topEl = document.getElementById('sectionCategoryTitle');
        if (topEl) topEl.textContent = top;

        const gradeEl = document.getElementById('gradeCategoryTitle');
        if (gradeEl) {
            // If we received a human-readable grade/category use it, else fall back
            gradeEl.textContent = (gradeHumanReadable && gradeHumanReadable.toString().trim()) ? gradeHumanReadable : 'Personal Registrado';
        }

        // If the add/edit person modal is open, update its visible category and grado options
        try {
            const personModalEl = document.getElementById('personModal');
            const resolvedSlug = normalizeCategoryForLookup(slugOrCategory || window.__currentCategory || '');
            try { window.__currentCategory = resolvedSlug || window.__currentCategory || ''; } catch(e) {}
            if (personModalEl && personModalEl.style && personModalEl.style.display && personModalEl.style.display !== 'none') {
                const catEl = document.getElementById('categoria');
                if (catEl) {
                    try { catEl.value = (resolvedSlug || ''); } catch (e) { catEl.selectedIndex = 0; }
                    catEl.readOnly = true;
                }
                populateGradoOptions(resolvedSlug || '', '');
            }
        } catch (e) { /* ignore */ }
    }

    updateGradoColumnHeader(categoryKey) {
        const th = document.querySelector('.data-table thead tr th:nth-child(2)');
        if (!th) return;
        const slug = (categoryKey || '').toString().toLowerCase().trim();
        const isTropa = slug.includes('tropa-profesional') || slug.includes('tropa-alistada') || slug.includes('op_tropa-profesional') || slug.includes('op_tropa-alistada') || slug.includes('int_tropa-profesional') || slug.includes('int_tropa-alistada') || slug.includes('log_tropa-profesional') || slug.includes('log_tropa-alistada') || slug.includes('des_tropa-profesional') || slug.includes('des_tropa-alistada');
        th.textContent = isTropa ? 'Jerarquía' : 'Grado';
    }

    getAggregatePrefixFromCategory(categoryKey) {
        if (!categoryKey) return '';
        const slug = categoryKey.toString().toLowerCase().trim();
        if (slug.startsWith('int_') || slug.startsWith('int-') || slug === 'inteligencia' || slug === 'inteligencia-g-2' || slug === 'g-2') return 'int_';
        if (slug.startsWith('op_') || slug.startsWith('op-') || slug === 'operaciones' || slug === 'operaciones-g-3' || slug === 'g-3') return 'op_';
        if (slug.startsWith('log_') || slug.startsWith('log-') || slug === 'logistica' || slug === 'logistica-g-4' || slug === 'g-4') return 'log_';
        if (slug.startsWith('des_') || slug.startsWith('des-') || slug === 'desarrollo' || slug.includes('desarrollo-nacional') || slug === 'desarrollo-nacional-g-5' || slug === 'g-5') return 'des_';
        return '';
    }

    renderpersonalTable(personal) {
        const tbody = document.getElementById('personal-table-body');
        personal = personal || [];
        // Cache a recent personal list for request -> cedula mapping fallbacks
        try { window.__recentPersonalCache = Array.isArray(personal) ? personal : (window.__recentPersonalCache || []); } catch(e){}
        // Ensure we have recent requests cached so we can mark personnel on active commissions
        if (!window.__recentRequests) {
            // Fetch both comisiones and permisos so we can reflect current availability
            Promise.all([
                fetch((window.API_BASE_URL || '/api') + '/requests?type=comision&limit=200', { credentials: 'same-origin' }).then(r => r.json()).catch(() => []),
                fetch((window.API_BASE_URL || '/api') + '/requests?type=permiso&limit=200', { credentials: 'same-origin' }).then(r => r.json()).catch(() => []),
                fetch((window.API_BASE_URL || '/api') + '/requests?type=reposo&limit=200', { credentials: 'same-origin' }).then(r => r.json()).catch(() => [])
            ]).then(([com, perm, rep]) => {
                // store as combined list, preserving type field on each item
                const combined = (Array.isArray(com) ? com : [])
                    .concat(Array.isArray(perm) ? perm : [])
                    .concat(Array.isArray(rep) ? rep : []);
                window.__recentRequests = combined || [];
                try { this.renderpersonalTable(this._lastPersonalData || personal); } catch(e){};
            }).catch(() => { window.__recentRequests = []; });
        }

        // Build a set of cedulas (digits only) for personnel who are currently on active commissions
        const buildActiveCedulas = () => {
            const commissions = new Set();
            const permisos = new Set();
            const reposos = new Set();
            const items = Array.isArray(window.__recentRequests) ? window.__recentRequests : [];
            const now = new Date();
            items.forEach(it => {
                try {
                    const from = it.from_date ? new Date(it.from_date) : null;
                    const to = it.to_date ? new Date(it.to_date) : null;
                    const active = from && to && (from <= now && now <= to);
                    if (!active) return;
                    const details = (typeof it.details === 'string') ? JSON.parse(it.details) : (it.details || {});
                    const t = (it.type || '').toString().toLowerCase();
                    const targetSet = (t === 'permiso') ? permisos : (t === 'reposo' ? reposos : commissions);
                    if (details && Array.isArray(details.personnel)) {
                        details.personnel.forEach(p => { if (p && p.cedula) targetSet.add(String(p.cedula).replace(/\D+/g, '')); });
                    }
                    if (details && details.leader && details.leader.cedula) targetSet.add(String(details.leader.cedula).replace(/\D+/g, ''));
                    // If the request targets a single person via person_id, try to map to their cedula
                    if ((!details || (Object.keys(details).length === 0)) && it.person_id) {
                        try {
                            const pid = Number(it.person_id);
                            // look up in provided personal list (closest cached data)
                            const pool = Array.isArray(personal) ? personal : (this && this._lastPersonalData) ? this._lastPersonalData : (window.__lastPersonalData || []);
                            const found = (pool || []).find(x => Number(x.id) === pid);
                            if (found && found.cedula) targetSet.add(String(found.cedula).replace(/\D+/g, ''));
                        } catch(e){}
                    }
                } catch (e) { /* ignore parse errors */ }
            });
            return { commissions, permisos, reposos };
        };

        const { commissions: activeCommissionCedulas, permisos: activePermisoCedulas, reposos: activeReposoCedulas } = buildActiveCedulas();
        try { this.updateInitialQuickStats && this.updateInitialQuickStats(activeCommissionCedulas, activePermisoCedulas, activeReposoCedulas); } catch(e) {}
        if (personal.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" style="text-align: center;">No se encontraron registros</td></tr>';
            // update pagination to empty
            this.renderPagination(0);
            return;
        }

        // store full data and compute pagination
        this._lastPersonalData = personal;
        const totalItems = personal.length;
        const perPage = Number(this.pageSize) || 10;
        const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
        if (this.currentPage > totalPages) this.currentPage = totalPages;

        const startIndex = (this.currentPage - 1) * perPage;
        const endIndex = Math.min(totalItems, startIndex + perPage);
        const pageItems = personal.slice(startIndex, endIndex);

        tbody.innerHTML = pageItems.map((person, idx) => {
            const index = startIndex + idx;
            // Determine human-readable category name (prefer joined category name from server)
            const rawCat = (person.categoria_name || person.categoria || '').toString();
            const catUpper = rawCat.toUpperCase();

            // Prefer the stored `grado` (actual rank). If it's empty or appears to be a legacy category slug/string,
            // fall back to a simplified group label computed from category.
            let gradoDisplay = (person.grado || '').toString();
            // If stored grado matches a known rank for the current subsection, keep as-is
            try {
                const ranks = getGradesForCategory(this.currentCategory || (person.categoria_slug || person.categoria || ''));
                if (ranks && ranks.length && ranks.indexOf(gradoDisplay) !== -1) {
                    // keep gradoDisplay
                } else if (!gradoDisplay || gradoDisplay.toLowerCase().indexOf('oficial') !== -1 || gradoDisplay.toLowerCase().indexOf('tropa') !== -1 || gradoDisplay.toLowerCase().indexOf('alist') !== -1) {
                    // legacy value or blank -> map to friendly group label based on category
                    if (catUpper.includes('OFICIALES SUPERIORES') || (catUpper.includes('OFICIAL') && catUpper.includes('SUPERIOR')) || catUpper.includes('SUPERIORES')) {
                        gradoDisplay = 'Gerencia';
                    } else if (catUpper.includes('OFICIALES SUBALTERNOS') || (catUpper.includes('OFICIAL') && catUpper.includes('SUBALTERNO')) || catUpper.includes('SUBALTERNOS')) {
                        gradoDisplay = 'Supervisión';
                    } else if (catUpper.includes('TROPA PROFESIONAL') || (catUpper.includes('TROPA') && catUpper.includes('PROFESIONAL')) || catUpper.includes('PROFESIONAL')) {
                        gradoDisplay = 'Especialistas';
                    } else if (catUpper.includes('TROPA ALISTADA') || catUpper.includes('ALISTADA')) {
                        gradoDisplay = 'Operativos';
                    } else {
                        gradoDisplay = gradoDisplay || '';
                    }
                }
            } catch (e) { /* ignore and keep existing gradoDisplay */ }

            // Determine Estado badge: prefer condicion mentioning 'comisi' for commissions,
            // otherwise derive from normalized status (active/inactive/retired)
            const condicion = (person.condicion || '').toString().toLowerCase();
            const status = (person.status || '').toString().toLowerCase();
            let estadoText = 'Disponible';
            let estadoClass = 'available';
            // If the person's cedula matches an active commission's personnel or leader, mark as En Comisión
            try {
                const cedNorm = String(person.cedula || '').replace(/\D+/g, '');
                if (cedNorm && activeReposoCedulas && activeReposoCedulas.has(cedNorm)) {
                    estadoText = 'De Reposo';
                    estadoClass = 'reposo';
                } else if (cedNorm && activePermisoCedulas.has(cedNorm)) {
                    estadoText = 'En Permiso';
                    estadoClass = 'permiso';
                } else if (cedNorm && activeCommissionCedulas.has(cedNorm)) {
                    estadoText = 'En Comisión';
                    estadoClass = 'commission';
                } else if (condicion && condicion.indexOf('comis') !== -1) {
                    estadoText = 'En Comisión';
                    estadoClass = 'commission';
                } else if (status) {
                    if (status === 'active') {
                        estadoText = 'Disponible';
                        estadoClass = 'available';
                    } else if (status === 'inactive' || status === 'retired') {
                        estadoText = 'Indisponible';
                        estadoClass = 'unavailable';
                    }
                }
            } catch (e) { /* ignore */ }

            return `
            <tr>
                <td>${index + 1}</td>
                <td>${gradoDisplay}</td>
                <td>${person.nombres}</td>
                <td>${person.apellidos}</td>
                <td>${String(person.cedula || '').replace(/\D+/g, '')}</td>
                <td>${person.direccion}</td>
                <td><span class="badge ${estadoClass}">${estadoText}</span></td>
                <td class="action-buttons">
                    <button class="btn btn-warning edit-btn" data-id="${person.id}">Editar</button>
                    <button class="btn btn-danger delete-btn" data-id="${person.id}">Eliminar</button>
                </td>
            </tr>
        `;
        }).join('');

        // Add event listeners to action buttons
        this.addActionButtonListeners();

        // update pagination controls
        this.renderPagination(totalItems);
    }

    renderPagination(totalItems) {
        const perPage = Number(this.pageSize) || 10;
        const totalPages = Math.max(1, Math.ceil((totalItems || (this._lastPersonalData||[]).length) / perPage));
        const current = Math.min(Math.max(1, this.currentPage), totalPages);

        const footerInfo = document.getElementById('footerInfo');
        if (footerInfo) footerInfo.textContent = `${(totalItems===0?0:((current-1)*perPage+1))} - ${Math.min((current*perPage), totalItems)} de ${totalItems}`;

        const nav = document.getElementById('paginationNav');
        if (!nav) return;
        nav.innerHTML = '';

        const makeBtn = (label, cls, disabled, page) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'page-item' + (cls ? ' ' + cls : '');
            if (disabled) { b.classList.add('disabled'); b.setAttribute('aria-disabled','true'); }
            b.textContent = label;
            if (!disabled && typeof page === 'number') b.setAttribute('data-page', String(page));
            return b;
        };

        // Prev
        nav.appendChild(makeBtn('<', '', current <= 1, current - 1));

        // Page number buttons (show window around current)
        const maxButtons = 7;
        let start = Math.max(1, current - Math.floor(maxButtons/2));
        let end = Math.min(totalPages, start + maxButtons - 1);
        if (end - start < maxButtons - 1) start = Math.max(1, end - maxButtons + 1);

        if (start > 1) {
            const b = makeBtn('1', '', false, 1); nav.appendChild(b);
            if (start > 2) {
                const ell = document.createElement('span'); ell.className = 'page-ellipsis'; ell.textContent = '…'; nav.appendChild(ell);
            }
        }

        for (let p = start; p <= end; p++) {
            const btn = makeBtn(String(p), p === current ? 'current' : '', false, p);
            if (p === current) btn.classList.add('current');
            nav.appendChild(btn);
        }

        if (end < totalPages) {
            if (end < totalPages - 1) {
                const ell = document.createElement('span'); ell.className = 'page-ellipsis'; ell.textContent = '…'; nav.appendChild(ell);
            }
            const bLast = makeBtn(String(totalPages), '', false, totalPages); nav.appendChild(bLast);
        }

        // Next
        nav.appendChild(makeBtn('>', '', current >= totalPages, current + 1));

        // Handle page navigation clicks
        nav.addEventListener('click', (e) => {
            const target = e.target.closest('button[data-page]');
            if (!target) return;
            const page = Number(target.getAttribute('data-page'));
            if (!Number.isInteger(page)) return;
            this.gotoPage(page);
        });
    }

    gotoPage(page) {
        const totalItems = (this._lastPersonalData || []).length;
        const perPage = Number(this.pageSize) || 10;
        const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
        const p = Math.min(Math.max(1, Number(page) || 1), totalPages);
        if (p === this.currentPage) return;
        this.currentPage = p;
        this.renderpersonalTable(this._lastPersonalData || []);
    }

    changePageSize(size) {
        this.pageSize = Number(size) || 10;
        this.currentPage = 1;
        this.renderpersonalTable(this._lastPersonalData || []);
    }

    addActionButtonListeners() {
        // Edit buttons
        document.querySelectorAll('.edit-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const id = e.target.getAttribute('data-id');
                this.editPerson(id);
            });
        });
        
        // Delete buttons
        document.querySelectorAll('.delete-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                const id = e.target.getAttribute('data-id');
                this.deletePerson(id);
            });
        });

        // NOTE: attendance/registro button removed — no handler necessary
    }

    async updateStats() {
        const stats = await this.db.getStats();
        const totalEl = document.getElementById('total-personal');
        if (totalEl) totalEl.textContent = stats.total;
    }

    // Compute and render stats from a provided personal list (client-side)
    updateStatsFromList(personal) {
        const list = Array.isArray(personal) ? personal : (this._lastPersonalData || []);
        const total = list.length;
        let available = 0, commission = 0, unavailable = 0, permisoCount = 0, reposoCount = 0;
        const normalizeStatus = (s) => {
            if (!s) return null;
            const v = s.toString().trim().toLowerCase();
            if (!v) return null;
            if (['activo','active','a'].includes(v)) return 'active';
            if (['inactivo','inactive','i'].includes(v)) return 'inactive';
            if (['retirado','retired','r','ret'].includes(v)) return 'retired';
            return null;
        };

        // Build sets of cedulas for active commissions and permisos (use cached requests if available)
        const buildActiveCedulas = () => {
            const commissions = new Set();
            const permisos = new Set();
            const reposos = new Set();
            const items = Array.isArray(window.__recentRequests) ? window.__recentRequests : [];
            const now = new Date();
            items.forEach(it => {
                try {
                    const from = it.from_date ? new Date(it.from_date) : null;
                    const to = it.to_date ? new Date(it.to_date) : null;
                    const active = from && to && (from <= now && now <= to);
                    if (!active) return;
                    const details = (typeof it.details === 'string') ? JSON.parse(it.details) : (it.details || {});
                    const t = (it.type || '').toString().toLowerCase();
                    const targetSet = (t === 'permiso') ? permisos : (t === 'reposo' ? reposos : commissions);
                    if (details && Array.isArray(details.personnel)) {
                        details.personnel.forEach(p => { if (p && p.cedula) targetSet.add(String(p.cedula).replace(/\D+/g, '')); });
                    }
                    if (details && details.leader && details.leader.cedula) targetSet.add(String(details.leader.cedula).replace(/\D+/g, ''));
                    // fallback: include person_id mapping if available
                    if (it.person_id && (!details || Object.keys(details).length === 0)) {
                        try {
                            const pid = Number(it.person_id);
                            const pool = Array.isArray(window.__recentPersonalCache) ? window.__recentPersonalCache : (this && this._lastPersonalData ? this._lastPersonalData : []);
                            const found = (pool || []).find(x => Number(x.id) === pid);
                            if (found && found.cedula) targetSet.add(String(found.cedula).replace(/\D+/g, ''));
                        } catch(e){}
                    }
                } catch (e) { /* ignore */ }
            });
            return { commissions, permisos, reposos };
        };
        const { commissions: activeCommissionCedulas, permisos: activePermisoCedulas, reposos: activeReposoCedulas } = buildActiveCedulas();

        for (const p of list) {
            const condicion = (p.condicion || '').toString().toLowerCase();
            const status = normalizeStatus(p.status || p.estado || p.state);
            const cedNorm = String(p.cedula || '').replace(/\D+/g, '');
            if (cedNorm && activeReposoCedulas && activeReposoCedulas.has(cedNorm)) {
                reposoCount += 1;
            } else if (cedNorm && activePermisoCedulas.has(cedNorm)) {
                permisoCount += 1;
            } else if (cedNorm && activeCommissionCedulas.has(cedNorm)) {
                commission += 1;
            } else if (condicion && condicion.indexOf('comis') !== -1) {
                commission += 1;
            } else if (status === 'inactive' || status === 'retired') {
                unavailable += 1;
            } else {
                available += 1;
            }
        }

        const totalEl = document.getElementById('total-personal');
        if (totalEl) totalEl.textContent = String(total);
        const availEl = document.getElementById('available-count');
        if (availEl) availEl.textContent = String(available);
        const commEl = document.getElementById('commission-count');
        if (commEl) commEl.textContent = String(commission);
        const permEl = document.getElementById('permiso-count');
        if (permEl) permEl.textContent = String(permisoCount);
        const repEl = document.getElementById('reposo-count');
        if (repEl) repEl.textContent = String(reposoCount);
        const unavEl = document.getElementById('unavailable-count');
        if (unavEl) unavEl.textContent = String(unavailable);
    }

    // Update the initial quick stats cards in the dashboard header
    updateInitialQuickStats(commissionsSet, permisosSet, repososSet) {
        try {
            const commCount = (commissionsSet && typeof commissionsSet.size === 'number') ? commissionsSet.size : 0;
            const permSet = permisosSet || new Set();
            const repSet = repososSet || new Set();
            const union = new Set();
            permSet.forEach(c => union.add(c));
            repSet.forEach(c => union.add(c));

            // Fallback: if union empty and we have cached requests, derive active cedulas from them
            try {
                if ((union.size || 0) === 0 && Array.isArray(window.__recentRequests) && window.__recentRequests.length) {
                    const now = new Date();
                    window.__recentRequests.forEach(it => {
                        try {
                            const t = (it.type || '').toString().toLowerCase();
                            if (!(t === 'permiso' || t === 'reposo')) return;
                            const from = it.from_date ? new Date(it.from_date) : null;
                            const to = it.to_date ? new Date(it.to_date) : null;
                            const active = from && to && (from <= now && now <= to);
                            if (!active) return;
                            let details = it.details || null;
                            if (typeof details === 'string') { try { details = JSON.parse(details); } catch(e) { details = null; } }
                            if (!details) {
                                // try mapping person_id -> cedula using cached personal list
                                if (it.person_id) {
                                    try {
                                        const pid = Number(it.person_id);
                                        const pool = Array.isArray(window.__recentPersonalCache) ? window.__recentPersonalCache : (window.__lastPersonalData || []);
                                        const found = (pool || []).find(x => Number(x.id) === pid);
                                        if (found && found.cedula) union.add(String(found.cedula).replace(/\D+/g,''));
                                    } catch(e){}
                                }
                                return;
                            }
                            if (Array.isArray(details.personnel)) details.personnel.forEach(p => { if (p && p.cedula) union.add(String(p.cedula).replace(/\D+/g,'')); });
                            if (details.leader && details.leader.cedula) union.add(String(details.leader.cedula).replace(/\D+/g,''));
                        } catch (e) { /* ignore */ }
                    });
                }
            } catch (e) { /* ignore */ }

            const initialCommEl = document.getElementById('initial-commission-count');
            if (initialCommEl) initialCommEl.textContent = String(commCount);
            const initialPermEl = document.getElementById('initial-permit-count');
            if (initialPermEl) initialPermEl.textContent = String(union.size || 0);
        } catch (e) { /* ignore */ }
    }

    // Show a modal with the full details of a permiso/reposo request
    showRequestDetailsModal(request) {
        try {
            const modal = document.getElementById('requestDetailModal');
            const titleEl = document.getElementById('requestDetailTitle');
            const metaEl = document.getElementById('requestDetailMeta');
            const bodyEl = document.getElementById('requestDetailBody');
            if (!modal || !titleEl || !metaEl || !bodyEl) return;

            // parse details
            let details = request && request.details ? request.details : null;
            if (typeof details === 'string') {
                try { details = JSON.parse(details); } catch (e) { details = {}; }
            }
            const created = request.created_at || '';
            const from = request.from_date || '';
            const to = request.to_date || '';
            const type = (request.type || '').toString();
            const title = request.title || '';
            const personName = request.person_name || '';

            titleEl.textContent = title || (type ? type.toUpperCase() : 'Detalle de Solicitud');
            const metaParts = [];
            if (personName) metaParts.push(personName);
            if (from || to) metaParts.push(`Periodo: ${from || ''}${from && to ? ' — ' : ''}${to || ''}`);
            if (created) metaParts.push(`Creado: ${new Date(created).toLocaleString()}`);
            metaEl.textContent = metaParts.join(' • ');

            const rows = [];
            if (personName) rows.push(`<div><strong>Persona vinculada:</strong> ${escapeHtml(personName)}</div>`);
            if (title) rows.push(`<div><strong>Título:</strong> ${escapeHtml(title)}</div>`);
            if (type) rows.push(`<div><strong>Tipo:</strong> ${escapeHtml(type)}</div>`);
            if (created) rows.push(`<div><strong>Creado:</strong> ${escapeHtml(new Date(created).toLocaleString())}</div>`);
            if (from || to) rows.push(`<div><strong>Periodo:</strong> ${escapeHtml((from || '') + (from && to ? ' — ' : '') + (to || ''))}</div>`);

            if (details && typeof details === 'object') {
                if (details.nombre) rows.push(`<div><strong>Solicitante:</strong> ${escapeHtml(details.nombre)}</div>`);
                if (details.cedula) rows.push(`<div><strong>Cédula:</strong> ${escapeHtml(details.cedula)}</div>`);
                if (details.reason) rows.push(`<div><strong>Motivo:</strong> ${escapeHtml(prettyReason(details.reason))}</div>`);
                if (details.destination) rows.push(`<div><strong>Destino:</strong> ${escapeHtml(details.destination)}</div>`);
                if (details.observaciones) rows.push(`<div><strong>Observaciones:</strong> ${escapeHtml(details.observaciones)}</div>`);
                if (details.leader) rows.push(`<div><strong>Líder:</strong> ${escapeHtml(((details.leader.nombres||'') + ' ' + (details.leader.apellidos||'')).trim())} (${escapeHtml(details.leader.cedula||'')})</div>`);
                if (Array.isArray(details.personnel) && details.personnel.length) {
                    const list = details.personnel.map(p => `${(p.grado||'').trim()} ${(p.nombres||'').trim()} ${(p.apellidos||'').trim()} — ${p.cedula||''}`).join('<br>');
                    rows.push(`<div><strong>Personal:</strong><div style="margin-top:6px;">${escapeHtml(list)}</div></div>`);
                }
            }

            const itemId = String(request && request.id ? request.id : '');
            const itemType = (request && request.type ? request.type : '').toString().toLowerCase();
            const actionBar = `<div style="display:flex; gap:8px; justify-content:flex-end; margin-bottom:12px; flex-wrap:wrap;">
                <button class="btn btn-secondary small-ghost" id="detail-edit-btn" data-id="${itemId}" data-type="${itemType}">Editar</button>
                <button class="btn btn-primary small-ghost" id="detail-report-btn" data-id="${itemId}" data-type="${itemType}">Generar reporte</button>
            </div>`;

            bodyEl.innerHTML = `${actionBar}${rows.join('<div style="height:6px"></div>') || '<div>No hay detalles disponibles</div>'}`;
            modal.style.display = 'block';

            const detailEditBtn = document.getElementById('detail-edit-btn');
            const detailReportBtn = document.getElementById('detail-report-btn');
            if (detailEditBtn) {
                detailEditBtn.onclick = () => {
                    const id = detailEditBtn.getAttribute('data-id');
                    const type = (detailEditBtn.getAttribute('data-type') || '').toString().toLowerCase();
                    if (type === 'reposo') window.location.href = '/html/reposo.html?edit_id=' + encodeURIComponent(id);
                    else if (type === 'permiso') window.location.href = '/html/permiso.html?edit_id=' + encodeURIComponent(id);
                    else if (type === 'comision') window.location.href = '/html/comision.html?edit_id=' + encodeURIComponent(id);
                };
            }
            if (detailReportBtn) {
                detailReportBtn.onclick = () => {
                    const id = detailReportBtn.getAttribute('data-id');
                    const type = (detailReportBtn.getAttribute('data-type') || '').toString().toLowerCase();
                    if (!id) return;
                    sessionStorage.setItem('pdf_preview_source', type === 'comision' ? 'comision' : 'permiso');
                    sessionStorage.setItem('pdf_preview_id', String(id));
                    sessionStorage.setItem('pdf_export_filename', type === 'comision' ? 'reporte_comision_' + String(id) + '.pdf' : 'reporte_permiso_' + String(id) + '.pdf');
                    window.location.href = '/html/pdf-preview.html';
                };
            }

            const closeBtnA = document.getElementById('closeRequestDetailBtn');
            const closeBtnB = document.getElementById('closeRequestDetail');
            const hideModal = () => { modal.style.display = 'none'; };
            if (closeBtnA) closeBtnA.onclick = hideModal;
            if (closeBtnB) closeBtnB.onclick = hideModal;
            modal.onclick = (e) => { if (e.target === modal) hideModal(); };
        } catch (e) { console.warn('Could not show request modal', e); }
    }

    // Fetch and aggregate the four canonical sections for a given prefix.
    // Example prefixes: '' (personal G-1), 'int_' (G-2), 'op_' (G-3), 'log_' (G-4), 'des_' (G-5)
    async getAggregateListForPrefix(prefix) {
        const sections = ['oficiales-superiores','oficiales-subalternos','tropa-profesional','tropa-alistada'];
        const slugs = sections.map(s => (prefix || '') + s);
        const promises = slugs.map(s => this.db.getpersonalByCategory(s).catch(() => []));
        const results = await Promise.all(promises);
        // flatten and return all items
        return results.reduce((acc, cur) => acc.concat(Array.isArray(cur) ? cur : []), []);
    }

    async fetchAndRenderRecentReposos(limit = 5) {
        try {
            const api = (window.API_BASE_URL || '/api');
            const items = await fetch(api + '/requests?type=reposo&limit=' + encodeURIComponent(limit), { credentials: 'same-origin' }).then(r => r.ok ? r.json() : []).catch(() => []);
            const container = document.getElementById('recent-reposos');
            if (!container) return;
            if (!Array.isArray(items) || !items.length) {
                container.innerHTML = '<div style="color:#666; padding:8px 0;">No hay solicitudes de reposo recientes</div>';
                return;
            }
            const rows = items.slice(0, 1).map(it => {
                let details = it.details;
                if (typeof details === 'string') {
                    try { details = JSON.parse(details); } catch (e) { details = {}; }
                }
                const date = (it.created_at || it.from_date || '').toString();
                const dateLabel = date ? new Date(date).toLocaleDateString() : '';
                const solicitante = (details && details.nombre) || it.person_name || 'Solicitante';
                const tipo = (details && details.tipo_reposo) || 'Reposo';
                return `<div class="activity-list-item"><div class="activity-list-title">${escapeHtml(solicitante)}</div><div class="activity-list-meta">${escapeHtml(tipo)} • ${escapeHtml(dateLabel)}</div></div>`;
            }).join('');
            container.innerHTML = rows;
        } catch (e) { console.warn('Failed to fetch/render recent reposos', e); }
    }

    // Fetch recent permisos and reposos and render them in the dashboard panel
    async fetchAndRenderRecentPermisos(limit = 50, page = 1, pageSize = 5) {
        try {
            const api = (window.API_BASE_URL || '/api');
            const [perms, repos] = await Promise.all([
                fetch(api + '/requests?type=permiso&limit=' + encodeURIComponent(limit), { credentials: 'same-origin' }).then(r => r.ok ? r.json() : []).catch(() => []),
                fetch(api + '/requests?type=reposo&limit=' + encodeURIComponent(limit), { credentials: 'same-origin' }).then(r => r.ok ? r.json() : []).catch(() => [])
            ]);
            const combined = (Array.isArray(perms) ? perms : []).concat(Array.isArray(repos) ? repos : []);
            combined.sort((a,b) => {
                const da = a && (a.created_at || a.from_date) ? new Date(a.created_at || a.from_date) : new Date(0);
                const db = b && (b.created_at || b.from_date) ? new Date(b.created_at || b.from_date) : new Date(0);
                return db - da;
            });
            // persist the full recent list for paging and lookups
            window.__recentPermitsList = combined;
            const tbody = document.getElementById('recent-permit-body');
            if (!tbody) return;
            window.__recentPermits = window.__recentPermits || {};

            if (!combined.length) {
                tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;">No hay solicitudes recientes</td></tr>';
                // remove pagination if exists
                const old = document.getElementById('recent-permit-pagination'); if (old) old.remove();
                return;
            }

            // ensure valid paging
            pageSize = Number(pageSize) || 5;
            const total = combined.length;
            const totalPages = Math.max(1, Math.ceil(total / pageSize));
            page = Number(page) || 1;
            if (page < 1) page = 1; if (page > totalPages) page = totalPages;

            const start = (page - 1) * pageSize;
            const pageItems = combined.slice(start, start + pageSize);

            tbody.innerHTML = pageItems.map(it => {
                try { window.__recentPermits[String(it.id)] = it; } catch(e) {}
                let details = it && it.details ? it.details : null;
                if (typeof details === 'string') {
                    try { details = JSON.parse(details); } catch(e) { details = {}; }
                }
                const dateRaw = it.created_at || it.from_date || '';
                const date = dateRaw ? new Date(dateRaw) : null;
                const dateStr = date ? date.toLocaleDateString() : '';
                let solicitor = '';
                if (details) {
                    if (details.nombre) solicitor = details.nombre;
                    else if (details.leader) solicitor = ((details.leader.nombres||'') + ' ' + (details.leader.apellidos||'')).trim();
                    else if (Array.isArray(details.personnel) && details.personnel.length) {
                        const p = details.personnel[0]; solicitor = ((p.nombres||'') + ' ' + (p.apellidos||'')).trim();
                    }
                }
                solicitor = solicitor || (it.person_name || '') || (it.title || '').replace(/^(Permiso:|Reposo:)/i, '').trim() || 'Solicitante';
                const typeLabel = (it.type || '').toString().toLowerCase() === 'reposo' ? 'Reposo Médico' : ((details && details.reason) ? escapeHtml(prettyReason(details.reason)) : 'Permiso');
                return `<tr class="request-row" data-id="${it.id}" data-type="${(it.type||'').toString().toLowerCase()}" style="cursor:pointer;"><td>${dateStr}</td><td>${solicitor}</td><td>${typeLabel}</td></tr>`;
            }).join('');

            // attach click handler to tbody for row selection
            tbody.removeEventListener('click', tbody._handler);
            tbody._handler = (ev) => {
                const row = ev.target.closest && ev.target.closest('.request-row');
                if (!row) return;
                const id = row.getAttribute('data-id');
                const req = window.__recentPermits && window.__recentPermits[id];
                if (req && typeof this.showRequestDetailsModal === 'function') {
                    return this.showRequestDetailsModal(req);
                }
            };
            tbody.addEventListener('click', tbody._handler);

            // render pagination controls (prev / page / next)
            let pager = document.getElementById('recent-permit-pagination');
            const table = tbody.closest('table');
            if (!pager) {
                pager = document.createElement('div');
                pager.id = 'recent-permit-pagination';
                pager.style.display = 'flex';
                pager.style.justifyContent = 'flex-end';
                pager.style.alignItems = 'center';
                pager.style.gap = '8px';
                pager.style.marginTop = '8px';
                if (table && table.parentNode) table.parentNode.insertBefore(pager, table.nextSibling);
            }
            pager.innerHTML = '';
            const prevBtn = document.createElement('button'); prevBtn.className = 'btn icon-pagination-btn'; prevBtn.innerHTML = '&lt;'; prevBtn.setAttribute('aria-label','Anterior');
            const nextBtn = document.createElement('button'); nextBtn.className = 'btn icon-pagination-btn'; nextBtn.innerHTML = '&gt;'; nextBtn.setAttribute('aria-label','Siguiente');
            const pageInfo = document.createElement('span'); pageInfo.style.fontSize = '13px'; pageInfo.style.color = '#333'; pageInfo.textContent = `Página ${page} de ${totalPages}`;
            prevBtn.disabled = page <= 1; nextBtn.disabled = page >= totalPages;
            prevBtn.addEventListener('click', () => this.fetchAndRenderRecentPermisos(limit, page - 1, pageSize));
            nextBtn.addEventListener('click', () => this.fetchAndRenderRecentPermisos(limit, page + 1, pageSize));
            pager.appendChild(prevBtn); pager.appendChild(pageInfo); pager.appendChild(nextBtn);
        } catch (e) { console.warn('Failed to fetch/render recent permisos', e); }
    }

    // Fetch and render unified recent activity (requests + person additions)
    async fetchAndRenderActivity(limit = 10) {
        try {
            const api = (window.API_BASE_URL || '/api');
            const resp = await fetch(api + '/requests?limit=' + encodeURIComponent(limit), { credentials: 'same-origin' });
            const items = resp && resp.ok ? await resp.json() : [];
            const container = document.querySelector('.panel.panel-activity .activity-list');
            if (!container) return;
            if (!items || items.length === 0) {
                container.innerHTML = '<li style="color:#666; padding:8px 0; list-style:none;">No hay actividad reciente</li>';
                return;
            }
            // sort by created_at descending (safeguard missing dates)
            items.sort((a,b) => {
                const da = a && a.created_at ? new Date(a.created_at) : new Date(0);
                const db = b && b.created_at ? new Date(b.created_at) : new Date(0);
                return db - da;
            });

            function timeAgo(dateStr) {
                if (!dateStr) return '';
                const d = new Date(dateStr);
                if (isNaN(d)) return '';
                const diff = Math.floor((Date.now() - d.getTime())/1000);
                // If created in the future or less than a minute ago, show 'Ahora'
                if (diff < 60) return 'Ahora';
                if (diff < 3600) return `Hace ${Math.floor(diff/60)}m`;
                if (diff < 86400) return `Hace ${Math.floor(diff/3600)}h`;
                return `Hace ${Math.floor(diff/86400)}d`;
            }

            const lis = items.map(it => {
                try {
                    const type = (it.type || '').toString().toLowerCase();
                    let text = '';
                    if (type === 'comision') {
                        const person = it.person_name || '';
                        const title = it.title || '';
                        text = `${person ? person + ':' : ''} Creó comisión ${title}`;
                    } else if (type === 'permiso') {
                        const person = it.person_name || '';
                        text = `${person ? person + ':' : ''} Solicitud de permiso`;
                    } else if (type === 'reposo') {
                        const person = it.person_name || '';
                        text = `${person ? person + ':' : ''} Solicitud de reposo`;
                    } else if (type === 'add_person' || type === 'add_person' || type === 'person_add') {
                        // details may contain categoria/grado
                        let details = it.details || null;
                        if (typeof details === 'string') {
                            try { details = JSON.parse(details); } catch(e) { details = null; }
                        }
                        const person = it.person_name || '';
                        const cat = details && (details.categoria || details.category) ? details.categoria || details.category : (it.title || '');
                        text = `${person ? person + ':' : ''} Agregado${cat ? ' a ' + cat : ''}`;
                    } else {
                        const person = it.person_name || '';
                        const title = it.title || '';
                        text = `${person ? person + ':' : ''} ${title || type}`;
                    }
                    const ago = timeAgo(it.created_at || it.from_date || it.to_date || '');
                    return `<li style="list-style:none; padding:6px 0;"><strong>${escapeHtml(ago)}:</strong> ${escapeHtml(text)}</li>`;
                } catch (e) { return '';} 
            }).filter(Boolean).slice(0, limit).join('');

            container.innerHTML = lis || '<li style="color:#666; padding:8px 0; list-style:none;">No hay actividad reciente</li>';
        } catch (e) { console.warn('Failed to fetch/render activity', e); }
    }

    // Load and render an aggregated view for a top-level category (combines its cuatro grados)
    attachViewMoreButtons() {
        document.querySelectorAll('.view-more-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const href = btn.getAttribute('data-href');
                if (href) window.location.href = href;
            });
        });
    }

    async loadCategoryAggregate(categoryKey) {
        const prefix = this.getAggregatePrefixFromCategory(categoryKey);

        try {
            const aggregated = await this.getAggregateListForPrefix(prefix);
            this._lastPersonalData = aggregated || [];
            // update titles
            try { this.updateDisplayedCategoryTitles(categoryKey === 'personal' ? 'personal' : categoryKey, (categoryKey || '').toUpperCase()); } catch(e) {}
            // update stats from aggregated list and render table
            try { this.updateStatsFromList(this._lastPersonalData); } catch(e) { console.warn('updateStatsFromList failed for aggregate', e); }
            this.renderpersonalTable(this._lastPersonalData);
        } catch (e) {
            console.warn('Could not load aggregated category', e);
            // fallback to loading all personal
            return this.loadpersonal();
        }
    }

    async loadCurrentUser() {
        try {
            const result = await this.db.getCurrentUser();
            if (result.success) {
                const user = result.user;
                // Update header user name
                const headerUserName = document.querySelector('.user-menu-toggle span');
                if (headerUserName) headerUserName.textContent = user.name;
                
                // Update header avatar initials
                const avatar = document.querySelector('.user-avatar');
                if (avatar && user.name) {
                    const initials = user.name.split(' ').map(n => n[0]).join('').toUpperCase();
                    avatar.textContent = initials;
                }
            }
        } catch (error) {
            console.error('Error loading current user:', error);
        }
    }

    async loadInactive() {
        const tbody = document.getElementById('inactive-table-body');
        tbody.innerHTML = '<tr><td colspan="4" style="text-align: center;">Cargando...</td></tr>';

        try {
            const inactive = await this.db.getInactive();
            if (inactive.length === 0) {
                tbody.innerHTML = '<tr><td colspan="4" style="text-align: center;">No hay personal inactivo</td></tr>';
                return;
            }

            tbody.innerHTML = inactive.map(person => `
                <tr>
                    <td>${person.grado || ''}</td>
                    <td>${person.nombre_completo}</td>
                    <td>${person.condicion || ''}</td>
                    <td>${person.ubicacion || ''}</td>
                </tr>
            `).join('');
        } catch (error) {
            console.error('Error loading inactive personal:', error);
            tbody.innerHTML = '<tr><td colspan="4" style="text-align: center; color: red;">Error al cargar datos</td></tr>';
        }
    }

    showInactiveDetailsModal() {
        const modal = document.getElementById('inactiveDetailsModal');
        if (modal) {
            modal.style.display = 'block';
            this.loadInactive();
        }
    }

    setupEventListeners() {
        const overlay = document.getElementById('overlay');
        const overlayTargets = new Set([
            'plana-mayor','oficiales-superiores','oficiales-subalternos','tropa-profesional','tropa-alistada',
            'inteligencia','operaciones','logistica',
            'int_oficiales-superiores','int_oficiales-subalternos','int_tropa-profesional','int_tropa-alistada',
            'op_oficiales-superiores','op_oficiales-subalternos','op_tropa-profesional','op_tropa-alistada',
            'log_oficiales-superiores','log_oficiales-subalternos','log_tropa-profesional','log_tropa-alistada',
            'des_oficiales-superiores','des_oficiales-subalternos','des_tropa-profesional','des_tropa-alistada'
        ]);
        // Menu item clicks
        document.querySelectorAll('.menu li').forEach(item => {
            item.addEventListener('click', async (e) => {
                // If this menu item contains submenu items, toggle that submenu instead of loading a dashboard
                if (item.querySelector && item.querySelector('.menu-items')) {
                    const btn = item.querySelector('.menu-category-toggle');
                    if (btn) btn.click();
                    return;
                }
                // use the currentTarget (the li) to reliably read attributes even when child elements are clicked
                const slug = e.currentTarget.getAttribute('data-section');

                // Show main content and remove background when a menu item is clicked
                const mainContent = document.querySelector('.main-content');
                if (mainContent && mainContent.style.display === 'none') {
                    mainContent.style.display = '';
                    document.body.classList.remove('initial-view');
                        this.updateStats(); // Load stats when content becomes visible
                        // Hide initial dashboard and show back button
                        const initial = document.getElementById('initialDashboard');
                        if (initial) initial.style.display = 'none';
                        const backBtn = document.getElementById('sidebarBackBtn');
                        if (backBtn) backBtn.style.display = 'block';
                }

                if (slug) {
                    const human = slug.toUpperCase().replace(/-/g, ' ').replace(/_/g, ' ');
                    if (slug === 'plana-mayor') {
                        this.currentCategory = 'PLANA MAYOR';
                        try { this.updateDisplayedCategoryTitles('personal', 'Personal Registrado'); } catch(e) {}
                        await this.loadCategoryAggregate('personal');
                    } else {
                        this.currentCategory = slug;
                        try { this.updateDisplayedCategoryTitles(slug, human); } catch(e) {}
                        await this.loadpersonal(slug);
                    }
                    try { window.__currentCategory = normalizeCategoryForLookup(this.currentCategory) || this.currentCategory; } catch(e) {}
                    try { window.__currentCategoryRaw = human || window.__currentCategoryRaw || ''; } catch(e) {}
                }
                // Toggle overlay for specific menu section selections — dim background only
                if (overlay) {
                    if (slug && overlayTargets.has(slug)) { overlay.classList.add('active'); overlay.setAttribute('aria-hidden','false'); }
                    else { overlay.classList.remove('active'); overlay.setAttribute('aria-hidden','true'); }
                }
            });
        });

        // Search functionality
        const searchBtnEl = document.getElementById('searchBtn');
        if (searchBtnEl) {
            searchBtnEl.addEventListener('click', () => { this.handleSearch(); });
        }

        const searchInputEl = document.getElementById('searchInput');
        if (searchInputEl) {
            // Debounce helper for live search
            const debounce = (fn, wait) => {
                let t = null;
                return function(...args) {
                    clearTimeout(t);
                    t = setTimeout(() => fn.apply(this, args), wait);
                };
            };

            // Live search as user types (debounced)
            searchInputEl.addEventListener('input', debounce((e) => {
                try { this.performSearch(e.target.value || ''); } catch (err) { console.warn(err); }
            }, 220));

            // Keep Enter behavior for backward compatibility
            searchInputEl.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') this.handleSearch();
            });
        }

        // Add person button
        document.getElementById('addPersonBtn').addEventListener('click', () => {
            this.showAddModal();
        });

        // Inactive details button
        const inactiveDetailsBtn = document.getElementById('inactive-details-btn');
        if (inactiveDetailsBtn) {
            inactiveDetailsBtn.addEventListener('click', () => {
                this.showInactiveDetailsModal();
            });
        }

        // Modal functionality
        this.setupModalListeners();
        
        // Existing dashboard functionality
        this.setupDashboardListeners();
        // Pagination controls (per-page selector)
        try {
            const perSel = document.getElementById('perPageSelect');
            if (perSel) {
                perSel.value = this.pageSize;
                perSel.addEventListener('change', (e) => { this.changePageSize(e.target.value); });
            }
        } catch (e) { console.warn('Pagination init failed', e); }
            // Back to stats button behavior
                const backBtn = document.getElementById('sidebarBackBtn');
                if (backBtn) {
                    backBtn.addEventListener('click', () => this.showInitialDashboard());
                }
    }

    async handleSearch() {
        const query = document.getElementById('searchInput').value.trim();
        
        if (query === '') {
            this.loadpersonal(this.currentCategory);
            return;
        }
        
        const tbody = document.getElementById('personal-table-body');
        tbody.innerHTML = '<tr><td colspan="8" style="text-align: center;">Buscando...</td></tr>';
        
        try {
            // Delegate to performSearch which supports client-side filtering and server fallback
            await this.performSearch(query);
        } catch (error) {
            console.error('Error searching:', error);
            tbody.innerHTML = '<tr><td colspan="8" style="text-align: center;">Error en la búsqueda</td></tr>';
        }
    }

    // Perform search using cached data when possible; numeric queries search cedula by prefix,
    // non-numeric perform case-insensitive substring match against nombres, apellidos, direccion
    async performSearch(rawQuery) {
        const q = (rawQuery || '').toString().trim();
        // reset to first page when performing a new search
        this.currentPage = 1;
        const tbody = document.getElementById('personal-table-body');
        if (!q) {
            // Reload the current category so clearing the search always restores everyone.
            return this.loadpersonal(this.currentCategory);
        }

        // If we have cached data, filter locally for snappy UI
        if (this._lastPersonalData && this._lastPersonalData.length) {
            const isNumeric = /^\d+$/.test(q);
            const qLower = q.toLowerCase();
            const results = this._lastPersonalData.filter(p => {
                if (isNumeric) {
                    const ced = (p.cedula || '').toString().replace(/\D+/g, '');
                    return ced.indexOf(q) === 0; // prefix-only match
                }
                // search in nombres, apellidos, direccion
                const nombres = (p.nombres || '').toString().toLowerCase();
                const apellidos = (p.apellidos || '').toString().toLowerCase();
                const direccion = (p.direccion || '').toString().toLowerCase();
                return nombres.indexOf(qLower) !== -1 || apellidos.indexOf(qLower) !== -1 || direccion.indexOf(qLower) !== -1;
            });
            return this.renderpersonalTable(results);
        }

        // Fallback: query the server search endpoint
        try {
            const results = await this.db.searchpersonal(q);
            // If server returned results, apply cedula-prefix filtering when query is numeric
            if (/^\d+$/.test(q)) {
                const filtered = (results || []).filter(p => ((p.cedula || '').toString().replace(/\D+/g, '')).indexOf(q) === 0);
                return this.renderpersonalTable(filtered);
            }
            return this.renderpersonalTable(results || []);
        } catch (e) {
            console.warn('Server search failed, showing empty results', e);
            tbody.innerHTML = '<tr><td colspan="8" style="text-align: center;">Error en la búsqueda</td></tr>';
        }
    }

    setupModalListeners() {
        const modal = document.getElementById('personModal');
        const closeBtn = document.querySelector('.close');
        const cancelBtn = document.getElementById('cancelBtn');
        const form = document.getElementById('personForm');

        // Open modal
        document.getElementById('addPersonBtn').addEventListener('click', () => {
            this.showAddModal();
        });

        // Restrict cedula/documento input to digits only and sanitize paste
        (function() {
            const cedEl = document.getElementById('cedula') || document.getElementById('documento') || document.querySelector('.documento-input');
            if (!cedEl) return;
            try { cedEl.setAttribute('inputmode', 'numeric'); } catch (e) {}
            cedEl.addEventListener('input', (ev) => {
                const v = (ev.target.value || '').toString();
                const cleaned = v.replace(/\D+/g, '');
                if (v !== cleaned) ev.target.value = cleaned;
            });
            cedEl.addEventListener('paste', (ev) => {
                ev.preventDefault();
                const text = (ev.clipboardData || window.clipboardData).getData('text') || '';
                const cleaned = text.replace(/\D+/g, '');
                // Insert cleaned text at cursor
                if (document.execCommand) {
                    document.execCommand('insertText', false, cleaned);
                } else {
                    // fallback
                    ev.target.value = (ev.target.value || '') + cleaned;
                }
            });
        })();

        // Close modal
        closeBtn.addEventListener('click', () => {
            modal.style.display = 'none';
        });

        cancelBtn.addEventListener('click', () => {
            modal.style.display = 'none';
        });

        let modalPointerStartedOutside = false;
        modal.addEventListener('pointerdown', (e) => {
            modalPointerStartedOutside = e.target === modal;
        });
        modal.addEventListener('pointerup', (e) => {
            if (modalPointerStartedOutside && e.target === modal) {
                modal.style.display = 'none';
            }
            modalPointerStartedOutside = false;
        });
        modal.addEventListener('pointercancel', () => {
            modalPointerStartedOutside = false;
        });

        // Form submission
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            this.handleFormSubmit();
        });

        // Inactive details modal
        const inactiveModal = document.getElementById('inactiveDetailsModal');
        const closeInactiveBtn = document.getElementById('closeInactiveDetails');
        if (closeInactiveBtn) {
            closeInactiveBtn.addEventListener('click', () => {
                inactiveModal.style.display = 'none';
            });
        }

        // Close inactive modal when clicking outside
        window.addEventListener('click', (e) => {
            if (e.target === inactiveModal) {
                inactiveModal.style.display = 'none';
            }
        });
    }

    showAddModal() {
        this.currentEditingId = null;
        document.getElementById('modalTitle').textContent = 'Agregar Personal';
        document.getElementById('personForm').reset();
        const catEl = document.getElementById('categoria');
        const activeCategory = getActiveMenuCategory();
        if (activeCategory.slug) {
            this.currentCategory = activeCategory.slug;
            try { window.__currentCategory = normalizeCategoryForLookup(this.currentCategory) || this.currentCategory; } catch(e) {}
            try { window.__currentCategoryRaw = activeCategory.human || window.__currentCategoryRaw || ''; } catch(e) {}
        }
        try {
            if (catEl) {
                // set select value to slug if available; otherwise clear
                const slugToSet = this.currentCategory || activeCategory.slug || '';
                try { catEl.value = slugToSet || ''; } catch (e) { catEl.selectedIndex = 0; }
                try { catEl.removeAttribute('readonly'); } catch (e) {}
            }
        } catch (e) {}

        try { preparePersonModalCategory(this.currentCategory, null, ''); } catch (e) {}

        // Categoria is readonly and set from the selected menu; populateGradoOptions already called above.

        // ensure grado select disabled until populate finishes
        try { const g = document.getElementById('grado'); if (g) g.disabled = true; } catch(e) {}
        document.getElementById('personModal').style.display = 'block';
        // Ensure options populate after modal becomes visible (avoid timing/focus issues)
        try {
            const slugToUse = window.__currentCategory || '';
            setTimeout(() => populateGradoOptions(slugToUse, ''), 60);
        } catch (e) {}
    }

    async editPerson(id) {
        try {
            const personal = await this.db.getAllpersonal();
            const person = personal.find(p => p.id === parseInt(id));
            
            if (person) {
                this.currentEditingId = id;
                document.getElementById('modalTitle').textContent = 'Editar Personal';
                document.getElementById('personId').value = id;
                // `grado` now inferred from the current category; keep existing person.grado in table only
                document.getElementById('nombres').value = person.nombres;
                document.getElementById('apellidos').value = person.apellidos;
                const cedEl = document.getElementById('cedula') || document.getElementById('documento') || document.querySelector('.documento-input');
                if (cedEl) cedEl.value = person.cedula || '';
                document.getElementById('direccion').value = person.direccion;
                if (document.getElementById('categoria')) { document.getElementById('categoria').readOnly = true; }
                try {
                    const activeCategory = getActiveMenuCategory();
                    const categorySlug = activeCategory.slug || resolveCategorySlug(this.currentCategory || '');
                    if (activeCategory.slug) {
                        this.currentCategory = activeCategory.slug;
                    }
                    try { window.__currentCategory = normalizeCategoryForLookup(categorySlug) || categorySlug; } catch (e) {}
                    try { window.__currentCategoryRaw = activeCategory.human || window.__currentCategoryRaw || ''; } catch (e) {}
                    const rawCategory = (person.categoria_slug || person.categoria_name || person.categoria || '').toString();
                    try { this.currentEditingOriginalCategory = resolveCategorySlug(rawCategory) || ''; } catch(e) { this.currentEditingOriginalCategory = ''; }
                    // disable grado until we repopulate according to the active category
                    try { const g = document.getElementById('grado'); if (g) g.disabled = true; } catch(e) {}
                    preparePersonModalCategory(categorySlug, rawCategory, person.grado || '');
                } catch (e) {
                    console.error('Error preparing edit modal category:', e);
                }

                document.getElementById('personModal').style.display = 'block';
            }
        } catch (error) {
            console.error('Error loading person for edit:', error);
            alert('Error al cargar los datos para editar');
        }
    }

    async handleFormSubmit() {
        const rawCatInputEl = document.getElementById('categoria');
        const rawCatInput = (rawCatInputEl && rawCatInputEl.value) ? (rawCatInputEl.value || '').toString().trim() : '';

        // Decide what to store as categoria: prefer a slug (contains '_' or '-'),
        // otherwise fall back to the active slug stored in this.currentCategory.
        const resolvedCategoria = (rawCatInput && (rawCatInput.indexOf('_') !== -1 || rawCatInput.indexOf('-') !== -1)) ? rawCatInput : (rawCatInput && rawCatInput.indexOf(' ') === -1 ? rawCatInput : (this.currentCategory || rawCatInput));

        const selectedGrado = (document.getElementById('grado') && document.getElementById('grado').value) ? document.getElementById('grado').value : '';
        let inferredCategoria = '';
        if (selectedGrado) {
            try {
                inferredCategoria = resolveCategorySlug(selectedGrado) || inferCategorySlugFromGrade(selectedGrado) || '';
            } catch (e) {
                inferredCategoria = '';
            }
        }
        const savedCategoria = inferredCategoria || resolveCategorySlug(rawCatInput) || resolvedCategoria;
        const formData = {
            // grado is selected by user from dropdown; if not selected, leave blank
            grado: selectedGrado,
            nombres: document.getElementById('nombres').value,
            apellidos: document.getElementById('apellidos').value,
            cedula: (function() {
                const el = document.getElementById('cedula') || document.getElementById('documento') || document.querySelector('.documento-input');
                return el ? (el.value || '').toString().replace(/\D+/g, '') : '';
            })(),
            direccion: document.getElementById('direccion').value,
            categoria: savedCategoria
        };

        try {
            let result;
            if (this.currentEditingId) {
                result = await this.db.updatepersonal(this.currentEditingId, formData);
            } else {
                result = await this.db.addpersonal(formData);
            }

            if (result && result.success) {
                document.getElementById('personModal').style.display = 'none';
                // Determine the category implied by the selected grade or categoria select
                let selectedCatValue = (document.getElementById('categoria') && document.getElementById('categoria').value) ? (document.getElementById('categoria').value || '').toString() : '';
                let newSlug = '';
                try { newSlug = resolveCategorySlug(selectedCatValue) || ''; } catch (e) { newSlug = ''; }
                if (!newSlug && selectedGrado) {
                    try { newSlug = resolveCategorySlug(selectedGrado) || inferCategorySlugFromGrade(selectedGrado) || ''; } catch (e) { newSlug = ''; }
                }
                if (!newSlug) {
                    try { newSlug = resolveCategorySlug(resolvedCategoria || '') || ''; } catch (e) { newSlug = ''; }
                }

                // If we can infer a target category, reload that list so the edited person appears in the correct section.
                try {
                    if (this.currentEditingId && newSlug) {
                        this.currentCategory = newSlug;
                        try { window.__currentCategory = normalizeCategoryForLookup(this.currentCategory) || this.currentCategory; } catch(e) {}
                        try { window.__currentCategoryRaw = newSlug.toString().toUpperCase().replace(/[-_]/g, ' '); } catch(e) {}
                        const menuItem = document.querySelector('.menu li[data-section="' + newSlug + '"]');
                        if (menuItem) {
                            try { menuItem.click(); } catch (e) { /* fallback */ }
                        }
                        try { await this.loadpersonal(newSlug); } catch (e) { console.warn('Failed to load new category after move', e); }
                    } else {
                        const cur = (this.currentCategory || '').toString();
                        if (cur.indexOf('_') !== -1 || cur.indexOf('-') !== -1) {
                            await this.loadpersonal(cur);
                        } else if (/plana|personal/i.test(cur)) {
                            await this.loadCategoryAggregate('personal');
                        } else {
                            await this.loadpersonal(cur);
                        }
                    }
                } catch (e) { console.warn('Refresh after save failed', e); }
                this.updateStats();
            } else {
                // Display a helpful error message when validation fails or server returns details
                let msg = 'Unknown error';
                if (result) {
                    if (result.error) msg = result.error;
                    else if (result.message) msg = result.message;
                    else if (result.errors && Array.isArray(result.errors) && result.errors.length) msg = result.errors.map(e => e.msg || e.param || JSON.stringify(e)).join('; ');
                }
                alert('Error: ' + msg);
            }
        } catch (error) {
            console.error('Error saving person:', error);
            alert('Error al guardar los datos');
        }
    }

    async deletePerson(id) {
        // Replace native confirm with toast-based confirm for better UX
        showConfirmToast('¿Está seguro de que desea eliminar este registro?', {
            confirmText: 'Eliminar',
            cancelText: 'Cancelar',
            onConfirm: async () => {
                try {
                    const result = await this.db.deletepersonal(id);
                    if (result && result.success) {
                        showToast('Registro eliminado.', 'success', 2000);
                        this.loadpersonal(this.currentCategory);
                        this.updateStats();
                    } else {
                        let msg = 'Error desconocido';
                        if (result) {
                            msg = result.error || result.message || (result.errors && Array.isArray(result.errors) ? result.errors.map(e => e.msg || e.param || JSON.stringify(e)).join('; ') : msg);
                        }
                        showToast('Error: ' + msg, 'error', 4000);
                    }
                } catch (error) {
                    console.error('Error deleting person:', error);
                    showToast('Error al eliminar el registro', 'error', 4000);
                }
            }
        });
    }

    setupDashboardListeners() {
        // Mobile menu toggle functionality
        const menuToggle = document.getElementById('menuToggle');
        const sidebar = document.getElementById('sidebar');
        
        if (menuToggle && sidebar) {
            menuToggle.addEventListener('click', function() {
                sidebar.classList.toggle('active');
            });
        }

        // Menu item selection
        const menuItems = document.querySelectorAll('.menu li');
        menuItems.forEach(item => {
            item.addEventListener('click', function() {
                // If this item has submenu children, toggle instead of selecting
                if (this.querySelector && this.querySelector('.menu-items')) {
                    const btn = this.querySelector('.menu-category-toggle');
                    if (btn) btn.click();
                    return;
                }
                menuItems.forEach(i => i.classList.remove('active'));
                this.classList.add('active');
            });
        });

        // Close sidebar when clicking outside on mobile
        document.addEventListener('click', function(event) {
            if (window.innerWidth <= 992 && 
                !sidebar.contains(event.target) && 
                !menuToggle.contains(event.target) &&
                sidebar.classList.contains('active')) {
                sidebar.classList.remove('active');
            }
        });
    }
}

function initializeDashboardApp() {
    const app = new personalApp();
    Promise.resolve()
        .then(() => app.init())
        .catch(error => {
            console.error('[dashboard] initialization failed', error);
            document.body.classList.remove('dashboard-loading');
            document.body.classList.add('dashboard-ready');
        });
    // Ensure the back button will work even if some listeners were missed
    const backBtnGlobal = document.getElementById('sidebarBackBtn');
    if (backBtnGlobal) backBtnGlobal.addEventListener('click', () => { try { app.showInitialDashboard(); } catch(e) { console.warn(e); } });
}

// Charts for the initial dashboard view
// Charts for the initial dashboard view
let __distributionChart = null; // pie chart for distribución por grado (global)
function renderInitialCharts() {
    const container = document.getElementById('initialDashboard');
    if (!container) return;
    // Fetch stats endpoint already present on server: /api/personal/stats
    fetch((window.API_BASE_URL || '/api') + '/personal/stats', { credentials: 'same-origin' }).then(r => r.json()).then(stats => {
        // Prepare data for a categories pie (Oficiales / Tropa Profesional / Others)
        const total = Number(stats.total || 0);
        const totalEl = document.getElementById('initial-total-enlisted');
        if (totalEl) totalEl.textContent = total;
        // Distribution by grado (aggregate across all categories)
        try {
            fetch((window.API_BASE_URL || '/api') + '/personal', { credentials: 'same-origin' })
                .then(r => r.json())
                .then(list => {
                    if (!Array.isArray(list)) return;
                    // initialize counters
                    let counts = {
                        oficialSuperior: 0,
                        oficialSubalterno: 0,
                        tropaProfesional: 0,
                        tropaAlistada: 0
                    };

                    const normalize = (s) => (s || '').toString().toUpperCase();

                    for (const p of list) {
                        const txt = normalize(p.categoria_name || p.categoria || p.grado || '');
                        if (!txt) { continue; }

                        // Prefer specific matches first
                        if (txt.indexOf('SUPERIOR') !== -1 && txt.indexOf('OFICIAL') !== -1) {
                            counts.oficialSuperior += 1;
                        } else if (txt.indexOf('SUBALTERN') !== -1 || (txt.indexOf('OFICIAL') !== -1 && txt.indexOf('SUBALTERNO') !== -1)) {
                            counts.oficialSubalterno += 1;
                        } else if (txt.indexOf('TROPA') !== -1 && txt.indexOf('PROFESIONAL') !== -1) {
                            counts.tropaProfesional += 1;
                        } else if (txt.indexOf('ALIST') !== -1 || txt.indexOf('TROPA ALISTADA') !== -1) {
                            counts.tropaAlistada += 1;
                        } else if (txt.indexOf('PROFESIONAL') !== -1) {
                            // if contains profesional but not explicit 'tropa', count as tropa profesional
                            counts.tropaProfesional += 1;
                        } else if (txt.indexOf('OFICIAL') !== -1) {
                            // fallback: treat as Oficial Subalterno if contains 'OFICIAL' but no SUPERIOR/SUBALTERNO
                            counts.oficialSubalterno += 1;
                        } else {
                            // Unrecognized entries are ignored for the canonical distribution
                        }
                    }

                    // Update the small stats card numbers if present
                    try {
                        const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = String(v); };
                        setText('count-oficial-superior', counts.oficialSuperior);
                        setText('count-oficial-subalterno', counts.oficialSubalterno);
                        setText('count-tropa-profesional', counts.tropaProfesional);
                        setText('count-tropa-alistada', counts.tropaAlistada);
                    } catch (e) { /* ignore UI update errors */ }

                    // Render Chart.js pie into #distributionChart (only the four canonical grados)
                    const ctx = document.getElementById('distributionChart');
                    if (!ctx) return;
                    try {
                        const c = ctx.getContext ? ctx.getContext('2d') : null;
                        if (!c) return;

                        const labels = ['Gerencia','Supervisión','Especialistas','Operativos'];
                        const dataValues = [counts.oficialSuperior, counts.oficialSubalterno, counts.tropaProfesional, counts.tropaAlistada];
                        const sum = dataValues.reduce((a,b) => a + (Number(b)||0), 0);

                        // If there are no counts for the canonical categories, hide the canvas and destroy any existing chart
                        if (sum === 0) {
                            if (__distributionChart) { __distributionChart.destroy(); __distributionChart = null; }
                            try { ctx.style.display = 'none'; } catch(e) {}
                            return;
                        } else {
                            try { ctx.style.display = ''; } catch(e) {}
                        }

                        const data = {
                            labels: labels,
                            datasets: [{
                                data: dataValues,
                                backgroundColor: ['#2563eb','#0ea5a4','#f59e0b','#ef4444']
                            }]
                        };

                        if (__distributionChart) __distributionChart.destroy();
                        __distributionChart = new Chart(c, {
                            type: 'pie',
                            data: data,
                            options: {
                                responsive: false,
                                maintainAspectRatio: false,
                                plugins: {
                                    legend: { position: 'bottom' },
                                    tooltip: { enabled: true }
                                }
                            }
                        });
                    } catch (e) { console.warn('[dashboard] distribution chart failed', e); }
                })
                .catch(err => { console.warn('Could not fetch /api/personal for distribution', err); });
        } catch (e) { console.warn('distribution by grado failed', e); }
        // Also fetch recent comisiones and render into the small list box
        console.log('[dashboard] fetching recent comisiones');
        fetch((window.API_BASE_URL || '/api') + '/requests?type=comision&limit=10', { credentials: 'same-origin' })
            .then(r => { console.log('[dashboard] /api/requests status', r.status); return r.json(); })
            .then(items => {
                console.log('[dashboard] /api/requests payload length', items && items.length);
                const ul = document.getElementById('recent-comisiones');
                if (!ul) { console.warn('[dashboard] #recent-comisiones element not found'); return; }
                if (!items || items.length === 0) {
                    ul.innerHTML = '<li style="color:#666; padding:8px 0;">No hay comisiones recientes</li>';
                    return;
                }
                // store recent items for later detail lookup
                window.__recentRequests = items;
                // Update quick stat: estimate number of personnel currently on commission
                try {
                    const now = new Date();
                    // Count unique cedulas actively deployed in commissions (avoid double-counting)
                    const activeSet = new Set();
                    items.forEach(it => {
                        try {
                            const details = (typeof it.details === 'string') ? JSON.parse(it.details) : it.details;
                            const from = it.from_date ? new Date(it.from_date) : null;
                            const to = it.to_date ? new Date(it.to_date) : null;
                            const inRange = (!from || !to) ? false : (from <= now && now <= to);
                            if (!inRange || !details) return;
                            if (Array.isArray(details.personnel)) {
                                details.personnel.forEach(p => { if (p && p.cedula) activeSet.add(String(p.cedula).replace(/\D+/g, '')); });
                            }
                            if (details.leader && details.leader.cedula) activeSet.add(String(details.leader.cedula).replace(/\D+/g, ''));
                        } catch (e) { /* ignore parse errors */ }
                    });
                    const commissionCountEl = document.getElementById('initial-commission-count');
                    if (commissionCountEl) commissionCountEl.textContent = String(activeSet.size);
                } catch (e) { /* ignore */ }
                // Render a compact table with Fecha, Personal, Destino, Estado
                ul.innerHTML = (function() {
                    function formatDate(d) {
                        if (!d) return '';
                        const dt = new Date(d);
                        if (isNaN(dt)) return '';
                        const dd = String(dt.getDate()).padStart(2, '0');
                        const mm = String(dt.getMonth()+1).padStart(2, '0');
                        const yyyy = String(dt.getFullYear());
                        return `${dd}/${mm}/${yyyy}`;
                    }

                    function getDestino(it) {
                        try {
                            const parsed = (typeof it.details === 'string') ? JSON.parse(it.details) : it.details || {};
                            return parsed.destination || parsed.destino || parsed.location || parsed.lugar || '';
                        } catch (e) { return '';} 
                    }

                    const rows = items.slice(0, 1).map(it => {
                        const fecha = it.from_date ? formatDate(it.from_date) : formatDate(it.created_at);
                        let personal = it.person_name || '';
                        let parsedDetails = null;
                        try { parsedDetails = (typeof it.details === 'string') ? JSON.parse(it.details) : it.details; } catch (e) { parsedDetails = null; }
                        if (!personal && parsedDetails && parsedDetails.leader) {
                            personal = parsedDetails.leader.nombre || parsedDetails.leader.name || '';
                        }
                        const destino = getDestino(it) || (it.title || '').replace(/\n/g,' ');
                        // determine status: En Curso if now between from and to, otherwise Programada
                        const now = new Date();
                        const from = it.from_date ? new Date(it.from_date) : null;
                        const to = it.to_date ? new Date(it.to_date) : null;
                        const inRange = from && to && (from <= now && now <= to);
                        const estadoBadge = inRange ? '<span class="badge small yellow">En Curso</span>' : '<span class="badge small blue">Programada</span>';
                        return `<tr class="request-row" data-id="${it.id}" data-type="comision" style="font-size:13px; color:#222; cursor:pointer;"><td style="padding:8px 10px;">${escapeHtml(fecha)}</td><td style="padding:8px 10px;">${escapeHtml(personal)}</td><td style="padding:8px 10px;">${escapeHtml(destino)}</td></tr>`;
                    }).join('');

                    const table = `<table class="compact-table" style="width:100%; border-collapse:collapse; font-size:13px;"><thead><tr><th style="text-align:left; padding:8px 10px; color:#7a8b97; font-weight:700;">Fecha</th><th style="text-align:left; padding:8px 10px; color:#7a8b97; font-weight:700;">Personal</th><th style="text-align:left; padding:8px 10px; color:#7a8b97; font-weight:700;">Destino</th></tr></thead><tbody>${rows}</tbody></table>`;
                    return table;
                })();

                // attach click handlers to open detail modal on table rows
                const tbl = ul.querySelector('table');
                if (tbl) {
                    tbl.querySelectorAll('tr.request-row').forEach(tr => {
                        tr.addEventListener('click', () => {
                            const id = Number(tr.getAttribute('data-id'));
                            const item = (window.__recentRequests || []).find(x => Number(x.id) === id);
                            if (item) showRequestDetails(item);
                        });
                    });
                }
            }).catch(err => {
                console.error('[dashboard] error fetching recent comisiones', err);
                const ul = document.getElementById('recent-comisiones'); if (ul) ul.innerHTML = '<li style="color:#c00;">Error cargando comisiones</li>';
            });
    // Wire up report generation button (available even when the request fetch above fails)
    const genBtn = document.getElementById('generateComReportBtn');
    if (genBtn) {
        genBtn.addEventListener('click', async () => {
            try {
                genBtn.disabled = true;
                genBtn.textContent = 'Generando...';
                const response = await fetch((window.API_BASE_URL || '/api') + '/reports/comisiones.xlsx?limit=1000', {
                    credentials: 'same-origin'
                });
                if (!response.ok) throw new Error('No se pudo generar el reporte de comisiones');
                const blob = await response.blob();
                const url = URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = 'reporte_comisiones_' + new Date().toISOString().slice(0, 10) + '.xlsx';
                document.body.appendChild(link);
                link.click();
                link.remove();
                URL.revokeObjectURL(url);
                showToast('Reporte Excel generado', 'success');
            } catch (e) {
                console.error('Error generating commissions report', e);
                showToast('Error generando reporte', 'error');
            } finally {
                genBtn.disabled = false;
                genBtn.textContent = 'Generar reporte de comisiones';
            }
        });
    }
    // Wire up permiso report button
    const genPermitBtn = document.getElementById('generatePermitReportBtn');
    if (genPermitBtn) {
        genPermitBtn.addEventListener('click', async () => {
            try {
                genPermitBtn.disabled = true;
                genPermitBtn.textContent = 'Generando...';
                await generatePermitsReport({ limit: 2000, activeOnly: false, requestType: 'permiso', preview: false });
            } catch (e) {
                console.error('Error generating permits report', e);
                showToast('Error generando reporte', 'error');
            } finally {
                genPermitBtn.disabled = false;
                genPermitBtn.textContent = 'Generar reporte de permisos';
            }
        });
    }
    // Wire up reposo report button
    const genReposoBtn = document.getElementById('generateReposoReportBtn');
    if (genReposoBtn) {
        genReposoBtn.addEventListener('click', async () => {
            try {
                genReposoBtn.disabled = true;
                genReposoBtn.textContent = 'Generando...';
                await generatePermitsReport({ limit: 2000, activeOnly: false, requestType: 'reposo', preview: false });
            } catch (e) {
                console.error('Error generating reposos report', e);
                showToast('Error generando reporte de reposos', 'error');
            } finally {
                genReposoBtn.disabled = false;
                genReposoBtn.textContent = 'Generar reporte de reposos';
            }
        });
    }
    }).catch(err => {
        console.warn('Could not fetch stats for initial charts', err);
    });
}

// Small helper to escape HTML when rendering list items
function escapeHtml(str) {
    if (!str) return '';
    return String(str).replace(/[&<>\"]+/g, function(s) { return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[s]); });
}

// Pretty-print stored reason values into user-friendly labels
function prettyReason(raw) {
    if (!raw) return '';
    const r = String(raw).toLowerCase();
    if (r.indexOf('vacacion') !== -1 || r.indexOf('vacaciones') !== -1 || r.indexOf('vacacional') !== -1) return 'Permiso Vacacional';
    if (r.indexOf('especial') !== -1) return 'Permiso Especial';
    if (r.indexOf('extraordin') !== -1) return 'Permiso Extraordinario';
    if (r.indexOf('fuera') !== -1 || r.indexOf('zodi') !== -1) return 'Fuera de la ZODI';
    // fallback: replace dashes with spaces and capitalize first letter
    const cleaned = String(raw).replace(/[-_]+/g,' ').trim();
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

function buildCommissionsReportHtml(items = []) {
    const rows = (Array.isArray(items) ? items : []).map((it, index) => {
        let details = it && it.details ? it.details : null;
        if (typeof details === 'string') {
            try { details = JSON.parse(details); } catch (e) { details = {}; }
        }
        const fecha = (it && (it.from_date || it.created_at)) ? new Date(it.from_date || it.created_at).toLocaleDateString('es-ES') : '—';
        const personal = it && (it.person_name || (details && (details.nombre || (details.leader && ((details.leader.nombres || '') + ' ' + (details.leader.apellidos || '')).trim())))) ? String(it.person_name || details.nombre || (details.leader && ((details.leader.nombres || '') + ' ' + (details.leader.apellidos || '')).trim()) || '') : '—';
        const destino = (details && (details.destination || details.destino || details.location || details.lugar || it.title || '')) ? String(details.destination || details.destino || details.location || details.lugar || it.title || '') : '—';
        const estado = (() => {
            const now = new Date();
            const from = it && it.from_date ? new Date(it.from_date) : null;
            const to = it && it.to_date ? new Date(it.to_date) : null;
            const inRange = from && to && (from <= now && now <= to);
            return inRange ? 'En Curso' : 'Programada';
        })();
        return `<tr><td>${index + 1}</td><td>${escapeHtml(fecha)}</td><td>${escapeHtml(personal)}</td><td>${escapeHtml(destino)}</td><td>${escapeHtml(estado)}</td></tr>`;
    }).join('');

    return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8" /><style>body{font-family:Arial,sans-serif;padding:24px;color:#222}h1{font-size:20px;margin-bottom:8px}p{color:#555}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #d9d9d9;padding:8px 10px;font-size:12px;text-align:left}th{background:#f3f6f9}</style></head><body><h1>Reporte de Comisiones</h1><p>Generado el ${new Date().toLocaleString('es-ES')}</p><table><thead><tr><th>#</th><th>Fecha</th><th>Personal</th><th>Destino</th><th>Estado</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No hay datos</td></tr>'}</tbody></table></body></html>`;
}

function buildPermitsReportHtml(items = []) {
    const rows = (Array.isArray(items) ? items : []).map((it, index) => {
        let details = it && it.details ? it.details : null;
        if (typeof details === 'string') {
            try { details = JSON.parse(details); } catch (e) { details = {}; }
        }
        const fecha = (it && (it.created_at || it.from_date)) ? new Date(it.created_at || it.from_date).toLocaleDateString('es-ES') : '—';
        const solicitante = (details && (details.nombre || (details.leader && ((details.leader.nombres || '') + ' ' + (details.leader.apellidos || '')).trim()))) || it.person_name || '—';
        const tipo = (it && it.type && it.type.toString().toLowerCase() === 'reposo') ? 'Reposo' : (details && details.reason ? prettyReason(details.reason) : 'Permiso');
        const motivo = details && (details.reason || details.destination || details.destino || details.observaciones || '') ? String(details.reason || details.destination || details.destino || details.observaciones || '') : '—';
        return `<tr><td>${index + 1}</td><td>${escapeHtml(fecha)}</td><td>${escapeHtml(String(solicitante))}</td><td>${escapeHtml(tipo)}</td><td>${escapeHtml(motivo)}</td></tr>`;
    }).join('');

    return `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8" /><style>body{font-family:Arial,sans-serif;padding:24px;color:#222}h1{font-size:20px;margin-bottom:8px}p{color:#555}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #d9d9d9;padding:8px 10px;font-size:12px;text-align:left}th{background:#f3f6f9}</style></head><body><h1>Reporte de Permisos y Reposos</h1><p>Generado el ${new Date().toLocaleString('es-ES')}</p><table><thead><tr><th>#</th><th>Fecha</th><th>Solicitante</th><th>Tipo</th><th>Motivo</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No hay datos</td></tr>'}</tbody></table></body></html>`;
}

// Generate commissions PDF report using server template
async function generateCommissionsReport(opts = {}) {
    // Server-side report rendering: prefer server template endpoint
    const limit = opts.limit || 200;
    const preview = !!opts.preview;
    try {
        if (preview) {
            const resp = await fetch((window.API_BASE_URL || '/api') + '/reports/comisiones', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ limit: limit, preview: true, activeOnly: opts.activeOnly === false ? false : true, requestType: requestType })
            }).then(r => r.ok ? r.json() : null);
            if (resp && resp.html) {
                sessionStorage.setItem('pdf_export_html', resp.html);
                sessionStorage.setItem('pdf_export_filename', 'reporte_comisiones_' + (new Date().toISOString().slice(0,10)) + '.pdf');
                window.location.href = '/html/pdf-preview.html';
                return;
            }
        } else {
            // Request PDF from server and open it in a new tab (or fall back to HTML preview)
            showReportProgress('Generando reporte de comisiones, por favor espere...');
            showToast('Generando reporte de comisiones...', 'info', 4000);
            const resp = await fetch((window.API_BASE_URL || '/api') + '/reports/comisiones', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ limit: limit, preview: false })
            });
            if (!resp.ok) {
                let txt = '';
                try { txt = await resp.text(); } catch(e) { txt = ''; }
                throw new Error('Server error while generating report: ' + (txt || resp.statusText || resp.status));
            }
            const ct = (resp.headers.get('content-type') || '').toLowerCase();
            if (ct.indexOf('application/pdf') !== -1) {
                const blob = await resp.blob();
                const url = URL.createObjectURL(blob);
                hideReportProgress();
                showToast('Reporte generado', 'success', 3000);
                window.open(url, '_blank');
                return;
            } else {
                // Server returned HTML preview as JSON
                const j = await resp.json().catch(() => null);
                hideReportProgress();
                if (j && j.html) {
                    sessionStorage.setItem('pdf_export_html', j.html);
                    sessionStorage.setItem('pdf_export_filename', 'reporte_comisiones_' + (new Date().toISOString().slice(0,10)) + '.pdf');
                    window.location.href = '/html/pdf-preview.html';
                    return;
                }
            }
        }
    } catch (e) {
        try { hideReportProgress(); } catch (_) {}
        console.warn('Server-side report generation failed, falling back to client-side', e);
        try {
            const resp = await fetch((window.API_BASE_URL || '/api') + '/requests?type=comision&limit=' + encodeURIComponent(limit), { credentials: 'same-origin' });
            const items = resp && resp.ok ? await resp.json().catch(() => []) : [];
            const html = buildCommissionsReportHtml(items);
            sessionStorage.setItem('pdf_export_html', html);
            sessionStorage.setItem('pdf_export_filename', 'reporte_comisiones_' + (new Date().toISOString().slice(0,10)) + '.pdf');
            showToast('Se mostró una vista previa local del reporte', 'info', 3000);
            window.location.href = '/html/pdf-preview.html';
            return;
        } catch (fallbackError) {
            console.error('Client-side fallback failed for commissions report', fallbackError);
            showToast('No se pudo generar el reporte. Revise la consola.', 'error', 5000);
            throw fallbackError;
        }
    }
}

// Generate permits PDF report (multiple permisos each as a page)
async function generatePermitsReport(opts = {}) {
    const limit = opts.limit || 200;
    const preview = !!opts.preview;
    const activeOnly = (typeof opts.activeOnly === 'undefined') ? true : !!opts.activeOnly;
    try {
        try {
            if (preview) {
                const resp = await fetch((window.API_BASE_URL || '/api') + '/reports/permisos', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ limit: limit, preview: true, activeOnly: activeOnly })
                }).then(r => r.ok ? r.json() : null);
                if (resp && resp.html) {
                    sessionStorage.setItem('pdf_export_html', resp.html);
                    sessionStorage.setItem('pdf_export_filename', 'reporte_permisos_' + (new Date().toISOString().slice(0,10)) + '.pdf');
                    window.location.href = '/html/pdf-preview.html';
                    return;
                }
            } else {
                showReportProgress('Generando reporte de permisos, por favor espere...');
                showToast('Generando reporte de permisos...', 'info', 4000);
                const resp = await fetch((window.API_BASE_URL || '/api') + '/reports/permisos', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ limit: limit, preview: false, activeOnly: activeOnly })
                });
                if (!resp.ok) throw new Error('Server error while generating permits report');
                const ct = (resp.headers.get('content-type') || '').toLowerCase();
                if (ct.indexOf('application/pdf') !== -1) {
                    const blob = await resp.blob();
                    const url = URL.createObjectURL(blob);
                    hideReportProgress();
                    showToast('Reporte generado', 'success', 3000);
                    window.open(url, '_blank');
                    return;
                } else {
                    const j = await resp.json().catch(() => null);
                    hideReportProgress();
                    if (j && j.html) {
                        sessionStorage.setItem('pdf_export_html', j.html);
                        sessionStorage.setItem('pdf_export_filename', 'reporte_permisos_' + (new Date().toISOString().slice(0,10)) + '.pdf');
                        window.location.href = '/html/pdf-preview.html';
                        return;
                    }
                }
            }
        } catch (e) {
            hideReportProgress();
            throw e;
        }
    } catch (e) {
        console.warn('Server-side permits report generation failed, falling back to client-side', e);
    }
}

// Prepare a commission preview on the common PDF preview page
async function prepareComisionPreview() {
    const resp = await fetch((window.API_BASE_URL || '/api') + '/requests?type=comision&limit=1', {
        credentials: 'same-origin'
    });
    if (!resp.ok) throw new Error('Error consultando comisiones');
    const items = await resp.json();
    if (!items || items.length === 0) {
        showToast('No hay comisiones de salida', 'error', 5000);
        return null;
    }
    const reportId = String(items[0].id);
    sessionStorage.setItem('pdf_preview_source', 'comision');
    sessionStorage.setItem('pdf_preview_id', reportId);
    sessionStorage.setItem('pdf_export_filename', 'reporte_comision_' + reportId + '.pdf');
    return reportId;
}

// Show request detail modal populated from an item returned by /api/requests
function showRequestDetails(item) {
    try {
        const modal = document.getElementById('requestDetailModal');
        const titleEl = document.getElementById('requestDetailTitle');
        const metaEl = document.getElementById('requestDetailMeta');
        const bodyEl = document.getElementById('requestDetailBody');
        if (!modal || !titleEl || !metaEl || !bodyEl) return;

        titleEl.textContent = item.title || (item.type ? item.type.toUpperCase() : 'Detalle');
        const metaParts = [];
        if (item.person_name) metaParts.push(item.person_name);
        if (item.from_date) metaParts.push('Desde: ' + item.from_date);
        if (item.to_date) metaParts.push('Hasta: ' + item.to_date);
        if (item.created_at) metaParts.push('Creado: ' + new Date(item.created_at).toLocaleString());
        metaEl.textContent = metaParts.join(' • ');

        // details may already be a JSON string; try to parse and render user-friendly HTML
        let detailsObj = null;
        let detailsStr = '';
        if (item.details) {
            try {
                detailsObj = (typeof item.details === 'string') ? JSON.parse(item.details) : item.details;
                detailsStr = JSON.stringify(detailsObj, null, 2);
            } catch (e) {
                detailsStr = String(item.details);
            }
        }

        // Build HTML content from parsed details when possible
        let html = '';
        const itemId = String(item.id || '');
        const itemType = (item.type || '').toString().toLowerCase();
        const actionBar = `<div style="display:flex; gap:8px; justify-content:flex-end; margin-bottom:12px; flex-wrap:wrap;">
            <button class="btn btn-secondary small-ghost" id="detail-edit-btn" data-id="${itemId}" data-type="${itemType}">Editar</button>
            <button class="btn btn-primary small-ghost" id="detail-report-btn" data-id="${itemId}" data-type="${itemType}">Generar reporte</button>
        </div>`;
        html += actionBar;
        if (detailsObj && typeof detailsObj === 'object') {
            const det = detailsObj;
            html += '<div class="request-details">';
            if (det.order) html += `<div><strong>Orden:</strong> ${escapeHtml(String(det.order))}</div>`;
            const destino = det.destination || det.destino || det.location || det.lugar || null;
            if (destino) html += `<div style="margin-top:6px;"><strong>Destino:</strong> ${escapeHtml(String(destino))}</div>`;
            if (det.leader) {
                const leader = det.leader;
                html += '<div style="margin-top:8px;"><strong>Líder:</strong><ul style="margin:6px 0 0 18px; padding:0;">';
                const leaderName = leader.nombre || leader.name || '';
                const leaderGrado = leader.grado || '';
                if (leaderName || leaderGrado) html += `<li>${escapeHtml((leaderGrado ? (leaderGrado + ' ') : '') + leaderName)}</li>`;
                if (leader.cedula) html += `<li>Cédula: ${escapeHtml(String(leader.cedula))}</li>`;
                html += '</ul></div>';
            }
            if (Array.isArray(det.personnel) && det.personnel.length) {
                html += '<div style="margin-top:8px;"><strong>Personal:</strong><ul style="margin:6px 0 0 18px; padding:0;">';
                det.personnel.forEach(p => {
                    const pname = p.nombre || p.nombres || p.name || '';
                    const pgrado = p.grado || '';
                    const pced = p.cedula || '';
                    const label = `${pgrado ? (pgrado + ' ') : ''}${pname}` + (pced ? (' — ' + pced) : '');
                    html += `<li>${escapeHtml(label)}</li>`;
                });
                html += '</ul></div>';
            }
            if (det.notes || det.note || det.observations) {
                const notes = det.notes || det.note || det.observations;
                html += `<div style="margin-top:8px;"><strong>Notas:</strong><div style="margin-top:6px; white-space:pre-wrap;">${escapeHtml(String(notes))}</div></div>`;
            }
            // include any other small fields that may be useful
            html += '</div>';
        } else {
            html = `<pre style="white-space:pre-wrap; margin:0;">${escapeHtml(detailsStr || '(sin detalles)')}</pre>`;
        }
        bodyEl.innerHTML = html;

        modal.style.display = 'block';
        const detailEditBtn = document.getElementById('detail-edit-btn');
        const detailReportBtn = document.getElementById('detail-report-btn');
        if (detailEditBtn) {
            detailEditBtn.addEventListener('click', () => {
                const id = detailEditBtn.getAttribute('data-id');
                const type = (detailEditBtn.getAttribute('data-type') || '').toString().toLowerCase();
                if (type === 'reposo') window.location.href = '/html/reposo.html?edit_id=' + encodeURIComponent(id);
                else if (type === 'permiso') window.location.href = '/html/permiso.html?edit_id=' + encodeURIComponent(id);
                else if (type === 'comision') window.location.href = '/html/comision.html?edit_id=' + encodeURIComponent(id);
            });
        }
        if (detailReportBtn) {
            detailReportBtn.addEventListener('click', () => {
                const id = detailReportBtn.getAttribute('data-id');
                const type = (detailReportBtn.getAttribute('data-type') || '').toString().toLowerCase();
                if (!id) return;
                sessionStorage.setItem('pdf_preview_source', type === 'comision' ? 'comision' : 'permiso');
                sessionStorage.setItem('pdf_preview_id', String(id));
                sessionStorage.setItem('pdf_export_filename', type === 'comision' ? 'reporte_comision_' + String(id) + '.pdf' : 'reporte_permiso_' + String(id) + '.pdf');
                window.location.href = '/html/pdf-preview.html';
            });
        }
        // wire close buttons
        const hideModal = () => {
            modal.style.display = 'none';
            window.removeEventListener('click', onWindowClick);
        };
        [
            document.getElementById('closeRequestDetail'),
            document.getElementById('closeRequestDetailBtn')
        ].filter(Boolean).forEach(btn => { btn.onclick = hideModal; });
        // close when clicking outside modal content
        const onWindowClick = (ev) => {
            if (ev.target === modal) hideModal();
        };
        window.addEventListener('click', onWindowClick);
    } catch (e) { console.warn('showRequestDetails failed', e); }
}

// Generate permits PDF report (basic report builder + preview)
async function generatePermitsReport(opts = {}) {
    // Prefer server-side report rendering (template-backed)
    const limit = opts.limit || 200;
    const preview = !!opts.preview;
    const requestType = opts.requestType || 'permiso';
    try {
        if (preview) {
            const resp = await fetch((window.API_BASE_URL || '/api') + '/reports/permisos', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ limit: limit, preview: true })
            }).then(r => r.ok ? r.json() : null);
            if (resp && resp.html) {
                sessionStorage.setItem('pdf_export_html', resp.html);
                sessionStorage.setItem('pdf_export_filename', 'reporte_permisos_' + (new Date().toISOString().slice(0,10)) + '.pdf');
                window.location.href = '/html/pdf-preview.html';
                return;
            }
        } else {
            const resp = await fetch((window.API_BASE_URL || '/api') + '/reports/permisos', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ limit: limit, preview: false, activeOnly: opts.activeOnly === false ? false : true, requestType: requestType })
            });
            if (!resp.ok) throw new Error('Server error while generating permits/reposos report');
            const ct = (resp.headers.get('content-type') || '').toLowerCase();
            if (ct.indexOf('application/pdf') !== -1) {
                const blob = await resp.blob();
                const url = URL.createObjectURL(blob);
                window.open(url, '_blank');
                return;
            }
            const result = await resp.json().catch(() => null);
            if (result && result.html) {
                sessionStorage.setItem('pdf_export_html', result.html);
                sessionStorage.setItem('pdf_export_filename', 'reporte_' + requestType + '_' + new Date().toISOString().slice(0, 10) + '.pdf');
                window.location.href = '/html/pdf-preview.html';
                return;
            }
            throw new Error('Respuesta de reporte no reconocida');
        }
    } catch (e) {
        console.warn('Server-side permits report failed, falling back to client-side', e);
        throw e;
    }
}
    
// Periodically refresh active sets and pending count (updates quick stat cards)
async function refreshActiveAndPendingCounts(intervalMs = 30000) {
    async function doRefresh() {
        try {
            const api = (window.API_BASE_URL || '/api');
            // Prefer single counts endpoint for active counts
            const activeResp = await fetch(api + '/requests/active_counts', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : null).catch(() => null);
            if (activeResp && activeResp.success) {
                const initialCommEl = document.getElementById('initial-commission-count');
                if (initialCommEl) initialCommEl.textContent = String(activeResp.commissions || 0);
                const initialPermEl = document.getElementById('initial-permit-count');
                // prefer permisos_union if provided, otherwise fallback to sum
                const permUnion = (typeof activeResp.permisos_union === 'number') ? activeResp.permisos_union : ((activeResp.permisos || 0) + (activeResp.reposos || 0));
                if (initialPermEl) initialPermEl.textContent = String(permUnion || 0);

                const repEl = document.getElementById('reposo-count'); if (repEl) repEl.textContent = String(activeResp.reposos || 0);
            } else {
                // Fallback: previous behavior (fetch each type)
                const [comResp, permResp, repResp] = await Promise.all([
                    fetch(api + '/requests?type=comision&limit=500', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : []).catch(() => []),
                    fetch(api + '/requests?type=permiso&limit=500', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : []).catch(() => []),
                    fetch(api + '/requests?type=reposo&limit=500', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : []).catch(() => [])
                ]);
                const all = [].concat(Array.isArray(comResp) ? comResp : []).concat(Array.isArray(permResp) ? permResp : []).concat(Array.isArray(repResp) ? repResp : []);
                window.__recentRequests = all;

                const now = new Date();
                const activeCommissionCedulas = new Set();
                const activePermitCedulas = new Set();
                const activeReposoCedulas = new Set();
                const pending = [];
                all.forEach(it => {
                    try {
                        const from = it.from_date ? new Date(it.from_date) : null;
                        const to = it.to_date ? new Date(it.to_date) : null;
                        const t = (it.type || '').toString().toLowerCase();
                        const isActive = from && to && from <= now && now <= to;
                        if (isActive) {
                            try {
                                let details = it.details || {};
                                if (typeof details === 'string') details = JSON.parse(details);
                                const targetSet = (t === 'comision') ? activeCommissionCedulas : (t === 'permiso' ? activePermitCedulas : (t === 'reposo' ? activeReposoCedulas : null));
                                if (targetSet) {
                                    if (details && Array.isArray(details.personnel)) {
                                        details.personnel.forEach(p => {
                                            if (!p) return;
                                            if (p.cedula) targetSet.add(String(p.cedula).replace(/\D+/g,''));
                                            else if (p.id) targetSet.add('id:'+String(p.id));
                                            else if (p.ced) targetSet.add(String(p.ced).replace(/\D+/g,''));
                                            else if (p.nombre || p.nombres || p.name) targetSet.add('name:'+((p.nombre||p.nombres||p.name||'').trim()));
                                        });
                                    }
                                    if (details && details.leader) {
                                        const L = details.leader;
                                        if (L.cedula) targetSet.add(String(L.cedula).replace(/\D+/g,''));
                                        else if (L.id) targetSet.add('id:'+String(L.id));
                                        else if (L.ced) targetSet.add(String(L.ced).replace(/\D+/g,''));
                                        else if (L.nombre || L.name) targetSet.add('name:'+((L.nombre||L.name||'').trim()));
                                    }
                                    // fallback to top-level person_id field on the request
                                    if (it.person_id) targetSet.add('personid:'+String(it.person_id));
                                }
                            } catch(e) {}
                        }
                        if (from && from > now) pending.push(it);
                    } catch(e){}
                });

                // Update counts: commissions = only active commission personnel; permisos = active permiso + active reposo
                const initialCommEl = document.getElementById('initial-commission-count');
                if (initialCommEl) initialCommEl.textContent = String(activeCommissionCedulas.size || 0);
                const initialPermEl = document.getElementById('initial-permit-count');
                const unionPerm = new Set(Array.from(activePermitCedulas).concat(Array.from(activeReposoCedulas)));
                if (initialPermEl) initialPermEl.textContent = String(unionPerm.size || 0);

                const pendingEl = document.getElementById('initial-pending-count');
                if (pendingEl) pendingEl.textContent = String(pending.length || 0);

                // cache scheduled requests for quick view button
                window.__scheduledRequests = pending;
            }

            // Still fetch all recent requests for scheduled/pending details (kept separate so active counts are fast)
            try {
                const pendingResp = await fetch(api + '/requests?limit=500', { credentials: 'same-origin' }).then(r => r.ok ? r.json() : []).catch(() => []);
                window.__recentRequests = Array.isArray(pendingResp) ? pendingResp : [];
                const now = new Date();
                const pending = (window.__recentRequests || []).filter(it => {
                    try {
                        const from = it.from_date ? new Date(it.from_date) : null;
                        return from && from > now;
                    } catch(e) { return false; }
                });
                const pendingEl = document.getElementById('initial-pending-count');
                if (pendingEl) pendingEl.textContent = String(pending.length || 0);
                window.__scheduledRequests = pending;
            } catch(e) { /* ignore pending refresh errors */ }
        } catch (e) {
            console.warn('refreshActiveAndPendingCounts failed', e);
        }
    }

    // initial run
    await doRefresh();
    // periodic
    setInterval(doRefresh, intervalMs);
}

function initializeScheduledRequests() {
    const btn = document.getElementById('viewScheduledBtn');
    if (btn) {
        btn.addEventListener('click', async () => {
            try {
                // ensure we have up-to-date scheduled list
                if (!window.__scheduledRequests) await refreshActiveAndPendingCounts(60000);
                const scheduled = window.__scheduledRequests || [];
                // Build modal
                const modal = document.createElement('div');
                modal.className = 'modal';
                modal.style.display = 'block';
                modal.style.zIndex = 999999;
                const content = document.createElement('div');
                content.className = 'modal-content';
                content.style.maxWidth = '800px';
                let inner = '<header style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;"><h3>Solicitudes Programadas</h3><button id="closeScheduledModal" class="btn btn-ghost">Cerrar</button></header>';
                if (!scheduled.length) inner += '<div style="padding:12px;">No hay solicitudes programadas.</div>';
                else {
                    inner += '<div style="max-height:60vh; overflow:auto; padding:8px;">';
                    inner += '<ul style="list-style:none; margin:0; padding:0;">';
                    scheduled.forEach(it => {
                        let date = it.from_date || it.created_at || '';
                        let title = it.title || (it.type || '') + ' #' + (it.id||'');
                        inner += `<li style="padding:8px; border-bottom:1px solid #eee; cursor:pointer;" data-id="${it.id}"><div style="font-weight:600;">${escapeHtml(title)}</div><div style="font-size:12px; color:#666;">${escapeHtml(String(date))}</div></li>`;
                    });
                    inner += '</ul></div>';
                }
                content.innerHTML = inner;
                modal.appendChild(content);
                document.body.appendChild(modal);

                document.getElementById('closeScheduledModal').addEventListener('click', () => { modal.remove(); });

                // clicking an item will open the detail modal if available
                content.querySelectorAll('li[data-id]').forEach(li => {
                    li.addEventListener('click', () => {
                        const id = li.getAttribute('data-id');
                        const item = (window.__scheduledRequests || []).find(x => String(x.id) === String(id));
                        if (item) {
                            // show simple alert with details for now
                            const details = (typeof item.details === 'string') ? (()=>{ try{ return JSON.parse(item.details);}catch(e){return item.details||{}}})() : (item.details||{});
                            let txt = `${item.type || ''} - ${item.title || ''}\nDesde: ${item.from_date || ''}  Hasta: ${item.to_date || ''}\n`;
                            if (details && details.leader) txt += `Solicitante: ${(details.leader.nombre||details.leader.name||'')}`;
                            alert(txt);
                        }
                    });
                });
            } catch (e) { console.error('Could not show scheduled list', e); }
        });
    }

    // start background refresh
    try { refreshActiveAndPendingCounts(30000); } catch(e){}
}

document.addEventListener('DOMContentLoaded', () => {
    initializePage();
});