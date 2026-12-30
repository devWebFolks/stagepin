// The second landing page: the toaster that pops, the film the scroll plays, the heap that
// sorts itself, and comments that work on this very page. Comments live in memory only.
import { SLICES, CRUMBS, SLOT_Y, sliceAt, crumbAt } from './pop.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const root = document.documentElement;
const body = document.body;

const calm = matchMedia('(prefers-reduced-motion: reduce)');
// The scroll drives the film and the heap only where there is a wheel and enough room.
const roomy = matchMedia('(min-width: 901px) and (min-height: 540px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (x) => ((x = clamp(x)), x * x * x * (x * (6 * x - 15) + 10));
/** How far x is on its way from a to b, from 0 to 1. */
const part = (x, a, b) => clamp((x - a) / (b - a));

/** Creates an element. Text always goes in as text, so a visitor's comment is never HTML. */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((child) => child !== null));
  return node;
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#${name}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

const say = (text) => ($('#live').textContent = text);

// Comments left on this page: their pins, the open one, and whether clicks make new ones.
const pins = [];
let popUp = null;
let commenting = false;

// --- One clock for everything that moves. It stops when nothing asks for another frame. ---

const movers = new Set();
let frame = 0;
let last = 0;
function wake() {
  if (!frame && !document.hidden) {
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
}
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  let more = false;
  // A mover returns true while it wants another frame.
  for (const move of movers) more = move(dt, now / 1000) || more;
  frame = more ? requestAnimationFrame(tick) : 0;
}
addEventListener('scroll', wake, { passive: true });
document.addEventListener('visibilitychange', wake);

/** Remembers whether an element is on the screen, and wakes the clock when it comes in. */
function watch(node, margin = '0px') {
  const state = { on: false };
  new IntersectionObserver(([entry]) => {
    state.on = entry.isIntersecting;
    if (state.on) wake();
  }, { rootMargin: margin }).observe(node);
  return state;
}

// --- The toaster ---

const TONES = ['#b4702a', '#e0a75a', '#7e4417'];

/** Puts two slices and the crumbs into a toaster; draw() shows them t seconds after the pop. */
function fillToaster(node) {
  const slot = $('.slot', node);
  const words = node.dataset.words?.split('|') ?? [];
  const slices = SLICES.map((_, i) => {
    const image = el('img', { src: 'media/toast.webp', alt: '', width: 520, height: 551, draggable: false });
    image.style.cssText = 'width:100%;height:auto';
    const slice = el('div', { className: 'slice' }, image, words[i] ? el('b', { textContent: words[i] }) : null);
    slot.append(slice);
    return slice;
  });
  const crumbs = CRUMBS.map((crumb) => {
    const bit = el('i');
    bit.style.cssText = `background:${TONES[crumb.tone]};border-radius:35% 60% 45% 55%`;
    slot.append(bit);
    return bit;
  });
  let W = 0;
  let H = 0;
  let S = 0;
  const measure = () => {
    W = node.clientWidth;
    H = slot.clientHeight;
    S = slot.clientWidth;
    slices.forEach((slice, i) => {
      slice.style.width = `${SLICES[i].w * W}px`;
      slice.style.fontSize = `${W * 0.066}px`;
    });
    crumbs.forEach((bit, i) => {
      bit.style.width = `${CRUMBS[i].size * W}px`;
      bit.style.height = `${CRUMBS[i].size * W * 0.8}px`;
    });
  };
  new ResizeObserver(() => {
    measure();
    draw(...drawn);
  }).observe(node);
  let drawn = [-1, 1];
  /** t: seconds since the pop. up: 1 in the air, 0 back inside. */
  function draw(t, up = 1) {
    drawn = [t, up];
    if (!W) return;
    const top = H - W * SLOT_Y;
    const left = (S - W) / 2;
    slices.forEach((slice, i) => {
      const p = sliceAt(i, t);
      slice.style.opacity = t > 0 && up > 0.001 ? 1 : 0;
      slice.style.transform = `translate(${left + SLICES[i].x * W}px, ${top + (SLOT_Y + 0.004 + p.y * up) * W}px) rotate(${p.turn * up}deg)`;
    });
    crumbs.forEach((bit, i) => {
      const p = t > 0 && t < 2.2 ? crumbAt(CRUMBS[i], t) : null;
      bit.style.opacity = p ? p.fade : 0;
      if (p) bit.style.transform = `translate(${left + p.x * W}px, ${top + p.y * W}px) rotate(${p.turn}deg)`;
    });
  }
  return { node, draw };
}

/** The radius that covers the whole box from a point, and the colour that spreads from there. */
function flood(node, x, y, amount) {
  const w = node.clientWidth;
  const h = node.clientHeight;
  const far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
  node.style.clipPath = amount >= 1 ? 'none' : `circle(${amount * far}px at ${x}px ${y}px)`;
}
const spread = (t) => 1 - (1 - clamp(t / 0.85)) ** 3;

// --- The star from the logo: jumps out and turns when something pops ---

function star(place) {
  const node = $('.burst', place);
  let turns = 0;
  const turn = () => node.style.setProperty('--turn', `${++turns * 45}deg`);
  const out = (on) => {
    if (node.classList.contains('out') === on) return;
    node.classList.toggle('out', on);
    if (on) turn();
  };
  return { out, turn };
}

// --- Hero: a dull page, someone points at the toaster, it pops ---

const stage = $('#stage');
const page = $('#page');
const show = $('#show');
const hero = fillToaster($('#hero-toaster'));
const heroSight = watch(page);
const heroStar = star($('#flood'));
let popAt = null; // when the toast jumped, in seconds of the clock; null before
const clock = () => performance.now() / 1000;

function pick() {
  page.classList.add('picked');
}
function popHero() {
  page.classList.add('picked', 'popped');
  heroStar.out(true);
  popAt = clock();
  wake();
}

if (calm.matches) {
  page.classList.add('picked', 'popped');
  heroStar.out(true);
  popAt = clock() - 10;
} else {
  // Starts once the pictures can be shown, so nothing pops in half loaded.
  const ready = Promise.all([$('.flood img', page).decode(), $('.slice img', hero.node).decode(), document.fonts.load('800 40px "Inter Display"')]).catch(() => {});
  Promise.race([ready, new Promise((done) => setTimeout(done, 2500))]).then(() => {
    setTimeout(pick, 550);
    setTimeout(() => popAt === null && popHero(), 1700);
  });
}

