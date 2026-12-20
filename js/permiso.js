function initializePage() {
  const api = window.SmartAccessApi;
  const search = document.getElementById('personSearchPerm');
  const params = new URLSearchParams(window.location.search);
  const editId = params.get('edit_id');
  let isEdit = false;

  const picker = window.SmartAccessPersonnel.createPicker({
    search: 'personSearchPerm',
    dropdown: 'personDropdownPerm',
    options: 'personOptionsPerm',
    onSelect: person => {
      document.getElementById('cedula').value = String(person.cedula || '').replace(/\D/g, '');
      document.getElementById('grado').value = person.grado || '';
      document.getElementById('personVerified').value = '0';
      document.getElementById('person_id').value = person.id || '';
    }
  });
  async function prefill() {
    if (!editId) return;
    try {
      const response = await api.sessionFetch(`/requests/${encodeURIComponent(editId)}`);
      const data = await response.json();
      const details = typeof data.details === 'string' ? JSON.parse(data.details || '{}') : data.details || {};
      isEdit = true;
      document.getElementById('grado').value = details.grado || '';
      search.value = details.nombre || '';
      document.getElementById('cedula').value = String(details.cedula || '').replace(/\D/g, '');
      document.getElementById('destination').value = details.destination || '';
      document.getElementById('reason').value = details.reason || '';
      document.getElementById('observaciones').value = details.observaciones || '';
      document.getElementById('departure').value = data.from_date || '';
      document.getElementById('arrival').value = data.to_date || '';
      document.getElementById('person_id').value = data.person_id || '';
    } catch (error) { console.warn('Failed to load request for edit', error); }
  }
  document.getElementById('verifyPersonBtn').addEventListener('click', async () => {
    const cedula = document.getElementById('cedula').value.trim();
    if (!cedula || !window.FaceVerify || typeof window.FaceVerify.verifyLeader !== 'function') return showToast('Ingrese la cédula y asegúrese de que la verificación esté disponible.', 'error');
    const ok = await window.FaceVerify.verifyLeader(cedula, { grado: document.getElementById('grado').value, nombre: search.value, allowRegister: true, allowRegisterAlt: true });
    document.getElementById('personVerified').value = ok ? '1' : '0';
    showToast(ok ? 'Verificación exitosa' : 'Verificación fallida o cancelada', ok ? 'success' : 'error');
  });

  document.getElementById('permisoForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (document.getElementById('personVerified').value !== '1') return showToast('Por favor verifique biométricamente al solicitante antes de enviar la solicitud', 'error');
    const name = search.value.trim();
    const reason = document.getElementById('reason').value;
    const details = { grado: document.getElementById('grado').value.trim(), nombre: name, cedula: document.getElementById('cedula').value.trim(), destination: document.getElementById('destination').value.trim(), reason, observaciones: document.getElementById('observaciones').value.trim() };
    const payload = { person_id: Number(document.getElementById('person_id').value) || null, type: 'permiso', title: `Permiso: ${name} (${reason})`, details: JSON.stringify(details), from_date: document.getElementById('departure').value || null, to_date: document.getElementById('arrival').value || null };
    try {
      const response = await api.sessionFetch(`/requests${isEdit ? `/${encodeURIComponent(editId)}` : ''}`, { method: isEdit ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!result.success) return showToast(`Error al guardar: ${result.error || 'Error desconocido'}`, 'error');
      showToast('Permiso registrado en el historial.', 'success');
      setTimeout(() => { window.location.href = '/html/dashboard.html'; }, 1000);
    } catch (error) { showToast('Error de red al guardar el permiso', 'error'); }
  });
  Promise.all([picker.load(), prefill()]);
}

document.addEventListener('DOMContentLoaded', () => {
  initializePage();
});
