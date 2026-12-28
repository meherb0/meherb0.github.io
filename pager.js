/* ============ pages ============
   One section fills the screen at a time and stays whole while you read it. Only moving on
   (scroll, swipe, arrow keys, the Next button, the line on the right or the menu) starts a change:
   the page is painted onto a sheet, universe.js winds that sheet into the small black hole, and
   the next page settles in, forwards or back. Turning round halfway pulls the old page out again.
   A page taller than the screen scrolls to its end first.
   #inside is not a page: the view dives into the hole to reach it, and comes out on any page. */
(function(){
  const pages = [...document.querySelectorAll('.page')], space = window.space;
  const calm = !space || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SECONDS = 1.9;
  let old = 0, fresh = 0, q = 0, way = 0, haste = 1, waiting = null;   // the old page at q 0, the fresh one at q 1; way is where q is heading
  const here = () => way > 0 ? fresh : old;                            // the page you are on, or about to be on

  /* ---------- the way on, and the line on the right ---------- */
  pages.forEach((page, i) => {
    page.tabIndex = -1;
    const on = pages[i + 1], b = document.createElement('button');
    b.type = 'button'; b.className = 'next';
    b.innerHTML = `<span>${on ? on.dataset.name : 'Back to the start'}</span><i>${on ? '↓' : '↑'}</i>`;
    b.addEventListener('click', () => go(on ? i + 1 : 0));
    page.append(b);
  });
  const rail = document.createElement('div'); rail.className = 'rail';
  const stops = pages.map((page, i) => {
    const b = document.createElement('button'); b.type = 'button';
    b.innerHTML = `<span>${page.dataset.name}</span>`; b.addEventListener('click', () => go(i));
    rail.append(b); return b;
  });
  document.body.append(rail);
  document.querySelector('.contents').innerHTML = pages.map(p => `<li${+p.dataset.tour ? ' class="part"' : ''}><a href="#${p.id}">${p.dataset.name}</a></li>`).join('');
  const links = [...document.querySelectorAll('.nav-links a[href^="#"]')];
  function mark(){
    const page = pages[here()], section = page.dataset.nav || (page.dataset.tour ? 'work' : page.id);
    rail.style.setProperty('--at', here());
    stops.forEach((b, i) => b.setAttribute('aria-current', i === here()));
    links.forEach(a => a.classList.toggle('here', a.hash === `#${section}`));
    history.replaceState(null, '', page.id === 'top' ? location.pathname + location.search : `#${page.id}`);
  }

  /* ---------- painting a page onto a sheet: the same letters in the same places ---------- */
  const STRETCH = { '100%': 'normal', '112.5%': 'semi-expanded', '125%': 'expanded' };
  const paper = [0, 1].map(() => document.createElement('canvas').getContext('2d'));
  const range = document.createRange();
  const slant = el => { const note = el.closest('.note'); return note ? parseFloat(getComputedStyle(note).rotate) * Math.PI / 180 : 0; };      // only the sticky notes are tilted
  function paint(page, c, only = page, pick = () => true){   // only: just this part of it; pick: which boxes and letters
    const W = innerWidth, H = space.height(), scale = Math.min(devicePixelRatio, W > 900 ? 1.5 : 2);
    c.canvas.width = Math.round(W * scale); c.canvas.height = Math.round(H * scale); c.scale(scale, scale);
    const frame = page.getBoundingClientRect(), seen = r => r.bottom > frame.top && r.top < frame.bottom && r.width;
    c.beginPath(); c.rect(frame.left, frame.top, frame.width, frame.height); c.clip();
    const walk = document.createTreeWalker(only, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    while (walk.nextNode()){
      const n = walk.currentNode;
      if (n.nodeType === 1){
        const r = n.getBoundingClientRect(); if (!seen(r) || !pick(r, n)) continue;
        const s = getComputedStyle(n), side = k => parseFloat(s[`border${k}Width`]), top = side('Top'), bottom = side('Bottom');
        const round = s.borderTopLeftRadius === '50%';
        c.globalAlpha = +s.opacity;
        if (n.tagName === 'path'){
          const m = n.getScreenCTM();
          c.save(); c.transform(m.a, m.b, m.c, m.d, m.e, m.f);
          c.strokeStyle = s.stroke; c.lineWidth = parseFloat(s.strokeWidth) / m.a; c.lineCap = c.lineJoin = 'round'; c.stroke(new Path2D(n.getAttribute('d')));
          c.restore(); continue;
        }
        c.save();
        const turn = slant(n); let box = r;
        if (turn){                                          // its rect is the upright one around it: draw it straight, about the same middle
          c.translate(r.left + r.width / 2, r.top + r.height / 2); c.rotate(turn);
          const width = n.offsetWidth, height = n.offsetHeight; box = { left: -width / 2, top: -height / 2, bottom: height / 2, width, height };
        }
        c.beginPath();
        round ? c.arc(box.left + box.width / 2, box.top + box.height / 2, box.width / 2 - top / 2, 0, 7) : c.rect(box.left + top / 2, box.top + top / 2, box.width - top, box.height - top);
        if (s.backgroundColor !== 'rgba(0, 0, 0, 0)'){ c.fillStyle = s.backgroundColor; c.fill(); }
        if (side('Left')){ c.strokeStyle = s.borderTopColor; c.lineWidth = top; c.stroke(); }
        else {
          if (top){ c.fillStyle = s.borderTopColor; c.fillRect(box.left, box.top, box.width, top); }
          if (bottom){ c.fillStyle = s.borderBottomColor; c.fillRect(box.left, box.bottom - bottom, box.width, bottom); }
        }
        c.restore();
      } else if (n.data.trim()){
        const s = getComputedStyle(n.parentElement);
        c.globalAlpha = 1; c.fillStyle = s.color;
        c.font = `${s.fontWeight} ${STRETCH[s.fontStretch]} ${s.fontSize} ${s.fontFamily}`;
        const { fontBoundingBoxAscent: rise, fontBoundingBoxDescent: fall } = c.measureText('x'), turn = slant(n.parentElement);
        for (let i = 0; i < n.data.length; i++){
          if (!n.data[i].trim()) continue;
          range.setStart(n, i); range.setEnd(n, i + 1);
          const r = range.getBoundingClientRect();
          if (!seen(r) || !pick(r, n.parentElement)) continue;
          if (!turn){ c.fillText(n.data[i], r.left, r.top + rise); continue; }
          c.save(); c.translate(r.left + r.width / 2, r.top + r.height / 2); c.rotate(turn);
          c.fillText(n.data[i], -c.measureText(n.data[i]).width / 2, (rise - fall) / 2); c.restore();
        }
      }
    }
    if (page.scrollTop > 0){                                // the same soft top edge the page has while it scrolls
      const edge = c.createLinearGradient(0, frame.top, 0, frame.top + 22);
      edge.addColorStop(0, 'transparent'); edge.addColorStop(1, '#000');
      c.globalCompositeOperation = 'destination-in'; c.globalAlpha = 1; c.fillStyle = edge; c.fillRect(0, 0, W, H);
    }
    return c.canvas;
  }

  window.paintName = () => paint(pages[0], paper[0], document.getElementById('name'));      // for universe.js, which breaks it

  /* ---------- changing page ---------- */
  function show(){ pages.forEach((p, i) => p.classList.toggle('on', !way && i === old && (!gone || calm))); }
  function rest(i){                                         // a page has arrived
    old = fresh = i; q = 0; way = 0; haste = hurry = 1;
    show(); mark(); pages[i].focus({ preventScroll: true });
    if (waiting !== null){ const next = waiting; waiting = null; go(next); }
  }
  function go(to, atEnd){
    if (to < 0 || to >= pages.length) return;
    if (sink) return leave(to);
    if (gone) return remake(to);
    if (way){                                               // mid-change: turn round, or hurry and carry on to the next one
      if (to === (way > 0 ? old : fresh)){ way = -way; waiting = null; mark(); }
      else if (to !== here()){ waiting = to; haste = 3; }
      return;
    }
    if (to === old) return pages[old].scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
    pages[to].scrollTop = atEnd ? 1e6 : 0;
    if (calm) return rest(to);
    fresh = to; way = 1; q = 0;
    space.sheet(0, paint(pages[old], paper[0])); space.sheet(1, paint(pages[fresh], paper[1]));
    show(); mark();
  }
  const step = by => go(here() + by, by < 0);

  /* ---------- the explosion ----------
     It takes the page with it. The page comes back out of the hole once that is made again: with the
     button in the message, with Escape, or by going to any page. */
  const root = document.documentElement, main = document.querySelector('main');
  let gone = false, wait = 0, hurry = 1;                    // wait: seconds until the new hole is ready
  function explode(){
    if (way) rest(here());
    gone = main.inert = true; root.classList.add('gone');
    if (!calm){ space.sheet(0, paint(pages[old], paper[0])); space.explode(); }
    show();
  }
  function remake(to = old){
    if (!gone || wait) return;
    old = fresh = to; pages[to].scrollTop = 0; mark();
    dispatchEvent(new Event('remake'));
    if (calm) restore(); else { wait = 1.9; space.remake(); }
  }
  function restore(){ gone = main.inert = false; wait = 0; root.classList.remove('gone'); calm ? rest(old) : unwind(); }
  function unwind(){                                        // the page comes out of the black hole
    space.sheet(0, paint(pages[old], paper[0]));
    q = 0.64; way = -1; haste = space.newborn() ? 0.6 : 0.75; mark();
  }
  window.explosion = { explode, remake };                   // for secrets.js

  /* ---------- the snap ----------
     Half of what is on the page, letter by letter, turns to dust and comes back. Anything else you do
     (turn the page, scroll, resize) puts the page back at once. */
  let snapped = null;                                       // the scroll position while it lasts
  function snap(word){
    if (snapped !== null || way || sink || gone || space.raining()) return;
    const page = pages[old], plan = document.createElement('canvas').getContext('2d'), fate = new Map([[word, { goes: true, when: 0 }]]), order = [], spot = word.getBoundingClientRect(), far = Math.hypot(innerWidth, space.height());
    plan.canvas.width = Math.ceil(innerWidth / 4); plan.canvas.height = Math.ceil(space.height() / 4); plan.scale(0.25, 0.25);
    const choose = (r, el) => {                             // a button or a note goes, or stays, as one. The word goes first, then the dust spreads from it
      const whole = el.closest('.btn,.note,#snap'), away = Math.min(1, Math.hypot(r.left - spot.left, r.top - spot.top) / far);
      const chosen = fate.get(whole) || { goes: Math.random() < 0.5, when: 0.2 + 0.66 * away + 0.14 * Math.random() };
      if (whole) fate.set(whole, chosen);
      if (chosen.goes){ const wind = plan.createLinearGradient(r.right, r.top, r.left, r.bottom), red = v => `rgb(${Math.round((chosen.when * 0.88 + v) * 255)},0,0)`;      // it wears away from the side the wind takes
        wind.addColorStop(0, red(0)); wind.addColorStop(1, red(0.12)); plan.fillStyle = wind; plan.fillRect(r.left - 1, r.top - 1, r.width + 2, r.height + 2); }
      order.push(chosen.goes); return !chosen.goes;
    };
    const stays = paint(page, paper[0], page, choose); let i = 0;
    space.snap(stays, paint(page, paper[1], page, () => order[i++]), plan.canvas, spot);
    snapped = page.scrollTop; root.classList.add('dust');
  }
  function settle(){ snapped = null; root.classList.remove('dust'); space.settle(); dispatchEvent(new Event('settled')); }
  window.snap = snap;                                       // for secrets.js

  /* ---------- into the black hole and back out ----------
     The page and its hole grow together, as if you flew at them, until the hole is all there is.
     The address says which side you are on, so the browser's back button is a way out too. */
  const inside = document.getElementById('inside'), DIVE = 1.9;
  const ease = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  let deep = 0, sink = 0, start = null;                     // deep: 0 on the page, 1 inside; sink is where deep is heading, 0 when on a page
  function aim(){                                           // where the hole is on the page, before anything grows
    const page = pages[old]; page.style.transform = '';
    const box = page.querySelector('.hole').getBoundingClientRect(), frame = page.getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    start = { dx: innerWidth / 2 - x, dy: space.height() / 2 - y, grow: 16 * Math.hypot(innerWidth, space.height()) / box.width };   // the black part is 1/13 of its box, so this fills the screen
    page.style.transformOrigin = `${x - frame.left}px ${y - frame.top}px`;
  }
  function pose(){
    const page = pages[old], near = ease(deep, 0, 0.74), text = 1 - ease(near, 0.02, 0.3), show = ease(deep, 0.62, 0.96);
    if (space){
      page.style.transform = deep ? `translate(${start.dx * ease(near, 0, 0.7)}px,${start.dy * ease(near, 0, 0.7)}px) scale(${start.grow ** near})` : '';
      inside.style.transform = deep < 1 ? `scale(${0.8 + 0.2 * show})` : '';
    }
    page.style.opacity = deep ? text : '';
    page.classList.toggle('on', text > 0);
    inside.style.opacity = show;
    inside.classList.toggle('on', show > 0);
    document.documentElement.classList.toggle('diving', sink > 0 || deep > 0.2);
  }
  function dive(dt){
    deep = Math.max(0, Math.min(1, deep + sink * dt / DIVE)); pose();
    if (sink > 0 && deep === 1 && !inside.contains(document.activeElement)) inside.focus({ preventScroll: true });
    if (sink < 0 && deep === 0){
      sink = 0; rest(old);
      pages[old].querySelector('.enter')?.focus({ preventScroll: true });
    }
  }
  function enter(){
    if (gone){ dispatchEvent(new Event('remake')); gone = main.inert = false; wait = 0; root.classList.remove('gone'); space?.whole(); }
    waiting = null;
    if (!sink){ rest(here()); history.replaceState(null, '', '#inside'); }      // finish whatever was going on; resting on a page renames the address
    if (!sink){ pages[old].scrollTop = 0; if (space) aim(); }
    sink = 1;
    if (calm) dive(DIVE);
  }
  function leave(to){
    if (sink < 0 && to !== old){ waiting = to; return; }
    if (to !== old){
      pages[old].style.transform = pages[old].style.opacity = '';
      old = fresh = to; pages[to].scrollTop = 0; if (space) aim();
    }
    sink = -1; mark();
    if (calm) dive(DIVE);
  }
  const out = () => { if (location.hash === '#inside') history.back(); };
  inside.tabIndex = -1;
  inside.querySelector('.out').addEventListener('click', out);

  let last = 0;
  function frame(ms){
    const dt = Math.min(0.05, Math.max(0.001, (ms - last) / 1000)) * hurry; last = ms;
    if (way){
      q += way * haste * dt / SECONDS;
      if (q >= 1 || q <= 0) rest(q >= 1 ? fresh : old);
    }
    if (sink && !calm) dive(dt);
    if (wait && (wait -= dt) <= 0) restore();
    if (snapped !== null && (way || sink || gone || !space.snapping() || pages[old].scrollTop !== snapped)) settle();
    space.draw({ dive: deep, old: pages[old], fresh: pages[fresh], depth: old + (fresh - old) * q, q, moving: !!way }, dt);
    requestAnimationFrame(frame);
  }

  /* ---------- wheel and trackpad ----------
     Coasting after a swipe on a trackpad must not skip pages, so a change needs a fresh push:
     a pause, a new rise after the swipe has died down, or the click of a mouse wheel. */
  const room = by => { const p = pages[old]; return by > 0 ? p.scrollHeight - p.clientHeight - p.scrollTop > 2 : p.scrollTop > 2; };
  const tall = () => pages[old].scrollHeight > pages[old].clientHeight + 2;
  let pushed = 0, heard = 0, strength = 0, peak = 0, low = 0, armed = true;
  addEventListener('wheel', e => {
    if (e.ctrlKey || sink || gone) return;                  // zooming, inside the hole, or no page at all
    const d = e.deltaMode ? e.deltaY * 40 : e.deltaY, size = Math.abs(d), t = performance.now(), by = Math.sign(d);
    if (!by) return;
    const notch = e.deltaMode || (size >= 80 && Number.isInteger(size) && size === strength);
    const pause = t - heard > 160;
    if (pause){ pushed = 0; peak = low = size; }
    peak = Math.max(peak, size); low = size > peak * 0.6 ? peak : Math.min(low, size);
    if (pause || notch || (low < peak * 0.6 && size > low * 2 + 8)){ armed = true; if (!notch) peak = low = size; }
    heard = t; strength = size;
    if (!way && room(by)){ armed = false; pushed = 0; return; }   // let the page scroll; leaving it takes another push
    if (!armed) return;
    if (by !== Math.sign(pushed)) pushed = 0;
    pushed += d;
    if (Math.abs(pushed) < (tall() && !way ? 140 : 30)) return;
    pushed = 0; armed = false; step(by);
  }, { passive: true });

  /* ---------- touch: a swipe that starts at the page's end turns the page ---------- */
  let touch = null;
  addEventListener('touchstart', e => {
    touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, down: room(1), up: room(-1) } : null;
  }, { passive: true });
  addEventListener('touchend', e => {
    if (!touch || sink || gone) return;
    const dx = e.changedTouches[0].clientX - touch.x, dy = touch.y - e.changedTouches[0].clientY;
    if (Math.abs(dy) > 44 && Math.abs(dy) > Math.abs(dx) * 1.2 && (way || !(dy > 0 ? touch.down : touch.up))) step(Math.sign(dy));
    touch = null;
  }, { passive: true });

  /* ---------- keys ---------- */
  addEventListener('keydown', e => {
    if (gone){ if (e.key === 'Escape') remake(); return; }
    if (sink){ if (e.key === 'Escape') out(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || (e.key === ' ' && e.target.closest('a,button'))) return;
    if (e.key === 'Home' || e.key === 'End'){ e.preventDefault(); return go(e.key === 'Home' ? 0 : pages.length - 1); }
    const by = { ArrowDown: 1, PageDown: 1, ArrowRight: 1, ArrowUp: -1, PageUp: -1, ArrowLeft: -1, ' ': e.shiftKey ? -1 : 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    if (!way && room(by) && !e.key.match(/Left|Right/)) pages[old].scrollBy({ top: by * pages[old].clientHeight * (e.key.startsWith('Arrow') ? 0.25 : 0.85), behavior: calm ? 'auto' : 'smooth' });
    else step(by);
  });

  /* ---------- links to a page ---------- */
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href^="#"]'), to = a ? pages.findIndex(p => `#${p.id}` === a.hash) : -1;
    if (to >= 0){ e.preventDefault(); go(to); }
  });
  const at = () => Math.max(0, pages.findIndex(p => `#${p.id}` === location.hash));
  addEventListener('hashchange', () => location.hash === '#inside' ? enter() : go(at()));
  addEventListener('resize', () => {
    if (way) rest(here());                                  // the painted sheets no longer fit
    if (snapped !== null) settle();
    if (sink && space){ aim(); pose(); }
  });

  /* ---------- opening ----------
     Once the font is here, the page unwinds out of the black hole. The first time in a visit, the name
     page shows that hole being made first, the way real ones are; any click, key or scroll hurries it along. */
  function visited(){                                       // private windows may refuse to remember
    try { const been = sessionStorage.getItem('visited'); sessionStorage.setItem('visited', 1); return been; } catch {}
  }
  old = fresh = at();
  const birth = !calm && !old && location.hash !== '#inside' && !visited();
  document.fonts.load('700 16px Archivo').finally(() => {
    if (space) requestAnimationFrame(frame);
    if (!birth) return restore();
    gone = main.inert = true; wait = space.birth();
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(n => addEventListener(n, () => { if (wait || way) hurry = 5; }, { once: true, passive: true }));
  });
})();
