const screen = document.getElementById('loading-screen');
const bar = document.getElementById('loading-bar');
const note = document.getElementById('loading-note');
const LEAVE_MS = 900;
const STEPS = [
  [0, 'Starting in Ambattukavu'],
  [0.25, 'Planting the coconut palms'],
  [0.45, 'Putting the metro on its tracks'],
  [0.65, 'Opening Metro Juice'],
  [0.85, 'Warming up the BMW'],
];
const stepAt = (share) => STEPS.findLast(([from]) => share >= from)[1];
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
    setTimeout(() => screen.remove(), LEAVE_MS);
  }

  return {
    isActive: () => active,
    show(shares) {
      const share = averageShare(shares);
      bar.value = Math.max(bar.value, share);
      screen.style.setProperty('--share', bar.value);
      note.textContent = `${stepAt(bar.value)} · ${Math.floor(bar.value * 100)}%`;
      if (shares.every((part) => part === 1)) finish();
    },
  };
}