$('.hit', hero.node).addEventListener('click', () => {
  if (calm.matches) return;
  // Down for a moment, then up again.
  popAt = null;
  heroStar.out(false);
  hero.node.animate([{ translate: '0 0' }, { translate: '0 1.2%' }, { translate: '0 0' }], { duration: 260, easing: 'ease-out' });
  setTimeout(popHero, 160);
});

// --- The hero shrinks into the window of the film, and the scroll plays the film ---

const film = $('#film');
const frameBox = $('#window');
const words = $$('.word');
const lines = $$('.lines p');
// Where each chapter starts and ends in the film, in seconds.
const CHAPTERS = { wide: [0, 3.0, 6.45, 10.5], tall: [0, 3.0, 6.45, 10.6] };
const heroToasters = $$('.toaster', page);
const leaving = $$('[data-leave]', page);
let target = null; // the film's window inside the stage
let filmTime = 0;
let filmAsked = 0;

function tell(time, marks) {
  words.forEach((word, i) => word.style.setProperty('--fill', part(time, marks[i] + (i ? 0.1 : 0.25), marks[i + 1] - 0.5).toFixed(3)));
  const now = time < marks[1] ? 0 : time < marks[2] ? 1 : 2;
  lines.forEach((line, i) => line.classList.toggle('now', i === now));
}

function measureStage() {
  const s = stage.getBoundingClientRect();
  const f = frameBox.getBoundingClientRect();
  target = { x: f.left - s.left, y: f.top - s.top, w: f.width, h: f.height, sw: s.width, sh: s.height };
  // The toaster's place in the first picture of the film.
  const box = hero.node;
  target.tx = target.x + target.w * 0.448 - box.offsetLeft;
  target.ty = target.y + target.h * 0.3649 - box.offsetTop;
  target.ts = (target.w * 0.5) / box.offsetWidth;
  target.cx = box.offsetLeft + box.offsetWidth * 0.44;
  target.cy = box.offsetTop + box.offsetHeight * 0.5;
}

let heroDone = false;
function moveHero(dt, now) {
  if (!heroSight.on && !(roomy.matches && showSight.on)) return false;
  if (!target) measureStage();
  const t = popAt === null ? -1 : clock() - popAt;
  let out = 0;
  if (roomy.matches) out = clamp(scrollY / (innerHeight * 0.95));

  const up = 1 - ease(part(out, 0.02, 0.42));
  const e = ease(part(out, 0.12, 0.92));
  if (out < 1 || !heroDone) {
    hero.draw(t, up);
    const colour = spread(t) * (1 - ease(part(out, 0.04, 0.62)));
    page.classList.toggle('popped', t > 0 && colour > 0.5);
    flood($('#flood'), target.cx + target.tx * e, target.cy + target.ty * e, colour);
  }
  if (roomy.matches) {
    page.style.setProperty('--tx', `${target.tx * e}px`);
    page.style.setProperty('--ty', `${target.ty * e}px`);
    page.style.setProperty('--ts', lerp(1, target.ts, e));
    page.style.clipPath = e > 0 ? `inset(${target.y * e}px ${(target.sw - target.x - target.w) * e}px ${(target.sh - target.y - target.h) * e}px ${target.x * e}px round ${18 * e}px)` : 'none';
    const gone = 1 - ease(part(out, 0.03, 0.4));
    for (const node of leaving) {
      node.style.opacity = gone;
      node.style.translate = `0 ${(gone - 1) * 70}px`;
    }
    page.style.opacity = 1 - part(out, 0.93, 1);
    page.style.visibility = out >= 1 ? 'hidden' : '';
    page.classList.toggle('away', out > 0.62);
    $('.script').style.opacity = ease(part(out, 0.55, 0.95));
    $('.script').style.translate = `${(1 - ease(part(out, 0.5, 1))) * -60}px 0`;
    scrub(dt);
  }
  heroDone = out >= 1;
  // The slices float while the hero can be seen; the film rests when it has caught up.
  return (heroSight.on && out < 1) || Math.abs(filmAsked - filmTime) > 0.008;
}
const showSight = watch(show);
movers.add(moveHero);

let seekSince = 0;
function scrub(dt) {
  const marks = CHAPTERS.wide;
  const long = show.offsetHeight - innerHeight * 1.95;
  // A short rest at the end, so the last picture can be looked at.
  const run = clamp((scrollY - innerHeight * 0.95) / long) * 3.12;
  const chapter = Math.min(2, Math.floor(run));
  filmAsked = lerp(marks[chapter], marks[chapter + 1], clamp(run - chapter));
  filmTime = lerp(filmTime, filmAsked, 1 - Math.exp(-dt * 9));
  if (Math.abs(filmAsked - filmTime) < 0.008) filmTime = filmAsked;
  tell(filmTime, marks);
  if (film.readyState < 1) return;
  // One seek at a time; if the browser forgets to report the end of one, go on after a moment.
  if (film.seeking && performance.now() - seekSince < 260) return;
  if (Math.abs(film.currentTime - filmTime) > 0.012) {
    seekSince = performance.now();
    film.currentTime = filmTime;
  }
}

film.addEventListener('timeupdate', () => !roomy.matches && tell(film.currentTime, CHAPTERS[film.dataset.cut] ?? CHAPTERS.wide));

