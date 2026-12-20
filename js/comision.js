function initializePage() {
  const api = window.API_BASE_URL || '/api';
  const form = document.getElementById('comisionForm');
  const table = document.getElementById('personalTable');
  const search = document.getElementById('personSearch');
  const dropdown = document.getElementById('personDropdown');
  const people = new Map();
  let allPeople = [];
  let existingCommissions = [];
  const params = new URLSearchParams(window.location.search);
  const editId = params.get('edit_id');
  let isEdit = false;

  const toast = window.showToast;

  function displayPerson(person) {
    return `${(person.grado || '').trim()} ${(person.nombres || '').trim()} ${(person.apellidos || '').trim()} - ${person.cedula || ''}`.replace(/\s+/g, ' ').trim();
  }

  function rangesOverlap(aFrom, aTo, bFrom, bTo) {
    const dates = [aFrom, aTo, bFrom, bTo].map(value => new Date(value));
    if (dates.some(date => Number.isNaN(date.getTime()))) return false;
    return dates[0] <= dates[3] && dates[2] <= dates[1];
  }

  function hasConflict(cedula, from, to) {
    const normalized = String(cedula || '').replace(/\D+/g, '');
    return existingCommissions.some(item => {
      const details = item.details || {};
      if (!rangesOverlap(from, to, item.from_date, item.to_date)) return false;
      const assigned = [details.leader, ...(Array.isArray(details.personnel) ? details.personnel : [])];
      return assigned.some(person => String(person && person.cedula || '').replace(/\D+/g, '') === normalized);
    });
  }

  function renderDropdown(list) {
    dropdown.innerHTML = '';
    dropdown.style.display = list.length ? 'block' : 'none';
    dropdown.setAttribute('aria-hidden', String(!list.length));
    list.forEach(person => {
      const key = displayPerson(person);
      people.set(key, person);
      const option = document.createElement('div');
      option.className = 'person-option';
      option.dataset.key = key;
      option.textContent = key;
      dropdown.appendChild(option);
    });
  }

  function addPerson(person) {
    const body = table.querySelector('tbody');
    if ([...body.rows].some(row => row.cells[2].textContent.trim() === String(person.cedula || '').trim())) return toast('La persona ya fue añadida', 'error');
    const from = document.getElementById('departure').value;
    const to = document.getElementById('arrival').value;
    if (from && to && hasConflict(person.cedula, from, to)) return toast('No se puede añadir: conflicto de fechas con otra comisión', 'error');
    const row = body.insertRow();
    [person.grado, `${person.nombres || ''} ${person.apellidos || ''}`.trim(), person.cedula || ''].forEach(value => { const cell = row.insertCell(); cell.textContent = value; });
    const actions = row.insertCell();
    actions.className = 'row-actions';
    actions.innerHTML = '<span class="icon-btn danger" role="button" tabindex="0" aria-label="Eliminar" title="Eliminar"><i class="fa-solid fa-trash"></i></span>';
    document.getElementById('involved-count').textContent = body.rows.length;
  }

  async function loadPeople() {
    const categories = ['oficiales-superiores', 'oficiales-subalternos', 'tropa-profesional', 'tropa-alistada'];
    const lists = await Promise.all(categories.map(category => fetch(`${api}/personal/category/${encodeURIComponent(category)}/raw`, { credentials: 'same-origin' }).then(response => response.json()).catch(() => [])));
    allPeople = lists.flat();
    document.getElementById('personOptions').innerHTML = allPeople.map(person => `<option value="${displayPerson(person)}"></option>`).join('');
    allPeople.forEach(person => people.set(displayPerson(person), person));
  }

  async function loadLeaders() {
    const categories = ['oficiales-superiores', 'oficiales-subalternos'];
    const lists = await Promise.all(categories.map(category => fetch(`${api}/personal/category/${category}/raw`, { credentials: 'same-origin' }).then(response => response.json()).catch(() => [])));
    const select = document.getElementById('leaderSelect');
    const seen = new Set();
    lists.flat().forEach(person => {
      const key = `${person.cedula || ''}|${person.nombres || ''}|${person.apellidos || ''}`;
      if (seen.has(key)) return;
      seen.add(key);
      const option = new Option(displayPerson(person), person.cedula || displayPerson(person));
      option.dataset.cedula = person.cedula || '';
      option.dataset.grado = person.grado || '';
      option.dataset.nombre = `${person.nombres || ''} ${person.apellidos || ''}`.trim();
      select.appendChild(option);
    });
  }

  async function loadExisting() {
    try {
      const response = await fetch(`${api}/requests?type=comision&limit=200`, { credentials: 'same-origin' });
      existingCommissions = await response.json();
      existingCommissions = Array.isArray(existingCommissions) ? existingCommissions.map(item => ({ ...item, details: typeof item.details === 'string' ? JSON.parse(item.details || '{}') : item.details || {} })) : [];
    } catch (error) { existingCommissions = []; }
  }

  async function prefill() {
    if (!editId) {
      fetch(`${api}/requests/next-commission-order`, { credentials: 'same-origin' }).then(response => response.json()).then(data => { if (data.order) document.getElementById('orden').value = data.order; }).catch(() => {});
      return;
    }
    try {
      const response = await fetch(`${api}/requests/${encodeURIComponent(editId)}`, { credentials: 'same-origin' });
      const data = await response.json();
      const details = typeof data.details === 'string' ? JSON.parse(data.details || '{}') : data.details || {};
      isEdit = true;
      document.getElementById('orden').value = details.order || document.getElementById('orden').value;
      document.getElementById('destination').value = details.destination || '';
      document.getElementById('observaciones').value = details.observaciones || '';
      document.getElementById('departure').value = data.from_date || '';
      document.getElementById('arrival').value = data.to_date || '';
      if (details.leader) {
        document.getElementById('leaderSelect').value = 'other';
        document.getElementById('liderNombre').value = details.leader.nombre || details.leader.name || '';
        document.getElementById('liderGrado').value = details.leader.grado || '';
        document.getElementById('liderCedula').value = details.leader.cedula || '';
      }
      (details.personnel || []).forEach(person => addPerson({ grado: person.grado, nombres: person.nombre, cedula: person.cedula }));
    } catch (error) { console.warn('Failed to load commission for edit', error); }
  }

  const updateMonths = () => {
    const from = new Date(document.getElementById('departure').value);
    const to = new Date(document.getElementById('arrival').value);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return document.getElementById('durationMonths').value = '';
    let months = (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth();
    if (to.getDate() < from.getDate()) months -= 1;
    document.getElementById('durationMonths').value = Math.max(0, months);
  };
  document.getElementById('departure').addEventListener('change', updateMonths);
  document.getElementById('arrival').addEventListener('change', updateMonths);

  search.addEventListener('input', () => {
    const query = search.value.toLowerCase().trim();
    renderDropdown(allPeople.filter(person => displayPerson(person).toLowerCase().includes(query)).slice(0, 100));
  });
  dropdown.addEventListener('click', event => {
    const option = event.target.closest('.person-option');
    if (option) { search.value = option.dataset.key; dropdown.style.display = 'none'; }
  });
  document.getElementById('addToList').addEventListener('click', () => { const person = people.get(search.value.trim()); if (!person) return toast('Seleccione una persona de la lista desplegable.', 'error'); addPerson(person); search.value = ''; });
  table.addEventListener('click', event => { const button = event.target.closest('.danger'); if (button) { button.closest('tr').remove(); document.getElementById('involved-count').textContent = table.querySelector('tbody').rows.length; } });

  const leaderSelect = document.getElementById('leaderSelect');
  leaderSelect.addEventListener('change', () => {
    const other = leaderSelect.value === 'other';
    ['liderNombre', 'liderGrado', 'liderCedula'].forEach(id => { document.getElementById(id).readOnly = !other; });
    if (!other && leaderSelect.value) {
      const option = leaderSelect.options[leaderSelect.selectedIndex];
      document.getElementById('liderNombre').value = option.dataset.nombre || '';
      document.getElementById('liderGrado').value = option.dataset.grado || '';
      document.getElementById('liderCedula').value = option.dataset.cedula || '';
    }
  });

  document.getElementById('verifyLeaderBtn').addEventListener('click', async () => {
    const cedula = document.getElementById('liderCedula').value.trim();
    if (!cedula || !window.FaceVerify || typeof window.FaceVerify.verifyLeader !== 'function') return toast('Ingrese la cédula y asegúrese de que la verificación esté disponible.', 'error');
    const result = await window.FaceVerify.verifyLeader(cedula, { grado: document.getElementById('liderGrado').value, nombre: document.getElementById('liderNombre').value, allowRegister: true, allowRegisterAlt: true });
    if (result) { document.getElementById('leaderVerified').value = '1'; toast('Verificación biométrica completada', 'success'); } else toast('Verificación fallida o cancelada', 'error');
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (document.getElementById('leaderVerified').value !== '1') return toast('Por favor verifique biométricamente al líder antes de enviar la solicitud', 'error');
    const personnel = [...table.querySelector('tbody').rows].map(row => ({ grado: row.cells[0].textContent.trim(), nombre: row.cells[1].textContent.trim(), cedula: row.cells[2].textContent.trim() }));
    const destination = document.getElementById('destination').value.trim();
    const details = { order: document.getElementById('orden').value, leader: { grado: document.getElementById('liderGrado').value, nombre: document.getElementById('liderNombre').value, cedula: document.getElementById('liderCedula').value, verified: true }, personnel, destination, observaciones: document.getElementById('observaciones').value.trim() };
    const payload = { type: 'comision', title: `Comisión: ${destination}`, details: JSON.stringify(details), from_date: document.getElementById('departure').value || null, to_date: document.getElementById('arrival').value || null };
    try {
      const response = await fetch(`${api}/requests${isEdit ? `/${encodeURIComponent(editId)}` : ''}`, { method: isEdit ? 'PUT' : 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!result.success) return toast(`Error al guardar: ${result.error || 'Error desconocido'}`, 'error');
      toast('Comisión registrada en el historial.', 'success');
      setTimeout(() => { window.location.href = '/html/dashboard.html'; }, 800);
    } catch (error) { toast('Error de red al guardar la comisión', 'error'); }
  });

  Promise.all([loadPeople(), loadLeaders(), loadExisting(), prefill()]);
}

document.addEventListener('DOMContentLoaded', () => {
  initializePage();
});
