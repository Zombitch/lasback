/* eslint-env browser */
const search = document.querySelector('#map-search');
const list = document.querySelector('#map-list');
const rows = list.querySelector('tbody').rows;
const empty = document.querySelector('#map-empty');
const statusMessage = document.querySelector('#map-status');
const confirmation = document.querySelector('#map-confirm');
const cancel = document.querySelector('#map-cancel');
const remove = document.querySelector('#map-remove');
const refresh = document.querySelector('#map-refresh');
const error = document.querySelector('#map-error');
let selectedRow;
let noticeTimer;

function notify(message) {
  clearTimeout(noticeTimer);
  statusMessage.textContent = message;
  noticeTimer = setTimeout(() => {
    statusMessage.textContent = '';
  }, 3500);
}

function normalize(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function filterMaps() {
  const term = normalize(search.value.trim());
  let matches = 0;
  for (const row of rows) {
    row.hidden = !normalize(row.querySelector('.map-name').textContent).includes(term);
    if (!row.hidden) matches++;
  }
  document.querySelector('#map-count').value = matches;
  list.hidden = matches === 0;
  empty.hidden = matches !== 0;
  empty.textContent = rows.length
    ? 'Aucune map ne correspond à cette recherche.'
    : 'Aucune map enregistrée.';
}

search.addEventListener('input', filterMaps);
window.addEventListener('pageshow', filterMaps);

list.addEventListener('click', async (event) => {
  const button = event.target.closest('.map-copy, .map-delete');
  if (!button) return;
  const row = button.closest('tr');
  const id = row.querySelector('code').textContent;
  statusMessage.textContent = '';

  if (button.classList.contains('map-copy')) {
    try {
      await navigator.clipboard.writeText(id);
      notify('mapId copié.');
    } catch {
      notify('Copie impossible. Sélectionnez le mapId pour le copier manuellement.');
    }
    return;
  }

  selectedRow = row;
  document.querySelector('#map-title').textContent =
    row.querySelector('strong').textContent;
  document.querySelector('#map-identifier').textContent = id;
  error.textContent = '';
  remove.hidden = false;
  refresh.hidden = true;
  confirmation.showModal();
});

cancel.addEventListener('click', () => confirmation.close());
confirmation.addEventListener('cancel', (event) => {
  if (remove.disabled) event.preventDefault();
});

remove.addEventListener('click', async () => {
  const id = selectedRow.querySelector('code').textContent;
  const updatedAt = selectedRow.querySelector('time').dateTime;
  cancel.disabled = remove.disabled = true;
  remove.textContent = 'Suppression…';
  error.textContent = '';
  try {
    const response = await fetch('/admin/luxatlasmap/' + encodeURIComponent(id), {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updatedAt }),
    });
    if (response.redirected || response.status === 409 || response.status === 404) {
      error.textContent = response.redirected
        ? 'Votre session a expiré. Reconnectez-vous pour continuer.'
        : response.status === 409
          ? 'La map a été modifiée. Actualisez la liste avant de réessayer.'
          : 'Cette map a déjà été supprimée.';
      remove.hidden = true;
      refresh.hidden = false;
      refresh.focus();
      return;
    }
    if (!response.ok || !(await response.json()).success) throw new Error();
    confirmation.close();
    const index = selectedRow.sectionRowIndex;
    selectedRow.remove();
    filterMaps();
    const next = Array.from(rows)
      .slice(index)
      .find((row) => !row.hidden);
    (next?.querySelector('a') ?? search).focus();
    notify('Map supprimée.');
  } catch {
    error.textContent =
      'Impossible de confirmer la suppression. Actualisez la liste pour vérifier.';
    refresh.hidden = false;
  } finally {
    cancel.disabled = remove.disabled = false;
    remove.textContent = 'Supprimer';
  }
});