/** The film in the right shape: for the scroll as a file in memory, else as a normal video. */
let filmUrl = null;
async function loadFilm() {
  const cut = roomy.matches || innerWidth > 700 ? 'wide' : 'tall';
  if (film.dataset.cut === cut && film.dataset.way === String(roomy.matches)) return;
  film.dataset.cut = cut;
  film.dataset.way = roomy.matches;
  film.poster = cut === 'wide' ? 'media/film.webp' : 'media/film-tall.webp';
  const file = cut === 'wide' ? 'media/film.mp4' : 'media/film-tall.mp4';
  film.loop = !roomy.matches;
  if (!roomy.matches) {
    film.src = file;
    return;
  }
  film.pause();
  // The hero's own pictures and fonts go first.
  if (document.readyState !== 'complete') await new Promise((done) => addEventListener('load', done, { once: true }));
  try {
    filmUrl ??= URL.createObjectURL(await (await fetch(file)).blob());
    if (roomy.matches) film.src = filmUrl;
  } catch {
    film.src = file; // Seeks over the network are slower, but the film is still there.
  }
  film.preload = 'auto';
  film.load();
  // Some browsers show no picture of a video that has never been asked for one.
  film.addEventListener('loadeddata', () => { film.currentTime = Math.max(0.001, filmTime); wake(); }, { once: true });
}

// --- Clips: play in sight, pause out of sight, and can be stopped ---

const clips = [];
function makeClip(holder, name, label, once = false) {
  const video = el('video', { muted: true, playsInline: true, loop: !once, preload: 'none', poster: `media/${name}.webp`, src: `media/${name}.mp4` });
  video.setAttribute('aria-label', label);
  const halt = el('button', { type: 'button', className: 'halt' });
  halt.dataset.ui = '';
  const clip = { holder, video, wanted: !calm.matches, sight: false, active: true, sync() {
    if (clip.sight && clip.active && clip.wanted && !document.hidden) video.play().catch(() => {});
    else video.pause();
    holder.classList.toggle('idle', !clip.wanted);
    halt.replaceChildren(icon(clip.wanted ? 'pause' : 'play'));
    halt.setAttribute('aria-label', clip.wanted ? 'Pause video' : 'Play video');
  } };
  halt.addEventListener('click', () => {
    clip.wanted = !clip.wanted;
    clip.sync();
  });
  holder.append(video, halt);
  new IntersectionObserver(([entry]) => { clip.sight = entry.isIntersecting; clip.sync(); }, { threshold: 0.3 }).observe(holder);
  clips.push(clip);
  clip.sync();
  return clip;
}
for (const holder of $$('.clip[data-clip]')) makeClip(holder, holder.dataset.clip, holder.dataset.label);
document.addEventListener('visibilitychange', () => clips.forEach((clip) => clip.sync()));

// Outside the pinned scene the film is a clip like the others.
const filmClip = { sight: false, wanted: !calm.matches };
const filmHalt = el('button', { type: 'button', className: 'halt' });
filmHalt.dataset.ui = '';
function syncFilm() {
  const alone = !roomy.matches;
  filmHalt.hidden = !alone;
  frameBox.classList.toggle('clip', alone);
  frameBox.classList.toggle('idle', alone && !filmClip.wanted);
  filmHalt.replaceChildren(icon(filmClip.wanted ? 'pause' : 'play'));
  filmHalt.setAttribute('aria-label', filmClip.wanted ? 'Pause video' : 'Play video');
  if (!alone) return;
  if (filmClip.sight && filmClip.wanted && !document.hidden) film.play().catch(() => {});
  else film.pause();
}
filmHalt.addEventListener('click', () => { filmClip.wanted = !filmClip.wanted; syncFilm(); });
frameBox.append(filmHalt);
new IntersectionObserver(([entry]) => { filmClip.sight = entry.isIntersecting; syncFilm(); }, { threshold: 0.3 }).observe(frameBox);
document.addEventListener('visibilitychange', syncFilm);

// --- What happens to "it" next: four clips, one after another ---

const steps = $$('.step');
const screen = $('#screen');
const narrow = matchMedia('(max-width: 900px)');
let stepNow = 0;
const stepClips = steps.map((step, i) => {
  // Wide windows have one screen beside the list; narrow ones a clip under each line.
  const big = el('div', { className: 'clip' });
  screen.append(big);
  const wide = makeClip(big, step.dataset.clip, step.dataset.label, true);
  wide.active = i === 0;
  wide.video.addEventListener('ended', () => chooseStep((i + 1) % steps.length));
  const small = el('div', { className: 'clip' });
  step.append(small);
  let made = false;
  new IntersectionObserver(([entry]) => {
    if (made || !entry.isIntersecting || !narrow.matches) return;
    made = true;
    makeClip(small, step.dataset.clip, step.dataset.label);
  }, { rootMargin: '300px' }).observe(small);
  $('button', step).addEventListener('click', () => chooseStep(i));
  return wide;
});
function chooseStep(index) {
  const stopped = !stepClips[stepNow].wanted;
  stepNow = index;
  steps.forEach((step, i) => {
    const on = i === index;
    step.classList.toggle('now', on);
    $('button', step).setAttribute('aria-expanded', String(on));
    const clip = stepClips[i];
    clip.holder.classList.toggle('now', on);
    clip.active = on;
    clip.wanted = !stopped;
    if (on) clip.video.currentTime = 0;
    clip.sync();
  });
  placeSoon();
  wake();
}
chooseStep(0);
const screenSight = watch(screen);
movers.add(() => {
  if (!screenSight.on || narrow.matches) return false;
  const { video } = stepClips[stepNow];
  steps.forEach((step, i) => step.style.setProperty('--run', i === stepNow ? (video.duration ? video.currentTime / video.duration : 0) : 0));
  return !video.paused;
});
for (const clip of stepClips) clip.video.addEventListener('play', wake);

// --- The heap that sorts itself into the board ---

