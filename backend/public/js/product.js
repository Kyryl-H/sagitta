document.addEventListener('DOMContentLoaded', () => {
  const body = document.body;

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => document.querySelectorAll(selector);

  // Дані поточної пропозиції з product.ejs
  const price = Number(body.dataset.priceKop) || 0;
  const oldPrice = Number(body.dataset.oldPriceKop) || price;
  const maxQuantity = Math.max(1, Number(body.dataset.maxQuantity) || 1);

  const lat = Number(body.dataset.lat);
  const lng = Number(body.dataset.lng);

  const hasCoordinates =
    body.dataset.lat !== '' &&
    body.dataset.lng !== '' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng);

  const isAvailable = body.dataset.status === 'active' && maxQuantity > 0;

  let quantity = 1;
  let productMap = null;

  const formatPrice = (kop) => `${(kop / 100).toFixed(2).replace('.', ',')} ₴`;

  const isMobile = () => window.matchMedia('(max-width: 860px)').matches;

  // Оновлення кількості та вартості
  function renderOrder() {
    const total = quantity * price;
    const fullPrice = quantity * oldPrice;
    const savings = Math.max(0, fullPrice - total);

    const quantityDesktop = $('#qd');
    const quantityMobile = $('#qm');
    const quantityLabel = $('#ql');

    if (quantityDesktop) quantityDesktop.textContent = quantity;
    if (quantityMobile) quantityMobile.textContent = quantity;
    if (quantityLabel) quantityLabel.textContent = quantity;

    const line = $('#line');
    const full = $('#full');
    const save = $('#save');
    const totalElement = $('#total');

    if (line) line.textContent = formatPrice(total);
    if (full) full.textContent = formatPrice(fullPrice);
    if (save) save.textContent = `−${formatPrice(savings)}`;
    if (totalElement) totalElement.textContent = formatPrice(total);

    $$('.pay-sum').forEach((element) => {
      element.textContent = formatPrice(total);
    });

    $$('[data-q]').forEach((button) => {
      const difference = Number(button.dataset.q);

      button.disabled =
        (difference < 0 && quantity <= 1) || (difference > 0 && quantity >= maxQuantity);
    });
  }

  // Зміна кількості
  $$('[data-q]').forEach((button) => {
    button.addEventListener('click', () => {
      const difference = Number(button.dataset.q);

      quantity = Math.min(maxQuantity, Math.max(1, quantity + difference));

      renderOrder();
    });
  });

  // Перемикання між товаром та оформленням
  function showScreen(screen) {
    body.dataset.screen = screen;
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (screen === 'product' && productMap) {
      setTimeout(() => productMap.invalidateSize(), 150);
    }
  }

  function updateMobileButton() {
    const button = $('#go');

    if (!button) return;

    const label = body.dataset.screen === 'checkout' ? '🔒 Оплатити · ' : 'До оформлення · ';

    button.innerHTML = `${label}<span class="pay-sum">${formatPrice(quantity * price)}</span>`;
  }

  // Перехід до оформлення
  const checkoutButton = $('#go');

  checkoutButton?.addEventListener('click', () => {
    if (body.dataset.screen === 'product') {
      window.history.pushState({ screen: 'checkout' }, '', '#checkout');

      showScreen('checkout');
      updateMobileButton();
    } else {
      completeOrder();
    }
  });

  // Повернення до товару
  function returnToProduct() {
    showScreen('product');
    updateMobileButton();
  }

  $('#back')?.addEventListener('click', () => {
    if (window.history.state?.screen === 'checkout') {
      window.history.back();
    } else {
      returnToProduct();
    }
  });

  $('#backProduct')?.addEventListener('click', () => {
    returnToProduct();
  });

  window.addEventListener('popstate', () => {
    returnToProduct();
  });

  // Тестове підтвердження замовлення
  function completeOrder() {
    const buttons = $$('.pay, .m-bar .go');

    buttons.forEach((button) => {
      button.classList.add('done');
      button.disabled = true;
      button.textContent = '✓ Замовлення оформлено (тест)';
    });
  }

  $('#pay')?.addEventListener('click', completeOrder);

  // Обране
  const favoriteButton = $('#fav');

  favoriteButton?.addEventListener('click', () => {
    const isFavorite = favoriteButton.dataset.on !== '1';

    favoriteButton.dataset.on = isFavorite ? '1' : '0';
    favoriteButton.textContent = isFavorite ? '♥' : '♡';

    favoriteButton.setAttribute(
      'aria-label',
      isFavorite ? 'Видалити з обраного' : 'Додати в обране',
    );
  });

  // Карта закладу
  const mapElement = $('#map');

  if (mapElement && hasCoordinates && typeof L !== 'undefined') {
    productMap = L.map(mapElement).setView([lat, lng], 16);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(productMap);

    const marker = L.marker([lat, lng]).addTo(productMap);

    // Назва закладу береться з картки на сторінці
    const shopName = $('.shop b')?.textContent?.trim() || 'Заклад';

    const popup = document.createElement('b');
    popup.textContent = shopName;

    marker.bindPopup(popup);

    setTimeout(() => {
      productMap.invalidateSize();
    }, 150);
  } else if (mapElement && hasCoordinates) {
    console.error('Leaflet не завантажився. Перевір підключення leaflet.js.');
  }

  // При зміні розміру екрана
  window.addEventListener('resize', () => {
    if (!isMobile() && body.dataset.screen === 'checkout') {
      body.dataset.screen = 'product';
      updateMobileButton();
    }

    if (productMap) {
      productMap.invalidateSize();
    }
  });

  // Початкове відображення
  if (isAvailable) {
    renderOrder();
    updateMobileButton();
  }
});
