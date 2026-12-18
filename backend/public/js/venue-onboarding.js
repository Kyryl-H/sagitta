import { api } from './api.js';

document.addEventListener('DOMContentLoaded', () => {
  const form = document.querySelector('#onboardingForm');

  if (!form) return;

  const nameInput = document.querySelector('#venueName');
  const addressInput = document.querySelector('#venueAddress');
  const phoneInput = document.querySelector('#venuePhone');
  const openingHoursInput = document.querySelector('#openingHours');
  const payoutIbanInput = document.querySelector('#payoutIban');
  const qualityInput = document.querySelector('#qualityAccepted');

  const latitudeInput = document.querySelector('#latitudeInput');
  const longitudeInput = document.querySelector('#longitudeInput');

  const latitudeLabel = document.querySelector('#latitude');
  const longitudeLabel = document.querySelector('#longitude');

  const message = document.querySelector('#formMessage');
  const submitButton = document.querySelector('#submitButton');

  let marker = null;
  let latitude = null;
  let longitude = null;

  let isLeaving = false;

  // ---------- Messages ----------

  function showMessage(text, isError = true) {
    message.textContent = text;
    message.classList.remove('hidden');
    message.classList.toggle('is-success', !isError);
  }

  function hideMessage() {
    message.textContent = '';
    message.classList.add('hidden');
  }

  // ---------- Phone ----------

  function normalizePhone(value) {
    let digits = value.replace(/\D/g, '');

    if (digits.startsWith('0')) {
      digits = `38${digits}`;
    } else if (!digits.startsWith('380')) {
      digits = `380${digits}`;
    }

    return `+${digits}`;
  }

  // ---------- Map ----------

  const map = L.map('venueMap').setView([50.2547, 28.6587], 13);

  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  }).addTo(map);

  function updateCoordinates(lat, lng) {
    latitude = Number(lat.toFixed(6));
    longitude = Number(lng.toFixed(6));

    latitudeInput.value = latitude;
    longitudeInput.value = longitude;

    latitudeLabel.textContent = latitude;
    longitudeLabel.textContent = longitude;
  }

  function setMarker(lat, lng) {
    if (!marker) {
      marker = L.marker([lat, lng], {
        draggable: true,
      }).addTo(map);

      marker.on('dragend', () => {
        const position = marker.getLatLng();

        updateCoordinates(position.lat, position.lng);
        hideMessage();
      });
    } else {
      marker.setLatLng([lat, lng]);
    }

    updateCoordinates(lat, lng);
    hideMessage();
  }

  map.on('click', (event) => {
    setMarker(event.latlng.lat, event.latlng.lng);
  });

  // ---------- Validation ----------

  function validateForm() {
    if (!nameInput.value.trim()) {
      showMessage('Вкажіть назву закладу.');
      nameInput.focus();
      return false;
    }

    if (nameInput.value.trim().length > 100) {
      showMessage('Назва закладу не може перевищувати 100 символів.');
      nameInput.focus();
      return false;
    }

    if (addressInput.value.trim().length < 5) {
      showMessage('Вкажіть повну адресу закладу.');
      addressInput.focus();
      return false;
    }

    if (!latitudeInput.value || !longitudeInput.value) {
      showMessage('Оберіть розташування закладу на карті.');
      document.querySelector('#venueMap').scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
      return false;
    }

    const phone = normalizePhone(phoneInput.value);

    if (!/^\+380\d{9}$/.test(phone)) {
      showMessage('Вкажіть коректний український номер телефону.');
      phoneInput.focus();
      return false;
    }

    if (openingHoursInput.value.trim().length < 3) {
      showMessage('Вкажіть графік роботи закладу.');
      openingHoursInput.focus();
      return false;
    }

    if (!qualityInput.checked) {
      showMessage('Підтвердіть відповідність продукції вимогам якості.');
      qualityInput.focus();
      return false;
    }

    return true;
  }

  // ---------- Submit ----------

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    hideMessage();

    if (!validateForm()) return;

    const body = {
      name: nameInput.value.trim(),
      address: addressInput.value.trim(),
      lat: Number(latitudeInput.value),
      lng: Number(longitudeInput.value),
      phone: normalizePhone(phoneInput.value),
      openingHours: openingHoursInput.value.trim(),
      payoutIban: payoutIbanInput.value.trim().toUpperCase() || null,
      qualityAccepted: qualityInput.checked,
    };

    submitButton.disabled = true;
    submitButton.textContent = 'Надсилання...';

    try {
      const result = await api('/api/venues', {
        method: 'POST',
        body,
      });

      // The session expired and could not be refreshed: api() is redirecting to /login
      if (!result) return;

      if (!result.ok) {
        const fieldErrors = result.data?.fields;

        if (fieldErrors && typeof fieldErrors === 'object') {
          const errors = Object.values(fieldErrors).flat().filter(Boolean);

          showMessage(
            errors.length ? errors.join(' ') : result.data?.error || 'Не вдалося створити заклад.',
          );
        } else {
          showMessage(result.data?.error || 'Не вдалося створити заклад.');
        }

        return;
      }

      showMessage('Заклад успішно надіслано на перевірку!', false);

      isLeaving = true;
      window.location.assign('/venue');
    } catch (error) {
      console.error('Venue creation error:', error);

      showMessage(
        'Не вдалося зв’язатися із сервером. Перевірте підключення до інтернету та спробуйте ще раз.',
      );
    } finally {
      // Keep the button disabled while /venue loads, or a second click creates a second venue
      if (!isLeaving) {
        submitButton.disabled = false;
        submitButton.textContent = 'Надіслати заклад на перевірку';
      }
    }
  });

  // ---------- Hide the message while the user edits the form ----------

  form.addEventListener('input', hideMessage);
  form.addEventListener('change', hideMessage);

  // Back from /venue restores this page from the bfcache with the button disabled
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) {
      isLeaving = false;
      hideMessage();
      submitButton.disabled = false;
      submitButton.textContent = 'Надіслати заклад на перевірку';
    }
  });

  // Leaflet needs a size recalculation once the page layout has settled
  setTimeout(() => {
    map.invalidateSize();
  }, 100);
});