const TONE = { 'Nora Lind': '#be185d', 'Tom Avery': '#0e7490', 'Emma Lane': '#1f5fe0', You: '#15151c' };
const comments = [
  { id: 9, by: 'Nora Lind', text: 'Can we make it pop?', what: 'Image “Toaster”', section: 'Bread goes in. Morning comes out.', selector: 'img.hero-photo', seen: 'Mac, Chrome, 1440 × 900', status: 'open' },
  { id: 8, by: 'Tom Avery', text: 'It looks weird on my phone.', what: 'Button “Add to basket”', section: 'Bread goes in. Morning comes out.', selector: 'main > .buy', seen: 'iPhone, Safari, 390 × 844', status: 'open' },
  { id: 7, by: 'Nora Lind', text: 'Not this one. The other one.', what: 'Link “Bread bins”', section: 'Header', selector: 'nav > a:nth-of-type(2)', seen: 'Mac, Chrome, 1440 × 900', status: 'open' },
  { id: 6, by: 'Nora Lind', text: 'Too many words?', what: 'Text “A two-slot toaster with one job…”', section: 'Bread goes in. Morning comes out.', selector: 'main > p', seen: 'Mac, Chrome, 1440 × 900', status: 'work' },
  { id: 5, by: 'Emma Lane', text: 'That thing on the right.', what: 'Link “Basket”', section: 'Header', selector: 'nav > a:nth-of-type(4)', seen: 'Windows, Edge, 1920 × 1080', status: 'work' },
  { id: 4, by: 'Tom Avery', text: 'Something feels off.', what: 'Heading “Our story”', section: 'Our story', selector: '#story > h2', seen: 'iPad, Safari, 820 × 1180', status: 'work' },
  { id: 3, by: 'Nora Lind', text: 'Make the logo bigger.', what: 'Image “Crumb”', section: 'Header', selector: 'nav > img', seen: 'Mac, Chrome, 1440 × 900', status: 'done' },
  { id: 2, by: 'Tom Avery', text: 'See my email from Tuesday.', what: 'Text “Free delivery over €50”', section: 'Footer', selector: 'footer > p', seen: 'Windows, Edge, 1920 × 1080', status: 'done' },
  { id: 1, by: 'Emma Lane', text: 'Love it! Don’t touch.', what: 'Heading “Bread goes in…”', section: 'Bread goes in. Morning comes out.', selector: 'main > h1', seen: 'Mac, Safari, 1512 × 860', status: 'done' },
];
let nextId = 10;
const cards = new Map();

function makeCard(comment) {
  const face = el('span', { className: 'face', textContent: comment.by[0] });
  face.style.setProperty('--tone', TONE[comment.by]);
  return el('li', { className: `card${comment.yours ? ' yours' : ''}` }, el('p', { className: 'by' }, face, el('span', { textContent: `${comment.by} #${comment.id}` })), el('p', { className: 'text', textContent: comment.text }), el('p', { className: 'where', textContent: comment.what }));
}

function renderBoard() {
  for (const column of $$('.col')) {
    const mine = comments.filter((comment) => comment.status === column.dataset.col);
    $('.n', column).textContent = mine.length;
    $('ul', column).replaceChildren(...mine.map((comment) => {
      if (!cards.has(comment.id)) cards.set(comment.id, makeCard(comment));
      return cards.get(comment.id);
    }));
  }
  renderBrief();
}

const sort = $('#board');
const sortStage = $('#sort-stage');
const heap = $('#heap');
const [titleA, titleB] = $('.titles').children;
const sortSight = watch(sort);
// Order of falling: long ones first, so that they lie at the bottom.
// Until then they wait above the scene, one over the other, where nobody sees them.
const startY = (i) => -260 - i * 150;
const vague = comments.filter((comment) => !comment.yours).map((comment, i) => {
  const node = el('span', { className: 'vague', textContent: comment.text });
  heap.append(node);
  return { comment, node, x: 0, y: startY(i), angle: 0, body: null };
});
let world = null;
let engine = null;
let box = null;

function loadMatter() {
  return (loadMatter.done ??= new Promise((done, fail) => {
    const script = el('script', { src: 'vendor/matter.min.js' });
    script.onload = () => done(window.Matter);
    script.onerror = fail;
    document.head.append(script);
  }));
}

