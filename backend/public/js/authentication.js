import { api } from './api.js';
document.addEventListener('DOMContentLoaded', () => {
  // ---------- Elements ----------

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
  const formStatus = document.getElementById('formStatus');

  const nameInput = document.getElementById('name');
  const phoneInput = document.getElementById('phone');
  const passwordInput = document.getElementById('password');
  const togglePassword = document.getElementById('togglePassword');
  const passwordHint = document.getElementById('passwordHint');
  const agreementInput = document.getElementById('agreement');

  const venueNameInput = document.getElementById('venueName');
  const venueAddressInput = document.getElementById('venueAddress');
  const venuePhoneInput = document.getElementById('venuePhone');
  const openingTimeInput = document.getElementById('openingTime');
  const closingTimeInput = document.getElementById('closingTime');
  const qualityInput = document.getElementById('qualityGuarantee');

  // Map
  const venueMapElement = document.getElementById('venueMap');
  const latitudeElement = document.getElementById('latitude');
  const longitudeElement = document.getElementById('longitude');
  const venueLatitudeInput = document.getElementById('venueLatitude');
  const venueLongitudeInput = document.getElementById('venueLongitude');

  const roleInputs = document.querySelectorAll('input[name="role"]');

  let currentMode = 'register';
  let venueMap = null;
  let venueMarker = null;

  const PHONE_ERROR = 'Введіть номер у форматі +380XXXXXXXXX.';

  function updateIcons() {
    if (window.lucide) {
      window.lucide.createIcons();
    }
  }

  // ---------- Routing (/login, /register, /register/venue) ----------

  function parsePath() {
    const path = location.pathname.replace(/\/+$/, '') || '/';

    if (path === '/login') return { mode: 'login', role: 'buyer' };
    if (path === '/register/venue') return { mode: 'register', role: 'venue' };

    return { mode: 'register', role: 'buyer' };
  }

  function pathFor(mode, role) {
    if (mode === 'login') return '/login';

    return role === 'venue' ? '/register/venue' : '/register';
  }

  // Changes the URL (without reload) and re-renders the page
  function navigate(mode, role) {
    const target = pathFor(mode, role);

    if (location.pathname.replace(/\/+$/, '') !== target) {
      history.pushState(null, '', target);
    }

    render({ mode, role });
  }

  window.addEventListener('popstate', () => {
    render(parsePath());
  });

  // ---------- Roles ----------

  // Role values match the database: "buyer" | "venue"
  function getSelectedRole() {
    return document.querySelector('input[name="role"]:checked')?.value;
  }

  function setRole(role) {
    roleInputs.forEach((input) => {
      input.checked = input.value === role;
      input.closest('.role-card').classList.toggle('selected', input.checked);
    });
  }

  function updateRoleFields() {
    const isVenue = getSelectedRole() === 'venue';

    venueGroup.hidden = currentMode === 'login' || !isVenue;

    if (!venueGroup.hidden) {
      setTimeout(initializeVenueMap, 100);
    }
  }

  roleInputs.forEach((input) => {
    input.addEventListener('change', () => {
      navigate('register', input.value);
    });
  });

  // ---------- Password ----------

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
    setPasswordVisibility(passwordInput.type !== 'text');
  });

  // ---------- Render (login / register mode) ----------

  function render({ mode, role }) {
    currentMode = mode;

    const isLogin = mode === 'login';

    setRole(role);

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

    clearAllErrors();
    setPasswordVisibility(false);
    updateRoleFields();
  }

  loginTab.addEventListener('click', () => {
    navigate('login', getSelectedRole());
  });

  registerTab.addEventListener('click', () => {
    navigate('register', getSelectedRole());
  });

  loginLink.addEventListener('click', (event) => {
    if (event.target.closest('#footerSwitch')) {
      event.preventDefault();

      navigate(currentMode === 'login' ? 'register' : 'login', getSelectedRole());
    }
  });

  // ---------- Map ----------

  function setVenueCoordinates(lat, lng) {
    const latitude = lat.toFixed(6);
    const longitude = lng.toFixed(6);

    latitudeElement.textContent = latitude;
    longitudeElement.textContent = longitude;

    venueLatitudeInput.value = latitude;
    venueLongitudeInput.value = longitude;

    clearError(venueMapElement);
  }

  function initializeVenueMap() {
    if (!venueMapElement) {
      console.error('Element #venueMap not found.');
      return;
    }

    if (typeof L === 'undefined') {
      console.error('Leaflet failed to load.');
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

  // ---------- Phone: +380XXXXXXXXX ----------

  // Removes spaces, dashes and brackets; turns 0XXXXXXXXX and 380XXXXXXXXX into +380XXXXXXXXX
  function normalizePhone(raw) {
    const cleaned = raw.replace(/[\s()-]/g, '');

    if (cleaned.startsWith('0')) return `+38${cleaned}`;
    if (cleaned.startsWith('380')) return `+${cleaned}`;

    return cleaned;
  }

  function isValidPhone(raw) {
    return /^\+380\d{9}$/.test(normalizePhone(raw));
  }

  // The field always starts with "+380" (it cannot be deleted)
  // and the rest is formatted as "+380 XX XXX XX XX"
  function applyPhoneMask(input) {
    let digits = input.value.replace(/\D/g, '');

    if ('380'.startsWith(digits)) {
      // Empty value or the user is deleting the prefix itself
      digits = '';
    } else {
      if (digits.startsWith('380')) digits = digits.slice(3); // the fixed prefix
      if (digits.startsWith('380')) digits = digits.slice(3); // a pasted full number
      if (digits.startsWith('0')) digits = digits.slice(1); // a number typed as 0XXXXXXXXX
    }

    digits = digits.slice(0, 9);

    const parts = [
      digits.slice(0, 2),
      digits.slice(2, 5),
      digits.slice(5, 7),
      digits.slice(7, 9),
    ].filter(Boolean);

    input.value = ['+380', ...parts].join(' ');
  }

  function attachPhoneMask(input) {
    applyPhoneMask(input);

    input.addEventListener('input', () => applyPhoneMask(input));

    // Keep the cursor after the prefix when the field is focused
    input.addEventListener('focus', () => {
      setTimeout(() => {
        const end = input.value.length;
        input.setSelectionRange(end, end);
      }, 0);
    });
  }

  // A field that contains only the prefix counts as empty
  function isPhoneEmpty(raw) {
    return normalizePhone(raw) === '+380';
  }

  attachPhoneMask(phoneInput);
  attachPhoneMask(venuePhoneInput);

  // ---------- Inline errors ----------

  // Error text is inserted right after the field (or after its wrapper)
  function getErrorAnchor(field) {
    return field.closest('.agreement') || field.closest('.password-wrapper') || field;
  }

  function showError(field, message) {
    const errorId = `${field.id}-error`;
    let errorElement = document.getElementById(errorId);

    if (!errorElement) {
      errorElement = document.createElement('p');
      errorElement.id = errorId;
      errorElement.className = 'field-error';
      errorElement.setAttribute('role', 'alert');

      getErrorAnchor(field).insertAdjacentElement('afterend', errorElement);
    }

    errorElement.textContent = message;

    field.classList.add('is-invalid');
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', errorId);
  }

  function clearError(field) {
    document.getElementById(`${field.id}-error`)?.remove();

    field.classList.remove('is-invalid');
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  }

  function clearAllErrors() {
    form.querySelectorAll('.is-invalid').forEach(clearError);
    formStatus.hidden = true;
  }

  // Error disappears as soon as the user edits the field
  form.addEventListener('input', (event) => clearError(event.target));
  form.addEventListener('change', (event) => clearError(event.target));

  // ---------- Validation ----------

  // Returns a list of { field, message } in DOM order
  function validate() {
    const errors = [];
    const fail = (field, message) => errors.push({ field, message });

    const isRegister = currentMode === 'register';
    const isVenue = isRegister && getSelectedRole() === 'venue';

    if (isVenue) {
      if (!venueNameInput.value.trim()) {
        fail(venueNameInput, 'Вкажіть назву закладу.');
      }

      if (!venueAddressInput.value.trim()) {
        fail(venueAddressInput, 'Вкажіть адресу закладу.');
      }

      if (!venueLatitudeInput.value || !venueLongitudeInput.value) {
        fail(venueMapElement, 'Оберіть розташування закладу на карті.');
      }

      if (isPhoneEmpty(venuePhoneInput.value)) {
        fail(venuePhoneInput, 'Вкажіть телефон закладу.');
      } else if (!isValidPhone(venuePhoneInput.value)) {
        fail(venuePhoneInput, PHONE_ERROR);
      }

      if (!openingTimeInput.value) {
        fail(openingTimeInput, 'Вкажіть час відкриття.');
      }

      if (!closingTimeInput.value) {
        fail(closingTimeInput, 'Вкажіть час закриття.');
      } else if (openingTimeInput.value === closingTimeInput.value) {
        fail(closingTimeInput, 'Час закриття не може збігатися з часом відкриття.');
      }

      // The venue photo is optional, so it is not validated

      if (!qualityInput.checked) {
        fail(qualityInput, 'Підтвердіть гарантію якості продукції.');
      }
    }

    if (isRegister && nameInput.value.trim().length < 2) {
      fail(nameInput, 'Ім’я повинно містити щонайменше 2 символи.');
    }

    if (isPhoneEmpty(phoneInput.value)) {
      fail(phoneInput, 'Введіть номер телефону.');
    } else if (!isValidPhone(phoneInput.value)) {
      fail(phoneInput, PHONE_ERROR);
    }

    if (!passwordInput.value) {
      fail(passwordInput, 'Введіть пароль.');
    } else if (passwordInput.value.length < 8) {
      fail(passwordInput, 'Пароль повинен містити щонайменше 8 символів.');
    } else if (isRegister && !/\d/.test(passwordInput.value)) {
      fail(passwordInput, 'Пароль повинен містити хоча б одну цифру.');
    }

    if (isRegister && !agreementInput.checked) {
      fail(agreementInput, 'Потрібно погодитися з умовами використання.');
    }

    return errors;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    clearAllErrors();

    const errors = validate();

    if (errors.length > 0) {
      errors.forEach(({ field, message }) => showError(field, message));

      const firstField = errors[0].field;

      firstField.scrollIntoView({ behavior: 'smooth', block: 'center' });
      firstField.focus?.({ preventScroll: true });

      return;
    }

    // Login
    if (currentMode === 'login') {
      submitButton.disabled = true;
      submitButton.textContent = 'Входимо...';

      try {
        const result = await api('/api/auth/login', {
          method: 'POST',
          body: {
            phone: normalizePhone(phoneInput.value),
            password: passwordInput.value,
          },
        });

        if (!result) return;

        if (result.ok) {
          const role = result.data?.user?.role;

          if (role === 'venue') {
            window.location.href = '/venue';
            return;
          }

          if (role === 'buyer') {
            window.location.href = '/';
            return;
          }

          formStatus.textContent = 'Вхід успішний, але для цього акаунта кабінет поки недоступний.';
          formStatus.hidden = false;
          return;
        }

        const data = result.data;

        if (data?.fields?.phone) {
          showError(phoneInput, data.fields.phone);
        }

        if (data?.fields?.password) {
          showError(passwordInput, data.fields.password);
        }

        formStatus.textContent =
          data?.error ||
          (result.status === 500
            ? 'Сталася помилка сервера. Спробуйте пізніше.'
            : 'Не вдалося увійти. Перевірте введені дані.');

        formStatus.hidden = false;
      } catch (error) {
        console.error('Login error:', error);

        formStatus.textContent = 'Не вдалося з’єднатися із сервером. Спробуйте пізніше.';

        formStatus.hidden = false;
      } finally {
        submitButton.disabled = false;
        submitButton.textContent = 'Увійти';
      }

      return;
    }

    // Registration is not connected yet
    formStatus.textContent =
      getSelectedRole() === 'venue'
        ? 'Дані закладу заповнені. Заявку можна подавати на перевірку.'
        : 'Форма реєстрації заповнена правильно.';

    formStatus.hidden = false;
  });

  // ---------- Init ----------

  render(parsePath());
});
