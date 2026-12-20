function initializePage() {
  const api = window.SmartAccessApi;
  const search = document.getElementById('personSearchRepos');
  const params = new URLSearchParams(window.location.search);
  const editId = params.get('edit_id');
  let isEdit = false;

  const toast = window.showToast;
  const picker = window.SmartAccessPersonnel.createPicker({
    search: 'personSearchRepos',
    dropdown: 'personDropdownRepos',
    options: 'personOptionsRepos',
    onSelect: person => {
      document.getElementById('cedula').value = String(person.cedula || '').replace(/\D/g, '');
      document.getElementById('grado').value = person.grado || '';
      document.getElementById('person_id_reposo').value = person.id || '';
      document.getElementById('personVerifiedRepos').value = '0';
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
      document.getElementById('reposoType').value = details.tipo_reposo || '';
      document.getElementById('reason').value = details.observaciones || '';
      document.getElementById('departure').value = data.from_date || '';
      document.getElementById('arrival').value = data.to_date || '';
      document.getElementById('person_id_reposo').value = data.person_id || '';
    } catch (error) { console.warn('Failed to load reposo for edit', error); }
  }
  document.getElementById('verifyPersonReposBtn').addEventListener('click', async () => {
    const cedula = document.getElementById('cedula').value.trim();
    if (!cedula || !window.FaceVerify || typeof window.FaceVerify.verifyLeader !== 'function') return toast('Ingrese la cédula y asegúrese de que la verificación esté disponible.', 'error');
    const ok = await window.FaceVerify.verifyLeader(cedula, { grado: document.getElementById('grado').value, nombre: search.value, allowRegister: true, allowRegisterAlt: true });
    document.getElementById('personVerifiedRepos').value = ok ? '1' : '0';
    toast(ok ? 'Verificación exitosa' : 'Verificación fallida o cancelada', ok ? 'success' : 'error');
  });

  document.getElementById('reposoForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (document.getElementById('personVerifiedRepos').value !== '1') return toast('Por favor verifique biométricamente al solicitante antes de enviar la solicitud');
    const name = search.value.trim(); const reposoType = document.getElementById('reposoType').value.trim();
    if (!reposoType) return toast('Seleccione el tipo de reposo');
    const details = { grado: document.getElementById('grado').value.trim(), nombre: name, cedula: document.getElementById('cedula').value.trim(), tipo_reposo: reposoType, observaciones: document.getElementById('reason').value.trim() };
    const payload = { person_id: Number(document.getElementById('person_id_reposo').value) || null, type: 'reposo', title: `Reposo (${reposoType}): ${name}`, details: JSON.stringify(details), from_date: document.getElementById('departure').value || null, to_date: document.getElementById('arrival').value || null };
    try {
      const response = await api.sessionFetch(`/requests${isEdit ? `/${encodeURIComponent(editId)}` : ''}`, { method: isEdit ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const result = await response.json();
      if (!result.success) return toast(`Error al guardar: ${result.error || 'Error desconocido'}`, 'error');
      toast('Reposo registrado en el historial', 'success'); setTimeout(() => { window.location.href = '/html/dashboard.html'; }, 900);
    } catch (error) { toast('Error de red al guardar el reposo', 'error'); }
  });
  Promise.all([picker.load(), prefill()]);
}

document.addEventListener('DOMContentLoaded', () => {
  initializePage();
});