/** Without physics the bubbles simply lie there, a little crooked. */
function layHeap() {
  const W = heap.clientWidth;
  const H = heap.clientHeight;
  let x = 0;
  let y = H - 8;
  let row = 0;
  vague.forEach((item, i) => {
    const w = item.node.offsetWidth;
    const h = item.node.offsetHeight;
    if (x + w > W - 8) {
      x = (row++ % 2) * 30;
      y -= h + 12;
    }
    Object.assign(item, { x: x + w / 2 + 8, y: y - h / 2, angle: ((i * 37) % 11) - 5 });
    x += w + 10;
    paintVague(item, item.x, item.y, item.angle, 1, 1);
  });
}
function paintVague(item, x, y, angle, scale, opacity) {
  item.node.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${angle}deg) scale(${scale})`;
  item.node.style.opacity = opacity;
}

async function dropHeap() {
  if (world || calm.matches) return;
  world = 'loading';
  let Matter;
  try {
    Matter = await loadMatter();
  } catch {
    world = null;
    dropHeap.failed = true;
    return layHeap();
  }
  const { Engine, Bodies, Body, Composite, Constraint } = Matter;
  engine = Engine.create({ gravity: { y: 1.15 } });
  world = { Matter, walls: [], time: 0 };
  box = { w: 0, h: 0 };
  vague.forEach((item, i) => {
    const w = item.node.offsetWidth;
    const h = item.node.offsetHeight;
    const W = heap.clientWidth;
    item.body = Bodies.rectangle(clamp(W * (0.12 + ((i * 0.37) % 0.78)), w / 2 + 6, W - w / 2 - 6), startY(i), w, h, { chamfer: { radius: h * 0.44 }, restitution: 0.32, friction: 0.35, frictionAir: 0.012, density: 0.0012, angle: ((i % 5) - 2) * 0.22 });
    Composite.add(engine.world, item.body);
  });
  buildWalls();
  // Bubbles can be picked up and thrown with a mouse.
  if (roomy.matches) {
    let grip = null;
    const at = (event) => {
      const r = heap.getBoundingClientRect();
      return { x: event.clientX - r.left, y: event.clientY - r.top };
    };
    heap.addEventListener('pointerdown', (event) => {
      const item = vague.find(({ node }) => node === event.target);
      if (!item || commenting || sorted() > 0) return;
      event.preventDefault();
      const p = at(event);
      const cos = Math.cos(-item.body.angle);
      const sin = Math.sin(-item.body.angle);
      const dx = p.x - item.body.position.x;
      const dy = p.y - item.body.position.y;
      grip = Constraint.create({ pointA: p, bodyB: item.body, pointB: { x: dx * cos - dy * sin, y: dx * sin + dy * cos }, stiffness: 0.12, damping: 0.1, length: 0 });
      Composite.add(engine.world, grip);
      item.node.setPointerCapture(event.pointerId);
      world.time = 0;
      wake();
    });
    heap.addEventListener('pointermove', (event) => {
      if (!grip) return;
      grip.pointA = at(event);
      world.time = 0;
      wake();
    });
    const drop = () => {
      if (grip) Composite.remove(engine.world, grip);
      grip = null;
    };
    heap.addEventListener('pointerup', drop);
    heap.addEventListener('pointercancel', drop);
    heap.addEventListener('lostpointercapture', drop);
  }
  world.Body = Body;
  wake();
}

function buildWalls() {
  const { Bodies, Composite } = world.Matter;
  const w = heap.clientWidth;
  const h = heap.clientHeight;
  if (box.w === w && box.h === h) return;
  Composite.remove(engine.world, world.walls);
  world.walls = [Bodies.rectangle(w / 2, h + 100, w * 3, 200, { isStatic: true, friction: 0.6 }), Bodies.rectangle(-100, h / 2 - 1500, 200, h + 6000, { isStatic: true }), Bodies.rectangle(w + 100, h / 2 - 1500, 200, h + 6000, { isStatic: true })];
  Composite.add(engine.world, world.walls);
  // Nobody is left behind a wall after the window got smaller.
  for (const { body: b } of vague) world.Matter.Body.setPosition(b, { x: clamp(b.position.x, 90, w - 90), y: Math.min(b.position.y, h - 30) });
  Object.assign(box, { w, h });
  world.time = 0;
}

/** How far the heap is on its way to the board, 0 to 1. Only the scroll decides. */
function sorted() {
  if (!roomy.matches) return 0;
  const room = sort.offsetHeight - innerHeight;
  return part((scrollY - sort.offsetTop) / room, 0.26, 0.86);
}

let sortShown = -1;
function moveHeap(dt) {
  if (!sortSight.on) return false;
  const top = heap.getBoundingClientRect().top;
  if (!world && !dropHeap.failed && top < innerHeight * (roomy.matches ? 0.45 : 0.75)) dropHeap();
  let alive = false;
  const k = sorted();
  if (world?.Matter && k < 1) {
    buildWalls();
    world.time += dt;
    // Physics rests a few seconds after the last touch.
    alive = k === 0 && world.time < 7;
    if (alive || k > 0) {
      if (k === 0) for (let i = 0; i < 2; i++) world.Matter.Engine.update(engine, Math.max(4, (dt * 1000) / 2));
      for (const item of vague) Object.assign(item, { x: item.body.position.x, y: item.body.position.y, angle: (item.body.angle * 180) / Math.PI });
    }
  }
  if (roomy.matches) {
    if (k > 0 || sortShown !== k) sortHeap(k);
  } else if (alive) for (const item of vague) paintVague(item, item.x, item.y, item.angle, 1, 1);
  if (roomy.matches && alive) for (const item of vague) paintVague(item, item.x, item.y, item.angle, 1, 1);
  sortShown = k;
  return alive || world === 'loading';
}
movers.add(moveHeap);

function sortHeap(k) {
  const a = ease(part(k, 0.02, 0.2));
  const b = ease(part(k, 0.16, 0.36));
  titleA.style.opacity = 1 - a;
  titleA.style.translate = `0 ${-40 * a}px`;
  titleB.style.opacity = b;
  titleB.style.translate = `0 ${40 * (1 - b)}px`;
  const home = heap.getBoundingClientRect();
  $$('.col').forEach((column, i) => {
    const c = ease(part(k, 0.06 + i * 0.05, 0.36 + i * 0.05));
    column.style.opacity = c;
    column.style.translate = `0 ${60 * (1 - c)}px`;
  });
  vague.forEach((item, i) => {
    const card = cards.get(item.comment.id);
    const r = card.getBoundingClientRect();
    const start = 0.12 + i * 0.045;
    const t = ease(part(k, start, start + 0.42));
    const x = r.left - home.left + r.width / 2;
    const y = r.top - home.top + r.height / 2;
    // A slight arc, so that they do not all slide on rails.
    const lift = Math.sin(Math.PI * t) * 70 * (i % 2 ? 1 : 0.4);
    paintVague(item, lerp(item.x, x, t), lerp(item.y, y, t) - lift, item.angle * (1 - t), lerp(1, 0.82, t), 1 - ease(part(t, 0.8, 0.97)));
    card.style.opacity = ease(part(t, 0.8, 0.97));
  });
}

/** Takes away everything the pinned scenes have written, when the page goes back to plain scrolling. */
function resetScenes() {
  for (const node of [page, $('.script'), ...leaving, titleA, titleB, ...$$('.col'), ...cards.values()]) node.removeAttribute('style');
  for (const word of words) word.style.setProperty('--fill', 1);
  target = null;
  sortShown = -1;
  heroDone = false;
}

function setPinned() {
  root.classList.toggle('pinned', roomy.matches);
  root.classList.toggle('moves', !calm.matches);
  resetScenes();
  measureStage();
  loadFilm();
  syncFilm();
  if (calm.matches) {
    // The end state: everything visible, nothing falls, nothing plays by itself.
    page.classList.add('picked', 'popped');
    popAt = clock() - 10;
    hero.draw(3, 1);
    $('#flood').style.clipPath = 'none';
    lines.forEach((line) => line.classList.add('now'));
    layHeap();
    popFinal();
    for (const clip of [...clips, filmClip]) clip.wanted = false;
    clips.forEach((clip) => clip.sync());
    syncFilm();
  } else tell(film.currentTime || 0, CHAPTERS.wide);
  wake();
}

// --- One comment, taken apart ---

const sheets = $('#sheets');
const sheetSight = watch(sheets);
const wires = $('.wires');
const facts = $$('#facts div');
const wire = facts.map(() => {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  dot.setAttribute('r', 4.5);
  wires.append(path, dot);
  return { path, dot };
});
const lean = { x: 0, y: 0, tx: 0, ty: 0 };
sheets.addEventListener('pointermove', (event) => {
  if (calm.matches || event.pointerType === 'touch') return;
  const r = sheets.getBoundingClientRect();
  lean.tx = ((event.clientX - r.left) / r.width - 0.5) * 10;
  lean.ty = ((event.clientY - r.top) / r.height - 0.5) * -8;
  wake();
});
sheets.addEventListener('pointerleave', () => { lean.tx = lean.ty = 0; wake(); });

movers.add((dt) => {
  if (!sheetSight.on) return false;
  const r = sheets.getBoundingClientRect();
  const open = calm.matches ? 1 : ease(part(innerHeight - r.top, r.height * 0.35, r.height * 0.35 + innerHeight * 0.55));
  const k = 1 - Math.exp(-dt * 7);
  lean.x = lerp(lean.x, lean.tx, k);
  lean.y = lerp(lean.y, lean.ty, k);
  const tilt = $('.tilt');
  tilt.style.setProperty('--open', open.toFixed(4));
  tilt.style.setProperty('--rx', `${lean.x.toFixed(3)}deg`);
  tilt.style.setProperty('--ry', `${lean.y.toFixed(3)}deg`);
  drawWires(r, open);
  return Math.abs(lean.x - lean.tx) + Math.abs(lean.y - lean.ty) > 0.02;
});

/** A thin line from each fact to its sheet. */
function drawWires(home, open) {
  if (narrow.matches) return;
  // Straight lines that turn twice, one inside the other, so that they never cross.
  const right = facts[0].getBoundingClientRect().right - home.left;
  const first = $('.sheet[data-layer="1"] .c').getBoundingClientRect().left - home.left;
  const step = clamp((first - right - 14) / 5, 5, 16);
  facts.forEach((row, i) => {
    const c = $(`.sheet[data-layer="${row.dataset.layer}"] .c`).getBoundingClientRect();
    const to = { x: c.left - home.left, y: c.top - home.top };
    const y = row.getBoundingClientRect().top - home.top + 28;
    wire[i].path.setAttribute('d', `M${right + 10} ${y}H${right + 14 + step * (i + 1)}V${to.y}H${to.x}`);
    wire[i].dot.setAttribute('cx', to.x);
    wire[i].dot.setAttribute('cy', to.y);
    wire[i].path.style.opacity = open * 0.6;
    wire[i].dot.style.opacity = open;
  });
}
// A fact under the pointer leaves only its own sheet bright.
for (const row of facts) {
  const sheet = $(`.sheet[data-layer="${row.dataset.layer}"]`);
  const ask = (on) => {
    sheets.classList.toggle('asked', on);
    sheet.classList.toggle('asked', on);
  };
  row.addEventListener('pointerenter', (event) => event.pointerType === 'mouse' && ask(true));
  row.addEventListener('pointerleave', () => ask(false));
}

// --- The brief: the same kind of text that "Copy for AI" gives in the product ---

function renderBrief() {
  const open = comments.filter((comment) => comment.status === 'open');
  const lines = [
    [el('b', { textContent: '# Website feedback: Crumb' })],
    [''],
  ];
  let nth = 0;
  for (const comment of open) {
    const said = el(comment.yours ? 'mark' : 'span', { className: comment.yours ? '' : 'said-line', textContent: `> ${comment.text}` });
    if (!comment.yours) said.style.setProperty('--i', nth++);
    lines.push(
      [el('b', { textContent: `### #${comment.id}` })],
      [said],
      [`- By: ${comment.by}`],
      [`- Element: ${comment.what}`],
      [`- Section: “${comment.section}”`],
      [`- Selector: ${comment.selector}`],
      [`- Seen on: ${comment.seen}`],
      [''],
    );
  }
  lines.push([el('b', { textContent: '## How to work with these comments' })], ['Decide for each comment: fix it, skip it, or ask.'], ['Change only what the comment asks for.'], ['Do not mark anything as resolved: a person checks each fix.']);
  $('#brief').replaceChildren(...lines.flatMap((line) => [...line, '\n']));
}

