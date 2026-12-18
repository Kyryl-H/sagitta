import { api } from './api.js';

document.addEventListener('DOMContentLoaded', () => {
  const profileMenuButton = document.querySelector('#profileMenuButton');
  const profileDropdown = document.querySelector('#profileDropdown');
  const mobileMenuButton = document.querySelector('#mobileMenuButton');
  const mobileNavigation = document.querySelector('#mobileNavigation');

  const logoutButtons = [
    document.querySelector('#logoutButton'),
    document.querySelector('#mobileLogoutButton'),
  ].filter(Boolean);

  // Initialize Lucide icons
  if (window.lucide) {
    window.lucide.createIcons();
  }

  // Toggle profile dropdown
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

  // Toggle mobile navigation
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
