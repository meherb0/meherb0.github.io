/* ============ five secrets ============
   The ball: press 0, or tap the MB logo five times. A shooting star: catch one. The meteor shower: click
   the name. The explosion: hold the black hole on the first page for three seconds.
   The snap: click the word at the end of the last page, and half the page turns to dust.
   All five together light up a constellation on the first page, and it stays.
   universe.js draws them; this file listens, counts and says well done. */
(function(){
  const root = document.documentElement, space = window.space;
  const still = !space || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ALL = ['ball', 'star', 'shower', 'hole', 'snap'].filter(s => !still || s !== 'star');      // a still sky has no shooting stars
  const box = document.querySelector('.found'), hole = document.querySelector('.enter'), top = document.getElementById('top');
  const count = () => ALL.filter(s => found.includes(s)).length;
  let found = [], closing, after = false;                   // after: the explosion has left only the message
  try { found = JSON.parse(localStorage.getItem('secrets')) || []; } catch {}      // private windows may refuse to remember
  if (count() === ALL.length) space?.sign(true);

  function find(secret){
    const isNew = !found.includes(secret);
    if (isNew){
      found.push(secret);
      try { localStorage.setItem('secrets', JSON.stringify(found)); } catch {}
    }
    const all = count() === ALL.length;
    if (isNew && all) space?.sign();
    if (exploding && !after) return;                        // the explosion's own message is on its way
    box.classList.toggle('after', after); box.classList.add('on');
    box.innerHTML = all ? '<b>Congrats, you found all my secrets!</b><span>Good luck on your journey.</span>'
      : `<b>${isNew ? 'Congrats! You unlocked one of my secrets.' : 'You already found this one.'}</b><span>I wonder if there are more secrets...</span>`;
    if (isNew && all && space && !top.classList.contains('on') && !after) box.insertAdjacentHTML('beforeend', '<span>Now go home and look up.</span>');
    box.insertAdjacentHTML('beforeend', `<small>${count()} of ${ALL.length}</small>`);
    clearTimeout(closing);
    if (!after){ closing = setTimeout(close, 7000); return; }
    box.insertAdjacentHTML('beforeend', '<button type="button">Remake the black hole</button>');
    box.lastChild.addEventListener('click', () => window.explosion.remake());
    box.lastChild.focus({ preventScroll: true });
  }
  const close = () => box.classList.remove('on');
  box.addEventListener('click', () => { if (!after) close(); });

  /* ---------- the ball ---------- */
  const shoot = () => { if (root.classList.contains('gone')) return; space?.ball(); setTimeout(find, still ? 0 : 1900, 'ball'); };
  addEventListener('keydown', e => { if (e.key === '0' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) shoot(); });
  let taps = 0, tapped = 0;
  document.querySelectorAll('nav a[href="#top"]').forEach(a => a.addEventListener('click', () => {      // the logo, and Home, which stands in for it on the smallest phones
    const t = performance.now(); taps = t - tapped < 700 ? taps + 1 : 1; tapped = t;
    if (taps === 5){ taps = 0; shoot(); }
  }));

  /* ---------- a shooting star: never at the cost of a link ---------- */
  const name = document.getElementById('name');
  let down = null, caught = false;
  addEventListener('pointerdown', e => {
    down = e; caught = !e.target.closest('a,button:not(#name),.found') && !!space?.catchStar(e.clientX, e.clientY);
    if (caught) find('star');
  });

  /* ---------- the meteor shower: a click on the name, not a drag across it or a star caught in front of it ---------- */
  name.addEventListener('click', e => {
    if (e.detail && (caught || Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 8)) return;
    still ? find('shower') : space.shower();
  });

  addEventListener('showered', () => find('shower'));      // once the name is whole again

  /* ---------- the snap: the word at the end of the last page ---------- */
  document.getElementById('snap').addEventListener('click', e => still ? find('snap') : window.snap(e.currentTarget));
  addEventListener('settled', () => find('snap'));

  /* ---------- the explosion ---------- */
  let hold = null, since = 0, x = 0, y = 0, exploding = false, calls;
  addEventListener('remake', () => { clearTimeout(calls); exploding = after = false; close(); });
  const release = () => { clearTimeout(hold); hold = null; space?.hold(false); root.classList.remove('holding'); };
  hole.addEventListener('pointerdown', e => {
    if (e.button) return;
    since = performance.now(); x = e.clientX; y = e.clientY; space?.hold(true); root.classList.add('holding');
    hold = setTimeout(() => {
      release(); exploding = true; close(); window.explosion.explode();
      calls = setTimeout(() => { after = true; find('hole'); }, still ? 500 : 1900);
    }, 3000);
  });
  addEventListener('pointermove', e => { if (hold && Math.hypot(e.clientX - x, e.clientY - y) > 12) release(); });
  ['pointerup', 'pointercancel', 'blur'].forEach(n => addEventListener(n, release));
  hole.addEventListener('click', e => { if (e.detail && performance.now() - since > 600) e.preventDefault(); });   // a long press is not a way in
  hole.addEventListener('contextmenu', e => { if (hold) e.preventDefault(); });                                     // phones open a menu on a long press
})();