// The copies in the video reach the edge of the file at this moment, and leave its lines alone before the loop starts over.
const COPIED = [2.2, 4.1];
const copyClip = $('.ai-clip video');
const aiStar = star($('.ai'));
copyClip.addEventListener('timeupdate', () => {
  const now = copyClip.currentTime;
  const got = !copyClip.paused && now > COPIED[0] && now < COPIED[1];
  if (got && !$('.brief').classList.contains('got')) aiStar.turn();
  $('.brief').classList.toggle('got', got);
});
copyClip.addEventListener('pause', () => $('.brief').classList.remove('got'));

$('#copy-brief').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  try {
    await navigator.clipboard.writeText($('#brief').textContent);
    button.textContent = 'Copied';
    say('Copied');
  } catch {
    // The browser said no: select the text, so that it can be copied by hand.
    getSelection().selectAllChildren($('#brief'));
    button.textContent = 'Press Ctrl+C';
  }
  setTimeout(() => (button.textContent = 'Copy for AI'), 1800);
});

// --- Reviewers: the four words slide together around the phone ---

const people = $('.people');
const peopleSight = watch(people);
const drama = $$('#t-people span');
// The toaster on the phone turns blue at this moment.
const PHONE_POP = 6.1;
const phoneClip = $('.phone video');
const phoneStar = star(people);
phoneClip.addEventListener('timeupdate', () => phoneStar.out(phoneClip.currentTime > PHONE_POP));
movers.add(() => {
  if (!peopleSight.on) return false;
  const r = people.getBoundingClientRect();
  const k = calm.matches || narrow.matches ? 1 : ease(part(innerHeight - r.top, innerHeight * 0.1, innerHeight * 0.95));
  drama.forEach((word, i) => (word.style.transform = k === 1 ? '' : `translateX(${(1 - k) * (i ? 34 : -34)}%)`));
  return false;
});

// --- The last press ---

