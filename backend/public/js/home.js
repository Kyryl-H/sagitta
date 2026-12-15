document.addEventListener('DOMContentLoaded', async () => {
  // Елементи сторінки
  const searchForm = document.getElementById('searchForm');
  const searchInput = document.getElementById('searchInput');
  const pickupSelect = document.getElementById('pickupSelect');

  const offersContainer = document.getElementById('offersContainer');
  const emptyState = document.getElementById('emptyState');
  const resetSearchBtn = document.getElementById('resetSearchBtn');

  const sortToggle = document.getElementById('sortToggle');
  const sortLabel = document.getElementById('sortLabel');

  const desktopCountEl = document.querySelector('#resultsCount .desktop-only');
  const mobileCountEl = document.querySelector('#resultsCount .mobile-only');

  const categoryList = document.getElementById('categoryList');
  const categoryButtons = categoryList
    ? Array.from(categoryList.querySelectorAll('.cat-pill'))
    : [];

  if (!offersContainer) return;

  // Налаштування
  const ZHYTOMYR_CENTER = [50.2547, 28.6587];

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

  const CATEGORY_NAMES = {
    bakery: 'Випічка',
    ready_meal: 'Готові страви',
    dessert: 'Десерти',
    drinks: 'Напої',
    groceries: 'Продукти',
    coffee: 'Кава та десерти',
    sushi: 'Суші та роли',
    healthy: 'Здорове',
    other: 'Інше',
  };

  // Значення категорій кнопок на сторінці.
  // Дозволяємо старі назви кнопок і реальні категорії API.
  const CATEGORY_ALIASES = {
    bakery: ['bakery'],
    lunch: ['ready_meal', 'lunch'],
    ready_meal: ['ready_meal'],
    coffee: ['coffee', 'dessert'],
    desserts: ['dessert', 'desserts'],
    dessert: ['dessert'],
    sushi: ['sushi'],
    healthy: ['healthy'],
    drinks: ['drinks'],
    groceries: ['groceries'],
  };

  let offers = [];
  let currentSort = 'nearest';
  let activeCategory = '';

  let desktopMap = null;
  let mobileMap = null;

  let desktopMarkers = null;
  let mobileMarkers = null;

  // Допоміжні функції

  function formatPrice(priceKop) {
    const price = Number(priceKop);

    if (!Number.isFinite(price)) return '—';

    return `${(price / 100).toFixed(2).replace('.', ',')} ₴`;
  }

  function getKyivDateKey(date) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
      return '';
    }

    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Kyiv',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);

    const values = {};

    parts.forEach((part) => {
      values[part.type] = part.value;
    });

    return `${values.year}-${values.month}-${values.day}`;
  }

  function getKyivToday() {
    return getKyivDateKey(new Date());
  }

  function getKyivTomorrow() {
    const tomorrow = new Date();

    // Додаємо календарний день у київському часовому поясі.
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Kyiv',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(tomorrow);

    const values = {};

    parts.forEach((part) => {
      values[part.type] = Number(part.value);
    });

    const date = new Date(Date.UTC(values.year, values.month - 1, values.day + 1, 12));

    return getKyivDateKey(date);
  }

  function formatTime(iso) {
    if (!iso) return '';

    const date = new Date(iso);

    if (Number.isNaN(date.getTime())) return '';

    return new Intl.DateTimeFormat('uk-UA', {
      timeZone: 'Europe/Kyiv',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  }

  function formatPickupTime(from, until) {
    const start = formatTime(from);
    const end = formatTime(until);

    if (!start && !end) return '';

    const pickupDate = from ? new Date(from) : null;

    let dayLabel = '';

    if (pickupDate && !Number.isNaN(pickupDate.getTime())) {
      const dateKey = getKyivDateKey(pickupDate);

      if (dateKey === getKyivToday()) {
        dayLabel = 'Сьогодні';
      } else if (dateKey === getKyivTomorrow()) {
        dayLabel = 'Завтра';
      }
    }

    const timeRange = start && end ? `${start}–${end}` : start || end;

    return `🕒 ${dayLabel ? `${dayLabel}, ` : ''}${timeRange}`;
  }

  function getCategoryEmoji(category) {
    return CATEGORY_EMOJI[category] || CATEGORY_EMOJI.other;
  }

  function getCategoryName(offer) {
    return offer.categoryLabel || CATEGORY_NAMES[offer.category] || 'Інше';
  }

  function getCoordinates(offer) {
    const lat = Number(offer.venue?.lat);
    const lng = Number(offer.venue?.lng);

    if (
      offer.venue?.lat == null ||
      offer.venue?.lng == null ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return null;
    }

    return [lat, lng];
  }

  function safeImageUrl(url) {
    if (typeof url !== 'string' || !url.trim()) {
      return null;
    }

    const value = url.trim();

    if (value.startsWith('/') && !value.startsWith('//')) {
      return value;
    }

    try {
      const parsed = new URL(value, window.location.origin);

      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.href;
      }
    } catch {
      return null;
    }

    return null;
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);

    if (className) {
      element.className = className;
    }

    if (text !== undefined) {
      element.textContent = text;
    }

    return element;
  }

  function updateEmptyState(message) {
    if (!emptyState) return;

    const paragraph = emptyState.querySelector('p');

    if (paragraph) {
      paragraph.textContent = message;
    }

    emptyState.hidden = false;
  }

  function updateCounts(count, isError = false) {
    const message = isError ? 'Помилка завантаження' : `${count} пропозицій поруч`;

    if (desktopCountEl) {
      desktopCountEl.textContent = message;
    }

    if (mobileCountEl) {
      mobileCountEl.textContent = isError ? message : `Поруч з вами · ${count}`;
    }
  }

  // Створення картки пропозиції

  function createOfferCard(offer) {
    const card = createElement('article', 'offer-card');

    const id = String(offer.id);
    const category = offer.category || 'other';
    const title = offer.title || 'Без назви';
    const venueName = offer.venue?.name || 'Заклад';

    const price = Number(offer.priceKop) || 0;
    const oldPrice = Number(offer.oldPriceKop) || 0;
    const quantity = Number(offer.qtyLeft) || 0;

    card.dataset.id = id;
    card.dataset.category = category;
    card.dataset.title = title.toLowerCase();
    card.dataset.venue = venueName.toLowerCase();
    card.dataset.price = String(price / 100);

    // Зображення або емодзі категорії
    const thumb = createElement('div', 'card-thumb');
    const photoUrl = safeImageUrl(offer.photoUrl);

    if (photoUrl) {
      const image = createElement('img', 'card-image');

      image.src = photoUrl;
      image.alt = title;
      image.loading = 'lazy';

      image.addEventListener(
        'error',
        () => {
          image.remove();

          thumb.appendChild(createElement('span', 'thumb-emoji', getCategoryEmoji(category)));
        },
        { once: true },
      );

      thumb.appendChild(image);
    } else {
      thumb.appendChild(createElement('span', 'thumb-emoji', getCategoryEmoji(category)));
    }

    // Позначка знижки
    const discount = Number(offer.discountPercent);

    if (Number.isFinite(discount) && discount > 0) {
      thumb.appendChild(createElement('span', 'discount-badge', `-${discount}%`));
    }

    // Інформація про товар
    const body = createElement('div', 'card-body');
    const meta = createElement('div', 'card-meta-top');

    meta.appendChild(createElement('span', 'card-venue', venueName));

    const titleElement = createElement('h2', 'card-title');
    const titleLink = createElement('a', 'card-title-link', title);

    titleLink.href = `/offers/${encodeURIComponent(id)}`;

    titleElement.appendChild(titleLink);

    // Категорія
    const categoryElement = createElement('span', 'card-category', getCategoryName(offer));

    // Час отримання
    const pickupTime = formatPickupTime(offer.pickupFrom, offer.pickupUntil);

    const timeElement = createElement('div', 'card-time', pickupTime);

    // Ціни
    const footer = createElement('div', 'card-footer');
    const priceGroup = createElement('div', 'price-group');

    priceGroup.appendChild(createElement('span', 'price-now', formatPrice(price)));

    if (oldPrice > price) {
      priceGroup.appendChild(createElement('span', 'price-old', formatPrice(oldPrice)));
    }

    footer.appendChild(priceGroup);

    footer.appendChild(
      createElement('span', 'left-tag', quantity > 0 ? `лишилось ${quantity}` : 'Закінчилось'),
    );

    body.append(meta, titleElement, categoryElement, timeElement, footer);

    card.append(thumb, body);

    // Перехід на сторінку товару
    card.addEventListener('click', (event) => {
      if (event.target.closest('a, button')) return;

      window.location.href = `/offers/${encodeURIComponent(id)}`;
    });

    return card;
  }

  // Карта

  function createPriceIcon(priceKop, active = false) {
    const price = (Number(priceKop) / 100).toFixed(0);

    return L.divIcon({
      className: '',
      html: `
        <div class="price-map-marker ${active ? 'active' : ''}">
          ${price} ₴
        </div>
      `,
      iconSize: [65, 32],
      iconAnchor: [32, 16],
    });
  }

  function createPopupContent(offer) {
    const wrapper = createElement('div', 'map-offer-popup');

    const title = createElement('h3', '', offer.title || 'Пропозиція');

    const venue = createElement('p', '', offer.venue?.name || 'Заклад');

    const price = createElement('strong', '', formatPrice(offer.priceKop));

    const link = createElement('a', '', 'Переглянути пропозицію →');

    link.href = `/offers/${encodeURIComponent(String(offer.id))}`;

    wrapper.append(title, venue, price, document.createElement('br'), link);

    return wrapper;
  }

  function initializeMap(elementId) {
    const element = document.getElementById(elementId);

    if (!element || typeof L === 'undefined') {
      return null;
    }

    const map = L.map(element, {
      scrollWheelZoom: false,
    }).setView(ZHYTOMYR_CENTER, 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    return map;
  }

  function initializeMaps() {
    if (typeof L === 'undefined') {
      console.warn('Leaflet не завантажився.');
      return;
    }

    if (!desktopMap) {
      desktopMap = initializeMap('offersMap');

      if (desktopMap) {
        desktopMarkers = L.layerGroup().addTo(desktopMap);
      }
    }

    if (!mobileMap) {
      mobileMap = initializeMap('mobileOffersMap');

      if (mobileMap) {
        mobileMarkers = L.layerGroup().addTo(mobileMap);
      }
    }
  }

  function addMarkers(map, markerLayer, offerList) {
    if (!map || !markerLayer) return;

    markerLayer.clearLayers();

    const points = [];

    offerList.forEach((offer) => {
      const coordinates = getCoordinates(offer);

      if (!coordinates) return;

      points.push(coordinates);

      const marker = L.marker(coordinates, {
        icon: createPriceIcon(offer.priceKop),
      });

      marker.bindPopup(createPopupContent(offer));
      marker.addTo(markerLayer);

      marker.on('click', () => {
        marker.setIcon(createPriceIcon(offer.priceKop, true));
      });
    });

    if (points.length > 0) {
      map.fitBounds(points, {
        padding: [30, 30],
        maxZoom: 14,
      });
    } else {
      map.setView(ZHYTOMYR_CENTER, 13);
    }
  }

  function updateMaps(offerList) {
    initializeMaps();

    addMarkers(desktopMap, desktopMarkers, offerList);
    addMarkers(mobileMap, mobileMarkers, offerList);

    setTimeout(() => {
      [desktopMap, mobileMap].forEach((map) => {
        if (map) {
          map.invalidateSize();
        }
      });
    }, 200);
  }

  // Фільтрація за датою

  function matchesPickupDate(offer, selectedPickup) {
    if (selectedPickup === 'any') {
      return true;
    }

    if (!offer.pickupFrom) {
      return false;
    }

    const pickupDate = new Date(offer.pickupFrom);

    if (Number.isNaN(pickupDate.getTime())) {
      return false;
    }

    const offerDate = getKyivDateKey(pickupDate);

    if (selectedPickup === 'today') {
      return offerDate === getKyivToday();
    }

    if (selectedPickup === 'tomorrow') {
      return offerDate === getKyivTomorrow();
    }

    return true;
  }

  // Фільтрація та сортування

  function filterOffers() {
    const query = searchInput?.value.trim().toLowerCase() || '';
    const selectedPickup = pickupSelect?.value || 'today';

    let filtered = offers.filter((offer) => {
      const title = (offer.title || '').toLowerCase();
      const venue = (offer.venue?.name || '').toLowerCase();

      const matchesSearch = !query || title.includes(query) || venue.includes(query);

      const matchesCategory =
        !activeCategory ||
        (CATEGORY_ALIASES[activeCategory] || [activeCategory]).includes(offer.category);

      const matchesDate = matchesPickupDate(offer, selectedPickup);

      return matchesSearch && matchesCategory && matchesDate;
    });

    if (currentSort === 'cheapest') {
      filtered.sort((a, b) => Number(a.priceKop) - Number(b.priceKop));
    } else {
      // Спочатку пропозиції з відомою відстанню.
      filtered.sort((a, b) => {
        const distanceA = Number(a.distanceKm);
        const distanceB = Number(b.distanceKm);

        const hasDistanceA = Number.isFinite(distanceA);
        const hasDistanceB = Number.isFinite(distanceB);

        if (hasDistanceA && hasDistanceB) {
          return distanceA - distanceB;
        }

        if (hasDistanceA) return -1;
        if (hasDistanceB) return 1;

        return 0;
      });
    }

    renderCards(filtered);
    updateCounts(filtered.length);

    if (emptyState) {
      emptyState.hidden = filtered.length > 0;

      if (filtered.length === 0) {
        updateEmptyState(
          offers.length === 0 ? 'Поки немає пропозицій.' : 'За вашим запитом нічого не знайдено.',
        );
      }
    }

    // Маркери відповідають відфільтрованим карткам.
    updateMaps(filtered);
  }

  function renderCards(offerList) {
    offersContainer.replaceChildren();

    offerList.forEach((offer) => {
      offersContainer.appendChild(createOfferCard(offer));
    });
  }

  // Завантаження з API

  async function loadOffers() {
    offersContainer.innerHTML = '<p>Завантаження пропозицій...</p>';

    try {
      const response = await fetch('/api/offers', {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
      });

      if (!response.ok) {
        throw new Error(`Помилка сервера: ${response.status}`);
      }

      const result = await response.json();

      // API повертає { offers: [...] }.
      // Також підтримуємо масив та альтернативні формати.
      const receivedOffers = Array.isArray(result)
        ? result
        : Array.isArray(result?.offers)
          ? result.offers
          : Array.isArray(result?.data?.offers)
            ? result.data.offers
            : Array.isArray(result?.data)
              ? result.data
              : [];

      // API вже повертає доступні пропозиції.
      // Не перевіряємо offer.status, оскільки його немає у відповіді API.
      offers = receivedOffers.filter((offer) => {
        return offer && offer.id != null && Number(offer.qtyLeft) > 0;
      });

      if (offers.length === 0) {
        offersContainer.replaceChildren();

        updateEmptyState('Поки немає пропозицій.');
        updateCounts(0);
        updateMaps([]);

        return;
      }

      if (emptyState) {
        emptyState.hidden = true;
      }

      filterOffers();
    } catch (error) {
      console.error('Не вдалося завантажити пропозиції:', error);

      offers = [];
      offersContainer.replaceChildren();

      updateEmptyState('Не вдалося завантажити пропозиції. Спробуйте оновити сторінку.');

      updateCounts(0, true);
      updateMaps([]);
    }
  }

  // Пошук

  searchInput?.addEventListener('input', filterOffers);

  searchForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    filterOffers();
  });

  // Фільтр за датою

  pickupSelect?.addEventListener('change', filterOffers);

  // Скидання пошуку

  resetSearchBtn?.addEventListener('click', () => {
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }

    if (pickupSelect) {
      pickupSelect.value = 'today';
    }

    activeCategory = '';

    categoryButtons.forEach((button) => {
      button.classList.toggle('active', !button.dataset.category);
    });

    filterOffers();
  });

  // Категорії

  categoryButtons.forEach((button) => {
    button.addEventListener('click', (event) => {
      event.preventDefault();

      activeCategory = button.dataset.category || '';

      categoryButtons.forEach((item) => {
        item.classList.toggle('active', item === button);
      });

      filterOffers();
    });
  });

  // Сортування

  sortToggle?.addEventListener('click', (event) => {
    event.preventDefault();

    currentSort = currentSort === 'nearest' ? 'cheapest' : 'nearest';

    if (sortLabel) {
      sortLabel.textContent = currentSort === 'cheapest' ? 'найдешевші' : 'найближчі';
    }

    document.body.dataset.sort = currentSort;

    filterOffers();
  });

  // Початкове завантаження

  initializeMaps();
  await loadOffers();

  // Оновлення розміру карти при зміні вікна
  window.addEventListener('resize', () => {
    [desktopMap, mobileMap].forEach((map) => {
      if (map) {
        map.invalidateSize();
      }
    });
  });
});
