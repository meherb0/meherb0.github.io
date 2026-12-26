/* ---------- the pointer: a star that leaves a comet's tail; over a link a moon orbits it ---------- */
(function(){
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const [star, tail, moon, fade] = ['.star', '.tail', '.orbit circle', '#tail'].map(s => document.querySelector(`.cursor ${s}`));
  const root = document.documentElement, still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const trail = Array.from({ length: 14 }, () => ({ x: 0, y: 0 }));      // the star, then points that each chase the one before
  let seen = false, turn = 0, last = 0;
  addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return;
    trail[0].x = e.clientX; trail[0].y = e.clientY;
    if (!seen){ trail.forEach(p => Object.assign(p, trail[0])); seen = true; root.classList.add('pointing'); }
  });
  root.addEventListener('mouseleave', () => { seen = false; root.classList.remove('pointing'); });
  (function follow(ms){
    const dt = Math.min(0.05, (ms - last) / 1000), chase = 1 - Math.exp(-dt * 55), [head] = trail, end = trail.at(-1); last = ms;
    star.setAttribute('transform', `translate(${head.x} ${head.y})`);
    if (!still){
      for (let i = 1; i < trail.length; i++) for (const k of ['x', 'y']) trail[i][k] += (trail[i - 1][k] - trail[i][k]) * chase;
      const left = [], right = [];
      trail.forEach((p, i) => {
        const a = trail[Math.max(0, i - 1)], b = trail[Math.min(trail.length - 1, i + 1)], long = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const half = 2.1 * (1 - i / (trail.length - 1)) * Math.min(1, long / 3), x = (a.y - b.y) / long * half, y = (b.x - a.x) / long * half;
        left.push(`${p.x + x} ${p.y + y}`); right.unshift(`${p.x - x} ${p.y - y}`);
      });
      tail.setAttribute('d', `M${left.join('L')}L${right.join('L')}Z`);
      for (const [k, v] of Object.entries({ x1: end.x, y1: end.y, x2: head.x, y2: head.y })) fade.setAttribute(k, v);
      turn += dt * (root.classList.contains('holding') ? 14 : 3);
    }
    moon.setAttribute('cx', 22 * Math.cos(turn)); moon.setAttribute('cy', 8.5 * Math.sin(turn));
    requestAnimationFrame(follow);
  })(0);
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