const final = $('#final');
const last_ = fillToaster($('#final-toaster'));
const finalSight = watch(final);
const finalFlood = $('.flood', final);
const finalStar = star(final);
let finalAt = null;
function popFinal() {
  final.classList.add('popped');
  finalStar.out(true);
  finalAt = calm.matches ? clock() - 10 : clock();
  if (calm.matches) {
    finalFlood.style.clipPath = 'none';
    last_.draw(3, 1);
  }
  wake();
}
movers.add(() => {
  if (!finalSight.on || finalAt === null) return false;
  const t = clock() - finalAt;
  const spot = last_.node;
  const r = spot.getBoundingClientRect();
  const f = final.getBoundingClientRect();
  flood(finalFlood, r.left - f.left + r.width * 0.44, r.top - f.top + r.height * 0.5, spread(t));
  last_.draw(calm.matches ? 3 : t, 1);
  return !calm.matches;
});
$('.hit', last_.node).addEventListener('click', () => {
  if (calm.matches) return;
  finalAt = null;
  finalStar.out(false);
  $('.toaster-spot').animate([{ translate: '0 0' }, { translate: '0 1.2%' }, { translate: '0 0' }], { duration: 260, easing: 'ease-out' });
  setTimeout(popFinal, 150);
});
// It pops by itself for those who do not press.
let finalTimer = 0;
new IntersectionObserver(([entry]) => {
  clearTimeout(finalTimer);
  if (entry.isIntersecting && finalAt === null) finalTimer = setTimeout(() => finalAt === null && popFinal(), 1100);
}, { threshold: 0.6 }).observe($('.toaster-spot'));

// --- Entrances ---

const enter = [['.ai h2', 'rise'], ['.ai-clip', 'wipe'], ['.phone', 'up'], ['.code', 'wipe']];
const entering = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    entry.target.classList.add('seen');
    if (entry.target.id === 't-ai') aiStar.out(true);
    entering.unobserve(entry.target);
  }
}, { rootMargin: '0px 0px -12% 0px' });
for (const [selector, way] of enter) {
  const node = $(selector);
  node.dataset.in = way;
  entering.observe(node);
}

// --- Comment mode on this page ---

const layer = $('#layer');
const outline = $('#outline');

function setMode(on) {
  commenting = on;
  body.classList.toggle('commenting', on);
  $('#launch').setAttribute('aria-checked', String(on));
  outline.hidden = true;
  if (!on) closePopUp();
  say(on ? 'Comments are on. Click anything on this page.' : 'Comments are off.');
}

$('#launch').addEventListener('click', () => setMode(!commenting));
$('[data-try]').addEventListener('click', () => setMode(true));

/** The element a person means: the whole icon or button, not a line inside it. */
const meant = (node) => node.closest('button, a, summary, .vague, .card, svg, .sheet') ?? node;
const clean = (text) => text.replace(/\s+/g, ' ').trim();
const short = (text, max = 48) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const KINDS = { A: 'Link', BUTTON: 'Button', IMG: 'Image', VIDEO: 'Video', P: 'Text', LI: 'List item', SUMMARY: 'Question', PRE: 'Text', DT: 'Text', DD: 'Text', SVG: 'Icon' };

function describe(node) {
  if (node.dataset.name) return node.dataset.name;
  const tag = node.tagName.toUpperCase();
  const kind = KINDS[tag] ?? (/^H\d$/.test(tag) || node.closest('h1, h2, h3') ? 'Heading' : 'Block');
  const text = clean(node.getAttribute('alt') || node.getAttribute('aria-label') || (kind === 'Block' ? '' : node.textContent));
  return text ? `${kind} “${short(text)}”` : kind;
}

function selectorOf(node) {
  if (node.dataset.sel) return node.dataset.sel;
  const parts = [];
  for (let at = node; at && at !== body && parts.length < 3; at = at.parentElement) {
    if (at.id) {
      parts.unshift(`#${at.id}`);
      break;
    }
    const name = at.classList?.[0];
    parts.unshift(at.localName + (name ? `.${name}` : ''));
  }
  return parts.join(' > ');
}

/** Browser and system in plain words. Rough on purpose: the product looks closer. */
function seenOn() {
  const ua = navigator.userAgent;
  const system = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'Linux';
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : 'Safari';
  return `${system}, ${browser}, ${innerWidth} × ${innerHeight}`;
}

function closePopUp() {
  if (!popUp) return;
  popUp.node.remove();
  // A pin without a comment leaves with its form.
  if (!popUp.pin.comment) {
    popUp.pin.node.remove();
    pins.splice(pins.indexOf(popUp.pin), 1);
  }
  popUp = null;
}

/** Pins hold on to their element, so they follow it when the layout or a scene moves it. */
function placePins() {
  for (const pin of pins) {
    const r = pin.target.getBoundingClientRect();
    const style = getComputedStyle(pin.target);
    const visible = pin.target.isConnected && r.width > 0 && style.visibility !== 'hidden' && !(pin.target.closest('.page')?.classList.contains('away'));
    pin.node.style.display = visible ? '' : 'none';
    pin.x = r.left + scrollX + r.width * pin.dx;
    pin.y = r.top + scrollY + r.height * pin.dy;
    pin.node.style.left = `${pin.x}px`;
    pin.node.style.top = `${pin.y}px`;
  }
  if (popUp) placePopUp();
}
movers.add(() => {
  if (pins.length) placePins();
  return false;
});
function placeSoon() {
  setTimeout(() => pins.length && placePins(), 450);
}

function placePopUp() {
  const { node, pin } = popUp;
  const width = node.offsetWidth;
  const edge = 12;
  const maxLeft = root.clientWidth - width - edge;
  // Beside the pin when there is room, else under it.
  const beside = pin.x + 48 <= maxLeft ? pin.x + 48 : pin.x - width - 10;
  const fits = beside >= edge;
  const top = fits ? pin.y - 36 : pin.y + 10;
  // Kept above the bar at the bottom of the window.
  const lowest = scrollY + innerHeight - node.offsetHeight - 88;
  node.style.left = `${fits ? beside : Math.max(edge, Math.min(pin.x, maxLeft))}px`;
  node.style.top = `${Math.max(scrollY + edge, Math.min(top, lowest))}px`;
}

