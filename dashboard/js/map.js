import { api, h, sourceName } from './lib.js';

const COLORS = { claude: '#C0623F', chatgpt: '#3A7CA5', 'claude-code': '#8B7355', codex: '#6B7F3F', gemini: '#B58A2E' };

/** A calm 3D scatter: x = when, rows = source, size = how long the chat is. Renders only when you move it. */
export async function mapPage(root) {
  const rows = await api('/map');
  const wrap = h('div', { class: 'map-wrap' }); const tip = h('div', { class: 'tip' });
  root.replaceChildren(h('div', { class: 'page', style: 'max-width:1280px' }, h('h1', {}, 'Map'), h('p', { class: 'sub' }, 'Every chat as a point: older on the left, newer on the right, one band per source. Drag to turn, scroll to zoom, click a point to open it.'), wrap));
  if (!rows.length) { wrap.append(h('div', { class: 'empty' }, 'Nothing to draw yet.')); return; }
  let THREE, Orbit;
  try { THREE = await import('three'); Orbit = await import('/vendor/orbit.js'); } catch (e) { wrap.append(h('div', { class: 'empty' }, 'The 3D view could not load (' + e.message + ').')); return; }
  const css = getComputedStyle(document.documentElement);
  const bg = css.getPropertyValue('--surface').trim() || '#fff';
  const kinds = [...new Set(rows.map((r) => r.source))];
  const times = rows.map((r) => +new Date(r.updatedAt || 0)).filter(Boolean); const t0 = Math.min(...times), t1 = Math.max(...times, t0 + 1);
  const hash = (n) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
  const pos = new Float32Array(rows.length * 3), col = new Float32Array(rows.length * 3), size = new Float32Array(rows.length);
  // x blends real time with rank order, so a recent burst of chats does not pile up on the right edge
  const order = rows.map((r, i) => [r.updatedAt ? +new Date(r.updatedAt) : 0, i]).sort((a, b) => a[0] - b[0]); const rank = new Map(order.map(([, i], n) => [i, n / Math.max(1, rows.length - 1)]));
  rows.forEach((r, i) => {
    const t = 0.35 * (r.updatedAt ? (+new Date(r.updatedAt) - t0) / (t1 - t0) : 0) + 0.65 * rank.get(i);
    pos.set([(t - 0.5) * 16, (kinds.indexOf(r.source) - (kinds.length - 1) / 2) * 2.2 + (hash(r.id) - 0.5) * 1.1, (hash(r.id + 7) - 0.5) * 5], i * 3);
    new THREE.Color(COLORS[r.source] || '#8A8880').toArray(col, i * 3);
    size[i] = 0.12 + Math.min(Math.log10(1 + r.messages) * 0.12, 0.32);
  });
  const scene = new THREE.Scene(); scene.background = new THREE.Color(bg);
  const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 100); cam.position.set(0, 3.5, 17);
  const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); wrap.prepend(renderer.domElement);
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({ vertexColors: true, uniforms: { scale: { value: 1 } },
    vertexShader: 'attribute float size; varying vec3 vC; uniform float scale; void main(){ vC=color; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=size*scale*(30./-mv.z)*34.; gl_Position=projectionMatrix*mv; }',
    fragmentShader: 'varying vec3 vC; void main(){ vec2 p=gl_PointCoord-.5; float d=length(p); if(d>.5) discard; gl_FragColor=vec4(vC, d>.42?.55:1.);\n#include <colorspace_fragment>\n}', transparent: true });
  const points = new THREE.Points(geo, mat); scene.add(points);
  // faint band guides
  kinds.forEach((k, i) => { const y = (i - (kinds.length - 1) / 2) * 2.2; const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-8.4, y, 0), new THREE.Vector3(8.4, y, 0)]);
    scene.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: new THREE.Color(css.getPropertyValue('--line-2').trim() || '#ddd') }))); });
  const controls = new Orbit.OrbitControls(cam, renderer.domElement); controls.enableDamping = false; controls.minDistance = 6; controls.maxDistance = 30; controls.maxPolarAngle = Math.PI * 0.8;
  const ray = new THREE.Raycaster(); ray.params.Points.threshold = 0.25; const mouse = new THREE.Vector2();
  const render = () => renderer.render(scene, cam);
  const resize = () => { const w = wrap.clientWidth, hgt = wrap.clientHeight; renderer.setSize(w, hgt); cam.aspect = w / hgt; cam.updateProjectionMatrix(); mat.uniforms.scale.value = hgt / 600; render(); };
  new ResizeObserver(resize).observe(wrap); controls.addEventListener('change', render);
  let hover = -1;
  const pick = (e) => { const r = renderer.domElement.getBoundingClientRect(); mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(mouse, cam); const hit = ray.intersectObject(points)[0]; return hit ? hit.index : -1; };
  renderer.domElement.addEventListener('pointermove', (e) => { if (e.buttons) { tip.style.display = 'none'; return; } const i = pick(e); hover = i;
    renderer.domElement.style.cursor = i >= 0 ? 'pointer' : 'grab';
    if (i < 0) { tip.style.display = 'none'; return; } const r = wrap.getBoundingClientRect();
    tip.replaceChildren(h('b', {}, rows[i].title || '(untitled)'), h('div', { style: 'opacity:.7;font-size:12px' }, `${sourceName(rows[i].source)} · ${rows[i].messages} messages`));
    tip.style.display = 'block'; tip.style.left = Math.min(e.clientX - r.left + 14, r.width - 290) + 'px'; tip.style.top = e.clientY - r.top + 14 + 'px'; });
  renderer.domElement.addEventListener('click', (e) => { const i = pick(e); if (i >= 0) location.hash = '#/chat/' + rows[i].id; });
  wrap.append(tip, h('div', { class: 'legend' }, kinds.map((k) => h('span', {}, h('span', { class: 'dot', data: { s: k } }), sourceName(k)))));
  resize();
  const stop = () => { renderer.dispose(); geo.dispose(); mat.dispose(); removeEventListener('hashchange', stop); }; addEventListener('hashchange', stop);
}
