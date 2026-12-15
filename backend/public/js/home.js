document.addEventListener('DOMContentLoaded', () => {
  const searchForm = document.getElementById('searchForm');
  const searchInput = document.getElementById('searchInput');

  const offersContainer = document.getElementById('offersContainer');
  const emptyState = document.getElementById('emptyState');
  const resetSearchBtn = document.getElementById('resetSearchBtn');

  const sortToggle = document.getElementById('sortToggle');
  const sortLabel = document.getElementById('sortLabel');

  const desktopCountEl = document.querySelector('#resultsCount .desktop-only');

  const mobileCountEl = document.querySelector('#resultsCount .mobile-only');

  const mobileSeeAll = document.querySelector('.see-all');

  const categoryList = document.getElementById('categoryList');
  const categoryButtons = categoryList
    ? Array.from(categoryList.querySelectorAll('.cat-pill'))
    : [];

  if (!offersContainer) return;

  const initialCards = Array.from(offersContainer.querySelectorAll('.offer-card'));

  let currentSort = 'nearest';
  let activeCategory = '';

  // Demo coordinates around Zhytomyr city center.
  // Replace them with real venue coordinates later.
  const offersCoordinates = {
    1: [50.2547, 28.6587],
    2: [50.257, 28.663],
    3: [50.2515, 28.653],
    4: [50.26, 28.655],
    5: [50.2485, 28.662],
    6: [50.253, 28.647],
  };

  const mapInstances = [];
  const markersByOffer = {};

  // Create price marker
  function createPriceIcon(price, active = false) {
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

  // Create popup content
  function createPopupContent(card) {
    const id = card.dataset.id;

    const title = card.querySelector('.card-title-link')?.textContent.trim() || '';

    const venue = card.querySelector('.card-venue')?.textContent.trim() || '';

    const price = card.querySelector('.price-now')?.textContent.trim() || '';

    const distance = card.querySelector('.card-distance')?.textContent.trim() || '';

    return `
      <div class="map-offer-popup">
        <h3>${title}</h3>
        <p>${venue}</p>
        <p>${distance}</p>
        <strong>${price}</strong>
        <br>
        <a href="/offers/${encodeURIComponent(id)}">
          Переглянути пропозицію →
        </a>
      </div>
    `;
  }

  // Initialize maps
  function initializeMap(elementId) {
    const element = document.getElementById(elementId);

    if (!element || typeof L === 'undefined') return null;

    const map = L.map(elementId, {
      scrollWheelZoom: false,
    }).setView([50.2547, 28.6587], 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    mapInstances.push(map);

    return map;
  }

  const desktopMap = initializeMap('offersMap');
  const mobileMap = initializeMap('mobileOffersMap');

  // Add offer markers
  function addMarkers(map) {
    if (!map) return;

    initialCards.forEach((card) => {
      const id = card.dataset.id;

      const coordinates = offersCoordinates[id];

      if (!coordinates) return;

      const price = card.querySelector('.price-now')?.textContent.replace(/[^\d]/g, '') || '';

      const marker = L.marker(coordinates, {
        icon: createPriceIcon(price),
      }).addTo(map);

      marker.options.offerPrice = price;
      marker._offersMap = map;

      marker.bindPopup(createPopupContent(card));

      marker.on('click', () => {
        Object.values(markersByOffer)
          .flat()
          .forEach((item) => {
            item.setIcon(createPriceIcon(item.options.offerPrice));
          });

        marker.setIcon(createPriceIcon(price, true));
      });

      if (!markersByOffer[id]) {
        markersByOffer[id] = [];
      }

      markersByOffer[id].push(marker);
    });
  }

  addMarkers(desktopMap);
  addMarkers(mobileMap);

  // Update visible offers and markers
  function filterOffers() {
    const query = searchInput?.value.trim().toLowerCase() || '';
    let visibleCount = 0;

    initialCards.forEach((card) => {
      const title = (card.dataset.title || '').toLowerCase();
      const venue = (card.dataset.venue || '').toLowerCase();
      const category = card.dataset.category || '';

      const matchesSearch = !query || title.includes(query) || venue.includes(query);

      const matchesCategory = !activeCategory || category === activeCategory;

      const isVisible = matchesSearch && matchesCategory;

      card.hidden = !isVisible;

      if (isVisible) visibleCount++;

      const markers = markersByOffer[card.dataset.id] || [];

      markers.forEach((marker) => {
        if (isVisible) {
          marker.addTo(marker._offersMap);
        } else {
          marker._offersMap.removeLayer(marker);
        }
      });
    });

    if (desktopCountEl) {
      desktopCountEl.textContent = `${visibleCount} пропозицій поруч`;
    }

    if (mobileCountEl) {
      mobileCountEl.textContent = `Поруч з вами · ${visibleCount}`;
    }

    if (mobileSeeAll) {
      mobileSeeAll.textContent = `Усі ${visibleCount}`;
    }

    if (emptyState) {
      emptyState.hidden = visibleCount > 0;
    }
  }

  // Search
  searchInput?.addEventListener('input', filterOffers);

  searchForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    filterOffers();
  });

  // Reset filters
  resetSearchBtn?.addEventListener('click', () => {
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }

    activeCategory = '';

    categoryButtons.forEach((button) => {
      button.classList.toggle('active', button.dataset.category === '');
    });

    filterOffers();
  });

  // Categories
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

  // Sorting
  sortToggle?.addEventListener('click', (event) => {
    event.preventDefault();

    currentSort = currentSort === 'nearest' ? 'cheapest' : 'nearest';

    const sortedCards = [...initialCards].sort((a, b) => {
      if (currentSort === 'cheapest') {
        return Number(a.dataset.price) - Number(b.dataset.price);
      }

      return Number(a.dataset.distance) - Number(b.dataset.distance);
    });

    sortedCards.forEach((card) => {
      offersContainer.appendChild(card);
    });

    if (sortLabel) {
      sortLabel.textContent = currentSort === 'cheapest' ? 'найдешевші' : 'найближчі';
    }

    document.body.dataset.sort = currentSort;
  });

  // Click on offer card
  initialCards.forEach((card) => {
    card.addEventListener('click', (event) => {
      if (event.target.closest('a, button')) return;

      const id = card.dataset.id;

      window.location.href = `/offers/${encodeURIComponent(id)}`;
    });
  });

  // Initial state
  filterOffers();

  // Fix map rendering after layout
  setTimeout(() => {
    mapInstances.forEach((map) => map.invalidateSize());
  }, 200);

  window.addEventListener('resize', () => {
    mapInstances.forEach((map) => map.invalidateSize());
  });
});