function openPopUp(pin, label, ...children) {
  popUp?.node.remove();
  const close = el('button', { type: 'button', ariaLabel: 'Close' }, icon('close'));
  close.addEventListener('click', closePopUp);
  const node = el('div', { className: 'pop-up' }, el('div', { className: 'pop-top' }, el('span', { textContent: label }), close), ...children);
  node.setAttribute('role', 'dialog');
  node.setAttribute('aria-label', label);
  layer.append(node);
  popUp = { node, pin };
  outline.hidden = true;
  placePopUp();
}

function startComment(node, x, y) {
  closePopUp();
  const r = node.getBoundingClientRect();
  const pin = { target: node, dx: (x - r.left) / r.width, dy: (y - r.top) / r.height, comment: null };
  pin.node = el('button', { type: 'button', className: 'pin', ariaLabel: 'New comment' });
  pin.node.addEventListener('click', () => pin.comment && showComment(pin));
  layer.append(pin.node);
  pins.push(pin);
  placePins();

  const text = el('textarea', { placeholder: 'Can we make it pop?', maxLength: 300 });
  text.setAttribute('aria-label', 'Your comment');
  const form = el('form', { className: 'field' }, text, el('button', { ariaLabel: 'Send' }, icon('up')));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!text.value.trim()) return text.focus();
    send(pin, text.value.trim());
  });
  text.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    form.requestSubmit();
  });
  openPopUp(pin, 'New comment', form);
  text.focus({ preventScroll: true });
}

function send(pin, text) {
  const { target: node } = pin;
  const section = node.closest('section, .page, footer');
  const heading = section && $('h1, h2', section);
  const comment = { id: nextId++, by: 'You', yours: true, text, what: describe(node), section: heading ? clean(heading.textContent) : 'Footer', selector: selectorOf(node), seen: seenOn(), status: 'open' };
  comments.unshift(comment);
  pin.comment = comment;
  pin.node.textContent = 'Y';
  pin.node.setAttribute('aria-label', `Your comment: ${text}`);
  renderBoard();
  showComment(pin);
  burst(pin.node, 7);
  say('Comment added');
}

function showComment(pin) {
  if (popUp && popUp.pin !== pin) closePopUp();
  const { comment } = pin;
  const list = el('dl');
  for (const [name, value] of [['Element', comment.what], ['Section', comment.section], ['Seen on', comment.seen]]) list.append(el('dt', { textContent: name }), el('dd', { textContent: value }));
  const link = (textContent, go) => {
    const a = el('a', { href: '#ai', textContent });
    a.addEventListener('click', (event) => {
      event.preventDefault();
      setMode(false);
      go();
    });
    return a;
  };
  const toBoard = () => scrollTo({ top: roomy.matches ? sort.offsetTop + (sort.offsetHeight - innerHeight) * 0.93 : $('#columns').getBoundingClientRect().top + scrollY - 120 });
  openPopUp(pin, 'You, just now', el('p', { className: 'said', textContent: comment.text }), list, el('div', { className: 'go' }, link('See it on the board', toBoard), link('See it as an AI brief', () => { $('#brief').scrollTop = 0; $('.brief').scrollIntoView({ block: 'center' }); })));
}

addEventListener('pointermove', (event) => {
  if (!commenting || popUp || event.pointerType === 'touch') return;
  const node = event.target instanceof Element ? event.target : null;
  if (!node || node.closest('[data-ui]') || node === root || node === body) return void (outline.hidden = true);
  const r = meant(node).getBoundingClientRect();
  outline.hidden = false;
  Object.assign(outline.style, { left: `${r.left + scrollX}px`, top: `${r.top + scrollY}px`, width: `${r.width}px`, height: `${r.height}px` });
});
root.addEventListener('pointerleave', () => (outline.hidden = true));

// Before anything else on the page: in Comment mode a click never follows a link.
addEventListener('click', (event) => {
  if (!commenting || !(event.target instanceof Element) || event.target.closest('[data-ui]')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.target === root || event.target === body) return;
  const node = meant(event.target);
  const r = node.getBoundingClientRect();
  // From the keyboard there is no pointer: the pin goes to the element's top right corner.
  const byKey = event.detail === 0;
  startComment(node, byKey ? r.right - 8 : event.clientX, byKey ? r.top + 8 : event.clientY);
}, true);

addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (popUp) closePopUp();
  else if (commenting) setMode(false);
});

/** A few stars fly out of an element. */
function burst(from, count = 12) {
  if (calm.matches) return;
  const r = from.getBoundingClientRect();
  for (let i = 0; i < count; i++) {
    const star = icon('star');
    star.classList.add('spark');
    star.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;fill:${['#ffffff', '#1f5fe0', '#ffd449'][i % 3]}`;
    body.append(star);
    const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
    const far = 100 + Math.random() * 70;
    const end = `translate(${Math.cos(angle) * far}px, ${Math.sin(angle) * far * 0.8}px)`;
    star.animate([{ transform: 'scale(0.4)', opacity: 1 }, { transform: `${end} rotate(160deg) scale(1)`, opacity: 1, offset: 0.7 }, { transform: `${end} rotate(200deg) scale(0.6)`, opacity: 0 }], { duration: 750 + Math.random() * 250, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }).finished.finally(() => star.remove());
  }
}

// The button for comments waits until the hero and the film are over.
new IntersectionObserver(([entry]) => body.classList.toggle('past', !entry.isIntersecting), { rootMargin: '-50% 0px 0px' }).observe(show);

// The film starts at its own place in the scroll, not at the top of the page.
for (const link of $$('a[href="#how"]')) {
  link.addEventListener('click', (event) => {
    if (!roomy.matches) return;
    event.preventDefault();
    scrollTo({ top: innerHeight * 1.0 });
  });
}

renderBoard();
setPinned();
roomy.addEventListener('change', setPinned);
calm.addEventListener('change', () => {
  for (const clip of [...clips, filmClip]) clip.wanted = !calm.matches;
  clips.forEach((clip) => clip.sync());
  if (!calm.matches) lines.forEach((line, i) => line.classList.toggle('now', i === 0));
  setPinned();
});
const again = () => {
  target = null;
  if (calm.matches) layHeap();
  loadFilm();
  placeSoon();
  wake();
};
addEventListener('resize', again);
new ResizeObserver(() => pins.length && placePins()).observe(body);
document.fonts?.ready.then(again);
