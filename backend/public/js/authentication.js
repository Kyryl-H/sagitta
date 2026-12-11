document.addEventListener('DOMContentLoaded', () => {
  // елементи

  const form = document.getElementById('registerForm');

  const loginTab = document.getElementById('loginTab');
  const registerTab = document.getElementById('registerTab');

  const formTitle = document.getElementById('formTitle');
  const formSubtitle = document.getElementById('formSubtitle');

  const roleGroup = document.getElementById('roleGroup');
  const nameGroup = document.getElementById('nameGroup');
  const venueGroup = document.getElementById('venueGroup');
  const agreementGroup = document.getElementById('agreementGroup');

  const submitButton = document.getElementById('submitButton');
  const loginLink = document.getElementById('loginLink');

  const passwordInput = document.getElementById('password');
  const togglePassword = document.getElementById('togglePassword');
  const passwordHint = document.getElementById('passwordHint');

  // карта
  const venueMapElement = document.getElementById('venueMap');
  const latitudeElement = document.getElementById('latitude');
  const longitudeElement = document.getElementById('longitude');

  const venueLatitudeInput = document.getElementById('venueLatitude');
  const venueLongitudeInput = document.getElementById('venueLongitude');

  let currentMode = 'register';

  let venueMap = null;
  let venueMarker = null;

  function updateIcons() {
    if (window.lucide) {
      window.lucide.createIcons();
    }
  }

  // Ролі
  function getSelectedRole() {
    return document.querySelector('input[name="role"]:checked')?.value;
  }

  function updateRoleFields() {
    const isVenue = getSelectedRole() === 'venue';

    venueGroup.hidden = currentMode === 'login' || !isVenue;

    if (!venueGroup.hidden) {
      setTimeout(initializeVenueMap, 100);
    }
  }

  //  парль

  function setPasswordVisibility(isVisible) {
    passwordInput.type = isVisible ? 'text' : 'password';

    togglePassword.innerHTML = isVisible
      ? '<i data-lucide="eye-off"></i>'
      : '<i data-lucide="eye"></i>';

    togglePassword.setAttribute('aria-label', isVisible ? 'Приховати пароль' : 'Показати пароль');

    togglePassword.setAttribute('aria-pressed', String(isVisible));

    updateIcons();
  }

  togglePassword.addEventListener('click', () => {
    const isVisible = passwordInput.type === 'text';

    setPasswordVisibility(!isVisible);
  });

  // перемикання входа і реєстр
  function switchMode(mode) {
    currentMode = mode;

    const isLogin = mode === 'login';

    formTitle.textContent = isLogin ? 'З поверненням!' : 'Створіть акаунт';

    formSubtitle.textContent = isLogin
      ? 'Увійдіть до свого акаунта'
      : 'Лише телефон і пароль — без email';

    loginTab.classList.toggle('active', isLogin);
    registerTab.classList.toggle('active', !isLogin);

    roleGroup.hidden = isLogin;
    nameGroup.hidden = isLogin;
    agreementGroup.hidden = isLogin;
    passwordHint.hidden = isLogin;

    submitButton.textContent = isLogin ? 'Увійти' : 'Зареєструватися';

    loginLink.innerHTML = isLogin
      ? 'Ще не маєте акаунта? <a href="#" id="footerSwitch">Зареєструватися</a>'
      : 'Вже маєте акаунт? <a href="#" id="footerSwitch">Увійти</a>';

    setPasswordVisibility(false);

    updateRoleFields();
  }

  loginTab.addEventListener('click', () => {
    switchMode('login');
  });

  registerTab.addEventListener('click', () => {
    switchMode('register');
  });

  loginLink.addEventListener('click', (event) => {
    if (event.target.closest('#footerSwitch')) {
      event.preventDefault();

      switchMode(currentMode === 'login' ? 'register' : 'login');
    }
  });

  // перем ролей
  const roleInputs = document.querySelectorAll('input[name="role"]');

  roleInputs.forEach((input) => {
    input.addEventListener('change', () => {
      document.querySelectorAll('.role-card').forEach((card) => {
        card.classList.remove('selected');
      });

      input.closest('.role-card').classList.add('selected');

      updateRoleFields();
    });
  });

  // карта
  function setVenueCoordinates(lat, lng) {
    const latitude = lat.toFixed(6);
    const longitude = lng.toFixed(6);

    latitudeElement.textContent = latitude;
    longitudeElement.textContent = longitude;

    venueLatitudeInput.value = latitude;
    venueLongitudeInput.value = longitude;
  }

  function initializeVenueMap() {
    if (!venueMapElement) {
      console.error('Не знайдено елемент venueMap.');
      return;
    }

    if (typeof L === 'undefined') {
      console.error('Leaflet не завантажився.');
      return;
    }

    if (venueMap) {
      venueMap.invalidateSize();
      return;
    }

    venueMap = L.map('venueMap').setView([50.2547, 28.6587], 13);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(venueMap);

    venueMap.on('click', (event) => {
      const position = event.latlng;

      if (venueMarker) {
        venueMarker.setLatLng(position);
      } else {
        venueMarker = L.marker(position, {
          draggable: true,
        }).addTo(venueMap);

        venueMarker.on('dragend', (dragEvent) => {
          const newPosition = dragEvent.target.getLatLng();

          setVenueCoordinates(newPosition.lat, newPosition.lng);
        });
      }

      venueMarker.bindPopup('Розташування вашого закладу').openPopup();

      setVenueCoordinates(position.lat, position.lng);
    });

    setTimeout(() => {
      venueMap.invalidateSize();
    }, 100);
  }

  // перевірка
  function isValidPhone(phone) {
    return /^\+?[0-9\s()-]{10,20}$/.test(phone);
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();

    const name = document.getElementById('name').value.trim();
    const phone = document.getElementById('phone').value.trim();
    const password = passwordInput.value;

    if (!phone || !password) {
      alert('Заповніть номер телефону та пароль.');
      return;
    }

    if (!isValidPhone(phone)) {
      alert('Введіть коректний номер телефону.');
      return;
    }

    if (password.length < 8) {
      alert('Пароль повинен містити щонайменше 8 символів.');
      return;
    }

    if (currentMode === 'register') {
      if (name.length < 2) {
        alert('Ім’я повинно містити щонайменше 2 символи.');
        return;
      }

      if (!/\d/.test(password)) {
        alert('Пароль повинен містити хоча б одну цифру.');
        return;
      }

      const agreement = document.getElementById('agreement');

      if (!agreement.checked) {
        alert('Потрібно погодитися з умовами використання.');
        return;
      }

      if (getSelectedRole() === 'venue') {
        const venueName = document.getElementById('venueName').value.trim();
        const venueAddress = document.getElementById('venueAddress').value.trim();
        const venuePhone = document.getElementById('venuePhone').value.trim();

        const openingTime = document.getElementById('openingTime').value;
        const closingTime = document.getElementById('closingTime').value;

        const venuePhoto = document.getElementById('venuePhoto');
        const qualityGuarantee = document.getElementById('qualityGuarantee');

        if (!venueLatitudeInput.value || !venueLongitudeInput.value) {
          alert('Оберіть розташування закладу на карті.');
          return;
        }

        if (!venueName || !venueAddress || !venuePhone) {
          alert('Заповніть назву, адресу та телефон закладу.');
          return;
        }

        if (!isValidPhone(venuePhone)) {
          alert('Введіть коректний телефон закладу.');
          return;
        }

        if (!openingTime || !closingTime) {
          alert('Вкажіть години роботи закладу.');
          return;
        }

        if (openingTime === closingTime) {
          alert('Час відкриття та закриття не може бути однаковим.');
          return;
        }

        if (!venuePhoto.files.length) {
          alert('Додайте фото закладу.');
          return;
        }

        if (!qualityGuarantee.checked) {
          alert('Підтвердіть гарантію якості продукції.');
          return;
        }

        alert('Дані закладу заповнені! Заявка готова до подання на перевірку.');

        return;
      }

      // Реєстрація покупця
      alert('Форма реєстрації покупця заповнена правильно!');
    } else {
      // Вхід
      alert('Форма входу заповнена правильно!');
    }
  });

  setPasswordVisibility(false);
  updateRoleFields();
  updateIcons();
});
