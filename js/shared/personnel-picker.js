(function (window) {
  const defaultCategories = ['oficiales-superiores', 'oficiales-subalternos', 'tropa-profesional', 'tropa-alistada'];

  function displayPerson(person) {
    return `${person.grado || ''} ${person.nombres || ''} ${person.apellidos || ''} - ${person.cedula || ''}`.replace(/\s+/g, ' ').trim();
  }

  async function loadPersonnel(categories = defaultCategories) {
    const api = window.SmartAccessApi;
    const lists = await Promise.all(categories.map(category =>
      api.sessionFetch(`/personal/category/${encodeURIComponent(category)}/raw`)
        .then(response => response.json())
        .catch(() => [])
    ));
    return lists.flat();
  }

  function createPicker({ search, dropdown, options, onSelect, categories } = {}) {
    const people = new Map();
    const searchEl = typeof search === 'string' ? document.getElementById(search) : search;
    const dropdownEl = typeof dropdown === 'string' ? document.getElementById(dropdown) : dropdown;
    const optionsEl = typeof options === 'string' ? document.getElementById(options) : options;

    function render(list) {
      dropdownEl.innerHTML = '';
      list.forEach(person => {
        const key = displayPerson(person);
        people.set(key, person);
        const item = document.createElement('div');
        item.className = 'person-option';
        item.dataset.key = key;
        item.textContent = key;
        dropdownEl.appendChild(item);
      });
      dropdownEl.style.display = list.length ? 'block' : 'none';
      dropdownEl.setAttribute('aria-hidden', String(!list.length));
    }

    async function load() {
      const list = await loadPersonnel(categories);
      list.forEach(person => people.set(displayPerson(person), person));
      if (optionsEl) optionsEl.innerHTML = [...people.keys()].map(key => `<option value="${key}"></option>`).join('');
      return list;
    }

    searchEl.addEventListener('input', () => {
      const query = searchEl.value.toLowerCase().trim();
      render([...people.values()].filter(person => displayPerson(person).toLowerCase().includes(query)).slice(0, 100));
    });
    dropdownEl.addEventListener('click', event => {
      const item = event.target.closest('.person-option');
      const person = item && people.get(item.dataset.key);
      if (!person) return;
      searchEl.value = `${person.nombres || ''} ${person.apellidos || ''}`.trim();
      dropdownEl.style.display = 'none';
      if (typeof onSelect === 'function') onSelect(person);
    });
    document.addEventListener('click', event => {
      if (event.target !== searchEl && !event.target.closest(`#${dropdownEl.id}`)) dropdownEl.style.display = 'none';
    });

    return { people, render, load, displayPerson };
  }

  window.SmartAccessPersonnel = { displayPerson, loadPersonnel, createPicker };
})(window);
