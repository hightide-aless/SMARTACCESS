let bodyEl;
let refreshBtn;
function initializePage() {
  bodyEl = document.getElementById('deletedPersonalBody');
  refreshBtn = document.getElementById('refreshBtn');

function getPersonName(person) {
  const first = person?.nombres || person?.nombre || person?.first_name || '';
  const last = person?.apellidos || person?.apellido || person?.last_name || '';
  const full = [first, last].filter(Boolean).join(' ');
  return full || 'Sin nombre';
}

function getPersonValue(person, keys) {
  for (const key of keys) {
    if (person && person[key] !== undefined && person[key] !== null && String(person[key]).trim() !== '') {
      return person[key];
    }
  }
  return '—';
}

function formatDate(value) {
  return window.SmartAccessApi.formatDate(value, 'es-VE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function renderRows(rows) {
  if (!rows || rows.length === 0) {
    bodyEl.innerHTML = '<tr><td colspan="8" class="empty-state">No hay registros en reserva activa.</td></tr>';
    return;
  }

  bodyEl.innerHTML = rows.map((row, index) => {
    const person = row.person || {};
    const nombre = getPersonName(person);
    const grado = getPersonValue(person, ['grado', 'rank', 'titulo']);
    const cedula = getPersonValue(person, ['cedula', 'id_number']);
    const direccion = getPersonValue(person, ['direccion', 'address']);
    const deletedAt = row.deleted_at || row.deletedAt;
    const expiresAt = row.expires_at || row.expiresAt;
    const isExpired = expiresAt && new Date(expiresAt).getTime() < Date.now();

    return `
      <tr>
        <td>${index + 1}</td>
        <td>${nombre}</td>
        <td>${grado}</td>
        <td>${cedula}</td>
        <td>${direccion}</td>
        <td>${formatDate(deletedAt)}</td>
        <td>${formatDate(expiresAt)}</td>
        <td><span class="badge">${isExpired ? 'Expirado' : 'Activo'}</span></td>
      </tr>
    `;
  }).join('');
}

async function loadDeletedPersonnel() {
  try {
    const response = await fetch('/api/deleted-personal', { headers: { 'Accept': 'application/json' } });
    if (!response.ok) {
      throw new Error('No se pudo cargar la reserva activa');
    }
    const data = await response.json();
    renderRows(Array.isArray(data) ? data : []);
  } catch (error) {
    console.error(error);
    bodyEl.innerHTML = '<tr><td colspan="8" class="empty-state">Error al cargar la reserva activa.</td></tr>';
  }
}

refreshBtn.addEventListener('click', loadDeletedPersonnel);
loadDeletedPersonnel();
}

document.addEventListener('DOMContentLoaded', () => {
  initializePage();
});
