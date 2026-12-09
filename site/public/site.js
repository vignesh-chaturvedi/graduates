// The live line under the hero: the open class, or when the next one opens, in the reader's own
// time. Without JavaScript, or if the API cannot be reached, the static text stays.

const API = 'https://graduates-api.vigneshchaturvedi.workers.dev';
const EARLY_CALL_SEC = 30 * 60;

const when = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const at = (sec) => when.format(new Date(sec * 1000));

function render(data) {
  const el = document.getElementById('live');
  if (!el || !data || !data.next) return;
  const now = Date.now() / 1000;
  const cls = data.class;
  let text;
  if (cls && cls.status === 'open') {
    const players = `${cls.lockers} ${cls.lockers === 1 ? 'player has' : 'players have'} locked`;
    const early = cls.opensAt + EARLY_CALL_SEC;
    text = now < early
      ? `Class ${cls.id} is open: x1.5 until ${at(early)}. ${players}.`
      : `Class ${cls.id} is open until ${at(cls.locksAt)}. ${players}.`;
  } else {
    text = `Class ${data.next.id} opens ${at(data.next.opensAt)}, your time.`;
  }
  el.textContent = text;
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.setAttribute('aria-hidden', 'true');
  el.prepend(dot);
}

fetch(`${API}/v1/class/current`)
  .then((r) => (r.ok ? r.json() : null))
  .then(render)
  .catch(() => {});
