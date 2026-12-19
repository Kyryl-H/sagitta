import { getSavedLocation, LOCATION_CHANGE_EVENT } from './location.js';

document.addEventListener('DOMContentLoaded', async () => {
  const $ = (selector) => document.querySelector(selector);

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
  const loadMoreButton = $('#loadMoreButton');

  if (!offersContainer) return;

  const ZHYTOMYR_CENTER = [50.2547, 28.6587];
  const PAGE_SIZE = 30;

  const CATEGORY_ICONS = {
    bakery: 'croissant',
    ready_meal: 'cooking-pot',
    dessert: 'cake-slice',
    groceries: 'shopping-basket',
    drinks: 'cup-soda',
    other: 'utensils',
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

  let activeCategory = '';
  let currentSort = 'nearest';
  let currentOffset = 0;
  let hasMore = false;

  let origin = null;
  let mapOrigin = null;
  let selectedDistrictCode = '';

  let requestNumber = 0;
  let isLoading = false;
  let activeController = null;

  let desktopMap = null;
  let mobileMap = null;
  let desktopMarkers = null;
  let mobileMarkers = null;

  let searchTimeout = null;

  // DOM helpers

  function createElement(tag, className, text) {
    const element = document.createElement(tag);

    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;

    return element;
  }

  function createIcon(name, className = '') {
    const icon = document.createElement('i');

    icon.setAttribute('data-lucide', name);

    if (className) {
      icon.className = className;
    }

    return icon;
  }

  function refreshIcons() {
    if (window.lucide) {
      window.lucide.createIcons();
    }
  }

  // Formatting helpers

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

  function addDaysToDateKey(dateKey, days) {
    if (!dateKey) return '';

    const [year, month, day] = dateKey.split('-').map(Number);

    const date = new Date(Date.UTC(year, month - 1, day + days, 12));

    return getKyivDateKey(date);
  }

  function getDayLabel(dateKey, todayKey) {
    if (dateKey === todayKey) return 'Сьогодні';
    if (dateKey === addDaysToDateKey(todayKey, 1)) return 'Завтра';
    if (dateKey === addDaysToDateKey(todayKey, 2)) return 'післязавтра';

    const [year, month, day] = dateKey.split('-').map(Number);

    return new Intl.DateTimeFormat('uk-UA', {
      day: 'numeric',
      month: 'long',
      timeZone: 'Europe/Kyiv',
    }).format(new Date(Date.UTC(year, month - 1, day, 12)));
  }

  function formatPickupTime(from, until) {
    if (!from && !until) return '';

    const now = new Date();
    const todayKey = getKyivDateKey(now);

    const startDate = from ? new Date(from) : null;
    const endDate = until ? new Date(until) : null;

    if (
      (startDate && Number.isNaN(startDate.getTime())) ||
      (endDate && Number.isNaN(endDate.getTime()))
    ) {
      return '';
    }

    if (endDate && endDate <= now) {
      return '';
    }

    const startTime = formatTime(from);
    const endTime = formatTime(until);

    const startKey = startDate ? getKyivDateKey(startDate) : '';
    const endKey = endDate ? getKyivDateKey(endDate) : '';

    if (startDate && startDate <= now) {
      if (!endTime) return 'Зараз';

      const endLabel =
        endKey === todayKey ? endTime : `${getDayLabel(endKey, todayKey).toLowerCase()} ${endTime}`;

      return `Зараз, до ${endLabel}`;
    }

    if (startDate && startDate > now) {
      const startLabel = getDayLabel(startKey, todayKey);

      if (!endTime) {
        return `${startLabel}, ${startTime}`;
      }

      if (startKey !== endKey) {
        const endLabel = getDayLabel(endKey, todayKey);

        return `${startLabel} ${startTime} – ${endLabel.toLowerCase()} ${endTime}`;
      }

      return `${startLabel}, ${startTime} – ${endTime}`;
    }

    if (endTime) {
      const endLabel = getDayLabel(endKey, todayKey);

      return `${endLabel}, до ${endTime}`;
    }

    return '';
  }

  function getCategoryIcon(category) {
    return CATEGORY_ICONS[category] || CATEGORY_ICONS.other;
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

  function getValidOrigin(value) {
    if (!value || value.lat == null || value.lng == null) {
      return null;
    }

    const lat = Number(value.lat);
    const lng = Number(value.lng);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return null;
    }

    return { lat, lng };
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

  // Location handling

  function applySavedLocation(location) {
    origin = getValidOrigin(location);

    selectedDistrictCode = typeof location?.district === 'string' ? location.district : '';

    currentSort = origin || selectedDistrictCode ? 'nearest' : 'ending';

    updateSortLabel();
  }

  // Category loading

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
      console.error('Failed to load categories:', error);

      categoryList.replaceChildren();

      categoryList.appendChild(
        createElement('span', 'category-error', 'Не вдалося завантажити категорії'),
      );
    }
  }

  // Offer cards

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

          const fallbackIcon = createIcon(getCategoryIcon(category), 'thumb-icon');

          thumb.appendChild(fallbackIcon);
          refreshIcons();
        },
        { once: true },
      );

      thumb.appendChild(image);
    } else {
      thumb.appendChild(createIcon(getCategoryIcon(category), 'thumb-icon'));
    }

    const discount = Number(offer.discountPercent);

    if (Number.isFinite(discount) && discount > 0) {
      thumb.appendChild(createElement('span', 'discount-badge', `-${discount}%`));
    }

    const body = createElement('div', 'card-body');
    const meta = createElement('div', 'card-meta-top');
    const venueLink = createElement('a', 'card-venue', venueName);

    if (offer.venue?.id != null) {
      venueLink.href = `/venues/${encodeURIComponent(String(offer.venue.id))}`;
    }

    meta.appendChild(venueLink);
    const distanceText = formatDistance(offer.distanceKm);

    if (distanceText) {
      const distance = createElement('span', 'card-distance');

      distance.appendChild(createIcon('map-pin'));
      distance.appendChild(document.createTextNode(` ${distanceText}`));

      meta.appendChild(distance);
    }

    const titleElement = createElement('h2', 'card-title');
    const titleLink = createElement('a', 'card-title-link', title);

    titleLink.href = `/offers/${encodeURIComponent(id)}`;
    titleElement.appendChild(titleLink);

    const categoryElement = createElement('span', 'card-category', getCategoryName(offer));

    const timeText = formatPickupTime(offer.pickupFrom, offer.pickupUntil);
    const timeElement = createElement('div', 'card-time');

    if (timeText) {
      timeElement.appendChild(createIcon('clock-3'));
      timeElement.appendChild(document.createTextNode(` ${timeText}`));
    }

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

  // Map handling

  function createPriceIcon(priceKop, active = false) {
    const price = (Number(priceKop) / 100).toFixed(0);

    return L.divIcon({
      className: '',
      html: `
        <div class="price-map-marker ${active ? 'active' : ''}">
          <i data-lucide="map-pin"></i>
          <span>${price} ₴</span>
        </div>
      `,
      iconSize: [65, 32],
      iconAnchor: [32, 16],
    });
  }

  function createOriginIcon() {
    const label = selectedDistrictCode ? 'центр району' : 'ви тут';

    return L.divIcon({
      className: '',
      html: `
        <div class="origin-map-marker">
          <span class="origin-map-marker__dot"></span>
          <span class="origin-map-marker__label">${label}</span>
        </div>
      `,
      iconSize: [120, 36],
      iconAnchor: [60, 18],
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
      console.warn('Leaflet failed to load.');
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

    if (mapOrigin) {
      const originCoordinates = [mapOrigin.lat, mapOrigin.lng];

      L.marker(originCoordinates, {
        icon: createOriginIcon(),
        interactive: false,
        zIndexOffset: 1000,
      }).addTo(markerLayer);

      map.flyTo(originCoordinates, 15);
      return;
    }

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

    refreshIcons();

    requestAnimationFrame(() => {
      [desktopMap, mobileMap].forEach((map) => {
        if (map) {
          map.invalidateSize();
        }
      });
    });
  }

  // Offer rendering

  function renderCards(offerList, append = false) {
    if (!append) {
      offersContainer.replaceChildren();
    }

    offerList.forEach((offer) => {
      offersContainer.appendChild(createOfferCard(offer));
    });

    refreshIcons();
  }

  function updateLoadMoreButton() {
    if (!loadMoreButton) return;

    loadMoreButton.hidden = !hasMore;
    loadMoreButton.disabled = isLoading;
    loadMoreButton.textContent = isLoading ? 'Завантаження...' : 'Показати ще';
  }

  // API request URL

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

    if (origin) {
      params.set('lat', String(origin.lat));
      params.set('lng', String(origin.lng));
    } else if (selectedDistrictCode) {
      params.set('district', selectedDistrictCode);
    }

    return `/api/offers?${params.toString()}`;
  }

  // Offer loading

  async function loadOffers({ append = false } = {}) {
    if (append && isLoading) return;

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
      mapOrigin = null;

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
        throw new Error(`Server error: ${response.status}`);
      }

      const result = await response.json();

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

      currentOffset += rawOffers.length;

      if (result.sort && SORT_LABELS[result.sort]) {
        currentSort = result.sort;
        updateSortLabel();
      }

      if (!append) {
        mapOrigin = getValidOrigin(result.origin);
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

      console.error('Failed to load offers:', error);

      if (!append) {
        offers = [];
        hasMore = false;
        mapOrigin = null;

        offersContainer.replaceChildren();

        updateEmptyState('Не вдалося завантажити пропозиції. Спробуйте оновити сторінку.');

        updateCounts(0, true);
        updateMaps([]);
      } else {
        console.warn('Failed to load more offers:', error);
      }
    } finally {
      if (currentRequest === requestNumber) {
        isLoading = false;
        activeController = null;

        updateLoadMoreButton();
      }
    }
  }

  // Search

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

  // Pickup time filter

  pickupSelect?.addEventListener('change', () => {
    loadOffers();
  });

  // Category filter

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

  // Shared location updates

  window.addEventListener(LOCATION_CHANGE_EVENT, (event) => {
    applySavedLocation(event.detail ?? getSavedLocation());
    loadOffers();
  });

  // Sorting

  sortToggle?.addEventListener('click', (event) => {
    event.preventDefault();

    const currentIndex = SORT_ORDER.indexOf(currentSort);
    const nextIndex = (currentIndex + 1) % SORT_ORDER.length;

    currentSort = SORT_ORDER[nextIndex];

    updateSortLabel();
    loadOffers();
  });

  // Reset filters

  resetSearchBtn?.addEventListener('click', () => {
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }

    if (pickupSelect) {
      pickupSelect.value = 'today';
    }

    activeCategory = '';
    currentSort = origin || selectedDistrictCode ? 'nearest' : 'ending';

    if (categoryList) {
      categoryList.querySelectorAll('.cat-pill').forEach((button) => {
        button.classList.toggle('active', !button.dataset.category);
      });
    }

    updateSortLabel();
    loadOffers();
  });

  // Load more offers

  loadMoreButton?.addEventListener('click', () => {
    if (hasMore && !isLoading) {
      loadOffers({ append: true });
    }
  });

  // Initial loading

  applySavedLocation(getSavedLocation());
  initializeMaps();

  await loadCategories();
  await loadOffers();

  // Map resizing

  window.addEventListener('resize', () => {
    [desktopMap, mobileMap].forEach((map) => {
      if (map) {
        map.invalidateSize();
      }
    });
  });
});
