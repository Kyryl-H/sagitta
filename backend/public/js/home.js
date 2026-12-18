document.addEventListener('DOMContentLoaded', async () => {
  const $ = (selector) => document.querySelector(selector);

  // Елементи сторінки
  const searchForm = $('#searchForm');
  const searchInput = $('#searchInput');
  const pickupSelect = $('#pickupSelect');

  const offersContainer = $('#offersContainer');
  const emptyState = $('#emptyState');
  const resetSearchBtn = $('#resetSearchBtn');

  const sortToggle = $('#sortToggle');
  const sortLabel = $('#sortLabel');

  const desktopCountEl = $('#resultsCount .desktop-only');
  const mobileCountEl = $('#resultsCount .mobile-only');

  const categoryList = $('#categoryList');
  const districtSelect = $('#districtSelect');
  const locationButton = $('#locationButton');
  const locationStatus = $('#locationStatus');
  const loadMoreButton = $('#loadMoreButton');

  if (!offersContainer) return;

  // Налаштування
  const ZHYTOMYR_CENTER = [50.2547, 28.6587];
  const PAGE_SIZE = 30;

  const CATEGORY_EMOJI = {
    bakery: '🥐',
    ready_meal: '🍱',
    dessert: '🍰',
    groceries: '🛒',
    drinks: '🥤',
    other: '🍽️',
  };

  const SORT_LABELS = {
    nearest: 'найближчі',
    ending: 'закінчуються швидше',
    cheapest: 'найдешевші',
    discount: 'за знижкою',
  };

  const SORT_ORDER = ['nearest', 'ending', 'cheapest', 'discount'];

  let offers = [];
  let categories = [];
  let districts = [];

  let activeCategory = '';
  let currentSort = 'nearest';
  let currentOffset = 0;
  let hasMore = false;

  let origin = null;

  let requestNumber = 0;
  let isLoading = false;
  let activeController = null;

  let desktopMap = null;
  let mobileMap = null;
  let desktopMarkers = null;
  let mobileMarkers = null;

  let searchTimeout = null;

  // Допоміжні функції

  function formatPrice(priceKop) {
    const price = Number(priceKop);

    if (!Number.isFinite(price)) return '—';

    return `${(price / 100).toFixed(2).replace('.', ',')} ₴`;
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
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Kyiv',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());

    const values = {};

    parts.forEach((part) => {
      values[part.type] = Number(part.value);
    });

    const tomorrow = new Date(Date.UTC(values.year, values.month - 1, values.day + 1, 12));

    return getKyivDateKey(tomorrow);
  }

  function formatPickupTime(from, until) {
    const start = formatTime(from);
    const end = formatTime(until);

    if (!start && !end) return '';

    const pickupDate = until ? new Date(until) : from ? new Date(from) : null;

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
    return (
      offer.categoryLabel ||
      categories.find((category) => category.value === offer.category)?.label ||
      'Інше'
    );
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

  function formatDistance(distanceKm) {
    if (distanceKm == null) return '';

    const distance = Number(distanceKm);

    if (!Number.isFinite(distance) || distance < 0) return '';

    if (distance < 1) {
      return `${Math.round(distance * 1000)} м`;
    }

    return `${distance.toFixed(1).replace('.', ',')} км`;
  }

  function safeImageUrl(url) {
    if (typeof url !== 'string' || !url.trim()) return null;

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

    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;

    return element;
  }

  function updateEmptyState(message) {
    if (!emptyState) return;

    const paragraph = emptyState.querySelector('p');

    if (paragraph) paragraph.textContent = message;

    emptyState.hidden = false;
  }

  function getOfferWord(count) {
    const lastTwo = count % 100;
    const last = count % 10;

    if (lastTwo >= 11 && lastTwo <= 14) return 'пропозицій';
    if (last === 1) return 'пропозиція';
    if (last >= 2 && last <= 4) return 'пропозиції';

    return 'пропозицій';
  }

  function updateCounts(count, isError = false) {
    const message = isError ? 'Помилка завантаження' : `Показано ${count} ${getOfferWord(count)}`;

    if (desktopCountEl) {
      desktopCountEl.textContent = message;
    }

    if (mobileCountEl) {
      mobileCountEl.textContent = isError ? message : `Поруч з вами · ${count}`;
    }
  }

  function updateSortLabel() {
    if (sortLabel) {
      sortLabel.textContent = SORT_LABELS[currentSort];
    }

    document.body.dataset.sort = currentSort;
  }

  // Категорії з API

  function renderCategories() {
    if (!categoryList) return;

    categoryList.replaceChildren();

    const allButton = createElement('a', 'cat-pill active', 'Усе');

    allButton.href = '#';
    allButton.dataset.category = '';

    categoryList.appendChild(allButton);

    categories.forEach((category) => {
      const button = createElement('a', 'cat-pill', category.label);

      button.href = '#';
      button.dataset.category = category.value;

      categoryList.appendChild(button);
    });
  }

  async function loadCategories() {
    if (!categoryList) return;

    try {
      const response = await fetch('/api/categories', {
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();

      categories = Array.isArray(result.categories)
        ? result.categories.filter(
            (item) => item && typeof item.value === 'string' && typeof item.label === 'string',
          )
        : [];

      renderCategories();
    } catch (error) {
      console.error('Не вдалося завантажити категорії:', error);

      categoryList.replaceChildren();

      categoryList.appendChild(
        createElement('span', 'category-error', 'Не вдалося завантажити категорії'),
      );
    }
  }

  // Райони з API

  async function loadDistricts() {
    if (!districtSelect) return;

    try {
      const response = await fetch('/api/districts', {
        headers: { Accept: 'application/json' },
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const result = await response.json();

      districts = Array.isArray(result.districts) ? result.districts : [];

      districtSelect.replaceChildren();

      const placeholder = createElement('option', '', 'Оберіть район Житомира');

      placeholder.value = '';
      districtSelect.appendChild(placeholder);

      districts.forEach((district) => {
        const option = createElement('option', '', district.name);

        option.value = district.code;
        districtSelect.appendChild(option);
      });
    } catch (error) {
      console.error('Не вдалося завантажити райони:', error);

      setLocationStatus('Не вдалося завантажити список районів.');
    }
  }

  // Геолокація

  function setLocationStatus(message) {
    if (locationStatus) {
      locationStatus.textContent = message;
    }
  }

  function requestGeolocation() {
    if (!navigator.geolocation) {
      setLocationStatus('Ваш браузер не підтримує геолокацію.');
      return;
    }

    if (locationButton) {
      locationButton.disabled = true;
      locationButton.textContent = 'Визначаємо місце...';
    }

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        origin = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        };

        if (districtSelect) {
          districtSelect.value = '';
        }

        setLocationStatus('Місцезнаходження визначено. Шукаємо найближчі пропозиції...');

        if (locationButton) {
          locationButton.disabled = false;
          locationButton.textContent = 'Оновити місцезнаходження';
        }

        currentSort = 'nearest';
        updateSortLabel();

        await loadOffers();
      },
      (error) => {
        console.warn('Геолокація недоступна:', error);

        if (locationButton) {
          locationButton.disabled = false;
          locationButton.textContent = 'Визначити моє місце';
        }

        if (error.code === error.PERMISSION_DENIED) {
          setLocationStatus(
            'Доступ до геолокації заборонено. Дозвольте його в налаштуваннях браузера або оберіть район.',
          );
        } else if (error.code === error.TIMEOUT) {
          setLocationStatus(
            'Не вдалося визначити місце вчасно. Спробуйте ще раз або оберіть район.',
          );
        } else {
          setLocationStatus('Не вдалося визначити місце. Можете обрати район вручну.');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 60000,
      },
    );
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

    const discount = Number(offer.discountPercent);

    if (Number.isFinite(discount) && discount > 0) {
      thumb.appendChild(createElement('span', 'discount-badge', `-${discount}%`));
    }

    const body = createElement('div', 'card-body');
    const meta = createElement('div', 'card-meta-top');

    meta.appendChild(createElement('span', 'card-venue', venueName));

    const distanceText = formatDistance(offer.distanceKm);

    if (distanceText) {
      meta.appendChild(createElement('span', 'card-distance', distanceText));
    }

    const titleElement = createElement('h2', 'card-title');
    const titleLink = createElement('a', 'card-title-link', title);

    titleLink.href = `/offers/${encodeURIComponent(id)}`;
    titleElement.appendChild(titleLink);

    const categoryElement = createElement('span', 'card-category', getCategoryName(offer));

    const timeElement = createElement(
      'div',
      'card-time',
      formatPickupTime(offer.pickupFrom, offer.pickupUntil),
    );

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

    if (!element || typeof L === 'undefined') return null;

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

      marker.options.offerId = String(offer.id);

      marker.on('click', () => {
        markerLayer.eachLayer((item) => {
          const matchingOffer = offerList.find(
            (entry) => String(entry.id) === String(item.options.offerId),
          );

          if (matchingOffer) {
            item.setIcon(createPriceIcon(matchingOffer.priceKop));
          }
        });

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

    requestAnimationFrame(() => {
      [desktopMap, mobileMap].forEach((map) => {
        if (map) {
          map.invalidateSize();
        }
      });
    });
  }

  // Відображення пропозицій

  function renderCards(offerList, append = false) {
    if (!append) {
      offersContainer.replaceChildren();
    }

    offerList.forEach((offer) => {
      offersContainer.appendChild(createOfferCard(offer));
    });
  }

  function updateLoadMoreButton() {
    if (!loadMoreButton) return;

    loadMoreButton.hidden = !hasMore;
    loadMoreButton.disabled = isLoading;
    loadMoreButton.textContent = isLoading ? 'Завантаження...' : 'Показати ще';
  }

  // Формування URL запиту

  function buildOffersUrl(offset = 0) {
    const params = new URLSearchParams();

    params.set('limit', String(PAGE_SIZE));
    params.set('offset', String(offset));

    const query = searchInput?.value.trim();

    if (query) {
      params.set('q', query);
    }

    if (activeCategory) {
      params.set('category', activeCategory);
    }

    params.set('pickup', pickupSelect?.value || 'today');
    params.set('sort', currentSort);

    if (origin?.lat != null && origin?.lng != null) {
      params.set('lat', String(origin.lat));
      params.set('lng', String(origin.lng));
    } else if (districtSelect?.value) {
      params.set('district', districtSelect.value);
    }

    return `/api/offers?${params.toString()}`;
  }

  // Завантаження каталогу

  async function loadOffers({ append = false } = {}) {
    // Не запускаємо дві одночасні сторінки пагінації.
    if (append && isLoading) return;

    // Новий звичайний запит скасовує попередній.
    if (!append && activeController) {
      activeController.abort();
    }

    const controller = new AbortController();

    activeController = controller;

    const currentRequest = ++requestNumber;

    isLoading = true;

    if (!append) {
      currentOffset = 0;
      offers = [];
      hasMore = false;

      offersContainer.replaceChildren();

      offersContainer.appendChild(
        createElement('p', 'loading-message', 'Завантаження пропозицій...'),
      );

      if (emptyState) {
        emptyState.hidden = true;
      }
    }

    updateLoadMoreButton();

    try {
      const response = await fetch(buildOffersUrl(currentOffset), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Помилка сервера: ${response.status}`);
      }

      const result = await response.json();

      // Ігноруємо відповідь застарілого запиту.
      if (currentRequest !== requestNumber) return;

      const rawOffers = Array.isArray(result.offers) ? result.offers : [];

      const receivedOffers = rawOffers.filter(
        (offer) => offer && offer.id != null && Number(offer.qtyLeft) > 0,
      );

      if (append) {
        offers = [...offers, ...receivedOffers];
      } else {
        offers = receivedOffers;
      }

      hasMore = Boolean(result.hasMore);

      // Offset рахуємо за кількістю записів, отриманих від API.
      currentOffset += rawOffers.length;

      if (result.sort && SORT_LABELS[result.sort]) {
        currentSort = result.sort;
        updateSortLabel();
      }

      renderCards(receivedOffers, append);
      updateCounts(offers.length);

      if (emptyState) {
        emptyState.hidden = offers.length > 0;

        if (offers.length === 0) {
          updateEmptyState('За вашим запитом нічого не знайдено. Спробуйте змінити фільтри.');
        }
      }

      updateMaps(offers);
    } catch (error) {
      if (error.name === 'AbortError') return;

      if (currentRequest !== requestNumber) return;

      console.error('Не вдалося завантажити пропозиції:', error);

      if (!append) {
        offers = [];
        hasMore = false;

        offersContainer.replaceChildren();

        updateEmptyState('Не вдалося завантажити пропозиції. Спробуйте оновити сторінку.');

        updateCounts(0, true);
        updateMaps([]);
      } else {
        setLocationStatus('Не вдалося завантажити наступні пропозиції. Спробуйте ще раз.');
      }
    } finally {
      if (currentRequest === requestNumber) {
        isLoading = false;
        activeController = null;

        updateLoadMoreButton();
      }
    }
  }

  // Пошук

  searchInput?.addEventListener('input', () => {
    window.clearTimeout(searchTimeout);

    searchTimeout = window.setTimeout(() => {
      loadOffers();
    }, 350);
  });

  searchForm?.addEventListener('submit', (event) => {
    event.preventDefault();

    window.clearTimeout(searchTimeout);

    loadOffers();
  });

  // Фільтр за часом отримання

  pickupSelect?.addEventListener('change', () => {
    loadOffers();
  });

  // Фільтр за категоріями

  categoryList?.addEventListener('click', (event) => {
    const button = event.target.closest('.cat-pill');

    if (!button) return;

    event.preventDefault();

    activeCategory = button.dataset.category || '';

    categoryList.querySelectorAll('.cat-pill').forEach((item) => {
      item.classList.toggle('active', item === button);
    });

    loadOffers();
  });

  // Вибір району

  districtSelect?.addEventListener('change', () => {
    origin = null;

    if (districtSelect.value) {
      const selectedDistrict = districts.find((item) => item.code === districtSelect.value);

      setLocationStatus(`Обраний район: ${selectedDistrict?.name || ''}.`);

      currentSort = 'nearest';
    } else {
      setLocationStatus('Місце не вибрано.');

      currentSort = 'ending';
    }

    updateSortLabel();
    loadOffers();
  });

  // Кнопка геолокації

  locationButton?.addEventListener('click', requestGeolocation);

  // Сортування

  sortToggle?.addEventListener('click', (event) => {
    event.preventDefault();

    const currentIndex = SORT_ORDER.indexOf(currentSort);
    const nextIndex = (currentIndex + 1) % SORT_ORDER.length;

    currentSort = SORT_ORDER[nextIndex];

    updateSortLabel();
    loadOffers();
  });

  // Скидання фільтрів

  resetSearchBtn?.addEventListener('click', () => {
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }

    if (pickupSelect) {
      pickupSelect.value = 'today';
    }

    activeCategory = '';
    currentSort = origin || districtSelect?.value ? 'nearest' : 'ending';

    if (categoryList) {
      categoryList.querySelectorAll('.cat-pill').forEach((button) => {
        button.classList.toggle('active', !button.dataset.category);
      });
    }

    updateSortLabel();
    loadOffers();
  });

  // Показати ще

  loadMoreButton?.addEventListener('click', () => {
    if (hasMore && !isLoading) {
      loadOffers({ append: true });
    }
  });

  // Початкове завантаження

  initializeMaps();
  updateSortLabel();

  await Promise.all([loadCategories(), loadDistricts()]);

  await loadOffers();

  // Оновлення карт після зміни розміру вікна

  window.addEventListener('resize', () => {
    [desktopMap, mobileMap].forEach((map) => {
      if (map) {
        map.invalidateSize();
      }
    });
  });
});
