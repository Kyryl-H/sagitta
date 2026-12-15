document.addEventListener('DOMContentLoaded', () => {
  // Product settings
  const PRICE = 54;
  const OLD_PRICE = 120;
  const MIN_QUANTITY = 1;
  const MAX_QUANTITY = 4;

  // Test location in Zhytomyr
  const SHOP_LOCATION = [50.2547, 28.6587];

  let quantity = 2;

  const body = document.body;

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => document.querySelectorAll(selector);

  const formatPrice = (value) => `${value} ₴`;

  const isMobile = () => window.matchMedia('(max-width: 860px)').matches;

  // Update order summary
  function renderOrder() {
    const total = quantity * PRICE;
    const fullPrice = quantity * OLD_PRICE;
    const savings = fullPrice - total;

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
    if (save) save.textContent = `−${savings} ₴`;
    if (totalElement) totalElement.textContent = formatPrice(total);

    // Update all price labels
    $$('.pay-sum').forEach((element) => {
      element.textContent = formatPrice(total);
    });

    // Disable quantity buttons when limits are reached
    $$('[data-q]').forEach((button) => {
      const difference = Number(button.dataset.q);

      button.disabled =
        (difference < 0 && quantity <= MIN_QUANTITY) ||
        (difference > 0 && quantity >= MAX_QUANTITY);
    });
  }

  // Change product quantity
  $$('[data-q]').forEach((button) => {
    button.addEventListener('click', () => {
      const difference = Number(button.dataset.q);

      quantity = Math.min(MAX_QUANTITY, Math.max(MIN_QUANTITY, quantity + difference));

      renderOrder();
    });
  });

  // Switch between product and checkout screens
  function showScreen(screen) {
    body.dataset.screen = screen;
    window.scrollTo(0, 0);

    if (screen === 'product' && productMap) {
      setTimeout(() => productMap.invalidateSize(), 100);
    }
  }

  function updateMobileButton() {
    const button = $('#go');

    if (!button) return;

    if (body.dataset.screen === 'checkout') {
      button.innerHTML = `🔒 Оплатити · <span class="pay-sum">${formatPrice(quantity * PRICE)}</span>`;
    } else {
      button.innerHTML = `До оформлення · <span class="pay-sum">${formatPrice(quantity * PRICE)}</span>`;
    }
  }

  // Open checkout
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

  // Return to product page
  function returnToProduct() {
    showScreen('product');
    updateMobileButton();
  }

  $('#back')?.addEventListener('click', () => {
    if (body.dataset.screen === 'checkout') {
      if (window.history.state?.screen === 'checkout') {
        window.history.back();
      } else {
        returnToProduct();
      }
    }
  });

  $('#backProduct')?.addEventListener('click', () => {
    if (window.history.state?.screen === 'checkout') {
      window.history.back();
    } else {
      returnToProduct();
    }
  });

  // Handle browser navigation
  window.addEventListener('popstate', () => {
    returnToProduct();
  });

  // Test order confirmation
  function completeOrder() {
    const buttons = $$('.pay, .m-bar .go');

    buttons.forEach((button) => {
      button.classList.add('done');
      button.disabled = true;
      button.textContent = '✓ Замовлення оформлено (тест)';
    });
  }

  $('#pay')?.addEventListener('click', completeOrder);

  // Add or remove product from favourites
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

  // Interactive OpenStreetMap using Leaflet
  let productMap = null;

  const mapElement = $('#map');

  if (mapElement && typeof L !== 'undefined') {
    productMap = L.map(mapElement).setView(SHOP_LOCATION, 16);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(productMap);

    L.marker(SHOP_LOCATION)
      .addTo(productMap)
      .bindPopup('<b>Хлібна хата</b><br>Житомир')
      .openPopup();

    setTimeout(() => {
      productMap.invalidateSize();
    }, 100);
  } else if (mapElement) {
    console.error('Leaflet не завантажився. Перевір підключення leaflet.js у product.ejs.');
  }

  // Reset layout when switching to desktop
  window.addEventListener('resize', () => {
    if (!isMobile()) {
      body.dataset.screen = 'product';
      updateMobileButton();
    }

    if (productMap) {
      productMap.invalidateSize();
    }
  });

  // Initial rendering
  renderOrder();
  updateMobileButton();
});
