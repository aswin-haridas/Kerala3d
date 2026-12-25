const screen = document.getElementById('loading-screen');
const bar = document.getElementById('loading-bar');
const note = document.getElementById('loading-note');
const FADE_MS = 500;
const holdKey = (event) => event.stopImmediatePropagation();
const reportFailure = () => { note.textContent = 'The game could not load. Please reload the page.'; };

const averageShare = (shares) => shares.reduce((sum, share) => sum + share, 0) / shares.length;

export function createLoadingScreen() {
  let active = true;
  window.addEventListener('keydown', holdKey, true);
  window.addEventListener('error', reportFailure);

  function finish() {
    active = false;
    window.removeEventListener('keydown', holdKey, true);
    window.removeEventListener('error', reportFailure);
    screen.classList.add('done');
    setTimeout(() => screen.remove(), FADE_MS);
  }

  return {
    isActive: () => active,
    show(shares) {
      const share = averageShare(shares);
      bar.value = Math.max(bar.value, share);
      note.textContent = `${Math.floor(bar.value * 100)}%`;
      if (shares.every((part) => part === 1)) finish();
    },
  };
}
