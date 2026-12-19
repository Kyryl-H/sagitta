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

  const roleInputs = document.querySelectorAll('input[name="role"]');

  // Shown only when the server has Google keys (views/authentication.ejs)
  const googleButton = document.getElementById('googleButton');

  let currentMode = 'register';

  const PHONE_ERROR = 'Введіть номер у форматі +380XXXXXXXXX.';

  // ---------- Icons ----------

  function updateIcons() {
    if (window.lucide) {
      window.lucide.createIcons();
    }
  }

  // ---------- Routing ----------

  function parsePath() {
    const path = location.pathname.replace(/\/+$/, '') || '/';

    if (path === '/login') {
      return { mode: 'login', role: 'buyer' };
    }

    if (path === '/register/venue') {
      return { mode: 'register', role: 'venue' };
    }

    return { mode: 'register', role: 'buyer' };
  }

  function pathFor(mode, role) {
    if (mode === 'login') {
      return '/login';
    }

    return role === 'venue' ? '/register/venue' : '/register';
  }

  function navigate(mode, role) {
    const target = pathFor(mode, role);

    if (location.pathname.replace(/\/+$/, '') !== target) {
      // Keep ?next= when switching between the login and registration tabs
      history.pushState(null, '', target + location.search);
    }

    render({ mode, role });
  }

  window.addEventListener('popstate', () => {
    render(parsePath());
  });

  // ---------- Roles ----------

  function getSelectedRole() {
    return document.querySelector('input[name="role"]:checked')?.value;
  }

  function setRole(role) {
    roleInputs.forEach((input) => {
      input.checked = input.value === role;

      input.closest('.role-card')?.classList.toggle('selected', input.checked);
    });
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

  // ---------- Render ----------

  function render({ mode, role }) {
    currentMode = mode;

    const isLogin = mode === 'login';

    setRole(role);

    formTitle.textContent = isLogin ? 'З поверненням!' : 'Створіть акаунт';

    formSubtitle.textContent = isLogin
      ? 'Увійдіть до свого акаунта'
      : googleButton
        ? 'Телефон і пароль або акаунт Google'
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

  // ---------- Phone ----------

  function normalizePhone(raw) {
    const cleaned = raw.replace(/[\s()-]/g, '');

    if (cleaned.startsWith('0')) {
      return `+38${cleaned}`;
    }

    if (cleaned.startsWith('380')) {
      return `+${cleaned}`;
    }

    return cleaned;
  }

  function isValidPhone(raw) {
    return /^\+380\d{9}$/.test(normalizePhone(raw));
  }

  function applyPhoneMask(input) {
    let digits = input.value.replace(/\D/g, '');

    if ('380'.startsWith(digits)) {
      digits = '';
    } else {
      if (digits.startsWith('380')) {
        digits = digits.slice(3);
      }

      if (digits.startsWith('380')) {
        digits = digits.slice(3);
      }

      if (digits.startsWith('0')) {
        digits = digits.slice(1);
      }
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

    input.addEventListener('input', () => {
      applyPhoneMask(input);
    });

    input.addEventListener('focus', () => {
      setTimeout(() => {
        const end = input.value.length;
        input.setSelectionRange(end, end);
      }, 0);
    });
  }

  function isPhoneEmpty(raw) {
    return normalizePhone(raw) === '+380';
  }

  attachPhoneMask(phoneInput);

  // ---------- Inline Errors ----------

  function getErrorAnchor(field) {
    return field.closest('.agreement') || field.closest('.password-wrapper') || field;
  }

  function showError(field, message) {
    if (!field) {
      return;
    }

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
    if (!field?.id) {
      return;
    }

    document.getElementById(`${field.id}-error`)?.remove();

    field.classList.remove('is-invalid');
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  }

  function clearAllErrors() {
    form.querySelectorAll('.is-invalid').forEach((field) => {
      clearError(field);
    });

    formStatus.hidden = true;
    formStatus.textContent = '';
  }

  form.addEventListener('input', (event) => {
    clearError(event.target);
  });

  form.addEventListener('change', (event) => {
    clearError(event.target);
  });

  // ---------- Validation ----------

  function validate() {
    const errors = [];
    const fail = (field, message) => errors.push({ field, message });

    const isRegister = currentMode === 'register';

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

  // ---------- API Field Errors ----------

  function showApiFieldErrors(fields) {
    if (!fields) {
      return;
    }

    const fieldMap = {
      name: nameInput,
      phone: phoneInput,
      password: passwordInput,
      termsAccepted: agreementInput,
    };

    Object.entries(fields).forEach(([key, message]) => {
      const field = fieldMap[key];

      if (field && typeof message === 'string') {
        showError(field, message);
      }
    });
  }

  // ---------- Redirect after login ----------

  let isLeaving = false;

  // ?next= is set by requirePageRole on the server. Same rules as safeNextPath:
  // only relative paths inside our site, so the link can't send users to another domain.
  function getNextPath() {
    const next = new URLSearchParams(location.search).get('next');

    if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
      return null;
    }

    return next;
  }

  function leaveTo(url) {
    isLeaving = true;
    window.location.assign(url);
  }

  // ---------- Submit ----------

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    if (submitButton.disabled) {
      return;
    }

    clearAllErrors();

    const errors = validate();

    if (errors.length > 0) {
      errors.forEach(({ field, message }) => {
        showError(field, message);
      });

      const firstField = errors[0].field;

      firstField.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });

      firstField.focus?.({ preventScroll: true });

      return;
    }

    const isLogin = currentMode === 'login';
    const role = getSelectedRole();

    submitButton.disabled = true;
    submitButton.textContent = isLogin ? 'Входимо...' : 'Реєструємося...';

    try {
      const result = isLogin
        ? await api('/api/auth/login', {
            method: 'POST',
            body: {
              phone: normalizePhone(phoneInput.value),
              password: passwordInput.value,
            },
          })
        : await api('/api/auth/register', {
            method: 'POST',
            body: {
              name: nameInput.value.trim(),
              phone: normalizePhone(phoneInput.value),
              password: passwordInput.value,
              role,
              termsAccepted: agreementInput.checked,
            },
          });

      if (!result) {
        return;
      }

      if (result.ok) {
        const userRole = result.data?.user?.role;
        const next = getNextPath();

        if (userRole === 'venue') {
          // A new venue owner has to create the venue first, whatever ?next= says
          leaveTo(isLogin ? next || '/venue' : '/venue/onboarding');
          return;
        }

        if (userRole === 'buyer') {
          leaveTo(next || '/');
          return;
        }

        formStatus.textContent = isLogin
          ? 'Вхід успішний, але для цього акаунта кабінет поки недоступний.'
          : 'Акаунт створено, але не вдалося визначити його роль.';

        formStatus.hidden = false;
        return;
      }

      const data = result.data;

      showApiFieldErrors(data?.fields);

      formStatus.textContent =
        data?.error ||
        (result.status === 500
          ? 'Сталася помилка сервера. Спробуйте пізніше.'
          : isLogin
            ? 'Не вдалося увійти. Перевірте введені дані.'
            : 'Не вдалося зареєструватися. Перевірте введені дані.');

      formStatus.hidden = false;
    } catch (error) {
      console.error(isLogin ? 'Login error:' : 'Registration error:', error);

      formStatus.textContent = 'Не вдалося з’єднатися із сервером. Спробуйте пізніше.';

      formStatus.hidden = false;
    } finally {
      // While the next page loads the button stays disabled: no second submit
      if (!isLeaving) {
        submitButton.disabled = false;
        submitButton.textContent = isLogin ? 'Увійти' : 'Зареєструватися';
      }
    }
  });

  // ---------- Sign in with Google ----------

  // Codes from /api/auth/google/callback (google.routes.ts)
  const GOOGLE_ERRORS = {
    cancelled: 'Вхід через Google скасовано.',
    no_account:
      'Акаунта з цим Google ще немає. Оберіть роль, погодьтеся з умовами й натисніть «Продовжити з Google».',
    terms: 'Щоб створити акаунт, погодьтеся з умовами використання.',
    unverified_email: 'Google не підтвердив пошту цього акаунта. Оберіть інший акаунт.',
    email_taken: 'Ця пошта вже прив’язана до іншого акаунта Їжика.',
    expired: 'Сторінка входу застаріла. Спробуйте ще раз.',
    unavailable: 'Вхід через Google зараз недоступний. Увійдіть за телефоном.',
    failed: 'Не вдалося увійти через Google. Спробуйте ще раз.',
  };

  googleButton?.addEventListener('click', () => {
    const isRegister = currentMode === 'register';

    clearAllErrors();

    // A new account needs the same accepted terms as the form
    if (isRegister && !agreementInput.checked) {
      showError(agreementInput, 'Потрібно погодитися з умовами використання.');
      agreementInput.focus();
      return;
    }

    const params = new URLSearchParams({
      intent: isRegister ? 'register' : 'login',
      role: getSelectedRole() || 'buyer',
    });

    const next = getNextPath();
    if (next) params.set('next', next);
    if (isRegister) params.set('terms', '1');

    googleButton.disabled = true;
    leaveTo(`/api/auth/google?${params.toString()}`);
  });

  // After a failed Google sign-in the server comes back with ?google_error=<code>
  function showGoogleError() {
    const url = new URL(location.href);
    const code = url.searchParams.get('google_error');

    if (!code) return;

    formStatus.textContent = GOOGLE_ERRORS[code] || GOOGLE_ERRORS.failed;
    formStatus.hidden = false;

    // Don't show it again after a reload; ?next= stays
    url.searchParams.delete('google_error');
    history.replaceState(null, '', url.pathname + url.search);
  }

  // ---------- Init ----------

  render(parsePath());
  showGoogleError();

  // Back from the next page restores this one from the bfcache with the button disabled
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      isLeaving = false;
      submitButton.disabled = false;
      if (googleButton) googleButton.disabled = false;
      submitButton.textContent = currentMode === 'login' ? 'Увійти' : 'Зареєструватися';
    }
  });
});
