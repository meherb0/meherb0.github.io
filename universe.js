/* ============ the universe ============
   One fixed canvas behind every page: stars, a spiral galaxy that feeds a black hole, and a
   solar system where every project is a planet. The pages say where things rest (their .hole
   and .planet boxes); pager.js says which page we are on and calls space.draw every frame.
   When a page changes, its painted sheet is bent and wound into the hole here.
   Plain WebGL. Shapes are uploaded once; all motion happens in the shaders. */
(function(){
  const TAU = Math.PI * 2, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = document.getElementById('universe');
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl) return;                                          // no 3D on this device: the pages change plainly

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const smooth = (v, a = 0, b = 1) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;
  const zoom = (a, b, t) => Math.exp(mix(Math.log(a), Math.log(b), t));      // even-feeling zoom between two sizes
  const turnTo = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

  let seed = 7;                                             // seeded, so every visit builds the same universe
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const spread = a => (rnd() - 0.5) * a;

  /* ============ shaders ============ */
  function build(vertex, fragment, attributes){
    const program = gl.createProgram();
    [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, 'precision highp float;' + fragment]].forEach(([type, source]) => {
      const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
    });
    attributes.forEach((name, i) => gl.bindAttribLocation(program, i, name));
    gl.linkProgram(program);
    const u = {};
    for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--){
      const { name } = gl.getActiveUniform(program, i); u[name] = gl.getUniformLocation(program, name);
    }
    return { program, u };
  }
  /* Screen space everywhere: y runs -1 to 1, x runs -aspect to aspect. */
  const SCREEN = `
    attribute vec2 p; uniform float aspect; varying vec2 at;
    void main(){ at = p * vec2(aspect, 1.0); gl_Position = vec4(p, 0.0, 1.0); }`;
  const DOT = `
    varying vec3 tint; varying float alpha;
    void main(){
      float r = length(gl_PointCoord - 0.5) * 2.0;
      float a = min(1.0, smoothstep(0.55, 0.32, r) + pow(max(0.0, 1.0 - r), 2.0) * 0.5) * alpha;
      gl_FragColor = vec4(tint * a, a);
    }`;
  const DITHER = `float dither(){ return (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0; }`;

  /* light bends round a mass: the black hole, and a little round your pointer */
  const LENS = `vec2 lens(vec2 at, vec2 mass, float pull){
      vec2 d = at - mass; float r = length(d) + 0.0001;
      return mass + d / r * (r + sqrt(r * r + 4.0 * pull * pull)) * 0.5;
    }`;

  const SKY = build(SCREEN, `
    varying vec2 at; uniform vec2 drift; uniform float lit; uniform sampler2D noise; ${DITHER}
    void main(){
      vec2 p = at * 0.21 + drift;
      p += (texture2D(noise, p * 0.6 + 0.21).rg - 0.5) * 0.13;
      float a = texture2D(noise, p).r, b = texture2D(noise, p * 1.9 + a * 0.22 + 0.37).g;
      float gas = smoothstep(0.42, 0.95, a * 0.62 + b * 0.5);
      vec3 c = mix(vec3(0.036, 0.043, 0.04), vec3(0.15, 0.165, 0.158), b * b) * gas * 0.62;
      c += vec3(0.0, 0.026, 0.012) * smoothstep(0.5, 0.95, texture2D(noise, p * 0.45 + 0.6).g) * (0.35 + gas);      /* a breath of green */
      gl_FragColor = vec4((vec3(0.0105, 0.0125, 0.0115) + c * lit) + dither() * 1.6, 1.0);
    }`, ['p']);

  const STARS = build(`
    attribute vec4 p; attribute vec2 a;
    uniform vec2 drift, hole, mouse, wave, heart; uniform float aspect, time, bend, touch, grain, lit;
    varying vec3 tint; varying float alpha; ${LENS}
    void main(){
      vec2 at = (fract(p.xy + drift * p.z) * 2.2 - 1.1) * vec2(aspect, 1.0);
      vec2 d = at - heart; float r = length(d) + 0.001, near = (r - wave.x) * 4.5;      /* a wave running out through space shoves them */
      at += d / r * wave.y * sin(near * 3.2) * exp(-near * near);
      at = lens(lens(at, hole, bend), mouse, touch);
      tint = mix(vec3(0.62, 0.9, 0.74), vec3(1.0), smoothstep(0.0, 0.35, a.y));
      alpha = (0.72 + 0.28 * sin(time * (0.6 + p.w * 1.7) + p.w * 40.0)) * mix(0.45, 1.0, p.z) * lit;
      gl_Position = vec4(at / vec2(aspect, 1.0), 0.0, 1.0);
      gl_PointSize = max(1.6, a.x * grain);
    }`, DOT, ['p', 'a']);

  /* the galaxy's glow, the accretion disk and the hole itself, all in the plane of the disk */
  const GALAXY = build(SCREEN, `
    varying vec2 at; uniform vec2 centre; uniform vec3 e1, e2; uniform sampler2D noise;
    uniform float size, hole, spin, flow, time, alpha, flare, dim, glow, white, texel; ${DITHER}
    void main(){
      vec2 s = (at - centre) / (3.0 * size);
      vec2 m1 = e1.xy + s * e1.z, m2 = e2.xy + s * e2.z;                      /* where this pixel meets the disk */
      vec2 d = 3.0 * vec2(s.x * m2.y - s.y * m2.x, m1.x * s.y - m1.y * s.x) / (m1.x * m2.y - m1.y * m2.x);
      float r = length(d), angle = atan(d.y, d.x), edge = abs(e2.z);
      vec3 c = vec3(0.0);

      float wind = angle - 4.4 * log(r + 0.12) - spin;
      vec2 cloud = mat2(cos(spin), -sin(spin), sin(spin), cos(spin)) * d;
      float dust = texture2D(noise, cloud * 0.62 + 0.5).r, fine = texture2D(noise, cloud * 1.7).g;
      float arm = pow(0.5 + 0.5 * cos(2.0 * wind), 2.2) + 0.45 * pow(0.5 + 0.5 * cos(2.0 * wind + 2.6), 3.0);
      float body = exp(-r * 2.5) * smoothstep(1.3, 0.55, r) * (0.12 + arm * (0.25 + 1.25 * dust * fine * 2.0));
      float bulge = exp(-r * 7.5);
      c += (mix(vec3(0.1, 0.36, 0.22), vec3(0.86, 0.95, 0.9), smoothstep(0.62, 0.04, r)) * body * 0.9 + vec3(0.94, 1.0, 0.97) * bulge * 0.5);

      vec2 h = (at - centre) / (size * hole); float rs = length(h), rd = r / hole, px = texel / (size * hole);
      float streak = texture2D(noise, vec2((angle + 1.7 * log(rd + 0.2)) / 6.28318 * 2.0 - time * 0.16, rd * 0.13 + time * 0.04)).g;
      float ring = smoothstep(1.55, 2.2, rd) * exp(-max(0.0, rd - 2.2) * 0.62);
      ring *= (0.25 + 2.3 * streak * streak * 1.6) * (1.0 - 0.6 * edge * d.x / (r + 0.0001)) * smoothstep(1.7, 1.1, r);
      vec3 hot = mix(vec3(0.2, 0.62, 0.4), vec3(0.96, 1.0, 0.98), clamp(1.3 - (rd - 1.9) * 0.3, 0.0, 1.0));
      float shadow = smoothstep(1.0 + px, 1.0 - px, rs);
      float front = max(1.0 - shadow, step(d.y, 0.0));                       /* the near half crosses in front of the hole */
      float wide = max(0.032, px * 0.9);
      float arc = smoothstep(0.98, 1.1, rs) * exp(-max(0.0, rs - 1.1) * 3.4) * edge * (0.55 + 0.6 * streak);
      float photon = exp(-pow((rs - 1.03) / wide, 2.0));
      c *= (1.0 - shadow) * smoothstep(0.9, 2.6, rs);
      c += (hot * ring * front * 1.05 + vec3(0.93, 1.0, 0.96) * (arc * 0.8 + photon * 0.95) * (1.0 - shadow * 0.7)) * (1.0 + 2.2 * flare * exp(1.0 - max(1.0, rs)));
      c += vec3(0.86, 1.0, 0.92) * white * (5.0 * exp(-rs * 1.05) + 0.5 * exp(-rs * 0.16));                      /* for a moment, a white hole */
      c = 1.0 - exp(-c * 1.35 * (1.0 + glow) * mix(1.0, smoothstep(2.6, 0.95, rs) * 0.55 + 0.14, dim));      /* close up it would blind you */
      float a = max(max(c.r, c.g), max(c.b, shadow));
      gl_FragColor = vec4(c + dither() * step(0.004, a), a) * alpha;
    }`, ['p']);

  /* inside the black hole, seen through it from outside: every star drawn out into an arc, and the
     light from outside bent into a rim. The middle stays dark for the words. */
  const INSIDE = build(SCREEN, `
    varying vec2 at; uniform vec2 centre; uniform float aspect, radius, full, time, texel; uniform sampler2D noise; ${DITHER}
    float hash(float n){ return fract(sin(n * 91.3458) * 47453.5453); }
    void main(){
      float rs = length(at - centre) / radius;
      float zoom = pow(full / radius, 0.62); vec2 shape = vec2(aspect, 1.0), q = (at - centre) * zoom / shape;
      float e = length(q), a = atan(q.y, q.x) / 6.28318;
      vec3 c = vec3(0.0);
      float k = e * 40.0, id = floor(k), off = (fract(k) - 0.5) / 40.0 / (texel * 0.9 * zoom * length(q / shape) / e);   /* every line a pixel wide */
      for (float i = 0.0; i < 2.0; i++){
        float h = hash(id + i * 57.0), arc = fract(a + h + time * (0.004 + 0.016 * hash(id + 9.0 + i)));
        float line = smoothstep(1.0 - 0.05 - 0.22 * hash(id + 21.0 + i), 1.0, arc) * smoothstep(1.0, 0.998, arc);
        c += mix(vec3(0.24, 0.88, 0.53), vec3(1.0), step(0.3, hash(id + 33.0 + i))) * line * exp(-off * off) * (0.25 + 0.75 * h);
      }
      c *= smoothstep(aspect < 1.0 ? 0.9 : 0.62, 1.2, e);
      float streak = texture2D(noise, vec2(a * 2.0 + 0.35 * log(e + 0.1) - time * 0.012, e * 0.3 - time * 0.008)).g;
      c += mix(vec3(0.05, 0.3, 0.17), vec3(0.8, 0.98, 0.88), smoothstep(1.0, 1.55, e)) * streak * streak * 1.5 * smoothstep(0.72, 1.5, e);
      gl_FragColor = vec4(c + dither(), 1.0) * smoothstep(1.0, 0.985, rs);
    }`, ['p']);

  /* galaxy stars: they stream along the arms and into the hole */
  const SWARM = build(`
    attribute vec4 p; attribute vec2 a;
    uniform vec2 centre; uniform vec3 e1, e2, e3; uniform vec2 mouse; uniform float aspect, size, spin, flow, alpha_, grain, inner, touch, thrown;
    varying vec3 tint; varying float alpha; ${LENS}
    void main(){
      float u = fract(p.x - flow), r = inner + 1.18 * pow(u, 0.92);
      float angle = p.y + 4.4 * log(r + 0.12) + spin + p.z * (0.25 + 0.5 * exp(-r * 4.0)) ;
      vec3 q = (e1 * cos(angle) + e2 * sin(angle)) * r + e3 * p.w * (0.02 + 0.09 * exp(-r * 6.0));
      float near = 3.0 / (3.0 - q.z);
      vec2 at = lens(centre + q.xy * size * near * (1.0 + thrown * (0.5 + 1.4 * a.x)), mouse, touch);
      tint = mix(mix(vec3(0.16, 0.84, 0.48), vec3(0.8, 0.86, 0.83), step(0.24, a.x)), vec3(1.0), clamp(step(0.7, a.x) + 0.75 * exp(-r * 5.0), 0.0, 1.0));
      alpha = alpha_ * smoothstep(0.0, 0.05, u) * smoothstep(1.0, 0.72, u);
      gl_Position = vec4(at / vec2(aspect, 1.0), 0.0, 1.0);
      gl_PointSize = max(1.5, grain * a.y * near);
    }`, DOT, ['p', 'a']);

  /* planets: a shaded ball, then the dots that make it that project */
  const BALL = build(`
    attribute vec2 p; uniform vec2 centre; uniform float aspect, radius; varying vec2 q;
    void main(){ q = p * 1.7; gl_Position = vec4((centre + q * radius) / vec2(aspect, 1.0), 0.0, 1.0); }`, `
    varying vec2 q; uniform mat3 toLocal; uniform vec3 light, tone; uniform float alpha, texel, banded; uniform sampler2D noise; ${DITHER}
    void main(){
      float r = length(q); vec2 side = q / max(r, 0.0001);
      float air = exp(-max(0.0, r - 1.0) * 8.5) * smoothstep(-0.35, 1.0, dot(side, light.xy)) * smoothstep(1.7, 1.2, r);
      vec3 c = vec3(0.3, 0.86, 0.56) * air * 0.42; float a = air * 0.42;
      float disc = smoothstep(1.0 + texel, 1.0 - texel, r);
      if (disc > 0.0){
        vec3 n = vec3(q, sqrt(max(0.0, 1.0 - r * r))), l = toLocal * n;
        vec2 uv = vec2(atan(l.x, l.z) / 6.28318, l.y * 0.5);
        float rough = texture2D(noise, uv * vec2(2.0, 0.9)).r, band = texture2D(noise, vec2(uv.x * 1.0 + rough * 0.05, uv.y * 2.3 + rough * 0.12)).g;
        float land = mix(smoothstep(0.35, 0.75, rough), smoothstep(0.25, 0.8, band), banded);
        float lit = dot(n, light), day = smoothstep(-0.12, 0.95, lit);
        vec3 ground = mix(tone * 0.16, tone, land) * (0.1 + day * 0.9);
        ground += vec3(0.62, 1.0, 0.8) * pow(1.0 - n.z, 3.2) * (0.12 + smoothstep(-0.25, 0.7, lit) * 0.55);
        c = mix(c, ground, disc); a = mix(a, 1.0, disc);
      }
      gl_FragColor = vec4(c + dither() * step(0.004, a), a) * alpha;
    }`, ['p']);

  const MARKS = build(`
    attribute vec3 p; attribute vec4 a;                       /* shade, size, lit by the sun, on the ring */
    uniform mat3 body, orbit; uniform vec3 centre, light; uniform vec2 shift;
    uniform float aspect, radius, alpha_, grain;
    varying vec3 tint; varying float alpha;
    void main(){
      vec3 q = a.w > 0.5 ? orbit * p : body * p;
      float depth = centre.z - q.z * radius;
      vec2 at = shift + (centre.xy + q.xy * radius) * 1.7 / depth;
      float hidden = smoothstep(0.02, -0.05, q.z) * smoothstep(1.0, 0.97, length(q.xy));
      float lit = mix(1.0, 0.12 + 0.88 * smoothstep(-0.1, 0.8, dot(normalize(q), light)), a.z);
      float back = mix(0.55, 1.0, smoothstep(-1.4, 0.6, q.z));
      tint = a.x < 0.0 ? vec3(0.18, 0.88, 0.5) : mix(vec3(0.56, 0.63, 0.59), vec3(1.0), a.x);       /* green, grey to white */
      alpha = alpha_ * (1.0 - hidden) * back * mix(0.35, 1.0, lit);
      gl_Position = vec4(at / vec2(aspect, 1.0), 0.0, 1.0);
      gl_PointSize = max(1.4, grain * a.y * mix(1.0, 0.35 + 0.65 * lit, a.z) * centre.z / depth);
    }`, DOT, ['p', 'a']);

  const SUN = build(`
    attribute vec2 p; uniform vec2 centre; uniform float aspect, radius; varying vec2 q;
    void main(){ q = p * 6.0; gl_Position = vec4((centre + q * radius) / vec2(aspect, 1.0), 0.0, 1.0); }`, `
    varying vec2 q; uniform float time, alpha; uniform sampler2D noise; ${DITHER}
    void main(){
      float r = length(q), angle = atan(q.y, q.x) / 6.28318;
      float flare = texture2D(noise, vec2(angle * 2.0 + time * 0.01, r * 0.08 - time * 0.03)).r;
      float core = smoothstep(1.04, 0.9, r), glow = exp(-max(0.0, r - 1.0) * (2.4 - flare * 1.3)) * smoothstep(6.0, 2.6, r);
      vec3 c = mix(vec3(0.5, 0.95, 0.7) * glow * 0.85, vec3(0.96, 1.0, 0.97), max(core, glow * glow * 0.55));
      float a = max(core, glow * 0.9);
      gl_FragColor = vec4(c * a + dither() * step(0.004, a), a) * alpha;
    }`, ['p']);

  const ORBITS = build(`
    attribute vec3 p; uniform mat3 view; uniform vec3 centre; uniform vec2 shift; uniform float aspect, alpha_, grain, clear;
    varying vec3 tint; varying float alpha;
    void main(){
      vec3 q = view * p; float depth = centre.z - q.z;
      tint = vec3(0.72, 0.8, 0.76); alpha = alpha_ * smoothstep(0.4, 1.6, depth) * clamp(9.0 / depth, 0.25, 0.8);
      gl_Position = vec4((shift + (centre.xy + q.xy) * 1.7 / max(0.05, depth)) / vec2(aspect, 1.0), 0.0, 1.0);
      alpha *= mix(1.0, smoothstep(-0.12, 0.2, gl_Position.x), clear);      /* no dotted lines behind text */
      gl_PointSize = grain;
    }`, DOT, ['p']);

  /* A painted page on a fine net. Leaving, every knot of the net falls along a spiral: the side
     nearest the hole goes first and turns fastest, so lines of text stretch, bend and wrap into
     the disk before they are gone. Arriving, it opens outward from the hole and straightens. */
  const SHEET = build(`
    attribute vec2 p; uniform vec2 screen, hole; uniform float mouth, tilt, roll, fall, land, room;
    varying vec2 uv; varying float alpha, heat, down;
    void main(){
      uv = p; vec2 d = p * screen - hole;
      float cr = cos(roll), sr = sin(roll);
      d = vec2(d.x * cr - d.y * sr, d.x * sr + d.y * cr);                  /* along the disk */
      float r = length(d) + 0.001, angle = atan(d.y, d.x), late = r / length(max(hole, screen - hole));
      float u = clamp(fall * 1.95 - late * 0.95, 0.0, 1.0), e = pow(u, 2.3);
      float r2 = mix(r, mouth * 0.5, e), near = room / (r2 + mouth), was = room / (r + mouth);
      float turn = 1.5 * log((1.0 + near * near) / (1.0 + was * was));      /* straight in from afar; it circles only where there is room to */
      float v = 1.0 - pow(1.0 - clamp(land * 1.45 - late * 0.45, 0.0, 1.0), 3.0);
      r2 *= mix(0.84, 1.0, v); turn += min(0.14, 40.0 / r) * (1.0 - v);
      d = r2 * vec2(cos(angle + turn), sin(angle + turn));
      d.y *= mix(1.0, abs(cos(tilt)) + 0.1, smoothstep(0.15, 0.95, e) * smoothstep(3.0, 1.0, r2 / room));
      d = vec2(d.x * cr + d.y * sr, d.y * cr - d.x * sr);
      heat = smoothstep(0.25, 0.9, e);
      alpha = smoothstep(mouth * 0.7, mouth * 1.9, r2) * smoothstep(0.0, 0.75, land);
      vec2 at = (hole + d) / screen; down = hole.y + d.y;
      gl_Position = vec4(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0);
    }`, `
    varying vec2 uv; varying float alpha, heat, down; uniform float roof; uniform sampler2D page;
    void main(){
      vec4 c = texture2D(page, uv) * smoothstep(roof * 0.72, roof * 1.1, down);       /* never over the menu */
      gl_FragColor = vec4(mix(c.rgb, vec3(0.72, 1.0, 0.85) * c.a, heat * 0.6), c.a) * alpha;
    }`, ['p']);

  /* a trail of dots: behind the ball, and glinting behind a shooting star */
  const COMET = build(`
    attribute float p; uniform vec2 from, path, bend; uniform float aspect, age, tail, grain, time, glint; varying vec3 tint; varying float alpha;
    void main(){
      tint = vec3(0.9, 1.0, 0.95); alpha = 0.85 * pow(1.0 - p, 2.0) * smoothstep(0.0, 0.15, age) * smoothstep(1.0, 0.6, age);
      alpha *= mix(1.0, 2.2 * pow(0.5 + 0.5 * sin(time * 17.0 + p * 911.0), 3.0), glint);
      float s = max(0.0, age - p * tail);
      vec2 at = from + path * s + bend * s * s + vec2(-path.y, path.x) * glint * 0.03 * p * sin(p * 1733.0);
      gl_Position = vec4(at / vec2(aspect, 1.0), 0.0, 1.0);
      gl_PointSize = grain * mix(1.0, 0.45, p);
    }`, DOT, ['p']);

  /* a meteor: a glowing head, a trail that tapers away and, for a shooting star, a sparkle. q is measured in head sizes */
  const METEOR = build(`
    attribute vec2 p; uniform vec2 head, dir; uniform float aspect, size, tail; varying vec2 q;
    void main(){
      q = vec2(mix(-tail / size, 7.0, p.x * 0.5 + 0.5), p.y * 7.0);
      gl_Position = vec4((head + (dir * q.x + vec2(-dir.y, dir.x) * q.y) * size) / vec2(aspect, 1.0), 0.0, 1.0);
    }`, `
    varying vec2 q; uniform vec2 dir; uniform float size, tail, light, green, spark, solid;
    void main(){
      float t = clamp(1.0 + q.x * size / tail, 0.0, 1.0), behind = smoothstep(0.7, -0.3, q.x), w = 0.12 + 0.5 * t * t, far = length(q);
      float core = exp(-q.y * q.y / (w * w)) * pow(t, 1.7) * behind;
      float glow = exp(-abs(q.y) * 1.5 / (0.35 + t)) * pow(t, 2.2) * behind * smoothstep(7.0, 3.0, abs(q.y));
      float ball = (1.6 * exp(-far * far * 1.8) + 0.4 * exp(-far * 0.95)) * smoothstep(7.0, 3.5, far);
      vec2 s = abs(vec2(q.x * dir.x - q.y * dir.y, q.x * dir.y + q.y * dir.x));
      float rays = (exp(-s.x * 0.62 - s.y * 7.0) + exp(-s.y * 0.62 - s.x * 7.0)) * smoothstep(7.0, 4.0, far);
      vec3 c = vec3(1.0) * (core * solid + ball * solid + rays * spark) + mix(vec3(0.8, 0.95, 0.88), vec3(0.24, 1.0, 0.58), green) * glow * 0.5;
      c = 1.0 - exp(-c * 1.5 * light);
      gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
    }`, ['p']);

  /* the explosion: light that fills the sky once, a shock front, torn gas behind it */
  const BLAST = build(SCREEN, `
    varying vec2 at; uniform vec2 centre; uniform float age, reach; uniform sampler2D noise; ${DITHER}
    void main(){
      vec2 d = at - centre; float far = length(d), angle = atan(d.y, d.x) / 6.28318, front = reach * 1.35 * (1.0 - exp(-1.9 * age)) + 0.01, r = far / front;
      float lit = smoothstep(0.0, 0.34, age) * exp(-max(0.0, age - 0.34) * 3.6);
      float torn = 0.6 * texture2D(noise, vec2(angle * 2.0, r * 0.3)).r + 0.4 * texture2D(noise, vec2(angle * 7.0 + 0.3, r * 0.5)).g;
      float shell = exp(-pow((r - 0.86 - 0.34 * (torn - 0.5)) / (0.035 + 0.06 * torn), 2.0)) * exp(-age * 1.7) * smoothstep(0.02, 0.2, age);
      vec2 cloud = d / (far + 0.0001) * pow(r, 0.45) * 0.62; cloud += (texture2D(noise, cloud * 1.6 + 0.11).rg - 0.5) * 0.16;      /* stretched outwards */
      float wisp = 1.0 - abs(2.0 * texture2D(noise, cloud + 0.37).g - 1.0), thread = 1.0 - abs(2.0 * texture2D(noise, cloud * 2.6 + 0.71).r - 1.0), puff = texture2D(noise, cloud * 0.8 + 0.2).r;
      float gas = (pow(wisp, 4.0) * puff + 0.7 * pow(thread, 5.0) * puff + 0.35 * puff * puff) * 1.3 * smoothstep(1.0, 0.5, r + 0.3 * (torn - 0.5)) * smoothstep(0.15, 0.6, age) * (1.0 - smoothstep(0.7, 2.6, age));
      float beams = pow(texture2D(noise, vec2(angle * 2.0 + 0.2, 0.13)).g * (0.5 + texture2D(noise, vec2(angle * 9.0, 0.61)).r), 3.0) * exp(-r * 1.4) * lit;
      vec3 c = vec3(1.0) * lit * (2.8 * exp(-far * far / (0.03 + front * front * 0.22)) + 0.3) + vec3(0.8, 1.0, 0.9) * (shell * 1.7 + beams * 1.6);
      c += mix(vec3(0.03, 0.62, 0.3), vec3(0.8, 1.0, 0.9), pow(wisp, 9.0) * smoothstep(0.9, 0.2, r)) * gas * 0.95;
      c = 1.0 - exp(-c * 1.3); float a = max(c.r, max(c.g, c.b));
      gl_FragColor = vec4(c + dither() * step(0.004, a), a);
    }`, ['p']);

  /* ---------- how a black hole is made ----------
     First a giant star: its face boils and turns, loops of fire stand on its rim, and it whitens as its core gives way. */
  const GIANT = build(`
    attribute vec2 p; uniform vec2 centre; uniform float aspect, radius; varying vec2 q;
    void main(){ q = p * 5.0; gl_Position = vec4((centre + q * radius) / vec2(aspect, 1.0), 0.0, 1.0); }`, `
    varying vec2 q; uniform float time, heat, alpha, texel; uniform sampler2D noise; ${DITHER}
    void main(){
      float r = length(q), angle = atan(q.y, q.x) / 6.28318, disc = smoothstep(1.0 + texel, 1.0 - 2.0 * texel, r), z = sqrt(max(0.0, 1.0 - min(1.0, r * r)));
      vec2 face = q / (1.0 + z) + vec2(time * 0.012, -time * 0.004);      /* wrapped round a ball, slowly turning */
      vec2 warp = texture2D(noise, face * 1.3 + time * 0.012).rg - 0.5, seethe = texture2D(noise, face * 3.7 - time * 0.02).rg - 0.5;
      float broad = texture2D(noise, face * 1.9 + warp * 0.3).r, cells = texture2D(noise, face * 2.7 + warp * 0.7 + seethe * 0.22 + time * 0.02).g, fine = texture2D(noise, face * 5.0 + warp * 1.0 + seethe * 0.5 - time * 0.03).r;
      float veins = 1.0 - abs(2.0 * cells - 1.0), threads = 1.0 - abs(2.0 * fine - 1.0), fire = smoothstep(0.3, 0.75, 0.6 * broad + 0.45 * cells);      /* a net of bright gas over the dark green deep */
      vec3 c = mix(vec3(0.0, 0.16, 0.08), vec3(0.02, 0.62, 0.32), fire) + vec3(0.1, 0.8, 0.44) * pow(veins, 3.0) * (0.35 + 0.8 * broad) + vec3(0.7, 1.1, 0.88) * pow(veins, 12.0) * (0.3 + broad) + vec3(0.12, 0.6, 0.35) * pow(threads, 5.0) * (0.4 + fire) + vec3(0.6, 0.8, 0.7) * pow(threads, 14.0) * fire;
      c *= 0.6 + 0.75 * z; c += vec3(0.12, 0.85, 0.47) * (pow(1.0 - z, 2.5) * 1.1 + 0.08);      /* its thin air glows at the rim */
      c = (c + vec3(2.6, 2.7, 2.65) * heat) * disc;

      vec3 glow = vec3(0.0); float past = max(0.0, r - 1.0);
      float streams = 0.6 * texture2D(noise, vec2(angle + 0.2, r * 0.16 - time * 0.05)).r + 0.4 * texture2D(noise, vec2(angle * 5.0, r * 0.3 - time * 0.09)).g;
      glow += vec3(0.1, 0.78, 0.42) * exp(-past * 7.0) * 0.9 + vec3(0.06, 0.5, 0.27) * pow(streams, 1.6) * exp(-past * 1.7) * 1.5 + vec3(0.03, 0.2, 0.11) * exp(-past * 0.9);
      for (float i = 0.0; i < 6.0; i++){                    /* the loops */
        float a = i * 1.047 + 0.5 * sin(i * 5.3) + time * 0.012, wide = 0.1 + 0.09 * fract(i * 0.618), up = 0.5 + 0.5 * sin(time * 0.35 + i * 2.1);
        vec2 l = q - vec2(cos(a), sin(a)) * (0.95 + wide * 0.35 * up); l = vec2(l.x * cos(a) + l.y * sin(a), l.y * cos(a) - l.x * sin(a)); l.x /= 0.75 + 0.75 * up;
        float ring = abs(length(l) - wide * (0.9 + 0.35 * texture2D(noise, vec2(i * 0.17 + l.y, time * 0.05)).r));
        glow += vec3(0.35, 1.0, 0.65) * (exp(-ring * 90.0) + 0.3 * exp(-ring * 22.0)) * (0.35 + 0.65 * up);
      }
      glow = mix(glow, vec3(0.8, 1.0, 0.9) * (glow.g + 0.6 * exp(-past * 2.0)), heat);
      c = 1.0 - exp(-(c + glow * (1.0 - disc)) * 1.55); c *= smoothstep(5.0, 2.6, r);
      gl_FragColor = vec4(c + dither() * step(0.004, c.g), max(disc, max(c.r, max(c.g, c.b)))) * alpha;
    }`, ['p']);
  /* The supernova. The cloud has depth: three torn skins of gas, near side and far side. Round it runs a ring in the plane
     of the disk to come. When the core gives way, all of it winds back in. */
  const NOVA_CLOUD = build(SCREEN, `
    varying vec2 at; uniform vec2 centre; uniform vec3 e1, e2; uniform float age, radius, swirl, alpha, time; uniform sampler2D noise; ${DITHER}
    void main(){
      vec2 d = at - centre, q = d / radius; float far = length(d), r = length(q);
      vec3 c = vec3(0.0);
      float turn = swirl * (1.15 - min(1.15, r)) + time * 0.03; q = vec2(q.x * cos(turn) - q.y * sin(turn), q.x * sin(turn) + q.y * cos(turn));
      float hot = exp(-age * 2.2), bearing = atan(q.y, q.x) / 6.28318;
      for (float i = 0.0; i < 3.0; i++){                    /* three skins of gas, one inside the other; you see the near and the far side of each */
        float ragged = 0.75 * texture2D(noise, vec2(bearing, 0.2 + 0.31 * i)).r + 0.25 * texture2D(noise, vec2(bearing * 3.0, 0.7 + 0.17 * i)).g;      /* each with its own torn outline */
        float skin = (1.0 - 0.25 * i) * (0.76 + 0.42 * ragged), rr = r / skin;
        if (rr >= 1.0) continue;
        float deep = sqrt(1.0 - rr * rr), rim = min(2.6, 0.55 / (deep + 0.12)) * smoothstep(0.0, 0.16, deep);
        for (float side = 0.0; side < 2.0; side++){
          vec2 f = q / skin / (1.0 + deep) * (1.1 + 0.18 * i) + vec2(i * 0.37 + side * 0.53, i * 0.21 - side * 0.29) + (side - 0.5) * time * 0.012;
          vec2 warp = texture2D(noise, f * 0.7).rg - 0.5;
          float a = texture2D(noise, f * 0.8 + warp * 0.2 + 0.4).r, b = texture2D(noise, f * 1.7 + warp * 0.55).g, e = texture2D(noise, f * 4.6 + warp * 1.3 + b * 0.15).r;
          float vein = pow(1.0 - abs(2.0 * b - 1.0), 7.0), hair = pow(1.0 - abs(2.0 * e - 1.0), 7.0), here = smoothstep(0.36 + 0.06 * age, 0.68, a);
          float thick = here * (0.07 + 0.95 * vein * (0.35 + e) + 0.42 * hair * (0.3 + b)) + 0.16 * vein * hair;
          vec3 tint = mix(vec3(0.03, 0.72, 0.38), vec3(0.42, 1.0, 0.72), 0.45 * i) + vec3(0.6, 0.55, 0.55) * vein * (0.25 + hair);
          c += mix(tint, vec3(0.95, 1.0, 0.97), hot) * thick * rim * (1.0 + 6.0 * hot) * (side < 0.5 ? 1.0 : 0.55);
        }
      }
      c += vec3(0.05, 0.4, 0.22) * exp(-r * 3.2) * 0.5 * step(r, 1.4);
      float lit = smoothstep(0.0, 0.07, age) * exp(-max(0.0, age - 0.07) * 4.2), angle = atan(d.y, d.x) / 6.28318;
      float rays = pow(texture2D(noise, vec2(angle * 2.0 + 0.2, 0.13)).g * (0.5 + texture2D(noise, vec2(angle * 11.0, 0.61)).r), 3.0);
      c += vec3(0.9, 1.0, 0.95) * lit * (3.4 * exp(-far * 5.5) + 0.55 * exp(-far * 1.3) + 2.2 * rays * exp(-far * 1.6) + 1.6 * exp(-abs(d.y) * 75.0 - abs(d.x) * 1.15));      /* the flash, with a streak across it */
      vec2 s = d / 3.0, m1 = e1.xy + s * e1.z, m2 = e2.xy + s * e2.z; float ring = length(3.0 * vec2(s.x * m2.y - s.y * m2.x, m1.x * s.y - m1.y * s.x) / (m1.x * m2.y - m1.y * m2.x));
      float front = 1.75 * (1.0 - exp(-1.35 * age)), off = (ring - front) / (0.012 + 0.03 * age);
      c += mix(vec3(0.3, 1.0, 0.62), vec3(1.0), exp(-age * 2.0)) * (exp(-off * off) + 0.35 * exp(min(0.0, off) * 0.55) * step(off, 0.0)) * (0.35 + 1.1 * texture2D(noise, vec2(ring * 0.4, 0.3) + s * 1.3).r) * smoothstep(0.03, 0.15, age) * exp(-age * 1.75) * 1.5;
      c = (1.0 - exp(-c * 1.45)) * alpha;
      gl_FragColor = vec4(c + dither() * step(0.004, c.g), max(c.r, max(c.g, c.b)));
    }`, ['p']);
  /* What it leaves: a neutron star, tiny and bright, sweeping two beams round, inside the loops of its magnetic field */
  const PULSAR = build(SCREEN, `
    varying vec2 at; uniform vec2 centre, beam; uniform float radius, alpha, time; uniform sampler2D noise;
    void main(){
      vec2 d = at - centre; float far = length(d), reach = length(beam);
      float along = dot(d, beam) / reach, across = (d.x * beam.y - d.y * beam.x) / reach, up = abs(along), wide = radius * 0.35 + up * 0.075;
      float smoke = 0.35 + 1.1 * texture2D(noise, vec2(up * 0.9 - time * 0.9, across / wide * 0.09 + step(0.0, along) * 0.4)).r;
      float core = exp(-across * across / (wide * wide * 0.09)), ray = (0.75 * core + 0.6 * smoke * exp(-across * across / (wide * wide))) * exp(-up * 1.5 / reach) * smoothstep(0.0, radius * 1.5, up) * (0.35 + 0.65 * reach);
      vec2 f = vec2(across, along / max(0.45, reach)) / radius; float fr = length(f), across2 = f.x * f.x / (fr * fr), field = 0.0;      /* r = L sin^2: a dipole */
      for (float i = 0.0; i < 4.0; i++){ float size = 3.2 + i * i * 1.1 + i * 2.2, off = (fr - size * across2) / (0.12 + 0.035 * size); field += exp(-off * off) * (0.7 - 0.13 * i); }
      field *= smoothstep(1.2, 2.2, fr) * smoothstep(22.0, 8.0, fr) * 0.55;
      float ball = smoothstep(radius * 1.06, radius * 0.94, far), glow = 1.4 * exp(-max(0.0, far - radius) / radius * 0.9) + 0.3 * exp(-far * 6.0) + 0.9 * exp(-abs(d.y) / radius * 5.0 - abs(d.x) * 5.0);
      vec3 c = vec3(1.4) * ball + mix(vec3(0.25, 0.95, 0.58), vec3(0.95, 1.0, 0.97), min(1.0, glow)) * glow + mix(vec3(0.15, 0.85, 0.5), vec3(0.95, 1.0, 0.98), core) * ray + vec3(0.3, 1.0, 0.65) * field;
      c = (1.0 - exp(-c * 1.5)) * alpha; gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
    }`, ['p']);
  /* The new black hole's first breath: two jets along its axis, gone in a moment */
  const JETS = build(SCREEN, `
    varying vec2 at; uniform vec2 centre, axis; uniform float age, light, size; uniform sampler2D noise;
    void main(){
      vec2 d = at - centre, way = normalize(axis); float along = dot(d, way), up = abs(along), across = d.x * way.y - d.y * way.x, tip = 2.6 * (1.0 - exp(-3.6 * age));
      across += (texture2D(noise, vec2(up * 0.5 - age * 1.1, 0.3 + step(0.0, along) * 0.4)).r - 0.5) * 0.06 * up;
      float wide = 0.007 + 0.05 * up, knots = texture2D(noise, vec2(up * 0.75 - age * 2.2, across / wide * 0.07 + 0.2)).g;
      float body = exp(-across * across / (wide * wide)) * (0.25 + 1.5 * knots * knots) + 1.1 * exp(-across * across / (wide * wide * 0.05));
      body *= along > 0.0 ? smoothstep(0.2 * size, 0.5 * size, up) : smoothstep(0.02 * size, 0.12 * size, up);      /* one comes out in front of the hole, the other from behind the disk */
      float c = body * smoothstep(tip, tip * 0.75, up) * exp(-up * 0.95) * light;
      vec3 tint = mix(vec3(0.2, 0.95, 0.56), vec3(1.0), exp(-across * across / (wide * wide * 0.12))) * c; tint = 1.0 - exp(-tint * 1.7);
      gl_FragColor = vec4(tint, max(tint.r, max(tint.g, tint.b)));
    }`, ['p']);
  /* sparks drawn out into lines, thrown from a point or falling back to it */
  const STREAKS = build(`
    attribute vec4 p; uniform vec2 centre; uniform float aspect, age, reach, stretch, swirl, light; varying vec3 tint; varying float alpha;
    void main(){
      float t = max(0.0, age - stretch * p.w), r = reach * 1.5 * p.y * (1.0 - exp(-1.7 * t)), angle = p.x + swirl * t / (0.35 + p.y);
      tint = mix(vec3(0.3, 0.95, 0.58), vec3(1.0), step(0.4, p.z)); alpha = light * (1.0 - p.w) * (0.35 + 0.65 * fract(p.z * 7.0));
      gl_Position = vec4((centre + vec2(cos(angle), sin(angle)) * r) / vec2(aspect, 1.0), 0.0, 1.0);
    }`, 'varying vec3 tint; varying float alpha; void main(){ gl_FragColor = vec4(tint, 1.0) * alpha; }', ['p']);

  /* the page in pieces, each thrown when the shock front reaches it */
  const SHARDS = build(`
    attribute vec2 p, a; uniform vec2 centre; uniform float aspect, age; varying vec2 uv; varying float alpha, heat;
    void main(){
      uv = p; vec2 wide = vec2(2.0 * aspect, -2.0), c = (a - 0.5) * wide, d = c - centre;
      float chance = fract(sin(dot(a, vec2(127.1, 311.7))) * 43758.5453), other = fract(chance * 57.31), far = length(d);
      float t = max(0.0, age - 0.12 - far * 0.17), spin = (other - 0.5) * 11.0 * t, k = 1.0 - 0.6 * smoothstep(0.0, 1.2, t);
      vec2 e = (p - a) * wide * k; e.x *= cos(chance * 9.0 * t);
      vec2 at = c + vec2(e.x * cos(spin) - e.y * sin(spin), e.x * sin(spin) + e.y * cos(spin));
      at += (d / (far + 0.05) + (vec2(chance, other) - 0.5) * 0.7) * (1.6 + 2.4 * other) * (1.0 - exp(-1.3 * t));
      alpha = 1.0 - smoothstep(0.35, 1.25, t); heat = smoothstep(0.0, 0.2, t);
      gl_Position = vec4(at / vec2(aspect, 1.0), 0.0, 1.0);
    }`, `
    varying vec2 uv; varying float alpha, heat; uniform sampler2D page;
    void main(){ vec4 c = texture2D(page, uv); gl_FragColor = vec4(mix(c.rgb, vec3(0.85, 1.0, 0.92) * c.a, heat * 0.7), c.a) * alpha; }`, ['p', 'a']);

  /* The name under fire: it breaks along a net of cracks into slabs with a front and a depth. Each knows when it is hit,
     which way it flies and when it is home again. Drawn from the back layer to the front one. */
  const RUBBLE = build(`
    attribute vec4 p, a, b;                                /* corner and middle; hit, home and flight; chance, how near the rim, how cracked and since when */
    uniform vec2 centre, area; uniform vec3 glare; uniform float aspect, age, layer, dusk, tremble; varying vec2 uv; varying float rim, heat, crack, lit, shade, glow;
    void main(){
      float t = max(0.0, age - a.x), back = clamp((age - a.y) / 1.7 + 1.0, 0.0, 1.0), ease = back * back * back * (back * (back * 6.0 - 15.0) + 10.0);
      float away = (0.66 * (1.0 - exp(-6.5 * t)) + 0.11 * t) * (1.0 - ease), far = min(1.0, length(a.zw) * 1.6), loose = min(1.0, away * 5.0);
      float turn = b.x * 43.0, angle = (fract(b.x * 5.0) - 0.5) * 17.0 * away; vec3 axis = vec3(cos(turn), sin(turn), 0.0);      /* it tumbles, each about its own axis */
      vec3 n = vec3(0.0, 0.0, 1.0) * cos(angle) + cross(axis, vec3(0.0, 0.0, 1.0)) * sin(angle);
      vec3 e = vec3(p.xy - p.zw, 0.0); e = e * cos(angle) + cross(axis, e) * sin(angle) + axis * dot(axis, e) * (1.0 - cos(angle)) - n * layer * 0.0045 * loose;
      float near = 1.0 / (1.0 - (fract(b.x * 13.0) * 1.35 - 0.45) * away * far * 0.62), curl = 2.6 * ease * (1.0 - ease) * (b.x - 0.35);      /* some fly at you, some away */
      vec2 fly = a.zw * away; fly = vec2(fly.x * cos(curl) - fly.y * sin(curl), fly.x * sin(curl) + fly.y * cos(curl));
      vec2 at = centre + p.zw + (fly + e.xy) * near + tremble * 0.0035 * vec2(sin(age * 71.0 + b.x * 40.0), cos(age * 83.0 + b.x * 70.0));
      uv = (p.xy + centre - vec2(-aspect, 1.0)) / vec2(2.0 * aspect, -2.0) - area; rim = b.y;
      heat = step(0.001, t) * exp(-1.5 * t) * (1.0 - ease); lit = exp(-pow((age - a.y) * 4.2, 2.0));
      crack = b.z * smoothstep(0.0, 0.05, age - b.w) * (0.3 + 0.7 * exp(-1.1 * max(0.0, age - b.w))) * (1.0 - smoothstep(-1.0, 0.0, age - a.y));
      shade = mix(1.0, 0.3 + 0.7 * abs(dot(n, normalize(vec3(0.45, 0.5, 0.75)))), loose);
      vec2 d = at - glare.xy; glow = glare.z * exp(-length(d) * 1.5);
      gl_Position = vec4(at / vec2(aspect, 1.0), 0.0, 1.0);
    }`, `
    varying vec2 uv; varying float rim, heat, crack, lit, shade, glow; uniform sampler2D page; uniform float layer, dusk;
    void main(){
      float ink = texture2D(page, uv).a, edge = smoothstep(0.8, 1.0, rim);
      vec3 c = vec3(1.0) * shade * mix(1.0, 0.36, dusk) + mix(vec3(0.3, 1.0, 0.62), vec3(1.0), 0.4) * glow;
      c = mix(c, mix(vec3(0.12, 0.9, 0.48), vec3(0.95, 1.0, 0.97), smoothstep(0.55, 1.0, heat)), min(1.0, heat * 1.3 + lit * 0.85));
      c = mix(c, vec3(0.04, 0.6, 0.32) + vec3(0.5, 0.6, 0.5) * heat, min(1.0, crack * edge * 1.2));
      if (layer > 0.5) c = mix(vec3(0.015, 0.2, 0.11), vec3(0.06, 0.62, 0.34), heat) * (0.5 + 0.7 * shade);
      gl_FragColor = vec4(min(c, 1.0), 1.0) * ink;
    }`, ['p', 'a', 'b']);

  /* the air over the sky: dusk, the light of something bright in it, a shock front running out */
  const AIR = build(SCREEN, `
    varying vec2 at; uniform vec3 glare; uniform vec2 centre; uniform float dusk, shock; uniform sampler2D noise; ${DITHER}
    void main(){
      float r = length(at - glare.xy); vec3 c = mix(vec3(0.05, 0.55, 0.3), vec3(0.6, 0.95, 0.78), exp(-r * 5.0)) * glare.z * (0.55 * exp(-r * 1.6) + 0.5 * exp(-r * 6.0));
      vec2 d = at - centre; float far = length(d), front = 3.4 * (1.0 - exp(-0.95 * shock)), off = (far - front) / (0.03 + 0.12 * shock), torn = texture2D(noise, vec2(atan(d.y, d.x) / 6.28318 * 3.0, 0.3 + shock * 0.1)).r;
      c += step(0.0001, shock) * exp(-shock * 1.9) * (mix(vec3(0.25, 0.95, 0.58), vec3(1.0), 0.45) * exp(-off * off) * (0.35 + 1.1 * torn) + vec3(0.04, 0.4, 0.22) * smoothstep(0.0, -5.0, off) * smoothstep(-26.0, -5.0, off) * torn);
      float a = dusk * (0.45 + 0.35 * smoothstep(0.2, 1.8, length(at))); c = 1.0 - exp(-c * 1.2);
      gl_FragColor = vec4(c + dither() * step(0.002, c.g), a);
    }`, ['p']);
  /* the great fireball: a white-hot head that pushes a glowing bow before it and drags a burning tail */
  const FIREBALL = build(`
    attribute vec2 p; uniform vec2 head, dir; uniform float aspect, size, tail; varying vec2 q;
    void main(){ q = vec2(mix(-tail / size, 6.0, p.x * 0.5 + 0.5), p.y * 6.0); gl_Position = vec4((head + (dir * q.x + vec2(-dir.y, dir.x) * q.y) * size) / vec2(aspect, 1.0), 0.0, 1.0); }`, `
    varying vec2 q; uniform float size, tail, light, time; uniform sampler2D noise;
    void main(){
      float len = tail / size, back = max(0.0, -q.x), u = clamp(back / len, 0.0, 1.0), wide = (1.15 + 0.045 * back) * (1.0 - 0.75 * u);
      float slow = texture2D(noise, vec2(back * 0.035 + time * 1.3, q.y / wide * 0.12 + 0.3)).r, fast = texture2D(noise, vec2(back * 0.11 + time * 2.9, q.y / wide * 0.3 + slow * 0.25)).g;
      float y = abs(q.y + (slow - 0.5) * back * 0.09) / wide, flame = smoothstep(1.25, 0.1, y + (fast - 0.5) * 1.1 * smoothstep(0.0, 5.0, back)) * pow(1.0 - u, 1.4) * smoothstep(1.2, -0.6, q.x);
      float heart = exp(-y * y * 9.0) * pow(1.0 - u, 2.4) * smoothstep(0.8, -0.4, q.x), ember = smoothstep(0.42, 0.6, texture2D(noise, vec2(back * 0.23 + time * 3.6, q.y * 0.31)).r * texture2D(noise, vec2(back * 0.071 + time * 1.9, q.y * 0.113 + 0.4)).g) * smoothstep(3.6, 1.0, abs(q.y)) * (1.0 - u) * smoothstep(0.0, 4.0, back);
      float far = length(q), ball = 2.6 * exp(-far * far * 0.75) + 0.5 * exp(-far * 0.8) * smoothstep(6.0, 3.0, far), bow = exp(-pow((length(q * vec2(1.0, 0.8)) - 1.7) * 2.6, 2.0)) * smoothstep(-0.6, 1.4, q.x);
      vec3 c = mix(vec3(0.03, 0.62, 0.32), vec3(0.55, 1.0, 0.75), flame * fast * 1.3) * flame * (0.5 + 1.1 * fast) + vec3(0.95, 1.0, 0.97) * (heart * 1.2 + ball) + vec3(0.35, 1.0, 0.66) * (bow * 0.85 + ember * 0.9);
      c = 1.0 - exp(-c * 1.5 * light); gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
    }`, ['p']);
  /* the snap. A hush falls over the page, one wave of light runs out from the word, and what it wakes turns to dust.
     Coming back, the wave runs in again and brings the light with it. HUSH is the sky, PAGE what stays, DUST what goes */
  const WAVE = `
    uniform vec2 centre; uniform vec3 well; uniform float wave, power, edge, dusk;
    float crest(vec2 at){ float s = length(at - centre) - wave; return power * exp(-s * s / (s > 0.0 ? 0.0006 : 0.006 + 0.012 * max(wave, 0.0))); }
    float shade(vec2 at){ return dusk * (0.7 - 0.45 * exp(-length(at - well.xy) / well.z * 1.3)) * smoothstep(edge + 0.3, edge - 0.3, length(at - centre)); }
    vec2 ripple(vec2 at){ vec2 d = at - centre; float far = length(d), s = (far - wave) / 0.13; return d / (far + 0.01) * power * exp(-s * s) * 0.018; }`;
  const HUSH = build(SCREEN, `
    varying vec2 at; uniform float glow; uniform sampler2D noise; ${WAVE} ${DITHER}
    void main(){
      vec2 d = at - centre; float far = length(d), torn = mix(0.45, texture2D(noise, vec2(atan(d.y, d.x) * 0.5, 0.2 + wave * 0.06)).r, smoothstep(0.1, 1.2, far)), wake = power * smoothstep(wave, wave - 1.1, far) * smoothstep(wave - 2.6, wave - 0.9, far);
      vec3 c = mix(vec3(0.2, 0.95, 0.56), vec3(1.0), 0.35) * crest(at) * (0.16 + 0.55 * torn) + vec3(0.03, 0.3, 0.16) * wake * torn + vec3(0.35, 1.0, 0.66) * glow * (exp(-far * 9.0) + 0.25 * exp(-far * 2.4));
      c = 1.0 - exp(-c); gl_FragColor = vec4(c + dither() * step(0.002, c.g), shade(at));
    }`, ['p']);
  /* when the grain at this spot of the page wakes, and when it is home: PAGE draws it until then, and DUST in between */
  const GRAIN = `
    uniform sampler2D plan, noise; uniform float age, back;
    float luck(vec2 p){ return fract(texture2D(noise, p * vec2(37.0, 23.0)).r * 17.0); }
    float wakes(vec2 p){ return 0.3 + 1.9 * texture2D(plan, p).r + 0.25 * luck(p); }
    float lands(vec2 p){ return back + 1.6 * (1.0 - texture2D(plan, p).r) + 0.2 * luck(p) + 1.5; }`;
  const PAGE = build(SCREEN, `
    varying vec2 at; uniform sampler2D page; uniform vec2 cells; uniform float aspect, going; ${WAVE} ${GRAIN}
    void main(){
      vec2 spot = at - ripple(at); vec2 uv = vec2(spot.x / aspect, -spot.y) * 0.5 + 0.5, p = (floor(uv * cells) + 0.5) / cells; vec4 c = texture2D(page, uv); if (c.a < 0.002) discard;
      float lit = crest(at);
      if (going > 0.5 && age > wakes(p) && age < lands(p)) discard;
      gl_FragColor = vec4(mix(c.rgb, vec3(0.75, 1.0, 0.86) * c.a, 0.6 * min(lit, 1.0)) * (1.0 - shade(at) * (1.0 - min(lit, 1.0))), c.a);
    }`, ['p']);
  /* one grain for every pixel or so of ink, showing just that bit of the painted page until it comes loose. Three in four are drawn into the
     disk of the black hole and hang there; the wind keeps the rest for a while. The plan says when each letter goes */
  const DUST = build(`
    attribute vec2 p; attribute vec4 any; uniform vec3 disk; uniform float aspect, grain, lag;
    varying vec2 cell; varying float alpha, loose, light, blur; ${WAVE} ${GRAIN}
    void main(){
      float chance = any.x, other = any.y, deep = any.z, woke = age - wakes(p), left = lands(p) - age;
      float u = clamp(woke / mix(2.2, 2.8, other), 0.0, 1.0), home = clamp(1.0 - left / 1.5, 0.0, 1.0);
      float e = u * u * (3.0 - 2.0 * u) * (1.0 - home * home * home * (home * (home * 6.0 - 15.0) + 10.0)), mid = e * (1.0 - e) * 4.0;
      vec2 from = vec2(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0) * vec2(aspect, 1.0), curl = texture2D(noise, from * 0.55 + vec2(e * 0.25, 0.0)).rg - 0.5, fine = texture2D(noise, from * 2.1 - e * 0.3).gr - 0.5;
      float far = 0.4 + 0.75 * other + 0.7 * pow(deep, 5.0), r = well.z * far, side = fract(chance * 2.0) * 2.0 - 1.0, turn = step(0.5, chance) * 3.14159 + 1.5 * side * (0.3 + 0.7 * abs(side)) + 2.6 * log(far) + 2.4 * (1.0 - e) + 0.05 * age, lost = step(0.78, any.w);
      vec2 o = vec2(cos(turn), sin(turn) * disk.x) * r, to = mix(well.xy + vec2(o.x * disk.y - o.y * disk.z, o.x * disk.z + o.y * disk.y), from + vec2(1.3, 0.8) * (0.4 + other) + curl * 1.5, lost);
      loose = smoothstep(0.0, 0.16, u) * (1.0 - smoothstep(0.86, 1.0, home));
      vec2 at = mix(from, to, e) + (curl * 1.5 + fine * 0.5 + vec2(0.0, 0.14)) * mid * (0.5 + deep) + ripple(from) * (1.0 - loose);
      float near = step(0.985, deep), glint = pow(0.5 + 0.5 * sin(age * 2.6 + chance * 90.0), 14.0);
      alpha = mix(1.0, mix(0.45 + 0.55 * deep, 0.3, near) * (1.0 - lag), loose) * step(0.0, woke) * step(0.0, left) * (1.0 - lost * smoothstep(0.45, 0.95, e)); cell = p; blur = near;
      light = mix((1.0 - shade(at)) + crest(at), 0.75 + 1.1 * glint + 0.8 * crest(at) + 0.5 * exp(-2.0 * length(at - well.xy) / well.z), loose);
      gl_Position = alpha <= 0.0 ? vec4(9.0) : vec4(at / vec2(aspect, 1.0), 0.0, 1.0); gl_PointSize = grain * mix(1.0, mix(0.9 + 1.1 * deep, 5.0, near) + 0.8 * glint, loose);
    }`, `
    varying vec2 cell; varying float alpha, loose, light, blur; uniform sampler2D page; uniform vec2 step_;
    void main(){
      vec4 c = texture2D(page, cell + (gl_PointCoord - 0.5) * step_); float round_ = smoothstep(1.0, 0.55 - 0.55 * blur, 2.0 * length(gl_PointCoord - 0.5));
      gl_FragColor = vec4(min(mix(c.rgb, vec3(0.6, 1.0, 0.8) * c.a, loose * 0.5) * light, vec3(1.0)), c.a * mix(1.0, 0.35, loose)) * alpha * mix(1.0, round_, loose);
    }`, ['p', 'any']);

  /* the constellation: lines that grow from star to star, and the stars. Both know when they light up */
  const LINES = build(`
    attribute vec3 p; attribute vec4 a; uniform vec2 centre; uniform float aspect, size, age, thick; varying vec2 q; varying float grown;
    void main(){
      vec2 from = centre + a.xy * size, to = centre + a.zw * size, d = normalize(to - from);
      q = p.xy; grown = clamp((age - p.z) / 0.5, 0.0, 1.0);
      gl_Position = vec4((mix(from, to, p.x) + vec2(-d.y, d.x) * p.y * thick) / vec2(aspect, 1.0), 0.0, 1.0);
    }`, `
    varying vec2 q; varying float grown; uniform float alpha;
    void main(){
      float s = q.y * q.y, a = (exp(-s * 70.0) * 0.85 + exp(-s * 6.0) * 0.2 * (1.0 - s)) * smoothstep(grown, grown - 0.06, q.x) * step(0.001, grown) * alpha;
      gl_FragColor = vec4(mix(vec3(0.3, 0.95, 0.6), vec3(0.85, 1.0, 0.92), exp(-s * 70.0)) * a, a);
    }`, ['p', 'a']);
  const LIGHTS = build(`
    attribute vec4 p; uniform vec2 centre; uniform float aspect, size, age, time, grain, alpha; varying float light, big;
    void main(){
      float t = age - p.w; big = step(1.5, p.z);
      light = alpha * smoothstep(0.0, 0.12, t) * (0.85 + 0.15 * sin(time * 2.1 + p.x * 9.0)) * (1.0 + 1.3 * exp(-max(0.0, t) * 2.6));
      gl_Position = vec4((centre + p.xy * size) / vec2(aspect, 1.0), 0.0, 1.0); gl_PointSize = grain * p.z * 9.0;
    }`, `
    varying float light, big;
    void main(){
      vec2 s = abs(gl_PointCoord - 0.5) * 2.0; float r = length(s);
      float a = exp(-r * r * 60.0) * 1.3 + exp(-r * 5.0) * 0.3 + big * (exp(-s.x * 5.0 - s.y * 48.0) + exp(-s.y * 5.0 - s.x * 48.0)) * 0.7;
      a = 1.0 - exp(-1.5 * a * light * smoothstep(1.0, 0.5, r));
      gl_FragColor = vec4(mix(vec3(0.3, 0.98, 0.6), vec3(1.0), smoothstep(0.25, 0.8, a)) * a, a);
    }`, ['p']);
  /* the light they throw. "field" holds how far every spot is from the nearest line. When the letters are done the light swells
     over the whole sky, with rays, while everything else dims; then it settles into a steady glow round them. It keeps off the name */
  const GLOW = build(SCREEN, `
    varying vec2 at; uniform vec2 centre; uniform vec4 words[2]; uniform float size, flare, lit, alpha, time; uniform sampler2D field, noise; ${DITHER}
    float away(vec2 d){ return texture2D(field, d / vec2(6.0, 4.0) + 0.5).r * 2.0; }
    void main(){
      vec2 d = (at - centre) / size; float far = length(d), f = away(d), off = 9.0;
      for (int i = 0; i < 2; i++) off = min(off, length(max(abs(at - words[i].xy) - words[i].zw, 0.0)) / size);
      float spill = 0.0, glow = (1.15 * exp(-f * mix(15.0, 21.0, flare)) + 0.62 * exp(-f * 4.0)) * (1.0 + 0.45 * flare) * mix(0.1, 1.0, smoothstep(0.0, 0.5, off));
      if (flare > 0.0){
        float rays = 0.0, turn = atan(d.y, d.x) / 6.28318, start = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        for (int i = 0; i < 20; i++){ float s = (float(i) + start) / 20.0; rays += exp(-away(d * (1.0 - 0.85 * s)) * 17.0) * (1.0 - s); }
        rays *= 0.1 * (0.3 + 1.4 * texture2D(noise, vec2(turn * 3.0 + time * 0.012, 0.4 - time * 0.008)).r) * exp(-far * 0.22);
        spill = flare * (0.4 * exp(-f * 1.8) + 0.62 * exp(-far * 0.42) + 2.7 * rays + 0.6 * exp(-abs(d.y) * 13.0 - abs(d.x) * 0.45)) * mix(0.38, 1.0, smoothstep(0.0, 2.0, off));
      }
      /* white only close to the lines, so the letters keep their shape in all that light */
      vec3 c = 1.0 - exp(-lit * 1.5 * (mix(vec3(0.06, 0.85, 0.42), vec3(0.85, 1.0, 0.93), smoothstep(0.7, 1.9, glow)) * glow + vec3(0.06, 0.72, 0.36) * min(spill, 1.5)));
      gl_FragColor = vec4(c + dither() * step(0.002, c.g), 0.78 * flare) * alpha;
    }`, ['p']);
  /* a puff of sparks */
  const SPARKS = build(`
    attribute vec4 p; uniform vec2 centre; uniform float aspect, age, reach, grain; varying vec3 tint; varying float alpha;
    void main(){
      tint = mix(vec3(0.3, 0.95, 0.58), vec3(1.0), step(0.45, p.w)); alpha = pow(max(0.0, 1.0 - age), 1.6);
      vec2 at = centre + vec2(cos(p.x), sin(p.x)) * reach * p.y * (1.0 - exp(-4.0 * age));
      gl_Position = vec4(at / vec2(aspect, 1.0), 0.0, 1.0); gl_PointSize = grain * p.z * (1.0 - 0.5 * age);
    }`, DOT, ['p']);

  /* a glowing green basketball: a sphere with its two great seams and two side seams */
  const HOOP = build(`
    attribute vec2 p; uniform vec2 centre; uniform float aspect, radius; varying vec2 q;
    void main(){ q = p * 2.4; gl_Position = vec4((centre + q * radius) / vec2(aspect, 1.0), 0.0, 1.0); }`, `
    varying vec2 q; uniform mat3 toLocal; uniform float px;
    void main(){
      float r = length(q); vec3 n = vec3(q, sqrt(max(0.0, 1.0 - r * r))), l = toLocal * n;
      float seam = min(min(abs(l.x), abs(l.y)), abs(abs(l.x) - 0.42 - 0.52 * l.y * l.y) * 0.8);
      float light = 0.35 + 0.75 * max(0.0, dot(n, normalize(vec3(-0.5, 0.65, 0.6)))), ball = smoothstep(1.0, 1.0 - 2.0 * px, r);
      vec3 c = mix(vec3(0.04, 0.5, 0.24) * light + vec3(0.12, 0.6, 0.34) * pow(r, 5.0), vec3(0.95, 1.0, 0.97), smoothstep(0.034 + px, 0.034 - px, seam)) * ball;
      float halo = exp(-max(0.0, r - 1.0) * 3.4) * smoothstep(2.4, 1.6, r) * (1.0 - ball) * 0.75;
      gl_FragColor = vec4(c + vec3(0.18, 0.88, 0.5) * halo, max(ball, halo * 0.5));
    }`, ['p']);

  /* clovers that peel off the ball, spin, shrink and fade; the last ones follow it into the hole.
     Each quad knows when it leaves the ball: p is its corner, a is that moment and two chances. */
  const CLOVERS = build(`
    attribute vec2 p; attribute vec3 a; uniform vec2 from, path, bend, hole; uniform float aspect, age, size; varying vec2 q; varying float alpha, tone;
    void main(){
      float t = max(0.0, age - a.x), life = clamp(t / 0.62, 0.0, 1.0), pull = smoothstep(0.62, 0.86, a.x) * smoothstep(0.05, 0.5, t);
      vec2 at = from + path * a.x + bend * a.x * a.x, along = path + 2.0 * bend * a.x, side = normalize(vec2(-along.y, along.x)) * (a.y - 0.5);
      at += (along * 0.1 + side * 0.62) * (1.0 - exp(-4.0 * t)) - vec2(0.0, 0.55 * t * t);
      at = mix(at, hole, pull * pull);
      float turn = a.z * 6.283 + (a.y - 0.5) * 9.0 * t, k = size * (0.65 + 0.6 * a.z) * smoothstep(0.0, 0.07, t) * (1.0 - 0.6 * life) * (1.0 - 0.85 * pull);
      vec2 e = p * vec2(0.55 + 0.45 * abs(cos(a.y * 9.0 + t * 5.0)), 1.0);                       /* they tumble a little */
      at += vec2(e.x * cos(turn) - e.y * sin(turn), e.x * sin(turn) + e.y * cos(turn)) * k;
      q = p; tone = a.z; alpha = 1.0 - smoothstep(0.55, 1.0, life);
      gl_Position = vec4(at / vec2(aspect, 1.0), 0.0, 1.0);
    }`, `
    varying vec2 q; varying float alpha, tone;
    void main(){
      vec2 s = q * 1.5; float r = length(s), turn = mod(atan(s.y, s.x), 1.570796) - 0.785398;                 /* four leaves, one drawn */
      vec2 leaf = r * vec2(abs(sin(turn)), cos(turn));
      float edge = max(0.27 - length(leaf - vec2(0.2, 0.62)), min(0.86 * leaf.y - leaf.x, 0.62 - leaf.y) * 0.75);      /* a heart: a round top on a wedge */
      float stem = 0.05 - abs(s.x - 0.16 * s.y * s.y); stem = min(stem, min(-s.y, 1.12 + s.y));
      float shape = smoothstep(-0.015, 0.03, max(edge, stem)), vein = smoothstep(0.035, 0.0, leaf.x) * smoothstep(0.1, 0.3, leaf.y) * smoothstep(0.62, 0.45, leaf.y);
      vec3 c = mix(vec3(0.05, 0.5, 0.25), vec3(0.2, 0.92, 0.52), smoothstep(0.0, 0.16, edge) * 0.6 + tone * 0.3) + vec3(0.5, 0.9, 0.65) * vein * 0.45;
      float halo = exp(-max(0.0, r - 0.45) * 3.2) * smoothstep(1.5, 0.8, r) * (1.0 - shape) * 0.42;
      gl_FragColor = vec4(c * shape + vec3(0.18, 0.88, 0.5) * halo, max(shape, halo * 0.5)) * alpha;
    }`, ['p', 'a']);

  /* ============ shapes, uploaded once ============ */
  const upload = (data, stride) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    return { buffer, count: data.length / stride };
  };
  function use(shader, mesh, ...sizes){                     // sizes: floats per attribute
    gl.useProgram(shader.program); gl.bindBuffer(gl.ARRAY_BUFFER, mesh.buffer);
    const stride = sizes.reduce((a, b) => a + b) * 4; let offset = 0;
    [0, 1, 2].forEach(i => sizes[i] ? gl.enableVertexAttribArray(i) : gl.disableVertexAttribArray(i));
    sizes.forEach((n, i) => { gl.vertexAttribPointer(i, n, gl.FLOAT, false, stride, offset); offset += n * 4; });
    return shader.u;
  }
  const phone = Math.min(screen.width, screen.height) < 700;
  const screenMesh = upload([-1, -1, 3, -1, -1, 3], 2), quad = upload([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1], 2);

  const starMesh = upload(Array.from({ length: phone ? 900 : 2600 }, () => {
    const near = Math.pow(rnd(), 2.2);
    return [rnd(), rnd(), 0.25 + near * 0.75, rnd(), 0.75 + near * near * 2.1 + (rnd() < 0.015 ? 2.4 : 0), rnd()];
  }).flat(), 6);

  const swarmMesh = upload(Array.from({ length: phone ? 6000 : 13000 }, (_, i) => {
    const side = i % 3 === 0 ? 1.3 : 0, loose = (rnd() + rnd() + rnd() - 1.5) * (i % 7 ? 1.1 : 3);
    return [rnd(), (i % 2) * Math.PI + side, loose, spread(2), rnd(), 0.55 + Math.pow(rnd(), 6) * 2.6];
  }).flat(), 6);

  /* ---------- the five planets ---------- */
  const globe = (count, keep = () => true) => {             // even dots over a planet's skin
    const out = [];
    for (let i = 0; i < count; i++){
      const y = 1 - 2 * (i + 0.5) / count, r = Math.sqrt(1 - y * y), a = i * 2.399963;
      const d = [r * Math.cos(a), y, r * Math.sin(a)];
      if (keep(d)) out.push([...d.map(v => v * 1.003), 0, 0.72, 1, 0]);
    }
    return out;
  };
  const around = (a, r, y) => [r * Math.sin(a), y, r * Math.cos(a)];

  function candles(){                                       // Vestr: a ring of candlesticks
    const out = globe(2600), COUNT = 40; let price = 0;
    for (let b = 0; b < COUNT; b++){
      const open = price; price = price * 0.86 + spread(0.5) + 0.02;
      const lo = Math.min(open, price) - 0.02, hi = Math.max(open, price) + 0.02, up = price > open, a = b / COUNT * TAU;
      const dot = (across, y, size) => out.push([...around(a + across, 1.62, y), up ? -1 : 1, size, 0, 1]);
      const rows = Math.max(2, Math.round((hi - lo) / 0.028));
      for (let k = 0; k <= rows; k++) [-0.036, -0.018, 0, 0.018, 0.036].forEach(across => dot(across, mix(lo, hi, k / rows), 0.85));
      for (let y = 0.03; y < 0.16; y += 0.024){ dot(0, hi + y, 0.6); dot(0, lo - y, 0.6); }
    }
    return out;
  }
  function graph(){                                         // Atlas: 1 + 12 + 90 + 660 = 763 linked nodes
    const out = [], nodes = [];
    const level = (count, parents) => {
      for (let i = 0; i < count; i++){
        const y = 1 - 2 * (i + 0.5) / count, r = Math.sqrt(1 - y * y), a = i * 2.399963 + count;
        const d = [r * Math.cos(a), y, r * Math.sin(a)], near = n => d[0] * n.d[0] + d[1] * n.d[1] + d[2] * n.d[2];
        nodes.push({ d, up: parents.reduce((best, n) => near(n) > near(best) ? n : best, parents[0]) });
      }
    };
    nodes.push({ d: [0.2, 0.62, 0.76], up: null }); level(12, [nodes[0]]); level(90, nodes.slice(1, 13)); level(660, nodes.slice(13, 103));
    nodes.forEach((n, i) => {
      const size = i === 0 ? 3.6 : i < 13 ? 2.9 : i < 103 ? 1.7 : 1;
      out.push([...n.d.map(v => v * 1.02), i === 0 ? -1 : i < 103 ? 1 : 0.2, size, 0, 0]);
      if (!n.up) return;
      const steps = i < 13 ? 26 : i < 103 ? 12 : 6;
      for (let k = 1; k < steps; k++){                      // links hug the globe
        const t = k / steps, v = n.d.map((x, j) => mix(x, n.up.d[j], t)), l = Math.hypot(...v), lift = 1.01 + (i < 13 ? 0.16 : 0.03) * Math.sin(t * Math.PI);
        out.push([...v.map(x => x / l * lift), i < 13 ? 1 : 0, 0.42, 0, 0]);
      }
    });
    return out;
  }
  function digit(){                                         // Digit Brain: a 28 x 28 zero, drawn the way MNIST stores one
    const out = globe(2600, d => !(d[2] > 0 && Math.abs(d[0]) < 0.8 && Math.abs(d[1]) < 0.8));
    for (let i = 0; i < 784; i++){
      const x = (i % 28 - 13.5) / 28, y = (13.5 - Math.floor(i / 28)) / 28, u = x - y * 0.12;
      const ink = clamp(1.4 - Math.abs(Math.hypot(u / 0.24, y / 0.36) - 1) * 0.3 / 0.066);
      for (let k = 0; k < 4; k++){
        const lon = (x + (k % 2 - 0.5) * 0.0165) * 1.75, lat = (y + ((k >> 1) - 0.5) * 0.0165) * 1.75, r = 1.01 + ink * 0.09;
        out.push([r * Math.cos(lat) * Math.sin(lon), r * Math.sin(lat), r * Math.cos(lat) * Math.cos(lon), ink > 0.4 ? 1 : 0, 0.42 + ink * 0.62, 0, 0]);
      }
    }
    return out;
  }
  function loop(){                                          // MB.ai: a coil that never stops: pick, act, read, repeat
    const out = globe(2600), TURNS = 26;
    for (let i = 0; i < 3000; i++){
      const strand = i % 2, a = i / 3000 * TAU, turn = a * TURNS + (strand ? 0 : Math.PI), r = 0.17;
      out.push([...around(a, 1.62 + r * Math.cos(turn), r * Math.sin(turn)), strand || -1, strand ? 0.95 : 0.75, 0, 1]);
    }
    return out;
  }
  function cluster(){                                       // Mini Redis: one leader, four followers, all linked
    const out = globe(2600);
    const OUT = 1.42;                                      // how far out they circle: any wider and they cross the words
    for (let m = 0; m < 4; m++){
      const c = around(m / 4 * TAU + 0.5, OUT, 0);
      for (let i = 0; i < 520; i++){
        const y = 1 - 2 * (i + 0.5) / 520, r = Math.sqrt(1 - y * y), a = i * 2.399963;
        out.push([c[0] + 0.17 * r * Math.cos(a), 0.17 * y, c[2] + 0.17 * r * Math.sin(a), i % 4 ? -1 : 1, 0.62, 0, 1]);
      }
      for (let i = 0; i < 26; i++){ const t = 0.72 + i / 26 * 0.15; out.push([c[0] * t, 0, c[2] * t, 1, 0.6, 0, 1]); }
      for (let i = 0; i < 60; i++) out.push([...around(m / 4 * TAU + 0.5 + 0.13 + i / 60 * (TAU / 4 - 0.26), OUT, 0), 0, 0.42, 0, 1]);
    }
    return out;
  }
  const shuffle = list => { for (let i = list.length - 1; i > 0; i--){ const j = Math.floor(rnd() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };
  const planet = (marks, orbit, angle, size, tone, lean, more) =>
    ({ mesh: upload(shuffle(marks).flat(), 7), orbit, angle, size, tone, lean, banded: 0, turn: 0.12, ring: 0.1, sway: 0, ...more });
  const planets = [
    planet(candles(), 3.4, 0.4, 0.42, [0.2, 0.225, 0.21], [0.34, -0.2], { banded: 1 }),
    planet(graph(), 5.4, 2.5, 0.5, [0.07, 0.08, 0.075], [0.1, 0.16], {}),
    planet(digit(), 7.6, 4.3, 0.56, [0.16, 0.18, 0.17], [-0.16, 0], { turn: 0, sway: 0.15 }),
    planet(loop(), 9.8, 0.2, 0.54, [0.4, 0.43, 0.415], [0.42, 0.26], { banded: 1, ring: 0.16 }),
    planet(cluster(), 12, 3.2, 0.6, [0.24, 0.27, 0.255], [0.36, -0.16], { ring: 0.2 })
  ];
  const orbitMesh = upload(planets.flatMap(({ orbit }) => {
    const n = Math.round(orbit * 62); return Array.from({ length: n }, (_, i) => around(i / n * TAU, orbit, 0)).flat();
  }), 3);

  /* ---------- one tiling noise texture feeds every cloud ---------- */
  (function(){
    const S = 256, grids = [];
    const layer = salt => {
      const out = new Float32Array(S * S);
      for (let o = 0, cells = 5, amp = 0.5; o < 5; o++, cells *= 2, amp *= 0.5){
        const g = Array.from({ length: cells * cells }, rnd);
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++){
          const fx = x / S * cells, fy = y / S * cells, ix = fx | 0, iy = fy | 0, tx = smooth(fx - ix), ty = smooth(fy - iy);
          const at = (a, b) => g[(b % cells) * cells + a % cells];
          out[y * S + x] += amp * mix(mix(at(ix, iy), at(ix + 1, iy), tx), mix(at(ix, iy + 1), at(ix + 1, iy + 1), tx), ty);
        }
      }
      return out;
    };
    const a = layer(), b = layer(), bytes = new Uint8Array(S * S * 4);
    const level = v => clamp((v - 0.22) / 0.52) * 255;
    for (let i = 0; i < S * S; i++) bytes.set([level(a[i]), level(b[i]), 0, 255], i * 4);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);     // no mipmaps: they draw a seam where angles wrap
  })();
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  /* ---------- the net for page sheets, the two sheets, one for the name, and the plan for dust ---------- */
  const NET = phone ? [56, 110] : [150, 96], net = upload(Array.from({ length: (NET[0] + 1) * (NET[1] + 1) }, (_, i) => [i % (NET[0] + 1) / NET[0], Math.floor(i / (NET[0] + 1)) / NET[1]]).flat(), 2);
  const weave = new Uint16Array(NET[0] * NET[1] * 6);
  for (let y = 0, k = 0; y < NET[1]; y++) for (let x = 0; x < NET[0]; x++, k += 6){
    const a = y * (NET[0] + 1) + x, b = a + NET[0] + 1; weave.set([a, a + 1, b, a + 1, b + 1, b], k);
  }
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, weave, gl.STATIC_DRAW);
  const sheets = [0, 1, 2, 3].map(() => {
    const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  });
  const trail = upload(Array.from({ length: 180 }, (_, i) => i / 179), 1);
  const puff = upload(Array.from({ length: 110 }, () => [rnd() * TAU, 0.25 + rnd() * 0.75, 0.5 + rnd(), rnd()]).flat(), 4);

  const bunch = upload(Array.from({ length: 24 }, (_, i) => { const a = [0.1 + 0.86 * i / 23, i % 2 ? rnd() * 0.4 : 0.6 + rnd() * 0.4, rnd()]; return [[-1, -1], [1, -1], [-1, 1], [1, -1], [1, 1], [-1, 1]].map(p => [...p, ...a]); }).flat(2), 5);
  /* MB, drawn the way star maps do. The first five stars stand for the five secrets; every line starts at a star that is already lit */
  const SIGN = [[-0.9, 0.46, 0.8], [-0.02, -0.44, 1.02], [0.36, 0.5, 1.24], [0.96, -0.16, 1.46], [-0.98, -0.48, 0.58], [-0.5, -0.12], [-0.1, 0.48], [0.38, 0.05], [0.35, -0.47], [0.74, 0.42], [0.86, 0.22], [0.76, -0.44]];
  const links = [[0, 4, 1.8], [0, 5, 1.8], [1, 6, 1.9], [6, 5, 2.4], [2, 7, 2], [2, 9, 2], [3, 7, 2.1], [3, 11, 2.1], [7, 8, 2.5], [9, 10, 2.5], [10, 7, 3], [11, 8, 2.6]];
  const signLines = upload(links.flatMap(([a, b, when]) => [[0, -1], [1, -1], [0, 1], [1, -1], [1, 1], [0, 1]].map(p => [...p, when, ...SIGN[a].slice(0, 2), ...SIGN[b].slice(0, 2)])).flat(), 7);
  const signStars = upload(SIGN.flatMap(([x, y, when], i) => [x, y, i < 5 ? 2 : 0.9, when ?? Math.min(...links.filter(l => l[1] === i).map(l => l[2] + 0.45))]), 4);

  const field = gl.createTexture();                         // 6 by 4 across, two units deep: how far to the nearest line
  gl.bindTexture(gl.TEXTURE_2D, field);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 192, 128, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(192 * 128).map((_, i) => {
    const x = (i % 192 + 0.5) / 32 - 3, y = (Math.floor(i / 192) + 0.5) / 32 - 2;
    return Math.min(255, 127.5 * Math.min(...links.map(([a, b]) => { const [ax, ay] = SIGN[a], [bx, by] = SIGN[b], dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)); return Math.hypot(x - ax - dx * t, y - ay - dy * t); })));
  }));
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);

  const splinters = upload(Array.from({ length: phone ? 1000 : 2200 }, () => { const s = [rnd() * TAU, 0.08 + Math.pow(rnd(), 1.4) * 0.92, rnd()]; return [...s, 0, ...s, 1]; }).flat(), 4);
  const CUT = phone ? [38, 76] : [88, 54], pieces = upload(Array.from({ length: CUT[0] * CUT[1] }, (_, i) => {
    const x = i % CUT[0], y = Math.floor(i / CUT[0]);
    return [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]].map(([a, b]) => [(x + a) / CUT[0], (y + b) / CUT[1], (x + 0.5) / CUT[0], (y + 0.5) / CUT[1]]);
  }).flat(2), 4);

  /* ============ what the camera sees on each page ============ */
  let W, H, dpr, aspect, wide, time = 0, whirl = 0, spin = 0.6, flow = 0, drag = null, thrown = 0;
  const lean = { x: 0, y: 0, tx: 0, ty: 0 }, mouse = { x: 9, y: 9, touch: 0, on: 0 };
  const chase = { box: null, x: 0, y: 0, near: 0, tilt: 0, roll: 0 };             // how the hole follows the mouse: its box on the page, how far it has come, how it leans
  let star = null, nextStar = 14, meteors = [], ball = null, clovers = null, sparks = null, pressed = false, held = 0;     // held: 0 to 1 while someone holds the hole down
  let birth = null, sign = null;                            // the birth of the hole, and the constellation: seconds since each began
  const NOVA = 1.45, COLLAPSE = 3.8;                        // the birth: when the giant star explodes, and when the neutron star it leaves gives way
  let storm = null, wreck = null;                           // the meteor shower, and the name while it is in pieces
  const SMASH = 6.7, WHOLE = 10.6;                          // the shower: when the great fireball hits the name, and when the name is whole again
  let dust = null;                                          // the snap: half a page blown away
  const BACK = 5.5, SETTLED = 8.85;                          // when the wind turns, and when the last grain lies still
  let blast = null;                                         // the explosion: seconds since it went off, and since it was asked back (null until then)

  function resize(){                                       // checked every frame
    const w = innerWidth, h = canvas.clientHeight;
    const most = birth > NOVA && birth < COLLAPSE ? Math.sqrt(2.5e6 / (w * h)) : 2, d = Math.min(2, devicePixelRatio, most);      // the supernova is a lot to draw, so a big screen gives it fewer pixels
    if (w === W && h === H && d === dpr) return;             // phone toolbars sliding away change nothing here
    W = w; H = h; dpr = d; aspect = W / H; wide = W > 900;
    canvas.width = W * dpr; canvas.height = H * dpr;
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  const door = document.querySelector('.enter'); let called = 0;                     // the way into the hole, and how much it is calling
  resize();                                                 // the pointer can move before the first frame

  /* a box on the page, in screen space */
  function spot(box){
    const r = box.getBoundingClientRect();
    return { x: ((r.left + r.width / 2) / W * 2 - 1) * aspect, y: 1 - (r.top + r.height / 2) / H * 2, size: r.width / H };
  }
  function holeOf(page){ const box = page.querySelector('.hole'); return { ...spot(box), tilt: +box.dataset.tilt, roll: +box.dataset.roll }; }

  /* a mouse over the galaxy gives the hole a small, slow pull its way, and tips the disk a touch. The box
     on the page moves (see .hole in style.css), so the way in moves with it. */
  function follow(page, moving, dt){
    const box = page.querySelector('.hole');
    if (box !== chase.box){ chase.box?.removeAttribute('style'); Object.assign(chase, { box, x: 0, y: 0 }); }
    const r = box.getBoundingClientRect(), reach = r.width / 2, soft = 1 - Math.exp(-dt * (moving ? 9 : 1.8));
    const dx = ((mouse.x / aspect + 1) * W / 2 - r.left - reach + chase.x) / reach, dy = ((1 - mouse.y) * H / 2 - r.top - reach + chase.y) / reach;
    const near = mouse.on && !moving ? 1 - smooth(Math.hypot(dx, dy), 0.3, 1) : 0;
    for (const [k, to] of Object.entries({ x: dx * near * reach * 0.09, y: dy * near * reach * 0.09, near, tilt: -dy * near * 0.13, roll: -dx * near * 0.11 })) chase[k] += (to - chase[k]) * soft;
    box.style.setProperty('--x', `${chase.x.toFixed(2)}px`); box.style.setProperty('--y', `${chase.y.toFixed(2)}px`);
  }

  /* the black hole stays small and still while the page goes in; once that is gone it glides to its next place */
  function placeGalaxy({ old, fresh, q, dive }){
    const a = holeOf(old), b = holeOf(fresh), t = smooth(q, 0.53, 0.75), g = { size: zoom(a.size, b.size, t) };
    a.y -= old.scrollTop / H * 2 * smooth(q, 0, 0.2);                                // scrolled out of sight, it comes back for the page
    for (const k of ['x', 'y', 'tilt', 'roll']) g[k] = mix(a[k], b[k], t);
    g.tilt = Math.min(1.42, g.tilt + 0.07 * Math.sin(time * 0.37) - lean.y * 0.04 + chase.tilt);      /* it sways by itself, never quite edge-on */
    g.roll += 0.09 * Math.sin(time * 0.29) - lean.x * 0.03 + chase.roll;
    g.hole = mix(0.15, 0.075, smooth(g.size, 0.12, 0.6));
    g.dim = smooth(dive, 0.12, 0.42); g.tilt *= 1 - smooth(dive, 0, 0.5);                                              // diving in, the view swings over the disk and drops straight down
    g.feast = smooth(q, 0, 0.3) * (1 - smooth(q, 0.54, 0.76));                       // how hard it pulls
    g.flare = smooth(q, 0.38, 0.55) * (1 - smooth(q, 0.57, 0.74)) + called * 0.3;   // the ring lights up as the last of the page goes in, and to be clicked
    const breath = (0.5 - 0.5 * Math.cos(time * 1.9)) * mix(0.4, 1, clamp(called / 0.6)) * (1 - g.feast) * (1 - smooth(dive, 0, 0.15));   // a slow pulse, loudest on the first page, held while pages move
    g.hole *= 1 + 0.12 * breath; g.glow = 0.45 * breath; g.flare += 0.5 * breath;
    if (wreck && storm.age > SMASH){ const shake = 0.024 * Math.exp(-2.8 * (storm.age - SMASH)); g.x += shake * Math.sin(time * 71); g.y += shake * Math.sin(time * 89 + 1); }
    /* held down it strains and shakes */
    g.flare += held * held * 5 + (sparks?.swish ? 1.6 * (1 - sparks.age) : 0); g.glow += held * held * 3;
    g.x += held * held * 0.011 * Math.sin(time * 41); g.y += held * held * 0.011 * Math.sin(time * 53);
    g.hole *= 1 - 0.3 * held;
    g.half = dust ? smooth(dust.age, 1, 3.4) * (1 - smooth(dust.age, BACK + 0.6, SETTLED - 0.5)) : 0;
    if (dust){                                              // scrolled out of sight it comes for the dust, and what it catches lights it up
      const back = 1 - smooth(dust.age, BACK, BACK + 1.8);
      g.y = mix(g.y, Math.min(g.y, 0.3), smooth(dust.age, 0.8, 3.2) * back); g.flare += 1.3 * smooth(dust.age, 2, 4.2) * back;
    }
    /* the explosion throws everything out, and leaves nothing; asked back, it all falls in and the ring lights again */
    Object.assign(g, { white: 0, fling: 0, disk: 1, swarm: 1, empty: 0, zoom: 1 });
    if (blast?.back === null){
      const t = blast.out;
      Object.assign(g, { white: smooth(t, 0, 0.3), fling: 7 * (1 - Math.exp(-1.4 * Math.max(0, t - 0.1))), disk: 1 - smooth(t, 0.4, 1.1), swarm: 1 - smooth(t, 0.9, 2.2), empty: smooth(t, 0.12, 1.5) });
    } else if (blast){
      const t = blast.back;
      Object.assign(g, { fling: 7 * (1 - smooth(t, 0, 1.9)) ** 2, disk: smooth(t, 1, 1.9), swarm: smooth(t, 0, 0.7), empty: 1 - smooth(t, 0.3, 2.1) });
      g.hole *= mix(0.05, 1, smooth(t, 1.1, 2)); g.flare += 3 * smooth(t, 1.2, 1.9) * (1 - smooth(t, 1.9, 3));
    }
    /* the birth: what the supernova threw out falls back into one point, the point gives way, and the galaxy winds open out of it */
    if (birth !== null){
      const out = Math.max(0, birth - NOVA), t = birth - COLLAPSE;
      g.zoom = t < 0 ? mix(0.03, 1, (1 - Math.exp(-4 * out)) * (1 - smooth(t, -0.95, -0.05))) : mix(0.03, 1, 1 - (1 - clamp(t / 1.5)) ** 3);
      Object.assign(g, { size: g.size * g.zoom, white: smooth(t, -0.1, 0) * (1 - smooth(t, 0.05, 0.85)), fling: 5 * (1 - Math.exp(-2.2 * out)) * (1 - smooth(t, -1.1, -0.05)), disk: smooth(t, -0.1, 0), swarm: smooth(out, 0.05, 0.5) });
      g.flare += 2.5 * smooth(t, 0, 0.35) * (1 - smooth(t, 0.55, 1.75));
      const shake = (out ? 0.016 * Math.exp(-4.5 * out) : 0) + (t > 0 ? 0.01 * Math.exp(-6 * t) : 0);      // both blows shake the view
      g.x += shake * Math.sin(birth * 71); g.y += shake * Math.sin(birth * 89 + 1);
    }
    return g;
  }

  /* the camera flies from an overview of the system to each planet in turn */
  const tour = [...document.querySelectorAll('[data-tour]')];
  const angleOf = o => o.angle + time * 0.35 / o.orbit;
  function station(i){
    const { x, y, size } = spot(tour[i].querySelector('.planet'));
    if (!i) return { at: [0, 0, 0], far: (wide ? 10.4 : 13) * 1.7 / size, yaw: 0.5, pitch: wide ? 0.44 : 0.66, x, y };
    const o = planets[i - 1], a = angleOf(o);
    return { at: around(a, o.orbit, 0), far: o.size * 1.7 / size, yaw: a + Math.PI + 0.95, pitch: 0.2, x, y };
  }
  function flight(s){
    const i = Math.min(planets.length - 1, Math.floor(s)), e = s - i, a = station(i), b = station(i + 1);
    return {
      at: a.at.map((v, k) => mix(v, b.at[k], e)), far: zoom(a.far, b.far, e) * (1 + (i ? 2.2 : 0) * Math.sin(Math.PI * e) ** 2),
      yaw: turnTo(a.yaw, b.yaw, e), pitch: mix(a.pitch, b.pitch, e) + (i ? 0.22 : 0) * Math.sin(Math.PI * e), x: mix(a.x, b.x, e), y: mix(a.y, b.y, e)
    };
  }

  /* ---------- 3 x 3 matrices, stored by column ---------- */
  const times = (m, n) => [0, 1, 2].flatMap(c => [0, 1, 2].map(r => m[r] * n[c * 3] + m[r + 3] * n[c * 3 + 1] + m[r + 6] * n[c * 3 + 2]));
  const flip = m => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
  const apply = (m, v) => [0, 1, 2].map(r => m[r] * v[0] + m[r + 3] * v[1] + m[r + 6] * v[2]);
  const aboutY = a => [Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)];
  const aboutX = a => [1, 0, 0, 0, Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a)];
  const aboutZ = a => [Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 1];

  /* ============ drawing ============ */
  function drawSystem(cam, alpha, stop, feast){
    const view = times(aboutX(cam.pitch), aboutY(-cam.yaw)), shift = [cam.x, cam.y];
    const place = w => { const v = apply(view, w.map((k, i) => k - cam.at[i])); return [v[0], v[1], cam.far - v[2]]; };
    const sun = place([0, 0, 0]);

    let u = use(ORBITS, orbitMesh, 3);
    gl.uniformMatrix3fv(u.view, false, view); gl.uniform3fv(u.centre, sun); gl.uniform2fv(u.shift, shift);
    gl.uniform1f(u.aspect, aspect); gl.uniform1f(u.alpha_, alpha * 0.8); gl.uniform1f(u.grain, 2.1 * dpr); gl.uniform1f(u.clear, wide ? smooth(stop, 0.5, 1) : 0);
    gl.drawArrays(gl.POINTS, 0, orbitMesh.count);

    const things = planets.map((o, i) => ({ o, i, at: place(around(angleOf(o), o.orbit, 0)) })).concat({ at: sun });
    things.filter(t => t.at[2] > 0.3).sort((a, b) => b.at[2] - a.at[2]).forEach(({ o, i, at }) => {
      const x = shift[0] + at[0] * 1.7 / at[2], y = shift[1] + at[1] * 1.7 / at[2];
      if (!o){
        const up = 1 - smooth(stop, 0.02, 0.2);             // it belongs to the overview: between planets it would flash past the words
        if (up < 0.02) return;
        u = use(SUN, quad, 2);
        gl.uniform2f(u.centre, x, y); gl.uniform1f(u.radius, Math.min(0.17, 0.85 * 1.7 / at[2]) * up * alpha * (1 - feast)); gl.uniform1f(u.aspect, aspect);
        gl.uniform1f(u.time, time); gl.uniform1f(u.alpha, 1);
        gl.drawArrays(gl.TRIANGLES, 0, 6); return;
      }
      const size = o.size * mix(1.9, 1, smooth(stop)), r = size * 1.7 / at[2];   // easier to spot from far away
      if (Math.abs(x) - r * 2.2 > aspect || Math.abs(y) - r * 2.2 > 1) return;
      const seen = alpha * (1 - smooth(stop, 0, 0.35) * smooth(Math.abs(stop - i - 1), 0.3, 0.6));      // on a project's page, only its own planet
      if (seen < 0.01) return;
      const a = angleOf(o), facing = times(times(view, aboutY(a + Math.PI + 0.95)), times(aboutX(o.lean[0]), aboutZ(o.lean[1])));
      const body = times(facing, aboutY(o.sway * Math.sin(time * 0.55) + lean.x * 0.12 + time * o.turn)), orbit = times(facing, aboutY(time * o.ring));
      const light = apply(view, around(a + Math.PI, 1, 0));

      u = use(BALL, quad, 2);
      gl.uniform2f(u.centre, x, y); gl.uniform1f(u.radius, r); gl.uniform1f(u.aspect, aspect);
      gl.uniformMatrix3fv(u.toLocal, false, flip(body)); gl.uniform3fv(u.light, light); gl.uniform3fv(u.tone, o.tone);
      gl.uniform1f(u.banded, o.banded); gl.uniform1f(u.alpha, seen); gl.uniform1f(u.texel, 2 / (r * H * dpr));
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      const px = r * H / 2 * dpr;
      if (px < 7) return;
      u = use(MARKS, o.mesh, 3, 4);
      gl.uniformMatrix3fv(u.body, false, body); gl.uniformMatrix3fv(u.orbit, false, orbit);
      gl.uniform3fv(u.centre, at); gl.uniform3fv(u.light, light); gl.uniform2fv(u.shift, shift);
      gl.uniform1f(u.aspect, aspect); gl.uniform1f(u.radius, size); gl.uniform1f(u.alpha_, seen); gl.uniform1f(u.grain, px * 0.036);
      gl.drawArrays(gl.POINTS, 0, Math.round(o.mesh.count * clamp(px / 90, 0.12, 1)));
    });
  }

  function drawGalaxy(g){
    const ct = Math.cos(g.tilt), st = Math.sin(g.tilt), cr = Math.cos(g.roll), sr = Math.sin(g.roll);
    const e1 = [cr, sr, 0], e2 = [-sr * ct, cr * ct, -st], e3 = [sr * st, -cr * st, -ct];
    const px = g.size * H / 2 * dpr, full = px / g.zoom, reach = px * (1.75 + 12 * g.white);
    const cx = (g.x / aspect + 1) * canvas.width / 2, cy = (g.y + 1) * canvas.height / 2;

    gl.enable(gl.SCISSOR_TEST);
    const left = Math.max(0, Math.floor(cx - reach)), low = Math.max(0, Math.floor(cy - reach));
    gl.scissor(left, low, Math.max(0, Math.ceil(Math.min(canvas.width, cx + reach)) - left), Math.max(0, Math.ceil(Math.min(canvas.height, cy + reach)) - low));
    let u = use(GALAXY, screenMesh, 2);
    gl.uniform2f(u.centre, g.x, g.y); gl.uniform3fv(u.e1, e1); gl.uniform3fv(u.e2, e2);
    for (const [k, v] of Object.entries({ aspect, size: g.size, hole: g.hole, spin, time: whirl, alpha: g.disk, flare: g.flare, dim: g.dim, glow: g.glow, white: g.white, texel: 2 / (H * dpr) })) gl.uniform1f(u[k], v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);

    u = use(SWARM, swarmMesh, 4, 2);
    gl.uniform2f(u.centre, g.x, g.y); gl.uniform3fv(u.e1, e1); gl.uniform3fv(u.e2, e2); gl.uniform3fv(u.e3, e3); gl.uniform2f(u.mouse, mouse.x, mouse.y);
    for (const [k, v] of Object.entries({ aspect, size: g.size, spin, flow, inner: g.hole * 2.4, thrown: g.fling, touch: mouse.touch, alpha_: g.swarm, grain: clamp(full * 0.0068, 1.15, 16 * dpr) })) gl.uniform1f(u[k], v);
    const shown = Math.round(swarmMesh.count * clamp(full / 480, 0.05, 1)), kept = g.half ? shown >> 1 : shown;
    gl.drawArrays(gl.POINTS, 0, kept);
    if (kept < shown){ gl.uniform1f(u.alpha_, g.swarm * (1 - g.half)); gl.drawArrays(gl.POINTS, kept, shown - kept); }
  }

  function drawSheet(texture, g, fall, land){
    const u = use(SHEET, net, 2), x = (g.x / aspect + 1) * W / 2, y = (1 - g.y) * H / 2, room = Math.min(x, W - x, y, H - y);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texture); gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u.page, 1); gl.uniform2f(u.screen, W, H); gl.uniform2f(u.hole, x, y);
    for (const [k, v] of Object.entries({ mouth: g.size * g.hole * H / 2, tilt: g.tilt, roll: g.roll, fall, land, roof: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav')), room })) gl.uniform1f(u[k], v);
    gl.drawElements(gl.TRIANGLES, weave.length, gl.UNSIGNED_SHORT, 0);
  }

  /* ---------- things that fly ---------- */
  const some = (a, b) => a + Math.random() * (b - a);
  const flown = (m, s) => [0, 1].map(k => m.from[k] + m.path[k] * (1 - (1 - clamp(s)) ** m.drag));      // where it is at s, 0 to 1; the air slows it a little
  function shootingStar(){
    const left = Math.random() < 0.5 ? -1 : 1, long = wide ? some(1.2, 1.9) : some(0.7, 1.1);      // a narrow screen gets a shorter, steeper path, or it would be gone at once
    return { s: 0, life: 0.92, drag: 1, tail: 0.34, size: wide ? 0.021 : 0.017, from: [left * aspect * some(0.3, 1), some(0.15, 1.1)], path: [-left * long, -long * (wide ? some(0.25, 0.65) : some(0.5, 1.1))] };
  }
  function drawMeteor(head, from, { size }, light, green, spark, solid = 1){
    const dx = head[0] - from[0], dy = head[1] - from[1], tail = Math.hypot(dx, dy) + 1e-4, u = use(METEOR, quad, 2);
    gl.uniform2fv(u.head, head); gl.uniform2f(u.dir, dx / tail, dy / tail);
    for (const [k, v] of Object.entries({ aspect, size, tail, light, green, spark, solid })) gl.uniform1f(u[k], v);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
  function drawTrail(way, grain, glint){
    const u = use(COMET, trail, 1);
    for (const k of ['from', 'path', 'bend']) gl.uniform2fv(u[k], way[k]);
    for (const [k, v] of Object.entries({ aspect, age: way.age, tail: way.tail, grain: grain * dpr, time, glint })) gl.uniform1f(u[k], v);
    gl.drawArrays(gl.POINTS, 0, trail.count);
  }
  function drawMeteors(dt){
    if ((nextStar -= dt) < 0){ star = shootingStar(); nextStar = some(24, 36); }
    if (star && (star.s += dt / star.life) < 1){
      const { s, tail, from, path } = star, shine = smooth(s, 0, 0.12) * (1 - smooth(s, 0.75, 1)), twinkle = 0.5 + 0.5 * Math.sin(time * 31) * Math.sin(time * 19 + 1);
      drawTrail({ from, path, bend: [0, 0], age: s, tail: 0.6 }, 4.4, 1);
      drawMeteor(flown(star, s), flown(star, s - tail), star, shine * mix(0.7, 1.5, twinkle), 0.5, mix(0.35, 1.5, twinkle));
    } else star = null;

    const born = [];
    for (const m of meteors){
      if ((m.s += dt / m.life) < 0) continue;
      const head = flown(m, m.s), { bright, green, breaks } = m;
      if (m.s < 1) drawMeteor(head, flown(m, m.s - m.tail), m, bright * smooth(m.s, 0, 0.25) * (1 - smooth(m.s, breaks || 0.65, breaks ? breaks + 0.12 : 1)) * (breaks ? 1 + 1.6 * smooth(m.s, breaks - 0.3, breaks) : 1), green, 0);
      if (bright > 1.2){                                    // the bright ones leave a glow that hangs in the air
        const end = Math.min(m.s, breaks || 0.9); drawMeteor(flown(m, end), m.from, { size: m.size * 0.8 }, 0.55 * smooth(m.s, 0.1, 0.5) * (1 - smooth(m.s, 0.9, 1 + 1.5 / m.life)), 0.9, 0, 0);
      }
      if (breaks && m.s > breaks - 0.1 && m.s < breaks + 0.5) drawMeteor(flown(m, breaks), m.from, { size: 0.17 }, 0.3 * smooth(m.s, breaks - 0.1, breaks) * (1 - smooth(m.s, breaks, breaks + 0.5)), 1, 0, 1);      // and lights the sky round it
      if (breaks && m.s > breaks && !m.broken){             // a fireball comes apart
        m.broken = true;
        for (let i = 0; i < 6; i++){
          const on = some(0.12, 0.4), off = some(-0.09, 0.09);
          born.push({ s: 0, life: some(0.45, 0.95), drag: 2, tail: 0.5, size: m.size * some(0.3, 0.6), bright: some(0.7, 1.2), green: 0.6, from: head, path: [m.path[0] * on - m.path[1] * off, m.path[1] * on + m.path[0] * off] });
        }
      }
    }
    meteors = meteors.filter(m => m.s < (m.bright > 1.2 ? 1 + 1.5 / m.life : 1)).concat(born);
  }

  const setAt = (u, g, all) => { gl.uniform2f(u.centre, g.x, g.y); for (const [k, v] of Object.entries({ aspect, ...all })) gl.uniform1f(u[k], v); };
  const reachOf = g => Math.hypot(Math.abs(g.x) + aspect, Math.abs(g.y) + 1);      // from the hole to the farthest corner
  function drawStreaks(g, age, falling, light, reach = reachOf(g)){
    setAt(use(STREAKS, splinters, 4), g, { age, reach, stretch: falling ? -0.09 : 0.1, swirl: falling ? 0.75 : 0, light });
    gl.drawArrays(gl.LINES, 0, splinters.count);
  }
  function drawBirth(g, dt){
    const out = birth - NOVA, t = birth - COLLAPSE, near = wide ? 1 : 0.72;      // smaller on a phone
    const ct = Math.cos(g.tilt), st = Math.sin(g.tilt), cr = Math.cos(g.roll), sr = Math.sin(g.roll);
    if (out < 0.12){                                        // the giant swells and shivers, then its core gives way
      const heat = smooth(out, -0.5, -0.05), radius = near * (mix(0.2, 0.36, smooth(birth, 0, NOVA - 0.2)) + 0.005 * Math.sin(birth * 23) * smooth(birth, 0.4, 1)) * (1 - 0.9 * smooth(out, -0.24, 0));
      setAt(use(GIANT, quad, 2), g, { radius, time: birth * 3 + 4, heat, alpha: smooth(birth, 0, 0.35) * (1 - smooth(out, 0, 0.12)), texel: 2 / (radius * H * dpr) });
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    if (out > 0 && t < 0){                                  // the supernova: a cloud, not the blast that is one of the secrets, so it gives nothing away
      const back = smooth(t, -1, -0.02), u = use(NOVA_CLOUD, screenMesh, 2);
      gl.uniform3f(u.e1, cr, sr, 0); gl.uniform3f(u.e2, -sr * ct, cr * ct, -st);
      setAt(u, g, { age: out, radius: 0.02 + near * 0.98 * (1 - Math.exp(-2.1 * out)) * (1 - back) ** 1.3, swirl: 5 * back * back, alpha: 1 - smooth(t, -0.1, 0), time });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const light = smooth(out, 0.02, 0.15) * (1 - smooth(out, 0.4, 1.2));
      if (light) drawStreaks(g, out, false, light, 1.2 * near);
    }
    if (out > 0.2 && t < 0){                                // the neutron star, spinning on the axis the galaxy will have
      const spun = birth * 7 + 3 * smooth(t, -0.9, 0) ** 2, a = 1.05, x = Math.cos(spun) * Math.sin(a), y = Math.sin(spun) * Math.sin(a) * ct + Math.cos(a) * st, u = use(PULSAR, screenMesh, 2);
      gl.uniform2f(u.beam, x * cr - y * sr, x * sr + y * cr);
      setAt(u, g, { radius: 0.022 * near * (1 - 0.6 * smooth(t, -0.3, 0)), alpha: smooth(out, 0.2, 0.7) * (1 - smooth(t, -0.12, 0)), time });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (t > 0 && t < 1.4){
      const u = use(JETS, screenMesh, 2);
      gl.uniform2f(u.axis, sr * st, -cr * st); setAt(u, g, { age: t, size: g.size, light: smooth(t, 0, 0.08) * (1 - smooth(t, 0.3, 1.4)) * 1.4 });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    const falling = smooth(t, -1.05, -0.7) * (1 - smooth(t, -0.18, 0)) * 0.7;
    if (falling) drawStreaks(g, 1.9 * (1 - smooth(t, -1.05, -0.05)) + 0.01, true, falling);
    if (t < 0 && t + dt >= 0) sparks = { age: 0, at: [g.x, g.y], reach: 1.1 };
    if ((birth += dt) > COLLAPSE + 2) birth = null;
  }
  /* five lights leave the hole, one for each secret; the lines join them */
  const words = [...document.getElementById('name').childNodes].filter(n => n.nodeType === 3).map(n => { const r = document.createRange(); r.selectNode(n); return r; });
  const flaring = () => smooth(sign, 3.2, 4.6) * (1 - smooth(sign, 6.4, 8.8));      // one slow swell
  function drawSign(g, dt, seen, rest){
    const { x, y, size } = spot(document.querySelector('.sign')), at = { x: x + lean.x * 0.008, y: y - lean.y * 0.008 }, across = size * H;
    if (!calm) SIGN.slice(0, 5).forEach(([sx, sy, when]) => {
      const s = (sign - when) / 0.8 + 1;
      if (s <= 0 || s >= 1.35) return;
      const to = [at.x + sx * size, at.y + sy * size], from = [g.x, g.y], path = to.map((v, k) => v - from[k]);
      const fly = v => { const e = 1 - (1 - clamp(v)) ** 2, arc = 0.16 * Math.sin(Math.PI * e); return [from[0] + path[0] * e + path[1] * arc, from[1] + path[1] * e - path[0] * arc]; };
      drawMeteor(fly(s), fly(s - 0.35), { size: wide ? 0.012 : 0.01 }, 1.3 * smooth(s, 0, 0.2) * (1 - smooth(s, 1, 1.35)), 0.7, 0.5);
    });
    const flare = flaring(), box = r => [((r.left + r.right) / W - 1) * aspect, 1 - (r.top + r.bottom) / H, (r.right - r.left) / H, (r.bottom - r.top) / H * 0.7];      // a line of the name: the letters are lower than their box
    let u = use(GLOW, screenMesh, 2); setAt(u, at, { size, flare, time, lit: smooth(sign, 1.8, 3.4), alpha: seen });
    gl.uniform4fv(u['words[0]'], words.flatMap(w => box(w.getBoundingClientRect())));
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, field); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(u.field, 1);
    if (!flare){ gl.enable(gl.SCISSOR_TEST); gl.scissor(((at.x - 2 * size) / aspect + 1) * canvas.width / 2, (at.y - 1.5 * size + 1) * canvas.height / 2, 2 * size * canvas.height, 1.5 * size * canvas.height); }      // settled, it lights only what is near
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disable(gl.SCISSOR_TEST);
    gl.blendFunc(gl.ONE, gl.ONE);                           // light on light
    setAt(use(LINES, signLines, 3, 4), at, { size, age: sign, thick: Math.max(14, across * 0.1) * 1.25 / H, alpha: seen * (1.6 + 0.7 * flare) }); gl.drawArrays(gl.TRIANGLES, 0, signLines.count);
    setAt(use(LIGHTS, signStars, 4), at, { size, age: sign, time, grain: Math.max(1.6, across * 0.012) * (1 + 0.8 * flare) * dpr, alpha: seen * (1.6 + 1.4 * flare) }); gl.drawArrays(gl.POINTS, 0, signStars.count);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (rest) sign += dt;
  }

  /* ---------- the shower breaks the name ----------
     It is painted once, broken into slabs, and every slab is told beforehand when it is hit and when it is home again,
     so the name always ends whole. The real letters stay in the page, unseen until then. */
  const title = document.getElementById('name'), first = document.getElementById('top');
  function split(area, seeds){                              // the ground around each seed that is nearest to it
    return seeds.map((s, i) => {
      let shape = [[area[0], area[1]], [area[2], area[1]], [area[2], area[3]], [area[0], area[3]]];
      const near = seeds.map((o, k) => [Math.hypot(o[0] - s[0], o[1] - s[1]), k]).sort((a, b) => a[0] - b[0]);
      for (const [far, k] of near){
        if (k === i) continue;
        if (far > 2 * Math.max(...shape.map(v => Math.hypot(v[0] - s[0], v[1] - s[1])))) break;
        const o = seeds[k], n = [o[0] - s[0], o[1] - s[1]], c = (o[0] ** 2 + o[1] ** 2 - s[0] ** 2 - s[1] ** 2) / 2, side = v => v[0] * n[0] + v[1] * n[1] - c;
        shape = shape.flatMap((v, j) => {
          const w = shape[(j + 1) % shape.length], a = side(v), b = side(w), out = a <= 0 ? [v] : [];
          if (a < 0 !== b < 0) out.push([0, 1].map(m => v[m] + (w[m] - v[m]) * a / (a - b)));
          return out;
        });
        if (shape.length < 3) return [];
      }
      return shape;
    }).filter(shape => shape.length > 2);
  }
  function shatter(from){
    const box = title.getBoundingClientRect(), em = parseFloat(getComputedStyle(title).fontSize), k = 2 / H, unit = em * k;
    const area = { left: box.left - em * 0.1, top: box.top - em * 0.1, width: box.width + em * 0.2, height: box.height + em * 0.35 };
    const painted = window.paintName(); window.space.sheet(2, painted);
    /* where there is ink to hit */
    const cols = Math.round(area.width / em * 8), rows = Math.round(area.height / em * 8), scale = painted.width / W, small = document.createElement('canvas').getContext('2d');
    small.canvas.width = cols; small.canvas.height = rows; small.drawImage(painted, area.left * scale, area.top * scale, area.width * scale, area.height * scale, 0, 0, cols, rows);
    const ink = small.getImageData(0, 0, cols, rows).data, spots = [];
    for (let i = 0; i < cols * rows; i++) if (ink[i * 4 + 3] > 150) spots.push([(i % cols + 0.5) / cols, (Math.floor(i / cols) + 0.5) / rows]);
    const place = ([x, y]) => [((area.left + x * area.width) / W * 2 - 1) * aspect, 1 - (area.top + y * area.height) * k];
    const nearest = (x, y) => spots.reduce((a, b) => Math.hypot(b[0] - x, (b[1] - y) * 0.5) < Math.hypot(a[0] - x, (a[1] - y) * 0.5) ? b : a);
    /* small ones chip at it, quicker and quicker, all over; then, after a breath, the great one */
    const hits = (wide ? [1.7, 2.6, 3.2, 3.65, 4, 4.3, 4.55] : [1.9, 3, 3.7, 4.3]).map((when, i) => {
      const x = ((i * 0.382 + 0.86) % 1) * 0.94 + 0.03, low = x > 0.7 || i % 2;                        // the first line is shorter
      return { when, life: 0.5, long: 1.6, size: 0.015, wide: unit * some(0.16, 0.26), at: place(nearest(x, low ? some(0.6, 0.85) : some(0.1, 0.35))) };
    });
    const last = { when: SMASH, life: 2.1, long: 2.9, size: wide ? 0.06 : 0.045, wide: unit * 1.35, at: place(nearest(0.46, 0.45)), great: true }; hits.push(last);
    for (const h of hits){ const d = h.at.map((v, i) => v - from[i]), far = Math.hypot(...d); h.dir = d.map(v => v / far); }
    /* where it breaks: fine near every hit, coarse between them */
    const low = place([0, 1]), high = place([1, 0]), bell = () => some(-1, 1) + some(-1, 1), seeds = [];
    const seed = (x, y) => { if (x > low[0] && x < high[0] && y > low[1] && y < high[1]) seeds.push([x, y]); };
    for (let i = 0; i < (wide ? 190 : 130); i++) seed(some(low[0], high[0]), some(low[1], high[1]));
    for (const h of hits) for (let i = 0; i < (h.great ? wide ? 260 : 170 : wide ? 26 : 20); i++) seed(h.at[0] + bell() * h.wide * (h.great ? 0.42 : 0.6), h.at[1] + bell() * h.wide * (h.great ? 0.42 : 0.6));
    const data = [];
    for (const shape of split([...low, ...high], seeds)){
      const mid = [0, 1].map(n => shape.reduce((sum, v) => sum + v[n], 0) / shape.length), chance = Math.random(), big = Math.min(1, Math.max(...shape.map(v => Math.hypot(v[0] - mid[0], v[1] - mid[1]))) / unit * 5);
      const far = h => Math.hypot(mid[0] - h.at[0], mid[1] - h.at[1]) / h.wide, hit = hits.find(h => far(h) < 0.72 + 0.4 * chance), across = (mid[0] - low[0]) / (high[0] - low[0]);
      let when = 99, fly = [0, 0]; const home = WHOLE - 1.15 + 0.85 * across + (hit ? some(0, 0.2) : 0.1);      // they come home from left to right, and a glint runs with them
      if (hit){
        const push = (hit.great ? unit * some(1.1, 3.6) : unit * some(0.35, 1.1)) * mix(1.25, 0.6, big), out = mid.map((v, n) => (v - hit.at[n]) / hit.wide);
        when = hit.when + (hit.great ? 0.07 * far(hit) : 0);
        fly = out.map((v, n) => (v * 0.95 + hit.dir[n] * 0.32 + some(-0.32, 0.32)) * push);
      }
      const near = hits.reduce((a, b) => far(b) < far(a) ? b : a), cracked = Math.exp(-Math.max(0, far(near) - 1) * (near.great ? 2 : 1.6));
      const put = (v, rim) => data.push(...v, ...mid, when, home, ...fly, chance, rim, cracked, near.when);
      shape.forEach((v, i) => { put(mid, 0); put(v, 1); put(shape[(i + 1) % shape.length], 1); });
    }
    wreck = { hits, last, mesh: upload(data, 12), box, W, H };
    title.style.webkitTextFillColor = 'transparent'; document.documentElement.classList.add('storm');
  }
  function mend(){
    if (!wreck) return;
    gl.deleteBuffer(wreck.mesh.buffer); wreck = null; title.style.webkitTextFillColor = first.style.translate = ''; document.documentElement.classList.remove('storm');
  }
  const along = ({ at, dir, long }, v) => [0, 1].map(n => at[n] + dir[n] * long * (v - 1));      // where a meteor is on its way in: it lands at 1
  const plunge = ({ when, life }) => { const s = (storm.age - when) / life + 1; return s < 1 ? Math.max(0, s) ** 1.9 : 1 + (s - 1) * 1.9; };      // the great one hangs, then falls
  const air = (u, { x, y, glare = [0, 0, 0], ...rest }) => { gl.uniform3fv(u.glare, glare); setAt(u, { x, y }, { dusk: 0, shock: 0, ...rest }); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  function mood(){                                          // it gets dark, darker still in the breath before the great one, and light again with the name
    const { age } = storm, past = age - SMASH, dusk = (0.62 * smooth(age, 0.3, 3.6) + 0.38 * smooth(age, 4.3, 5.2)) * (1 - 0.55 * smooth(past, 0, 0.25)) * (1 - smooth(age, WHOLE - 2.2, WHOLE - 0.4));
    const v = wreck ? plunge(wreck.last) : 0, fire = v > 0 && past < 0.7 ? smooth(v, 0.05, 0.9) * (1 - smooth(past, 0, 0.7)) : 0;
    return { dusk, past, v, glare: fire ? [...along(wreck.last, Math.min(v, 1)), 1.5 * fire] : [0, 0, 0], tremble: smooth(age, 3.2, SMASH - 0.2) * (past < 0 ? 1 : 0) };
  }
  function drawWreck(){
    const { hits, mesh, box, last } = wreck, { age } = storm, now = title.getBoundingClientRect(), { dusk, glare, tremble, past: since, v } = mood();
    if (age > WHOLE + 0.4 || W !== wreck.W || H !== wreck.H || now.width !== box.width) return mend();      // done, or it no longer fits
    first.style.translate = since > 0 && since < 1.1 ? `${11 * Math.exp(-3.6 * since) * Math.sin(since * 47)}px ${9 * Math.exp(-3.6 * since) * Math.sin(since * 59 + 1)}px` : '';      // the blow shakes the page
    const x = (now.left - box.left) * 2 / H, y = (box.top - now.top) * 2 / H, move = p => [p[0] + x, p[1] + y];      // a page that scrolls takes it along
    const land = h => {                                     // a small one comes in, hits and leaves a puff
      const s = (age - h.when) / h.life + 1, past = age - h.when, spot = move(h.at);
      if (s <= 0 || past > 1.1) return;
      const head = move(along(h, Math.min(1, s)));
      if (s < 1) drawMeteor(head, move(along(h, Math.max(0, s - 0.55))), h, 1.25 * smooth(s, 0, 0.3), 0.5, 0.2);
      const left = 0.3 * smooth(s, 0.3, 1) * (1 - smooth(past, 0, 0.9)); if (left > 0) drawMeteor(head, move(along(h, 0)), { size: h.size * 0.7 }, left, 0.95, 0, 0);
      if (past < 0) return;
      const glow = h.wide * 0.45; drawMeteor(spot, move(along(h, 1 - 8 * glow / h.long)), { size: glow }, 1.3 * Math.exp(-past * 9), 0.8, 0.8);
      setAt(use(SPARKS, puff, 4), { x: spot[0], y: spot[1] }, { age: past / 1.1, reach: h.wide * 3.2, grain: 2.6 * dpr }); gl.drawArrays(gl.POINTS, 0, puff.count);
    };
    const u = use(RUBBLE, mesh, 4, 4, 4);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sheets[2]); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(u.page, 1);
    gl.uniform2f(u.area, x / 2 / aspect, -y / 2); gl.uniform3fv(u.glare, glare);
    for (let layer = age > hits[0].when ? 7 : 0; layer >= 0; layer--){ setAt(u, { x, y }, { age, dusk, tremble, layer }); gl.drawArrays(gl.TRIANGLES, 0, mesh.count); }
    hits.forEach(h => h.great || land(h));
    /* the great one goes straight through */
    const spot = move(last.at), g = { x: spot[0], y: spot[1] };
    if (v > 0 && v < 2){
      const head = move(along(last, v)), f = use(FIREBALL, quad, 2);
      gl.uniform2fv(f.head, head); gl.uniform2fv(f.dir, last.dir); for (const [n, value] of Object.entries({ aspect, size: last.size, tail: 1.9 * smooth(v, 0, 0.5) + 0.2, light: smooth(v, 0.02, 0.3) * (1 - smooth(v, 1.25, 2)), time })) gl.uniform1f(f[n], value);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
    const hang = 0.55 * (1 - smooth(since, 0.2, 3)); if (since > 0 && hang > 0) drawMeteor(move(along(last, 1.5)), move(along(last, 0)), { size: last.size * 0.9 }, hang, 0.95, 0, 0);      // its trail hangs in the sky
    if (since < 0 || since > 3) return;
    drawStreaks(g, since, false, 0.95 * smooth(since, 0.05, 0.4) * (1 - smooth(since, 0.5, 2.1)), 1.5);
    setAt(use(SPARKS, puff, 4), g, { age: since / 3, reach: 1.9, grain: 4.2 * dpr }); gl.drawArrays(gl.POINTS, 0, puff.count);
    if (since < 1.4) drawMeteor(spot, move(along(last, 1 - 1.4 / last.long)), { size: 0.17 }, 2.4 * Math.exp(-since * 3.4), 0.7, 1.3);      // the flash hides where it all starts
  }

  /* ---------- the snap: half the letters blow away as dust, and come back ---------- */
  function pace(){                                          // time slows to a stop, and runs backwards for a moment on the way back
    const { age } = dust, end = smooth(age, BACK + 2.2, SETTLED);
    return mix(1, 0.04, smooth(age, 0, 0.7) * (1 - end)) - 1.6 * smooth(age, BACK, BACK + 1) * (1 - end);
  }
  function drawDust(g){
    const { age, grid, from } = dust, far = 2 * Math.hypot(aspect, 1), inward = age > BACK, wave = far * (inward ? (BACK + 2.8 - age) / 1.05 : (age - 0.5) / 1.25);
    const front = { wave, power: inward ? smooth(age, BACK + 1.6, BACK + 2.4) * (1 - smooth(age, BACK + 2.8, BACK + 3.1)) * 0.7 : wave > 0 ? Math.exp(-0.3 * wave) : 0, edge: inward ? wave : 99, dusk: 0.9 * smooth(age, 0, 0.55) };
    const bind = (unit, slot) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, sheets[slot]); };
    const lay = (u, more) => { setAt(u, from, { ...front, ...more }); gl.uniform3f(u.well, g.x, g.y, g.size); };
    lay(use(HUSH, screenMesh, 2), { glow: smooth(age, 0, 0.45) * (1 - smooth(age, 0.5, 1.5)) + 0.7 * smooth(age, BACK + 2.4, BACK + 2.9) * (1 - smooth(age, BACK + 2.9, SETTLED)) }); gl.drawArrays(gl.TRIANGLES, 0, 3);
    bind(2, 3);
    const cells = [canvas.width / dust.px, canvas.height / dust.px], sheet = (u, slot) => { bind(1, slot); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(u.page, 1); gl.uniform1i(u.plan, 2); };
    for (const going of [0, 1]){ const u = use(PAGE, screenMesh, 2); lay(u, { age, back: BACK, going }); gl.uniform2fv(u.cells, cells); sheet(u, going); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    const u = use(DUST, grid, 2, 4); lay(u, { back: BACK, grain: dust.px }); sheet(u, 1);
    gl.uniform2f(u.step_, 1 / cells[0], 1 / cells[1]); gl.uniform3f(u.disk, Math.cos(g.tilt), Math.cos(g.roll), Math.sin(g.roll));
    for (const lag of [0.66, 0.33, 0]){ gl.uniform1f(u.age, age - lag * 0.14); gl.uniform1f(u.lag, lag); gl.drawArrays(gl.POINTS, 0, grid.count); }      // a grain and its fading trail
  }
  function told(){ if (storm && !storm.told){ storm.told = true; dispatchEvent(new Event('showered')); } }

  function drawBlast(g, dt){
    const reach = reachOf(g), { out, back } = blast, set = (u, all) => setAt(u, g, all);
    if (back === null && out < 5){
      set(use(BLAST, screenMesh, 2), { age: out, reach }); gl.drawArrays(gl.TRIANGLES, 0, 3);
      const u = use(SHARDS, pieces, 2, 2); set(u, { age: out });
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sheets[0]); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(u.page, 1);
      gl.drawArrays(gl.TRIANGLES, 0, pieces.count);
    }
    const t = back === null ? out - 0.08 : 1.9 * (1 - smooth(back, 0, 1.7)), light = back === null ? smooth(out, 0.08, 0.25) * (1 - smooth(out, 0.8, 2.4)) : smooth(back, 0.05, 0.5) * (1 - smooth(back, 1.5, 1.8));
    if (light && t > 0) drawStreaks(g, t, back !== null, light);
    blast.out += dt;
    if (back !== null && (blast.back += dt) > 3) blast = null;
  }

  function drawFlying(g, dt){
    if (clovers){
      const u = use(CLOVERS, bunch, 2, 3);
      for (const k of ['from', 'path', 'bend']) gl.uniform2fv(u[k], clovers[k]);
      gl.uniform2f(u.hole, g.x, g.y); gl.uniform1f(u.aspect, aspect); gl.uniform1f(u.age, clovers.age); gl.uniform1f(u.size, wide ? 0.082 : 0.062);
      gl.drawArrays(gl.TRIANGLES, 0, bunch.count);
      if ((clovers.age += dt / 1.9) > 1.6) clovers = null;
    }
    if (ball){                                              // thrown up from the far side, it drops into the hole
      const s = ball.age += dt / 1.9, side = g.x > 0 ? -1 : 1, from = [side * (aspect + 0.35), -0.6], up = [mix(from[0], g.x, 0.6), Math.min(1.6, g.y + 1.3)];
      const path = [0, 1].map(k => 2 * (up[k] - from[k])), bend = [g.x, g.y].map((v, k) => from[k] - 2 * up[k] + v), at = [0, 1].map(k => from[k] + path[k] * s + bend[k] * s * s);
      clovers = { from, path, bend, age: s };
      drawTrail({ from, path, bend, age: s, tail: 0.3 }, 7, 0);
      const radius = mix(wide ? 0.2 : 0.15, Math.min(0.05, g.size * g.hole * 0.4), smooth(s, 0.4, 1)), u = use(HOOP, quad, 2);
      gl.uniform2fv(u.centre, at); gl.uniform1f(u.aspect, aspect); gl.uniform1f(u.radius, radius); gl.uniform1f(u.px, 2 / H / radius);
      gl.uniformMatrix3fv(u.toLocal, false, flip(times(aboutZ(0.4 + side * s * 6), aboutY(0.45 * Math.sin(s * 9)))));
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      if (s >= 1){ ball = null; sparks = { age: 0, at: [g.x, g.y], reach: 0.5, swish: true }; }
    }
    if (sparks){
      const u = use(SPARKS, puff, 4);
      gl.uniform2fv(u.centre, sparks.at); gl.uniform1f(u.aspect, aspect); gl.uniform1f(u.age, sparks.age); gl.uniform1f(u.reach, sparks.reach); gl.uniform1f(u.grain, 4 * dpr);
      gl.drawArrays(gl.POINTS, 0, puff.count);
      if ((sparks.age += dt / 1.1) >= 1) sparks = null;
    }
    held = clamp(held + (pressed ? dt / 3 : -dt * 1.6));
  }

  function draw(view, dt){
    resize();
    const { old, fresh, q, dive } = view;
    if (!calm && !dive) follow(old, view.moving, dt);       // on the way in it stays where it was clicked
    const g = placeGalaxy(view);
    if (!calm){
      const on = dust ? dt * pace() : dt;
      time += on; whirl += on * (1 + 0.5 * chase.near); flow += on * (0.011 + 0.12 * g.feast);
      if (blast && blast.back !== null) spin -= dt * 2.6 * (1 - smooth(blast.back, 0.8, 2.4));      // it winds itself up again
      if (!drag) spin += on * (thrown - 0.2 - 0.7 * g.feast - 0.5 * dive * (1 - dive));
      thrown *= Math.exp(-dt * 1.6);
      const soft = 1 - Math.exp(-dt * 4);
      called += ((view.moving || !old.contains(door) ? 0 : door.matches(':hover,:focus-visible') ? 1.6 : 0.6) - called) * soft;
      lean.x += (lean.tx - lean.x) * soft; lean.y += (lean.ty - lean.y) * soft; mouse.touch += (mouse.on * 0.045 - mouse.touch) * soft;
    }
    /* which part of the solar system is in view, if any */
    const from = old.dataset.tour, to = fresh.dataset.tour, stop = mix(+(from ?? to ?? 0), +(to ?? from ?? 0), smooth(q, 0.4, 0.97));
    const system = mix(from ? 1 : 0, to ? 1 : 0, from ? smooth(q, 0.15, 0.6) : smooth(q, 0.5, 0.94)) * (1 - smooth(dive, 0, 0.3)), cam = flight(stop);
    const dx = cam.yaw * 0.3 * system + lean.x * 0.012, dy = view.depth * 0.13 - lean.y * 0.012;

    let u = use(SKY, screenMesh, 2);
    gl.uniform1f(u.aspect, aspect); gl.uniform1f(u.lit, (1 - 0.75 * g.empty) * (birth === null ? 1 : smooth(birth, COLLAPSE, COLLAPSE + 1.4))); gl.uniform2f(u.drift, dx * 0.35 + time * 0.0008, -dy * 0.45);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    u = use(STARS, starMesh, 4, 2);
    const shiver = storm && wreck ? 0.0011 * mood().tremble : 0;
    gl.uniform2f(u.drift, -dx + shiver * Math.sin(time * 67), dy + shiver * Math.sin(time * 79 + 2)); gl.uniform2f(u.hole, g.x, g.y); gl.uniform2f(u.mouse, mouse.x, mouse.y); gl.uniform1f(u.touch, mouse.touch);
    gl.uniform1f(u.aspect, aspect); gl.uniform1f(u.time, time); gl.uniform1f(u.bend, birth < COLLAPSE && birth !== null ? 0 : g.size * g.hole * 2.1 + 3 * g.empty); gl.uniform1f(u.lit, birth === null ? 1 : smooth(birth, 0, 0.6));
    const quake = storm && wreck && storm.age > SMASH ? storm.age - SMASH : 0;      // the blow to the name shoves the stars too
    const heart = quake ? wreck.last.at : [g.x, g.y]; gl.uniform2fv(u.heart, heart);
    const since = quake || (birth === null ? 0 : birth > COLLAPSE ? birth - COLLAPSE : Math.max(0, birth - NOVA));      // since the last blow
    gl.uniform2f(u.wave, since * 1.7, since ? 0.09 * Math.exp(-1.6 * since) : 0); gl.uniform1f(u.grain, 1.3 * dpr);
    gl.drawArrays(gl.POINTS, 0, starMesh.count >> 1);
    if (g.half < 1){ if (g.half) gl.uniform1f(u.lit, 1 - g.half); gl.drawArrays(gl.POINTS, starMesh.count >> 1, starMesh.count - (starMesh.count >> 1)); }      // the snap takes half of these too
    if (g.empty){                                           // a few faint ones stay, very far away
      gl.uniform1f(u.bend, 0); gl.uniform1f(u.lit, 0.5 * smooth(g.empty, 0.8, 1) * smooth(blast.out, 1.2, 3));
      gl.drawArrays(gl.POINTS, 0, Math.round(starMesh.count * 0.08));
    }
    const falling = !calm && !dive && !blast && birth === null;
    if (falling && !storm) drawMeteors(dt);
    if (system > 0.004) drawSystem(cam, system, stop, g.feast);
    const top = document.getElementById('top');             // the constellation belongs to the first page, and waits for that to be at rest
    const seen = sign === null ? 0 : Math.max(old === top ? 1 - smooth(q, 0, 0.15) : 0, fresh === top ? smooth(q, 0.85, 1) : 0) * (1 - smooth(dive, 0, 0.1)) * (blast ? smooth(blast.back ?? 0, 2.4, 3) : 1);
    g.glow -= 0.58 * seen * smooth(sign, 6.4, 8.8);         // from then on it is the brightest thing there, so the disk burns lower
    drawGalaxy(g);
    if (birth !== null) drawBirth(g, dt);
    const rest = seen > 0 && !view.moving && !dive && !blast && birth === null;
    if (seen) drawSign(g, dt, seen, rest);
    document.documentElement.classList.toggle('shining', rest && sign > 3.2 && sign < 6.8);
    if (dive){
      u = use(INSIDE, screenMesh, 2);
      gl.uniform2f(u.centre, g.x, g.y); gl.uniform1f(u.aspect, aspect); gl.uniform1f(u.radius, g.size * g.hole); gl.uniform1f(u.full, 1.2 * Math.hypot(aspect, 1)); gl.uniform1f(u.time, time); gl.uniform1f(u.texel, 2 / H);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (storm && !dive && !blast){ const { dusk, glare, past } = mood(), at = wreck ? wreck.last.at : [0, 0]; if (dusk > 0 || glare[2]) air(use(AIR, screenMesh, 2), { x: at[0], y: at[1], dusk, glare, shock: wreck && past > 0 && past < 3 ? past : 0 }); }
    if (falling && storm) drawMeteors(dt);                  // these are nearer than the galaxy
    if (view.moving){
      if (q > 0.69 && fresh !== old) drawSheet(sheets[1], g, 0, (q - 0.69) / 0.31);
      if (q < 0.64) drawSheet(sheets[0], g, q / 0.64, 1);
    }
    if (blast) drawBlast(g, dt);
    if (storm && !dive){
      if (old !== first || view.moving) mend();
      if ((storm.age += dt) > WHOLE + 0.5) told();
      if (wreck) drawWreck();
      if (storm.age > WHOLE + 1.2) storm = null;
    } else mend();
    if (dust){ dust.age += dt; drawDust(g); }
    if (!calm) drawFlying(g, dt);
  }

  window.space = {
    draw,
    /* for secrets.js */
    hold(on){ pressed = on; },
    explode(){ told(); mend(); storm = null; this.settle(); blast = { out: 0, back: null }; star = null; meteors = []; ball = clovers = null; pressed = false; },
    remake(){ blast.back = 0; },
    whole(){ blast = birth = null; },
    birth(){ birth = 0; return COLLAPSE + 0.5; },          // how long until a page can come out of it
    newborn: () => birth !== null,
    sign(lit){ sign = lit || calm ? 99 : 0; },              // lit: it was found on an earlier visit
    ball(){ ball = { age: 0 }; },
    shower(){                                               // every meteor runs away from one point in the sky; the nearer it passes, the longer, faster and brighter
      if (storm || dust) return;                            // one at a time
      const from = [aspect * 0.42, 1.35], long = wide ? 1 : 0.75;
      const one = (when, near, more) => {
        const a = -Math.PI * some(0.04, 0.98), off = some(0.12, 0.5) + near * 0.35, way = [Math.cos(a), Math.sin(a)], far = (0.35 + off) * mix(0.7, 2.6, near) * long;
        const life = more?.life || some(0.5, 0.8) * mix(1.3, 0.85, near);
        return { s: -when / life, life, drag: 1.3, tail: mix(0.45, 0.75, near), size: mix(0.0045, 0.0135, near), bright: mix(0.45, 1.19, near), green: Math.random() < 0.4 ? 0.9 : 0.25, from: way.map((v, k) => from[k] + v * off), path: way.map(v => v * far), ...more };
      };
      /* wave after wave, each nearer and faster than the last; then a breath with an empty sky, the great one, and a few last ones */
      meteors = [[0.3, 7], [1.2, 15], [2, 30], [2.8, 52], [3.45, 84], [4, 170]].flatMap(([t, n], i) =>
        Array.from({ length: Math.round(n * (wide ? 1 : 0.5)) }, () => { const near = Math.random() ** mix(3, 0.95, i / 5), speed = mix(1.25, 0.8, i / 5), m = one((t + some(-0.4, 0.4)) / speed, near); m.life *= speed; return m; }))
        .concat(Array.from({ length: 9 }, () => one(some(8.4, 11.5), 0.5 * Math.random())));
      const fall = (when, more) => {
        const a = -Math.PI * (Math.random() < 0.5 ? some(0.3, 0.46) : some(0.58, 0.88)), way = [Math.cos(a), Math.sin(a)];
        meteors.push(one(when, 1, { from: way.map((v, k) => from[k] + v * 0.3), path: way.map(v => v * some(1.6, 2.2) * long), ...more }));
      };
      for (const when of wide ? [1.3, 2.2, 2.8, 3.2, 3.5, 3.75] : [1.5, 2.6, 3.2, 3.7]) fall(when, { life: some(0.95, 1.2), size: some(0.018, 0.026), bright: 1.7, green: 0.8, tail: 0.5, breaks: some(0.58, 0.72) });      // fireballs that come apart
      for (let i = 0; i < (wide ? 22 : 10); i++) fall(some(3.3, 4.45), { life: some(0.34, 0.46), size: some(0.016, 0.03), bright: 1.15, tail: 0.9, drag: 1 });      // some rush past close by
      storm = { age: 0, told: false }; shatter(from);
    },
    /* the page as two sheets, what stays and what goes, and the plan: when each letter goes. The light comes from the spot that was clicked */
    snap(stays, goes, plan, spot){
      this.sheet(0, stays); this.sheet(1, goes); this.sheet(3, plan);
      const px = Math.max(1, Math.round(Math.max(dpr, Math.sqrt(canvas.width * canvas.height / 1.4e6)))), cols = Math.ceil(canvas.width / px), rows = Math.ceil(canvas.height / px), at = [];
      const small = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); small.canvas.width = cols; small.canvas.height = rows;
      small.drawImage(goes, 0, 0, canvas.width / px, canvas.height / px);
      const ink = small.getImageData(0, 0, cols, rows).data;
      for (let i = 0; i < cols * rows; i++) if (ink[i * 4 + 3]) at.push((i % cols + 0.5) * px / canvas.width, (Math.floor(i / cols) + 0.5) * px / canvas.height, Math.random(), Math.random(), Math.random(), Math.random());
      dust = { age: 0, from: { x: ((spot.left + spot.width / 2) / W * 2 - 1) * aspect, y: 1 - (spot.top + spot.height / 2) / H * 2 }, px, grid: upload(at, 6) };
    },
    settle(){ if (dust){ gl.deleteBuffer(dust.grid.buffer); dust = null; } },
    snapping: () => dust && dust.age < SETTLED,
    raining: () => storm !== null,
    catchStar(x, y){                                        // is the shooting star at this spot on the screen? its last instant counts too, hands are slower than light
      const at = [(x / W * 2 - 1) * aspect, 1 - y / H * 2], reach = 2 * (wide ? 46 : 62) / H;
      if (!star || ![0, 0.05, 0.1, 0.15].some(ago => { const p = flown(star, star.s - ago); return Math.hypot(p[0] - at[0], p[1] - at[1]) < reach; })) return false;
      star = null; sparks = { age: 0, at, reach: 0.42 };
      return true;
    },
    height: () => canvas.clientHeight,
    sheet(slot, painted){
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sheets[slot]);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, painted); gl.generateMipmap(gl.TEXTURE_2D);
      gl.activeTexture(gl.TEXTURE0);
    }
  };

  /* ---------- the pointer has a little gravity; dragging an open page spins the galaxy ---------- */
  if (calm) return;
  const point = e => { mouse.x = (e.clientX / W * 2 - 1) * aspect; mouse.y = 1 - e.clientY / H * 2; };
  addEventListener('pointerdown', e => {
    if (e.target.closest('a:not(.enter),button:not(#name)') || !e.target.closest('#top,#contact')) return;
    drag = { x: e.clientX, at: performance.now() }; thrown = 0; dragged = 0;
  });
  addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse'){ lean.tx = e.clientX / W * 2 - 1; lean.ty = e.clientY / H * 2 - 1; point(e); mouse.on = 1; }
    if (!drag) return;
    const t = performance.now(), by = (e.clientX - drag.x) * 0.006;
    dragged += Math.abs(e.clientX - drag.x);
    spin += by; thrown = clamp(by / Math.max(0.008, (t - drag.at) / 1000), -6, 6);
    drag = { x: e.clientX, at: t };
  });
  let dragged = 0;
  door.addEventListener('click', e => { if (e.detail && dragged > 6) e.preventDefault(); });   // a spin that ends on the hole is not a click; the keyboard always is
  document.documentElement.addEventListener('mouseleave', () => { mouse.on = 0; });
  ['pointerup', 'pointercancel', 'blur'].forEach(n => addEventListener(n, () => { drag = null; }));
})();
