const LOCATION_STORAGE_KEY = 'izhyk.location';
const LOCATION_CHANGE_EVENT = 'izhyk:location-change';

export function getSavedLocation() {
  try {
    const savedLocation = localStorage.getItem(LOCATION_STORAGE_KEY);

    return savedLocation ? JSON.parse(savedLocation) : null;
  } catch (error) {
    console.error('Failed to read saved location:', error);
    return null;
  }
}

export function saveLocation(location) {
  try {
    if (location) {
      localStorage.setItem(LOCATION_STORAGE_KEY, JSON.stringify(location));
    } else {
      localStorage.removeItem(LOCATION_STORAGE_KEY);
    }

    window.dispatchEvent(
      new CustomEvent(LOCATION_CHANGE_EVENT, {
        detail: location,
      }),
    );
  } catch (error) {
    console.error('Failed to save location:', error);
  }
}

export { LOCATION_STORAGE_KEY, LOCATION_CHANGE_EVENT };
