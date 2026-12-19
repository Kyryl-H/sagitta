import { api } from './api.js';

document.addEventListener('DOMContentLoaded', async () => {
  const venueId = document.body.dataset.venueId;

  const loading = document.querySelector('#venueLoading');
  const error = document.querySelector('#venueError');
  const content = document.querySelector('#venueContent');

  const venuePhoto = document.querySelector('#venuePhoto');
  const photoPlaceholder = document.querySelector('#venuePhotoPlaceholder');

  const venueName = document.querySelector('#venueName');
  const venueAddress = document.querySelector('#venueAddress span');
  const venueHours = document.querySelector('#venueHours strong');
  const venuePhone = document.querySelector('#venuePhone');

  const venueOffers = document.querySelector('#venueOffers');
  const venueOffersCount = document.querySelector('#venueOffersCount');
  const venueEmpty = document.querySelector('#venueEmpty');

  const venueFavorite = document.querySelector('#venueFavorite');

  let isFavorite = false;

  if (!venueId) {
    loading.hidden = true;
    error.hidden = false;
    return;
  }

  function formatPrice(priceKop) {
    return new Intl.NumberFormat('uk-UA', {
      style: 'currency',
      currency: 'UAH',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(priceKop / 100);
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);

    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;

    return element;
  }

  function renderVenue(venue) {
    document.title = `${venue.name} — Їжик`;

    venueName.textContent = venue.name || 'Заклад';
    venueAddress.textContent = venue.address || 'Адреса не вказана';
    venueHours.textContent = venue.openingHours || 'Не вказано';

    if (venue.photoUrl) {
      venuePhoto.src = venue.photoUrl;
      venuePhoto.alt = venue.name || 'Фото закладу';
      venuePhoto.hidden = false;
      photoPlaceholder.hidden = true;

      venuePhoto.addEventListener(
        'error',
        () => {
          venuePhoto.hidden = true;
          photoPlaceholder.hidden = false;
        },
        { once: true },
      );
    }

    if (venue.phone) {
      venuePhone.href = `tel:${venue.phone.replace(/[^\d+]/g, '')}`;
      venuePhone.querySelector('strong').textContent = venue.phone;
      venuePhone.hidden = false;
    }

    renderMap(venue);
  }

  function renderMap(venue) {
    const mapElement = document.querySelector('#venueMap');

    if (
      typeof L === 'undefined' ||
      !Number.isFinite(Number(venue.lat)) ||
      !Number.isFinite(Number(venue.lng))
    ) {
      mapElement.hidden = true;
      return;
    }

    const lat = Number(venue.lat);
    const lng = Number(venue.lng);

    const map = L.map(mapElement, {
      scrollWheelZoom: false,
    }).setView([lat, lng], 16);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const marker = L.marker([lat, lng]).addTo(map);
    marker.bindPopup(`<strong>${escapeHtml(venue.name || 'Заклад')}</strong>`);

    setTimeout(() => map.invalidateSize(), 100);
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => {
      const entities = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;',
      };

      return entities[character];
    });
  }

  function setFavoriteState(value) {
    isFavorite = value;

    venueFavorite.classList.toggle('is-active', isFavorite);
    venueFavorite.setAttribute('aria-pressed', String(isFavorite));

    venueFavorite.setAttribute(
      'aria-label',
      isFavorite ? 'Видалити заклад з обраного' : 'Додати заклад в обране',
    );

    venueFavorite.title = isFavorite ? 'Видалити з обраного' : 'Додати в обране';
  }

  function redirectToLogin() {
    const next = encodeURIComponent(location.pathname + location.search);
    window.location.href = `/login?next=${next}`;
  }

  async function initializeFavorite() {
    const userResult = await api('/api/auth/me');

    if (!userResult) return;

    if (userResult.status === 401) {
      venueFavorite.hidden = false;
      setFavoriteState(false);
      venueFavorite.addEventListener('click', redirectToLogin);
      return;
    }

    if (!userResult.ok || userResult.data?.user?.role !== 'buyer') {
      venueFavorite.hidden = true;
      return;
    }

    const favoritesResult = await api('/api/favorites/ids');

    if (!favoritesResult) return;

    if (!favoritesResult.ok) {
      console.error('Favorites loading error:', favoritesResult.data);
      return;
    }

    const venueIds = favoritesResult.data?.venueIds || [];

    setFavoriteState(venueIds.includes(String(venueId)));

    venueFavorite.hidden = false;
    venueFavorite.addEventListener('click', toggleFavorite);
  }

  async function toggleFavorite() {
    venueFavorite.disabled = true;

    const nextState = !isFavorite;

    try {
      const result = await api(`/api/favorites/${encodeURIComponent(venueId)}`, {
        method: nextState ? 'PUT' : 'DELETE',
      });

      if (!result) return;

      if (!result.ok) {
        console.error('Favorite update error:', result.data);
        return;
      }

      setFavoriteState(nextState);
    } catch (requestError) {
      console.error('Favorite update error:', requestError);
    } finally {
      venueFavorite.disabled = false;
    }
  }

  function renderOffers(offers) {
    venueOffers.replaceChildren();

    venueOffersCount.textContent = `${offers.length} ${getOfferWord(offers.length)}`;

    if (!offers.length) {
      venueEmpty.hidden = false;
      venueOffers.hidden = true;
      return;
    }

    venueEmpty.hidden = true;
    venueOffers.hidden = false;

    offers.forEach((offer) => {
      const card = createElement('article', 'venue-offer');

      const link = createElement('a', 'venue-offer__link');
      link.href = `/offers/${encodeURIComponent(offer.id)}`;

      const photo = createElement('div', 'venue-offer__photo');

      if (offer.photoUrl) {
        const image = createElement('img');
        image.src = offer.photoUrl;
        image.alt = offer.title || 'Фото пропозиції';
        image.loading = 'lazy';

        image.addEventListener(
          'error',
          () => {
            image.remove();

            const placeholder = createElement('div', 'venue-offer__placeholder');

            placeholder.innerHTML = '<i data-lucide="utensils"></i>';
            photo.prepend(placeholder);

            window.lucide?.createIcons();
          },
          { once: true },
        );

        photo.append(image);
      } else {
        const placeholder = createElement('div', 'venue-offer__placeholder');

        placeholder.innerHTML = '<i data-lucide="utensils"></i>';
        photo.append(placeholder);
      }

      const discount = createElement('span', 'venue-offer__discount', `-${offer.discountPercent}%`);

      photo.append(discount);

      const body = createElement('div', 'venue-offer__body');

      const category = createElement('span', 'venue-offer__category', offer.categoryLabel || '');

      const title = createElement('h3', 'venue-offer__title', offer.title || 'Пропозиція');

      const description = createElement(
        'p',
        'venue-offer__description',
        offer.description || 'Смачна пропозиція чекає на вас.',
      );

      const bottom = createElement('div', 'venue-offer__bottom');
      const prices = createElement('div', 'venue-offer__prices');

      const price = createElement('strong', 'venue-offer__price', formatPrice(offer.priceKop));

      const oldPrice = createElement(
        'span',
        'venue-offer__old-price',
        formatPrice(offer.oldPriceKop),
      );

      prices.append(price, oldPrice);

      const stock = createElement('span', 'venue-offer__stock', `Залишилось: ${offer.qtyLeft}`);

      bottom.append(prices, stock);
      body.append(category, title, description, bottom);
      link.append(photo, body);
      card.append(link);
      venueOffers.append(card);
    });

    window.lucide?.createIcons();
  }

  function getOfferWord(count) {
    const lastTwo = count % 100;
    const last = count % 10;

    if (lastTwo >= 11 && lastTwo <= 14) return 'пропозицій';
    if (last === 1) return 'пропозиція';
    if (last >= 2 && last <= 4) return 'пропозиції';

    return 'пропозицій';
  }

  try {
    const result = await api(`/api/venues/${encodeURIComponent(venueId)}/public`);

    if (!result) return;

    if (!result.ok || !result.data?.venue) {
      throw new Error('Не вдалося завантажити заклад');
    }

    renderVenue(result.data.venue);
    renderOffers(result.data.offers || []);

    loading.hidden = true;
    content.hidden = false;

    window.lucide?.createIcons();

    await initializeFavorite();
    window.lucide?.createIcons();
  } catch (requestError) {
    console.error('Venue page error:', requestError);

    loading.hidden = true;
    error.hidden = false;

    window.lucide?.createIcons();
  }
});
