import { api } from './api.js';
import { getSavedLocation, saveLocation, LOCATION_CHANGE_EVENT } from './location.js';

document.addEventListener('DOMContentLoaded', () => {
  const profileMenuButton = document.querySelector('#profileMenuButton');
  const profileDropdown = document.querySelector('#profileDropdown');

  const mobileMenuButton = document.querySelector('#mobileMenuButton');
  const mobileNavigation = document.querySelector('#mobileNavigation');

  const cityMenuButton = document.querySelector('#cityMenuButton');
  const cityDropdown = document.querySelector('#cityDropdown');
  const headerLocationLabel = document.querySelector('#headerLocationLabel');

  const districtSelect = document.querySelector('#headerDistrictSelect');
  const detectLocationButton = document.querySelector('#detectLocationButton');
  const locationStatus = document.querySelector('#locationStatus');

  const logoutButtons = [
    document.querySelector('#logoutButton'),
    document.querySelector('#mobileLogoutButton'),
  ].filter(Boolean);

  let districts = [];

  if (window.lucide) {
    window.lucide.createIcons();
  }

  function setLocationStatus(message) {
    if (locationStatus) {
      locationStatus.textContent = message;
    }
  }

  function updateHeaderLocation(location) {
    if (!headerLocationLabel) return;

    if (location?.district) {
      const selectedDistrict = districts.find((district) => district.code === location.district);

      const selectedOption =
        districtSelect?.selectedOptions[0]?.value === location.district
          ? districtSelect.selectedOptions[0].textContent
          : null;

      headerLocationLabel.textContent = selectedDistrict?.name || selectedOption || 'Житомир';

      return;
    }

    if (location?.lat != null && location?.lng != null) {
      headerLocationLabel.textContent = 'Моє місцезнаходження';
      return;
    }

    headerLocationLabel.textContent = 'Житомир';
  }

  function updateLocationUI(location) {
    if (districtSelect) {
      districtSelect.value = location?.district || '';
    }

    updateHeaderLocation(location);
  }

  async function loadDistricts() {
    if (!districtSelect) {
      updateHeaderLocation(getSavedLocation());
      return;
    }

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

      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Увесь Житомир';

      districtSelect.appendChild(placeholder);

      districts.forEach((district) => {
        const option = document.createElement('option');

        option.value = district.code;
        option.textContent = district.name;

        districtSelect.appendChild(option);
      });

      const savedLocation = getSavedLocation();

      updateLocationUI(savedLocation);

      if (savedLocation?.district) {
        const selectedDistrict = districts.find(
          (district) => district.code === savedLocation.district,
        );

        if (selectedDistrict) {
          setLocationStatus(`Обраний район: ${selectedDistrict.name}.`);
        } else {
          saveLocation(null);
          setLocationStatus('Показуються пропозиції з усього Житомира.');
        }
      } else if (savedLocation?.lat != null && savedLocation?.lng != null) {
        setLocationStatus('Використовується ваше місцезнаходження.');
      }
    } catch (error) {
      console.error('Failed to load districts:', error);
      setLocationStatus('Не вдалося завантажити список районів.');
      updateHeaderLocation(getSavedLocation());
    }
  }

  loadDistricts();

  window.addEventListener(LOCATION_CHANGE_EVENT, (event) => {
    const location = event.detail ?? getSavedLocation();

    updateLocationUI(location);

    if (location?.district) {
      const selectedDistrict = districts.find((district) => district.code === location.district);

      setLocationStatus(
        selectedDistrict ? `Обраний район: ${selectedDistrict.name}.` : 'Обраний район.',
      );
    } else if (location?.lat != null && location?.lng != null) {
      setLocationStatus('Використовується ваше місцезнаходження.');
    } else {
      setLocationStatus('Показуються пропозиції з усього Житомира.');
    }
  });

  districtSelect?.addEventListener('change', () => {
    const district = districtSelect.value;

    if (district) {
      const selectedDistrict = districtSelect.selectedOptions[0];

      saveLocation({ district });

      setLocationStatus(`Обраний район: ${selectedDistrict.textContent}.`);
    } else {
      saveLocation(null);
      setLocationStatus('Показуються пропозиції з усього Житомира.');
    }
  });

  const closeProfileMenu = () => {
    if (!profileMenuButton || !profileDropdown) return;

    profileDropdown.hidden = true;
    profileMenuButton.setAttribute('aria-expanded', 'false');
  };

  profileMenuButton?.addEventListener('click', (event) => {
    event.stopPropagation();

    const isExpanded = profileMenuButton.getAttribute('aria-expanded') === 'true';

    profileDropdown.hidden = isExpanded;
    profileMenuButton.setAttribute('aria-expanded', String(!isExpanded));
  });

  const closeCityMenu = () => {
    if (!cityMenuButton || !cityDropdown) return;

    cityDropdown.hidden = true;
    cityMenuButton.setAttribute('aria-expanded', 'false');
  };

  cityMenuButton?.addEventListener('click', (event) => {
    event.stopPropagation();

    const isExpanded = cityMenuButton.getAttribute('aria-expanded') === 'true';

    cityDropdown.hidden = isExpanded;
    cityMenuButton.setAttribute('aria-expanded', String(!isExpanded));

    if (!isExpanded) {
      closeProfileMenu();
    }
  });

  detectLocationButton?.addEventListener('click', () => {
    if (!navigator.geolocation) {
      setLocationStatus('Ваш браузер не підтримує визначення геолокації.');
      return;
    }

    detectLocationButton.disabled = true;
    setLocationStatus('Визначаємо ваше місцезнаходження...');

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;

        saveLocation({
          lat: latitude,
          lng: longitude,
        });

        setLocationStatus('Місцезнаходження визначено. Шукаємо пропозиції поблизу.');

        detectLocationButton.disabled = false;
      },
      (error) => {
        const messages = {
          1: 'Ви не надали дозвіл на визначення місцезнаходження.',
          2: 'Не вдалося визначити ваше місцезнаходження.',
          3: 'Час очікування геолокації вичерпано.',
        };

        setLocationStatus(messages[error.code] || 'Сталася помилка визначення місцезнаходження.');

        detectLocationButton.disabled = false;
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 60000,
      },
    );
  });

  const closeMobileMenu = () => {
    if (!mobileMenuButton || !mobileNavigation) return;

    mobileNavigation.hidden = true;
    mobileMenuButton.setAttribute('aria-expanded', 'false');
    mobileMenuButton.setAttribute('aria-label', 'Відкрити меню');
  };

  mobileMenuButton?.addEventListener('click', () => {
    const isExpanded = mobileMenuButton.getAttribute('aria-expanded') === 'true';

    mobileNavigation.hidden = isExpanded;
    mobileMenuButton.setAttribute('aria-expanded', String(!isExpanded));

    mobileMenuButton.setAttribute('aria-label', isExpanded ? 'Відкрити меню' : 'Закрити меню');
  });

  document.addEventListener('click', (event) => {
    if (
      profileDropdown &&
      !profileDropdown.contains(event.target) &&
      !profileMenuButton?.contains(event.target)
    ) {
      closeProfileMenu();
    }

    if (
      cityDropdown &&
      !cityDropdown.contains(event.target) &&
      !cityMenuButton?.contains(event.target)
    ) {
      closeCityMenu();
    }

    if (
      mobileNavigation &&
      !mobileNavigation.contains(event.target) &&
      !mobileMenuButton?.contains(event.target)
    ) {
      closeMobileMenu();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeProfileMenu();
      closeCityMenu();
      closeMobileMenu();
    }
  });

  mobileNavigation?.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', closeMobileMenu);
  });

  function getLogoutStatus(button) {
    let status = button.nextElementSibling;

    if (status?.dataset.logoutStatus === 'true') {
      return status;
    }

    status = document.createElement('p');
    status.className = 'shared-header__logout-status';
    status.dataset.logoutStatus = 'true';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    button.insertAdjacentElement('afterend', status);

    return status;
  }

  logoutButtons.forEach((button) => {
    button.addEventListener('click', async () => {
      const status = getLogoutStatus(button);

      logoutButtons.forEach((item) => {
        item.disabled = true;
      });

      status.textContent = '';

      try {
        const response = await api('/api/auth/logout', {
          method: 'POST',
        });

        if (response?.ok) {
          window.location.href = '/';
          return;
        }

        status.textContent = 'Не вдалося вийти з акаунта. Спробуйте ще раз.';
      } catch (error) {
        console.error('Logout failed:', error);

        status.textContent = 'Помилка з’єднання. Перевірте інтернет і спробуйте ще раз.';
      }

      logoutButtons.forEach((item) => {
        item.disabled = false;
      });
    });
  });
});
