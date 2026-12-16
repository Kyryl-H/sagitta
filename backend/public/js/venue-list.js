document.addEventListener('DOMContentLoaded', () => {
  const $ = (selector) => document.querySelector(selector);

  const venuesGrid = $('#venuesGrid');
  const venueCount = $('#venueCount');
  const loadingMessage = $('#loadingMessage');
  const errorMessage = $('#errorMessage');
  const emptyState = $('#emptyState');

  const STATUS_LABELS = {
    pending: 'На перевірці',
    verified: 'Підтверджено',
    rejected: 'Відхилено',
    archived: 'В архіві',
  };

  // Escape API values before inserting them into HTML.
  const escapeHtml = (value = '') =>
    String(value).replace(
      /[&<>"']/g,
      (char) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[char],
    );

  const formatCount = (count) => {
    const mod10 = count % 10;
    const mod100 = count % 100;

    if (mod10 === 1 && mod100 !== 11) return `${count} заклад`;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      return `${count} заклади`;
    }

    return `${count} закладів`;
  };

  const formatDate = (value) => {
    if (!value) return '—';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return '—';

    return new Intl.DateTimeFormat('uk-UA', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  };

  function renderVenue(venue) {
    const status = STATUS_LABELS[venue.status] || 'Невідомий статус';
    const canOpen = venue.status === 'verified';
    const memberRoleLabels = {
      owner: 'Власник',
      manager: 'Менеджер',
      staff: 'Працівник',
    };

    const photo = venue.photoUrl
      ? `<img class="venue-photo" src="${escapeHtml(venue.photoUrl)}" alt="${escapeHtml(venue.name)}">`
      : `<div class="venue-placeholder" aria-hidden="true">${escapeHtml(
          (venue.name || 'З')
            .replace(/^(пекарня|кав'ярня|кафе|магазин|ресторан)\s*/i, '')
            .replace(/^[«"']/, '')
            .charAt(0)
            .toLocaleUpperCase('uk-UA'),
        )}</div>`;

    const rejectReason = venue.rejectReason
      ? `<div class="reject-reason"><strong>Причина відхилення:</strong> ${escapeHtml(venue.rejectReason)}</div>`
      : '';

    const action = canOpen
      ? `<a class="open-button" href="/venue/${encodeURIComponent(venue.id)}">Відкрити кабінет</a>`
      : `<span class="open-button disabled">${venue.status === 'pending' ? 'Очікуйте перевірки' : 'Кабінет недоступний'}</span>`;

    return `
      <article class="venue-card">
        <div class="card-top">
          ${photo}
          <div class="venue-info">
            <h3>${escapeHtml(venue.name)}</h3>
            <p class="venue-address">${escapeHtml(venue.address)}</p>
          </div>
        </div>

        <span class="status status-${escapeHtml(venue.status)}">${status}</span>

        <div class="card-details">
          <div class="detail-row">
            <span>Телефон:</span>
            <strong>${escapeHtml(venue.phone || '—')}</strong>
          </div>
          <div class="detail-row">
            <span>Графік:</span>
            <strong>${escapeHtml(venue.openingHours || '—')}</strong>
          </div>
          <div class="detail-row">
            <span>Ваша роль:</span>
            <strong>${escapeHtml(memberRoleLabels[venue.memberRole] || venue.memberRole || '—')}</strong>
          </div>
          <div class="detail-row">
            <span>Створено:</span>
            <strong>${formatDate(venue.createdAt)}</strong>
          </div>
        </div>

        ${rejectReason}

        <div class="card-footer">
          ${action}
        </div>
      </article>
    `;
  }

  function showError(message) {
    errorMessage.textContent = message;
    errorMessage.classList.remove('hidden');
  }

  async function loadVenues() {
    loadingMessage.classList.remove('hidden');
    errorMessage.classList.add('hidden');
    emptyState.classList.add('hidden');

    try {
      const response = await fetch('/api/venues/mine', {
        method: 'GET',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
        },
      });

      if (response.status === 401) {
        window.location.href = '/login?next=%2Fvenue';
        return;
      }

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Не вдалося завантажити заклади');
      }

      const data = await response.json();
      const venues = Array.isArray(data.venues) ? data.venues : [];

      venueCount.textContent = formatCount(venues.length);

      if (venues.length === 0) {
        emptyState.classList.remove('hidden');
        return;
      }

      venuesGrid.innerHTML = venues.map(renderVenue).join('');
    } catch (error) {
      showError(error.message || 'Сталася помилка. Спробуйте ще раз.');
    } finally {
      loadingMessage.classList.add('hidden');
    }
  }

  loadVenues();
});
