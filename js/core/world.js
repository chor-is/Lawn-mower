// world.js: the single Three.js world for the whole site (ARCHITECTURE 6.6).
// Renderer, camera, orbit controls, lights, persistent ground, CSS2D labels, camera moves.
//
// NOTE: extras beyond the contract: world.container, world.canvas, world.reducedMotion, world.info
// (renderer.info), world.labels.clear(). On mobile (coarse pointer / <= 700 px) the canvas uses
// touch-action: pan-y so a vertical swipe still scrolls the page; one-finger drag then only orbits
// horizontally and two-finger pinch zooms.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { colors } from '../clips/draw2d.js';
import { clamp, easeInOut } from './anim.js';

const GROUND_CENTER = [26, 0, 18];
const GROUND_SIZE = 240;
const DEFAULT_VIEW = { pos: [26, 42, 50], target: [26, 0, 18] };

function luminance(rgbString) {
  const m = String(rgbString).match(/[\d.]+/g);
  if (!m || m.length < 3) return 1;
  return (0.2126 * +m[0] + 0.7152 * +m[1] + 0.0722 * +m[2]) / 255;
}

function makeGroundTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.fillStyle = '#fafafa';
  g.fillRect(0, 0, size, size);
  // deterministic speckle so the ground gives a sense of motion/scale without looking noisy
  let s = 12345;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < 1400; i++) {
    const v = 214 + Math.floor(rnd() * 42);
    g.fillStyle = `rgb(${v},${v},${v})`;
    const r = 1 + rnd() * 2.2;
    g.beginPath();
    g.arc(rnd() * size, rnd() * size, r, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(GROUND_SIZE / 3, GROUND_SIZE / 3);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function disposeMaterial(mat) {
  if (!mat) return;
  for (const key in mat) {
    const v = mat[key];
    if (v && v.isTexture && !(v.userData && v.userData.keep)) v.dispose();
  }
  mat.dispose();
}

// Recursively dispose geometries / materials / textures below `o`, skipping userData.keep subtrees.
function disposeTree(o) {
  if (o.userData && o.userData.keep) return;
  for (const c of o.children.slice()) disposeTree(c);
  if (o.geometry && o.geometry.dispose) o.geometry.dispose();
  if (o.material) {
    if (Array.isArray(o.material)) o.material.forEach(disposeMaterial);
    else disposeMaterial(o.material);
  }
  if (o.isInstancedMesh && o.dispose) o.dispose();
}

export async function createWorld(container, opts = {}) {
  const mq = (q) => (window.matchMedia ? window.matchMedia(q) : { matches: false, addEventListener() {}, removeEventListener() {} });
  const isMobile = mq('(max-width: 700px), (pointer: coarse)').matches;
  const motionQuery = mq('(prefers-reduced-motion: reduce)');
  const world = { reducedMotion: motionQuery.matches };
  const onMotion = () => { world.reducedMotion = motionQuery.matches; };
  if (motionQuery.addEventListener) motionQuery.addEventListener('change', onMotion);

  // ---- renderer (throws when WebGL is unavailable) ----
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = !isMobile;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const canvas = renderer.domElement;
  canvas.classList.add('ts-canvas');
  container.insertBefore(canvas, container.firstChild);
  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.classList.add('ts-labels');
  container.insertBefore(labelRenderer.domElement, canvas.nextSibling);

  // ---- scene ----
  const scene = new THREE.Scene();
  const col0 = colors(true);
  scene.background = new THREE.Color(col0.sceneBg);
  scene.fog = new THREE.Fog(col0.sceneBg, 90, 270);

  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 600);
  camera.position.set(...DEFAULT_VIEW.pos);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = !isMobile;
  controls.screenSpacePanning = false;
  controls.maxPolarAngle = (85 * Math.PI) / 180;
  controls.minDistance = 2;
  controls.maxDistance = 140;
  controls.target.set(...DEFAULT_VIEW.target);
  if (isMobile) canvas.style.touchAction = 'pan-y';
  controls.update();

  // ---- lights ----
  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x7a8f55, 1.0);
  scene.add(hemiLight);
  const sunLight = new THREE.DirectionalLight(0xfff4e0, 2.2);
  scene.add(sunLight);
  scene.add(sunLight.target);
  if (!isMobile) {
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(1024, 1024);
    const sc = sunLight.shadow.camera;
    sc.left = -46; sc.right = 46; sc.top = 46; sc.bottom = -46; sc.near = 1; sc.far = 180;
    sunLight.shadow.bias = -0.0006;
    sunLight.shadow.normalBias = 0.03;
  }

  let dark = luminance(col0.sceneBg) < 0.3;
  function lightPreset() {
    return dark
      ? { hemiSky: 0x9fb4d8, hemiGround: 0x2a3a22, hemi: 0.55, sun: 0xbccaf0, sunI: 1.0 }
      : { hemiSky: 0xffffff, hemiGround: 0x7a8f55, hemi: 1.0, sun: 0xfff4e0, sunI: 2.2 };
  }
  function resetLights() {
    const p = lightPreset();
    hemiLight.color.setHex(p.hemiSky);
    hemiLight.groundColor.setHex(p.hemiGround);
    hemiLight.intensity = p.hemi;
    sunLight.color.setHex(p.sun);
    sunLight.intensity = p.sunI;
    sunLight.position.set(GROUND_CENTER[0] + 30, 60, GROUND_CENTER[2] + 20);
    sunLight.target.position.set(...GROUND_CENTER);
    sunLight.target.updateMatrixWorld();
    sunLight.visible = true;
    hemiLight.visible = true;
  }
  resetLights();

  // ---- ground (persistent, never in root) ----
  const groundTex = makeGroundTexture();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE),
    new THREE.MeshStandardMaterial({ color: col0.grass, map: groundTex, roughness: 1, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(GROUND_CENTER[0], 0, GROUND_CENTER[2]);
  ground.receiveShadow = !isMobile;
  ground.name = 'ground';
  scene.add(ground);

  const root = new THREE.Group();
  root.name = 'root';
  scene.add(root);

  // ---- labels ----
  const labelEntries = new Set();
  const labels = {
    add(parent, str, { tone = 'default', offset = [0, 0, 0], className = '' } = {}) {
      const el = document.createElement('div');
      let curTone = tone;
      const apply = () => { el.className = `lbl lbl--${curTone}${className ? ' ' + className : ''}`; };
      apply();
      el.textContent = str;
      const obj = new CSS2DObject(el);
      obj.position.set(offset[0], offset[1], offset[2]);
      parent.add(obj);
      const entry = { obj, parent, userVisible: true };
      labelEntries.add(entry);
      return {
        obj, el,
        setText(s) { if (el.textContent !== s) el.textContent = s; },
        setTone(t) { if (t !== curTone) { curTone = t; apply(); } },
        setVisible(b) { entry.userVisible = !!b; },
        remove() {
          labelEntries.delete(entry);
          if (obj.parent) obj.parent.remove(obj);
          if (el.parentNode) el.parentNode.removeChild(el);
        },
      };
    },
    clear() {
      for (const entry of Array.from(labelEntries)) {
        if (entry.obj.parent) entry.obj.parent.remove(entry.obj);
        const el = entry.obj.element;
        if (el && el.parentNode) el.parentNode.removeChild(el);
      }
      labelEntries.clear();
    },
  };

  // CSS2DObject only honours its own .visible, so also hide labels whose ancestors are hidden.
  function syncLabelVisibility() {
    for (const e of labelEntries) {
      let ok = e.userVisible;
      if (ok) {
        for (let o = e.obj.parent; ; o = o.parent) {
          if (!o) { ok = false; break; }
          if (o === scene) break;
          if (!o.visible) { ok = false; break; }
        }
      }
      if (e.obj.visible !== ok) e.obj.visible = ok;
    }
  }

  // ---- camera motion: 'free' | 'tween' | 'follow' | 'orbit' ----
  let mode = 'free';
  let lastCall = null;
  const tw = { t: 0, dur: 1, fromPos: new THREE.Vector3(), toPos: new THREE.Vector3(), fromTgt: new THREE.Vector3(), toTgt: new THREE.Vector3() };
  const fol = { obj: null, offset: [-5, 3.5, -3], lookAhead: 2, damp: 4, wq: new THREE.Quaternion(), p: new THREE.Vector3(), f: new THREE.Vector3(), dPos: new THREE.Vector3(), dTgt: new THREE.Vector3() };
  const orb = { center: new THREE.Vector3(), radius: 40, height: 20, period: 20, phi0: Math.PI / 2, elapsed: 0, startPos: new THREE.Vector3(), startTgt: new THREE.Vector3(), pos: new THREE.Vector3() };

  controls.addEventListener('start', () => { mode = 'free'; fol.obj = null; });

  function setView({ pos, target }, dur = 1.0) {
    lastCall = { fn: 'setView', args: [{ pos, target }, dur] };
    fol.obj = null;
    if (dur <= 0 || world.reducedMotion) {
      mode = 'free';
      camera.position.set(pos[0], pos[1], pos[2]);
      controls.target.set(target[0], target[1], target[2]);
      controls.update();
      return;
    }
    tw.t = 0;
    tw.dur = dur;
    tw.fromPos.copy(camera.position);
    tw.fromTgt.copy(controls.target);
    tw.toPos.set(pos[0], pos[1], pos[2]);
    tw.toTgt.set(target[0], target[1], target[2]);
    mode = 'tween';
  }

  function setTopView(bounds, dur = 1.0) {
    const cx = (bounds.xMin + bounds.xMax) / 2;
    const cz = (bounds.zMin + bounds.zMax) / 2;
    const bw = Math.max(1, bounds.xMax - bounds.xMin);
    const bh = Math.max(1, bounds.zMax - bounds.zMin);
    const aspect = camera.aspect || 1.6;
    const tanHalf = Math.tan((camera.fov * Math.PI) / 360);
    const need = Math.max(bh / 2, bw / (2 * aspect));
    const dist = clamp((need / tanHalf) * 1.1, 6, controls.maxDistance);
    // tiny tilt keeps lookAt well defined and gives "x right, z down" on screen
    const tilt = 0.01;
    const view = { pos: [cx, dist * Math.cos(tilt), cz + dist * Math.sin(tilt)], target: [cx, 0, cz] };
    setView(view, dur);
    lastCall = { fn: 'setTopView', args: [bounds, dur] };
  }

  function follow(object3D, { offset = [-5, 3.5, -3], lookAhead = 2, damp = 4 } = {}) {
    if (!object3D) {
      if (mode === 'follow') mode = 'free';
      fol.obj = null;
      lastCall = null;
      return;
    }
    lastCall = { fn: 'follow', args: [object3D, { offset, lookAhead, damp }] };
    fol.obj = object3D;
    fol.offset = offset;
    fol.lookAhead = lookAhead;
    fol.damp = damp;
    fol.snap = !!world.reducedMotion;
    mode = 'follow';
  }

  function followDesired(outPos, outTgt) {
    const o = fol.obj;
    o.updateWorldMatrix(true, false);
    o.matrixWorld.decompose(fol.p, fol.wq, fol.f);
    // forward = local +x; yaw theta with rotation.y = theta -> forward (cos th, 0, -sin th)
    fol.f.set(1, 0, 0).applyQuaternion(fol.wq);
    const th = Math.atan2(-fol.f.z, fol.f.x);
    const c = Math.cos(th), s = Math.sin(th);
    const [ox, oy, oz] = fol.offset;
    // local +x -> (c, 0, -s); local +z -> (s, 0, c)
    outPos.set(fol.p.x + ox * c + oz * s, fol.p.y + oy, fol.p.z - ox * s + oz * c);
    outTgt.set(fol.p.x + fol.lookAhead * c, fol.p.y + 0.4, fol.p.z - fol.lookAhead * s);
  }

  function autoOrbit(cfg) {
    if (!cfg) {
      if (mode === 'orbit') mode = 'free';
      lastCall = null;
      return;
    }
    lastCall = { fn: 'autoOrbit', args: [cfg] };
    fol.obj = null;
    orb.center.set(cfg.center[0], cfg.center[1], cfg.center[2]);
    orb.radius = cfg.radius;
    orb.height = cfg.height;
    orb.period = cfg.period;
    orb.elapsed = 0;
    orb.startPos.copy(camera.position);
    orb.startTgt.copy(controls.target);
    if (world.reducedMotion) {
      // no auto-orbit: park the camera at the start of the orbit
      mode = 'free';
      camera.position.set(orb.center.x + orb.radius * Math.cos(orb.phi0), orb.center.y + orb.height, orb.center.z + orb.radius * Math.sin(orb.phi0));
      controls.target.copy(orb.center);
      controls.update();
      return;
    }
    mode = 'orbit';
  }

  function restoreView() {
    if (!lastCall) return;
    const { fn, args } = lastCall;
    if (fn === 'setView') setView(args[0], Math.max(0.8, args[1] || 0));
    else if (fn === 'setTopView') setTopView(args[0], Math.max(0.8, args[1] || 0));
    else if (fn === 'follow') follow(args[0], args[1]);
    else if (fn === 'autoOrbit') autoOrbit(args[0]);
  }

  function updateCamera(dt) {
    if (mode === 'tween') {
      tw.t += dt;
      const k = easeInOut(tw.t / tw.dur);
      camera.position.lerpVectors(tw.fromPos, tw.toPos, k);
      controls.target.lerpVectors(tw.fromTgt, tw.toTgt, k);
      if (tw.t >= tw.dur) mode = 'free';
    } else if (mode === 'follow') {
      const o = fol.obj;
      // stop following an object that was removed from the scene
      let attached = false;
      for (let n = o; n; n = n.parent) if (n === scene) { attached = true; break; }
      if (!attached) { mode = 'free'; fol.obj = null; return; }
      followDesired(fol.dPos, fol.dTgt);
      const k = fol.snap ? 1 : 1 - Math.exp(-fol.damp * dt);
      camera.position.lerp(fol.dPos, k);
      controls.target.lerp(fol.dTgt, k);
    } else if (mode === 'orbit') {
      orb.elapsed += dt;
      const ang = orb.phi0 + (2 * Math.PI * orb.elapsed) / orb.period;
      orb.pos.set(orb.center.x + orb.radius * Math.cos(ang), orb.center.y + orb.height, orb.center.z + orb.radius * Math.sin(ang));
      const b = easeInOut(orb.elapsed / 1.2);
      camera.position.lerpVectors(orb.startPos, orb.pos, b);
      controls.target.lerpVectors(orb.startTgt, orb.center, b);
    }
  }

  // ---- picking ----
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pick(clientX, clientY, objects) {
    const r = canvas.getBoundingClientRect();
    if (!r.width || !r.height) return [];
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    return raycaster.intersectObjects(objects, true);
  }

  // ---- theme ----
  function setBackgroundFromTheme() {
    const c = colors(true);
    scene.background.set(c.sceneBg);
    scene.fog.color.set(c.sceneBg);
    ground.material.color.set(c.grass);
    dark = luminance(c.sceneBg) < 0.3;
    // only intensities/colors; modules may have moved the sun and keep their own direction
    const p = lightPreset();
    hemiLight.color.setHex(p.hemiSky);
    hemiLight.groundColor.setHex(p.hemiGround);
    hemiLight.intensity = p.hemi;
    sunLight.color.setHex(p.sun);
    sunLight.intensity = p.sunI;
  }

  // ---- size ----
  let width = 0, height = 0;
  function resize() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h || (w === width && h === height)) return;
    width = w; height = h;
    renderer.setSize(w, h, false);
    labelRenderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(() => resize());
  ro.observe(container);
  resize();

  // ---- render ----
  function render(dt) {
    dt = clamp(dt || 0, 0, 0.1);
    updateCamera(dt);
    syncLabelVisibility();
    controls.update();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  }

  function clearRoot() {
    for (const c of root.children.slice()) {
      if (c.userData && c.userData.keep) continue;
      root.remove(c);
      disposeTree(c);
    }
    labels.clear();
  }

  function dispose() {
    ro.disconnect();
    if (motionQuery.removeEventListener) motionQuery.removeEventListener('change', onMotion);
    controls.dispose();
    labels.clear();
    for (const c of root.children.slice()) { root.remove(c); disposeTree(c); }
    ground.geometry.dispose();
    disposeMaterial(ground.material);
    renderer.dispose();
    if (renderer.forceContextLoss) renderer.forceContextLoss();
    canvas.remove();
    labelRenderer.domElement.remove();
  }

  Object.assign(world, {
    THREE, scene, camera, renderer, controls, root, ground, sunLight, hemiLight, isMobile,
    container, canvas, info: renderer.info,
    labels, setView, setTopView, follow, autoOrbit, restoreView, pick,
    setBackgroundFromTheme, render, resize, clearRoot, resetLights, dispose,
  });
  void opts;
  return world;
}
