const screen = document.getElementById('loading-screen');
const bar = document.getElementById('loading-bar');
const note = document.getElementById('loading-note');
const shareLabel = document.getElementById('loading-share');
const LEAVE_MS = 1100;
const STEPS = [
  [0, 'Drawing the map'],
  [0.25, 'Planting the coconut palms'],
  [0.45, 'Putting the metro on its tracks'],
  [0.65, 'Letting the traffic out'],
  [0.85, 'Warming up the engine'],
];
const stepAt = (share) => STEPS.findLast(([from]) => share >= from)[1];
const holdKey = (event) => event.stopImmediatePropagation();
const reportFailure = () => { note.textContent = 'The game could not load. Please reload the page.'; };

const averageShare = (shares) => shares.reduce((sum, share) => sum + share, 0) / shares.length;

export function createLoadingScreen(onReady) {
  let drawn = false;
  let active = !document.documentElement.classList.contains('reloaded');
  if (!active) {
    screen.remove();
    return { isActive: () => active };
  }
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
      shareLabel.textContent = Math.floor(bar.value * 100);
      note.textContent = stepAt(bar.value);
      if (share < 1) return false;
      if (!drawn) return (drawn = true);
      finish();
      onReady();
      return false;
    },
  };
}
