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
  const offersNotice = $('#offersNotice');

  const editDialog = $('#editDialog');
  const editForm = $('#editForm');
  const editMessage = $('#editMessage');
  const editSubmitButton = $('#editSubmitButton');
  const editCategorySelect = $('#editCategorySelect');
  const editBookedHint = $('#editBookedHint');
  const removePhotoField = $('#removePhotoField');

  const withdrawDialog = $('#withdrawDialog');
  const withdrawOfferTitle = $('#withdrawOfferTitle');
  const withdrawMessage = $('#withdrawMessage');
  const withdrawConfirmButton = $('#withdrawConfirmButton');

  // Offers of the last load, by id: the dialogs are filled in from them
  const offersById = new Map();
  let isVenueVerified = false;
  let editingOffer = null;
  let editInitialPickupFrom = '';
  let withdrawingOffer = null;

  // Only offers that are still on sale can be edited or taken off sale
  const EDITABLE_STATUSES = ['active', 'sold_out'];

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

  // Value for <input type="datetime-local"> in the browser's time zone (minutes, no seconds)
  const toLocalInput = (value) => {
    const date = new Date(value);
    const offset = date.getTimezoneOffset() * 60000;
    return new Date(date.getTime() - offset).toISOString().slice(0, 16);
  };

  // Kopecks -> value for <input type="number" step="0.01">
  const toUahInput = (kopecks) => (Number(kopecks) / 100).toFixed(2);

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

    isVenueVerified = venue.status === 'verified';

    if (venue.status !== 'verified') {
      offerForm.classList.add('form-disabled');

      offerForm.querySelectorAll('input, textarea, select, button').forEach((field) => {
        field.disabled = true;
      });

      verificationNotice.classList.remove('hidden');
    }
  }

  function renderOfferActions(offer) {
    if (!EDITABLE_STATUSES.includes(offer.status)) return '';

    // Editing needs a verified venue (like adding); taking off sale is always allowed
    const editButton = isVenueVerified
      ? `<button class="card-button" type="button" data-action="edit" data-offer-id="${escapeHtml(offer.id)}">Редагувати</button>`
      : '';

    return `
      <div class="offer-actions">
        ${editButton}
        <button class="card-button card-button-danger" type="button" data-action="withdraw" data-offer-id="${escapeHtml(offer.id)}">
          Зняти з продажу
        </button>
      </div>
    `;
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

          ${renderOfferActions(offer)}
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

      offersById.clear();
      offers.forEach((offer) => offersById.set(String(offer.id), offer));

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

      const options = categories
        .map(
          (category) =>
            `<option value="${escapeHtml(category.value)}">${escapeHtml(category.label)}</option>`,
        )
        .join('');

      categorySelect.innerHTML = `<option value="">Оберіть категорію</option>${options}`;
      editCategorySelect.innerHTML = options;
    } catch (error) {
      categorySelect.innerHTML = '<option value="">Не вдалося завантажити категорії</option>';

      categorySelect.disabled = true;
    }
  }

  function setDefaultPickupTime() {
    const pickupUntil = offerForm.elements.pickupUntil;
    const now = new Date();
    const later = new Date(now.getTime() + 2 * 60 * 60 * 1000);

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

  // ---------- Edit and withdraw ----------

  function clearEditErrors() {
    editForm.querySelectorAll('[data-error-for]').forEach((element) => {
      element.textContent = '';
      element.classList.add('hidden');
    });
    editMessage.classList.add('hidden');
  }

  // Errors next to their fields; anything without a field goes to the message under the form
  function showEditErrors(error) {
    const unplaced = [];

    Object.entries(error.fields || {}).forEach(([key, message]) => {
      const element = editForm.querySelector(`[data-error-for="${key}"]`);

      if (element) {
        element.textContent = message;
        element.classList.remove('hidden');
      } else {
        unplaced.push(message);
      }
    });

    if (unplaced.length || !error.fields) {
      showMessage(editMessage, unplaced.join(' ') || error.message);
    }
  }

  function openEditDialog(offer) {
    editingOffer = offer;
    editForm.reset();
    clearEditErrors();

    const fields = editForm.elements;
    fields.title.value = offer.title;
    fields.description.value = offer.description || '';
    fields.category.value = offer.category;
    fields.quantity.value = offer.qtyLeft;
    fields.price.value = toUahInput(offer.priceKop);
    fields.oldPrice.value = toUahInput(offer.oldPriceKop);
    fields.pickupFrom.value = toLocalInput(offer.pickupFrom);
    fields.pickupUntil.value = toLocalInput(offer.pickupUntil);
    fields.pickupUntil.min = toLocalInput(Date.now() + 15 * 60 * 1000);

    editInitialPickupFrom = fields.pickupFrom.value;

    const booked = Number(offer.qtyTotal) - Number(offer.qtyLeft);
    editBookedHint.textContent =
      booked > 0
        ? `Уже заброньовано: ${booked}. Вони не враховуються.`
        : 'Скільки ще можна забронювати.';

    removePhotoField.classList.toggle('hidden', !offer.photoUrl);

    editDialog.showModal();
  }

  editForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!editingOffer) return;

    clearEditErrors();

    const formData = new FormData(editForm);

    // The start in the form has no seconds: send it only if the owner changed it
    if (formData.get('pickupFrom') === editInitialPickupFrom) {
      formData.delete('pickupFrom');
    }

    const photo = formData.get('photo');
    if (!(photo instanceof File) || photo.size === 0) {
      formData.delete('photo');
    }

    editSubmitButton.disabled = true;
    editSubmitButton.textContent = 'Зберігаємо...';

    try {
      await fetchJson(
        `/api/venues/${encodeURIComponent(venueId)}/offers/${encodeURIComponent(editingOffer.id)}`,
        { method: 'PATCH', body: formData },
      );

      editDialog.close();
      await loadOffers();
    } catch (error) {
      showEditErrors(error);
    } finally {
      editSubmitButton.disabled = false;
      editSubmitButton.textContent = 'Зберегти зміни';
    }
  });

  function openWithdrawDialog(offer) {
    withdrawingOffer = offer;
    withdrawOfferTitle.textContent = offer.title;
    withdrawMessage.classList.add('hidden');
    withdrawDialog.showModal();
  }

  withdrawConfirmButton.addEventListener('click', async () => {
    if (!withdrawingOffer) return;

    withdrawConfirmButton.disabled = true;
    withdrawConfirmButton.textContent = 'Знімаємо...';

    try {
      const data = await fetchJson(
        `/api/venues/${encodeURIComponent(venueId)}/offers/${encodeURIComponent(withdrawingOffer.id)}/withdraw`,
        { method: 'POST' },
      );

      withdrawDialog.close();

      // Bookings made before stay valid: remind the venue to hand them out
      if (data.liveReservations > 0) {
        showMessage(
          offersNotice,
          `«${withdrawingOffer.title}» знято з продажу. Бронювань, які ще треба видати: ${data.liveReservations}.`,
        );
      } else {
        offersNotice.classList.add('hidden');
      }

      await loadOffers();
    } catch (error) {
      showMessage(withdrawMessage, error.message);
    } finally {
      withdrawConfirmButton.disabled = false;
      withdrawConfirmButton.textContent = 'Зняти з продажу';
    }
  });

  offersGrid.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;

    const offer = offersById.get(button.dataset.offerId);
    if (!offer) return;

    if (button.dataset.action === 'edit') openEditDialog(offer);
    if (button.dataset.action === 'withdraw') openWithdrawDialog(offer);
  });

  document.querySelectorAll('[data-close-dialog]').forEach((button) => {
    button.addEventListener('click', () => button.closest('dialog').close());
  });

  async function init() {
    if (!venueId) {
      showMessage(errorMessage, 'Не вдалося визначити заклад.');
      return;
    }

    setDefaultPickupTime();

    // Offer buttons depend on the venue status, so the venue loads first
    await Promise.all([loadVenue(), loadCategories()]);
    await loadOffers();
  }

  init();
});
