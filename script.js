/* ---------- pointer: the ring trails the dot, and stretches the faster you move ---------- */
(function(){
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const dot = document.querySelector('.cursor'), ring = document.querySelector('.cursor-ring');
  let x = 0, y = 0, rx = 0, ry = 0, seen = false;
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    x = e.clientX; y = e.clientY;
    if (!seen){ rx = x; ry = y; seen = true; document.body.classList.add('pointing'); }
    ring.classList.toggle('link', !!e.target.closest?.('a,button'));
  });
  document.documentElement.addEventListener('mouseleave', () => { seen = false; document.body.classList.remove('pointing'); });
  (function follow(){
    const dx = x - rx, dy = y - ry, pull = Math.min(0.45, Math.hypot(dx, dy) / 260);
    rx += dx * 0.17; ry += dy * 0.17;
    dot.style.transform = `translate(${x}px,${y}px)`;
    ring.style.transform = `translate(${rx}px,${ry}px) rotate(${Math.atan2(dy, dx)}rad) scale(${1 + pull},${1 - pull * 0.6})`;
    requestAnimationFrame(follow);
  })();
})();

/* ---------- Calgary clock ---------- */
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
