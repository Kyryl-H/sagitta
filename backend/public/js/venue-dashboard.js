document.addEventListener('DOMContentLoaded', () => {
  const $ = (selector) => document.querySelector(selector);

  const body = document.body;
  const logoutButton = $('#logoutButton');

  logoutButton.addEventListener('click', async () => {
    logoutButton.disabled = true;
    logoutButton.textContent = 'Вихід...';

    try {
      const response = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
      });

      if (!response.ok) {
        throw new Error('Не вдалося вийти з акаунта.');
      }

      window.location.href = '/';
    } catch (error) {
      logoutButton.disabled = false;
      logoutButton.textContent = 'Вийти';
      alert(error.message);
    }
  });

  const venueId = body.dataset.venueId;

  const venueName = $('#venueName');
  const venueAddress = $('#venueAddress');
  const venueStatus = $('#venueStatus');
  const venueDetails = $('#venueDetails');

  const loadingMessage = $('#loadingMessage');
  const errorMessage = $('#errorMessage');
  const venueNotFound = $('#venueNotFound');
  const intro = $('.intro');
  const offersSection = $('.offers-section');
  const createSection = $('#createSection');

  const offersGrid = $('#offersGrid');
  const offerCount = $('#offerCount');
  const offersLoading = $('#offersLoading');
  const offersError = $('#offersError');
  const offersEmpty = $('#offersEmpty');

  const offerForm = $('#offerForm');
  const submitButton = $('#submitButton');
  const formMessage = $('#formMessage');
  const categorySelect = $('#categorySelect');
  const verificationNotice = $('#verificationNotice');

  const STATUS_LABELS = {
    pending: 'На перевірці',
    verified: 'Підтверджено',
    rejected: 'Відхилено',
    archived: 'В архіві',
  };

  const OFFER_STATUS_LABELS = {
    active: 'Активна',
    sold_out: 'Розпродано',
    expired: 'Термін завершився',
    withdrawn: 'Знята з продажу',
    donated: 'Передано на благодійність',
  };

  const CATEGORY_EMOJI = {
    bakery: '🥐',
    ready_meal: '🍱',
    dessert: '🍰',
    drinks: '🥤',
    groceries: '🛒',
    coffee: '☕',
    sushi: '🍣',
    healthy: '🥗',
    other: '🍽️',
  };

  const ROLE_LABELS = {
    owner: 'Власник',
    manager: 'Менеджер',
    staff: 'Працівник',
  };

  function getCategoryEmoji(category) {
    return CATEGORY_EMOJI[category] || CATEGORY_EMOJI.other;
  }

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

    if (mod10 === 1 && mod100 !== 11) return `${count} пропозиція`;

    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
      return `${count} пропозиції`;
    }

    return `${count} пропозицій`;
  };

  const formatPrice = (kopecks) =>
    new Intl.NumberFormat('uk-UA', {
      style: 'currency',
      currency: 'UAH',
      maximumFractionDigits: 2,
    }).format(Number(kopecks) / 100);

  const formatDateTime = (value) => {
    if (!value) return '—';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return '—';

    return new Intl.DateTimeFormat('uk-UA', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  };

  async function fetchJson(url, options = {}) {
    const response = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers: {
        Accept: 'application/json',
        ...options.headers,
      },
    });

    if (response.status === 401) {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
      throw new Error('Потрібно увійти в акаунт.');
    }

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const error = new Error(data.error || 'Не вдалося виконати запит.');
      error.fields = data.fields;
      throw error;
    }

    return data;
  }

  function showMessage(element, message) {
    element.textContent = message;
    element.classList.remove('hidden');
  }
  function showVenueNotFound() {
    intro.classList.add('hidden');
    venueDetails.classList.add('hidden');
    offersSection.classList.add('hidden');
    createSection.classList.add('hidden');

    loadingMessage.classList.add('hidden');
    errorMessage.classList.add('hidden');

    venueNotFound.classList.remove('hidden');
  }
  function renderVenue(venue) {
    venueName.textContent = venue.name || 'Заклад';
    venueAddress.textContent = venue.address || '';

    venueStatus.textContent = STATUS_LABELS[venue.status] || 'Невідомий статус';

    venueStatus.className = `status status-${escapeHtml(venue.status)}`;

    $('#venuePhone').textContent = venue.phone || '—';
    $('#venueHours').textContent = venue.openingHours || '—';
    $('#venueRole').textContent = ROLE_LABELS[venue.memberRole] || venue.memberRole || '—';

    venueDetails.classList.remove('hidden');

    if (venue.status !== 'verified') {
      offerForm.classList.add('form-disabled');

      offerForm.querySelectorAll('input, textarea, select, button').forEach((field) => {
        field.disabled = true;
      });

      verificationNotice.classList.remove('hidden');
    }
  }

  function renderOffer(offer) {
    const status = OFFER_STATUS_LABELS[offer.status] || 'Невідомий статус';

    const photo = offer.photoUrl
      ? `<img class="offer-photo" src="${escapeHtml(offer.photoUrl)}" alt="${escapeHtml(offer.title)}">`
      : `<div class="offer-placeholder">${getCategoryEmoji(offer.category)}</div>`;

    return `
      <article class="offer-card">
        ${photo}

        <div class="offer-content">
          <div class="offer-card-heading">
            <h3>${escapeHtml(offer.title)}</h3>
            <span class="offer-status offer-status-${escapeHtml(offer.status)}">
              ${status}
            </span>
          </div>

          <p class="offer-description">
            ${escapeHtml(offer.description || 'Опис відсутній')}
          </p>

          <div class="offer-prices">
            <strong>${formatPrice(offer.priceKop)}</strong>
            <span>${formatPrice(offer.oldPriceKop)}</span>
            <b>−${escapeHtml(offer.discountPercent)}%</b>
          </div>

          <div class="offer-meta">
            <span>Залишилось: ${escapeHtml(offer.qtyLeft)}</span>
            <span>До: ${formatDateTime(offer.pickupUntil)}</span>
          </div>
        </div>
      </article>
    `;
  }

  async function loadVenue() {
    try {
      const data = await fetchJson(`/api/venues/${encodeURIComponent(venueId)}`);
      renderVenue(data.venue);
    } catch (error) {
      showVenueNotFound();
    } finally {
      loadingMessage.classList.add('hidden');
    }
  }

  async function loadOffers() {
    offersLoading.classList.remove('hidden');
    offersError.classList.add('hidden');
    offersEmpty.classList.add('hidden');

    try {
      const data = await fetchJson(`/api/venues/${encodeURIComponent(venueId)}/offers`);

      const offers = Array.isArray(data.offers) ? data.offers : [];

      offerCount.textContent = formatCount(offers.length);

      if (offers.length === 0) {
        offersEmpty.classList.remove('hidden');
        offersGrid.innerHTML = '';
        return;
      }

      offersGrid.innerHTML = offers.map(renderOffer).join('');
    } catch (error) {
      showMessage(offersError, error.message);
    } finally {
      offersLoading.classList.add('hidden');
    }
  }

  async function loadCategories() {
    try {
      const data = await fetchJson('/api/categories');
      const categories = Array.isArray(data.categories) ? data.categories : [];

      categorySelect.innerHTML = `
        <option value="">Оберіть категорію</option>
        ${categories
          .map(
            (category) =>
              `<option value="${escapeHtml(category.value)}">${escapeHtml(category.label)}</option>`,
          )
          .join('')}
      `;
    } catch (error) {
      categorySelect.innerHTML = '<option value="">Не вдалося завантажити категорії</option>';

      categorySelect.disabled = true;
    }
  }

  function setDefaultPickupTime() {
    const pickupUntil = offerForm.elements.pickupUntil;
    const now = new Date();
    const later = new Date(now.getTime() + 2 * 60 * 60 * 1000);

    const toLocalInput = (date) => {
      const offset = date.getTimezoneOffset() * 60000;
      return new Date(date.getTime() - offset).toISOString().slice(0, 16);
    };

    pickupUntil.value = toLocalInput(later);
    pickupUntil.min = toLocalInput(new Date(now.getTime() + 15 * 60 * 1000));
  }

  offerForm.addEventListener('submit', async (event) => {
    event.preventDefault();

    formMessage.classList.add('hidden');
    submitButton.disabled = true;
    submitButton.textContent = 'Додаємо...';

    try {
      const formData = new FormData(offerForm);

      const data = await fetchJson(`/api/venues/${encodeURIComponent(venueId)}/offers`, {
        method: 'POST',
        body: formData,
      });

      showMessage(formMessage, data.message || 'Пропозицію успішно додано.');

      formMessage.classList.remove('error-message');

      offerForm.reset();
      setDefaultPickupTime();

      await loadOffers();
    } catch (error) {
      const fieldErrors = error.fields ? Object.values(error.fields) : [];

      const firstFieldError = fieldErrors.find(
        (message) => typeof message === 'string' && message.trim(),
      );

      showMessage(formMessage, firstFieldError || error.message);
      formMessage.classList.add('error-message');
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = 'Додати пропозицію';
    }
  });

  async function init() {
    if (!venueId) {
      showMessage(errorMessage, 'Не вдалося визначити заклад.');
      return;
    }

    setDefaultPickupTime();

    await Promise.all([loadVenue(), loadOffers(), loadCategories()]);
  }

  init();
});
