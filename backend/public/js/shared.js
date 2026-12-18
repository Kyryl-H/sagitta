import { api } from './api.js';

document.addEventListener('DOMContentLoaded', () => {
  const profileMenuButton = document.querySelector('#profileMenuButton');
  const profileDropdown = document.querySelector('#profileDropdown');

  const mobileMenuButton = document.querySelector('#mobileMenuButton');
  const mobileNavigation = document.querySelector('#mobileNavigation');

  const cityMenuButton = document.querySelector('#cityMenuButton');
  const cityDropdown = document.querySelector('#cityDropdown');

  const districtSelect = document.querySelector('#headerDistrictSelect');
  const detectLocationButton = document.querySelector('#detectLocationButton');
  const locationStatus = document.querySelector('#locationStatus');

  const LOCATION_STORAGE_KEY = 'izhykLocation';

  const logoutButtons = [
    document.querySelector('#logoutButton'),
    document.querySelector('#mobileLogoutButton'),
  ].filter(Boolean);

  // Initialize Lucide icons
  if (window.lucide) {
    window.lucide.createIcons();
  }

  // Read saved location
  function getSavedLocation() {
    try {
      const savedLocation = localStorage.getItem(LOCATION_STORAGE_KEY);

      return savedLocation ? JSON.parse(savedLocation) : null;
    } catch (error) {
      console.error('Не вдалося прочитати збережене місце:', error);
      return null;
    }
  }

  // Save location and notify the current page
  function saveLocation(location) {
    try {
      localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(location));

      window.dispatchEvent(
        new CustomEvent('izhyk:locationchange', {
          detail: location,
        }),
      );
    } catch (error) {
      console.error('Не вдалося зберегти місце:', error);
    }
  }

  // Update location status
  function setLocationStatus(message) {
    if (locationStatus) {
      locationStatus.textContent = message;
    }
  }

  // Load districts from API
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
      const districts = Array.isArray(result.districts) ? result.districts : [];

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

      if (savedLocation?.district) {
        const districtExists = districts.some(
          (district) => district.code === savedLocation.district,
        );

        if (districtExists) {
          districtSelect.value = savedLocation.district;

          const selectedDistrict = districts.find(
            (district) => district.code === savedLocation.district,
          );

          setLocationStatus(`Обраний район: ${selectedDistrict.name}.`);
        }
      } else if (savedLocation?.lat != null && savedLocation?.lng != null) {
        setLocationStatus('Використовується ваше місцезнаходження.');
      }
    } catch (error) {
      console.error('Не вдалося завантажити райони:', error);
      setLocationStatus('Не вдалося завантажити список районів.');
    }
  }

  loadDistricts();

  // Select a district
  districtSelect?.addEventListener('change', () => {
    const district = districtSelect.value;

    if (district) {
      saveLocation({ district });

      const selectedDistrict = districtSelect.selectedOptions[0];

      setLocationStatus(`Обраний район: ${selectedDistrict.textContent}.`);
    } else {
      saveLocation(null);
      setLocationStatus('Показуються пропозиції з усього Житомира.');
    }
  });

  // Close profile dropdown
  const closeProfileMenu = () => {
    if (!profileMenuButton || !profileDropdown) return;

    profileDropdown.hidden = true;
    profileMenuButton.setAttribute('aria-expanded', 'false');
  };

  // Toggle profile dropdown
  profileMenuButton?.addEventListener('click', (event) => {
    event.stopPropagation();

    const isExpanded = profileMenuButton.getAttribute('aria-expanded') === 'true';

    profileDropdown.hidden = isExpanded;
    profileMenuButton.setAttribute('aria-expanded', String(!isExpanded));
  });

  // Close city dropdown
  const closeCityMenu = () => {
    if (!cityMenuButton || !cityDropdown) return;

    cityDropdown.hidden = true;
    cityMenuButton.setAttribute('aria-expanded', 'false');
  };

  // Toggle city dropdown
  cityMenuButton?.addEventListener('click', (event) => {
    event.stopPropagation();

    const isExpanded = cityMenuButton.getAttribute('aria-expanded') === 'true';

    cityDropdown.hidden = isExpanded;
    cityMenuButton.setAttribute('aria-expanded', String(!isExpanded));

    if (!isExpanded) {
      closeProfileMenu();
    }
  });

  // Detect user's location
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

        if (districtSelect) {
          districtSelect.value = '';
        }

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

  // Close mobile navigation
  const closeMobileMenu = () => {
    if (!mobileMenuButton || !mobileNavigation) return;

    mobileNavigation.hidden = true;
    mobileMenuButton.setAttribute('aria-expanded', 'false');
    mobileMenuButton.setAttribute('aria-label', 'Відкрити меню');
  };

  // Toggle mobile navigation
  mobileMenuButton?.addEventListener('click', () => {
    const isExpanded = mobileMenuButton.getAttribute('aria-expanded') === 'true';

    mobileNavigation.hidden = isExpanded;
    mobileMenuButton.setAttribute('aria-expanded', String(!isExpanded));

    mobileMenuButton.setAttribute('aria-label', isExpanded ? 'Відкрити меню' : 'Закрити меню');
  });

  // Close menus when clicking outside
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

  // Close menus with Escape
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeProfileMenu();
      closeCityMenu();
      closeMobileMenu();
    }
  });

  // Close mobile menu after navigation
  mobileNavigation?.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', closeMobileMenu);
  });

  // Logout from the current session
  logoutButtons.forEach((button) => {
    button.addEventListener('click', async () => {
      button.disabled = true;

      try {
        const response = await api('/api/auth/logout', {
          method: 'POST',
        });

        if (response?.ok) {
          window.location.href = '/';
          return;
        }

        button.disabled = false;
        alert('Не вдалося вийти з акаунта. Спробуйте ще раз.');
      } catch {
        button.disabled = false;
        alert('Помилка з’єднання. Перевірте інтернет і спробуйте ще раз.');
      }
    });
  });
});
