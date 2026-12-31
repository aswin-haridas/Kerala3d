import { latitudeAt, longitudeAt, mercatorZoom } from '../world/satellite.js';

const API_KEY = import.meta.env?.VITE_GOOGLE_MAPS_API_KEY;
const API_URL = 'https://maps.googleapis.com/maps/api/js';

function loadGoogleMaps() {
  return new Promise((resolve, reject) => {
    window.googleMapsReady = resolve;
    const script = document.createElement('script');
    script.src = `${API_URL}?${new URLSearchParams({ key: API_KEY, v: 'weekly', loading: 'async', callback: 'googleMapsReady' })}`;
    script.onerror = reject;
    document.head.append(script);
  });
}

export function createGoogleMap(element, onChange) {
  let map;
  let camera;
  let started = false;
  let ready = false;
  let failed = false;

  const fail = () => {
    failed = true;
    ready = false;
    element.hidden = true;
    onChange();
  };

  async function start() {
    started = true;
    if (!API_KEY) return fail();
    window.gm_authFailure = fail;
    try {
      await loadGoogleMaps();
      map = new google.maps.Map(element.firstElementChild, {
        ...camera,
        mapTypeId: 'satellite',
        tilt: 0,
        disableDefaultUI: true,
        gestureHandling: 'none',
        keyboardShortcuts: false,
        clickableIcons: false,
        isFractionalZoomEnabled: true,
      });
      google.maps.event.addListenerOnce(map, 'tilesloaded', () => {
        if (failed) return;
        ready = true;
        onChange();
      });
    } catch {
      fail();
    }
  }

  return {
    hide() {
      element.hidden = true;
    },
    show(x, z, metresPerCssPixel) {
      if (failed) return false;
      element.hidden = false;
      camera = { center: { lat: latitudeAt(z), lng: longitudeAt(x) }, zoom: mercatorZoom(metresPerCssPixel) };
      if (!started) start();
      map?.moveCamera(camera);
      return ready;
    },
  };
}
