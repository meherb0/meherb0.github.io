/* ---------- the pointer: a dot, and a ring that trails it and closes round anything you can click ---------- */
(function(){
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dot = document.querySelector('.dot'), ring = document.querySelector('.ring'), SIZE = 26, HOLD = 3;      // HOLD: seconds, as in secrets.js
  const now = { x: 0, y: 0, w: SIZE, h: SIZE, r: SIZE / 2 };             // the ring: its middle, size and corners
  let x = 0, y = 0, seen = false, held = 0, last = 0;
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    x = e.clientX; y = e.clientY;
    dot.style.transform = `translate(${x}px,${y}px)`;
    if (!seen){ Object.assign(now, { x, y }); seen = true; root.classList.add('pointing'); }
  });
  root.addEventListener('mouseleave', () => { seen = false; root.classList.remove('pointing'); });
  function around(link){                                    // where the ring wants to be
    if (!link) return { x, y, w: SIZE, h: SIZE, r: SIZE / 2 };
    const b = link.getBoundingClientRect(), mid = { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    if (!link.matches('.enter')) return { ...mid, w: b.width + 16, h: b.height + 10, r: 9 };
    const left = 1 - held;                                  // held down, the ring round the black hole falls in on the pointer
    return { x: x + (mid.x - x) * left, y: y + (mid.y - y) * left, w: b.width * left, h: b.height * left, r: b.width / 2 };
  }
  (function follow(ms){
    const dt = Math.min(0.05, (ms - last) / 1000), link = document.querySelector('a:hover,button:not(#name):hover'); last = ms;
    held = root.classList.contains('holding') ? Math.min(1, held + dt / HOLD) : 0;
    const to = around(link), soft = still ? 1 : 1 - Math.exp(-dt * (link ? 17 : 13));
    for (const k in to) now[k] += (to[k] - now[k]) * soft;
    ring.classList.toggle('on', !!link);
    Object.assign(ring.style, { width: `${now.w}px`, height: `${now.h}px`, borderRadius: `${now.r}px`, transform: `translate(${now.x - now.w / 2}px,${now.y - now.h / 2}px)` });
    requestAnimationFrame(follow);
  })(0);
})();

/* ---------- the time in Edmonton ---------- */
const clock = document.getElementById('clock');
const tick = () => { clock.textContent = new Date().toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Edmonton' }) + ' right now'; };
tick(); setInterval(tick, 30000);

/* ---------- copy email ---------- */
const copy = document.getElementById('copy-email');
copy.addEventListener('click', async () => {
  await navigator.clipboard.writeText('meherarush@gmail.com');
  copy.textContent = 'Copied';
  setTimeout(() => { copy.textContent = 'Copy email'; }, 1600);
});

console.log('%cMB.', 'color:#2ee07f;font-size:42px;font-weight:bold');
console.log('%cYou opened the console. Respect.\nCode lives at github.com/meherb0. meherarush@gmail.com if you want to talk.', 'font-size:12px');
