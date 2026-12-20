function initializePage() {
    const params = new URLSearchParams(window.location.search);
    const type = params.get('type') || 'comision';
    const titleMap = {
        comision: { title: 'Asignaciones / Viajes', subtitle: 'Listado completo de asignaciones y viajes' },
        permiso: { title: 'Solicitudes de Permiso', subtitle: 'Listado completo de solicitudes de permiso' },
        reposo: { title: 'Solicitudes de Reposo', subtitle: 'Listado completo de solicitudes de reposo' }
    };
    const selected = titleMap[type] || titleMap.comision;
    document.getElementById('requestsListTitle').textContent = selected.title;
    document.getElementById('requestsListSubtitle').textContent = selected.subtitle;
    const tabs = document.getElementById('historyTabs');
    Object.entries({ comision: 'Asignaciones / Viajes', permiso: 'Permisos', reposo: 'Reposos' }).forEach(([key, label]) => {
        const link = document.createElement('a');
        link.href = `/html/requests-list.html?type=${key}`;
        link.textContent = label;
        link.className = 'btn ' + (key === type ? 'btn-primary' : 'btn-secondary') + ' small-btn';
        tabs.appendChild(link);
    });

    function getStatusForCommission(it) {
        const now = new Date();
        const from = it.from_date ? new Date(it.from_date) : null;
        const to = it.to_date ? new Date(it.to_date) : null;
        if (from && now < from) return { label: 'Pendiente', className: 'yellow' };
        if (from && to && now >= from && now <= to) return { label: 'En Curso', className: 'blue' };
        return { label: 'Completado', className: 'green' };
    }

    function getStatusBadge(it) {
        if ((it.type || '').toString().toLowerCase() === 'comision') {
            const status = getStatusForCommission(it);
            return `<button class="status-pill-btn" type="button" data-id="${it.id}" data-type="comision"><span class="badge small ${status.className}">${status.label}</span></button>`;
        }
        const stateLabel = (it.status || 'Pendiente').toString();
        return `<button class="status-pill-btn" type="button" data-id="${it.id}" data-type="${it.type}"><span class="badge small blue">${stateLabel}</span></button>`;
    }

    function openDrawer(item) {
        const drawer = document.getElementById('detailDrawer');
        const titleEl = document.getElementById('detailDrawerTitle');
        const bodyEl = document.getElementById('detailDrawerBody');
        if (!drawer || !titleEl || !bodyEl) return;
        let details = item.details;
        if (typeof details === 'string') {
            try { details = JSON.parse(details); } catch (e) { details = {}; }
        }
        const itemType = (item.type || type).toString().toLowerCase();
        titleEl.textContent = item.title || (itemType === 'comision' ? 'Detalle de asignación / viaje' : 'Detalle de Solicitud');
        const rows = [];
        if (item.person_name) rows.push(`<div class="detail-row"><strong>Solicitante</strong><div>${item.person_name}</div></div>`);
        if (item.from_date) rows.push(`<div class="detail-row"><strong>Desde</strong><div>${new Date(item.from_date).toLocaleDateString()}</div></div>`);
        if (item.to_date) rows.push(`<div class="detail-row"><strong>Hasta</strong><div>${new Date(item.to_date).toLocaleDateString()}</div></div>`);
        if (details && details.order) rows.push(`<div class="detail-row"><strong>Orden de servicio</strong><div>${details.order}</div></div>`);
        if (details && details.destination) rows.push(`<div class="detail-row"><strong>Destino</strong><div>${details.destination}</div></div>`);
        if (details && details.reason) rows.push(`<div class="detail-row"><strong>Motivo</strong><div>${details.reason}</div></div>`);
        if (details && details.observaciones) rows.push(`<div class="detail-row"><strong>Observaciones</strong><div>${details.observaciones}</div></div>`);
        bodyEl.innerHTML = rows.length ? rows.join('') : '<div class="detail-row">No hay detalles disponibles.</div>';
        drawer.classList.add('open');
        drawer.setAttribute('aria-hidden', 'false');
    }

    function closeDrawer() {
        const drawer = document.getElementById('detailDrawer');
        if (!drawer) return;
        drawer.classList.remove('open');
        drawer.setAttribute('aria-hidden', 'true');
    }

    document.getElementById('detailDrawerClose').addEventListener('click', closeDrawer);
    document.addEventListener('click', (event) => {
        const drawer = document.getElementById('detailDrawer');
        if (!drawer || !drawer.classList.contains('open')) return;
        if (event.target === drawer) closeDrawer();
    });

    async function loadRequests() {
        const api = window.API_BASE_URL || '/api';
        const url = `${api}/requests?type=${encodeURIComponent(type)}&limit=5000`;
        const res = await fetch(url, { credentials: 'same-origin' });
        const items = res.ok ? await res.json() : [];
        const body = document.getElementById('requestsListBody');
        if (!Array.isArray(items) || !items.length) {
            body.innerHTML = '<tr><td colspan="5" style="text-align:center;">No hay solicitudes para mostrar.</td></tr>';
            return;
        }

        const rows = items.sort((a, b) => {
            const da = new Date(a.created_at || a.from_date || 0);
            const db = new Date(b.created_at || b.from_date || 0);
            return db - da;
        }).map((it) => {
            let details = it.details;
            if (typeof details === 'string') {
                try { details = JSON.parse(details); } catch (e) { details = {}; }
            }
            const date = (it.created_at || it.from_date || '').toString();
            const dateLabel = date ? new Date(date).toLocaleDateString() : '';
            let solicitante = it.person_name || '';
            if (!solicitante && details) {
                if (details.nombre) solicitante = details.nombre;
                else if (details.leader) solicitante = `${details.leader.nombres || ''} ${details.leader.apellidos || ''}`.trim();
            }
            const destination = details && (details.destination || details.destino || details.location || details.lugar || details.reason || '');
            const itemType = (it.type || '').toString().toLowerCase();
            const typeLabel = itemType === 'reposo' ? 'Reposo' : (itemType === 'permiso' ? 'Permiso' : 'Asignación / Viaje');
            const order = itemType === 'comision' && details && details.order ? details.order : '—';
            const badge = getStatusBadge(it);
            return `<tr data-id="${it.id}"><td>${dateLabel}</td><td>${order}</td><td>${typeLabel}</td><td>${destination ? destination : '—'}</td><td>${badge}</td></tr>`;
        }).join('');

        body.innerHTML = rows;
        body.querySelectorAll('.status-pill-btn').forEach((btn) => {
            btn.addEventListener('click', (event) => {
                event.stopPropagation();
                const id = btn.getAttribute('data-id');
                const item = items.find((entry) => String(entry.id) === String(id));
                if (item) openDrawer(item);
            });
        });
    }

    loadRequests().catch(() => {
        document.getElementById('requestsListBody').innerHTML = '<tr><td colspan="5" style="text-align:center;">No se pudieron cargar las solicitudes.</td></tr>';
    });
}

document.addEventListener('DOMContentLoaded', () => {
    initializePage();
});
