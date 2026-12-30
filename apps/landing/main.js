// The landing page's behaviour: a small, honest copy of the product that works on this very
// page. Comments live in memory only: nothing is sent or stored, a reload clears them.
(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const body = document.body;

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

  // --- Comments: one list feeds the pins, the board and the brief for the AI ---

  const comments = [
    { id: 4, by: 'Nora Lind', text: 'The button touches the text on my phone.', what: 'Button “See the houses”', section: 'Quiet houses for loud places', seen: 'iPhone, Safari, 390 × 844', page: 'home', status: 'open' },
    { id: 3, by: 'Jana Weber', text: 'Love this photo!', what: 'Image “House in the forest”', section: 'Quiet houses for loud places', seen: 'Mac, Chrome, 1440 × 900', page: 'home', status: 'open' },
    { id: 2, by: 'Martin Joy', text: 'Can we make this shorter?', what: 'Heading “Quiet houses for loud places”', section: 'Quiet houses for loud places', seen: 'Mac, Chrome, 1440 × 900', page: 'home', status: 'work' },
    { id: 1, by: 'Martin Joy', text: 'Make the logo bigger.', what: 'Image “Halden Architects”', section: 'Header', seen: 'Windows, Edge, 1920 × 1080', page: 'home', status: 'done' },
  ];
  let nextId = 5;

  const NEXT = {
    open: { to: 'work', label: 'Start work' },
    work: { to: 'done', label: 'Resolve' },
    done: { to: 'open', label: 'Reopen' },
  };
  const COLUMN_NAMES = { open: 'Open', work: 'In work', done: 'Resolved' };
  const cards = new Map();

  function makeCard(comment) {
    const button = el('button', { type: 'button' });
    button.addEventListener('click', () => {
      comment.status = NEXT[comment.status].to;
      // The newest move goes on top of its column.
      comments.splice(comments.indexOf(comment), 1);
      comments.unshift(comment);
      renderBoard(true);
      button.focus({ preventScroll: true });
      say(`“${comment.text}” is now in ${COLUMN_NAMES[comment.status]}`);
      if (comment.status === 'done') burst(button, 7);
    });
    const card = el(
      'li',
      { className: `card${comment.yours ? ' yours' : ''}` },
      el('p', { className: 'by' }, el('span', { className: 'face', textContent: comment.by[0] }), el('b', { textContent: comment.by }), el('span', { textContent: `#${comment.id}` })),
      el('p', { className: 'text', textContent: comment.text }),
      el('p', { className: 'where', textContent: comment.what }),
      button,
    );
    return { card, button };
  }

  function renderBoard(animate = false) {
    // Where the cards were, to slide them to where they go.
    const before = new Map([...cards].map(([id, { card }]) => [id, card.getBoundingClientRect()]));
    for (const column of document.querySelectorAll('.col')) {
      const status = column.dataset.col;
      const mine = comments.filter((comment) => comment.status === status);
      const nodes = mine.map((comment) => {
        if (!cards.has(comment.id)) cards.set(comment.id, makeCard(comment));
        const { card, button } = cards.get(comment.id);
        button.textContent = NEXT[status].label;
        button.setAttribute('aria-label', `${NEXT[status].label}: ${comment.text}`);
        return card;
      });
      $('.n', column).textContent = mine.length;
      $('ul', column).replaceChildren(...(nodes.length ? nodes : [el('li', { className: 'none', textContent: 'Nothing here' })]));
    }
    if (animate && !calm.matches) {
      for (const [id, { card }] of cards) {
        const from = before.get(id);
        if (!from) continue;
        const to = card.getBoundingClientRect();
        const x = from.left - to.left;
        const y = from.top - to.top;
        if (x || y) card.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
      }
    }
    renderBrief();
    placePins();
  }

  // --- The brief: the same kind of text that "Copy for AI" gives in the product ---

  function renderBrief() {
    const open = comments.filter((comment) => comment.status === 'open');
    const lines = [
      [el('b', { textContent: '# Website feedback' })],
      [`Open comments: ${open.length}`],
      [''],
      ['1. Decide for each comment: fix it, skip it (praise, a note), or ask when something is unclear.'],
      ['2. Find the element by its text and section first.'],
      ['3. Change only what the comment asks for.'],
      ['4. Do not mark anything as resolved: a person checks each fix.'],
    ];
    for (const comment of open) {
      lines.push(
        [''],
        [el('b', { textContent: `### #${comment.id}` })],
        [el('q', { textContent: `> ${comment.text}` })],
        [`- By: ${comment.by}`],
        [`- Element: ${comment.what}`],
        [`- Section: ${comment.section}`],
        ...(comment.selector ? [[`- Selector: ${comment.selector}`]] : []),
        [`- Seen on: ${comment.seen}`],
      );
    }
    $('#brief').replaceChildren(...lines.flatMap((line) => [...line, '\n']));
  }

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

  // --- Comment mode on this page ---

  const layer = $('#layer');
  const outline = $('#outline');
  const pins = [];
  let popUp = null;
  let commenting = false;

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
  function meant(node) {
    return node.closest('button, a, summary, .bubble, svg') ?? node;
  }

  const clean = (text) => text.replace(/\s+/g, ' ').trim();
  const short = (text, max = 48) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

  const KINDS = { A: 'Link', BUTTON: 'Button', IMG: 'Image', VIDEO: 'Video', P: 'Text', LI: 'List item', SUMMARY: 'Question', PRE: 'Text', DT: 'Text', DD: 'Text', SVG: 'Icon' };

  function describe(target) {
    const tag = target.tagName.toUpperCase();
    const kind = KINDS[tag] ?? (/^H\d$/.test(tag) || target.closest('h1, h2, h3') ? 'Heading' : 'Block');
    const text = clean(target.getAttribute('alt') || target.getAttribute('aria-label') || (kind === 'Block' ? '' : target.textContent));
    return text ? `${kind} “${short(text)}”` : kind;
  }

  function selectorOf(target) {
    const parts = [];
    for (let node = target; node && node !== body && parts.length < 3; node = node.parentElement) {
      if (node.id) {
        parts.unshift(`#${node.id}`);
        break;
      }
      const name = node.classList?.[0];
      parts.unshift(node.localName + (name ? `.${name}` : ''));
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
    if (!popUp.pin.comment) removePin(popUp.pin);
    popUp = null;
  }

  function removePin(pin) {
    pin.node.remove();
    pins.splice(pins.indexOf(pin), 1);
  }

  /** Pins hold on to their element, so they follow it when the layout changes. */
  function placePins() {
    for (const pin of pins) {
      const box = pin.target.getBoundingClientRect();
      const visible = pin.target.isConnected && box.width > 0;
      pin.node.hidden = !visible;
      pin.node.style.display = visible ? '' : 'none';
      pin.x = box.left + scrollX + box.width * pin.dx;
      pin.y = box.top + scrollY + box.height * pin.dy;
      pin.node.style.left = `${pin.x}px`;
      pin.node.style.top = `${pin.y}px`;
    }
    if (popUp) placePopUp();
  }

  function placePopUp() {
    const { node, pin } = popUp;
    const width = node.offsetWidth;
    const edge = 12;
    const maxLeft = document.documentElement.clientWidth - width - edge;
    // Beside the pin when there is room, else under it.
    const beside = pin.x + 40 <= maxLeft ? pin.x + 40 : pin.x - width - 10;
    const fits = beside >= edge;
    const top = fits ? pin.y - 30 : pin.y + 10;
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
    return node;
  }

  function startComment(target, x, y) {
    closePopUp();
    const box = target.getBoundingClientRect();
    const pin = { target, dx: (x - box.left) / box.width, dy: (y - box.top) / box.height, comment: null };
    pin.node = el('button', { type: 'button', className: 'pin', ariaLabel: 'New comment' });
    pin.node.addEventListener('click', () => pin.comment && showComment(pin));
    layer.append(pin.node);
    pins.push(pin);
    placePins();

    const text = el('textarea', { placeholder: 'Make it pop?', maxLength: 300 });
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
    const { target } = pin;
    const section = target.closest('section, .hero, footer');
    const heading = section && $('h1, h2', section);
    const comment = {
      id: nextId++,
      by: 'You',
      yours: true,
      text,
      what: describe(target),
      section: heading ? clean(heading.textContent) : 'Footer',
      selector: selectorOf(target),
      seen: seenOn(),
      page: 'home',
      status: 'open',
    };
    comments.unshift(comment);
    pin.comment = comment;
    pin.node.textContent = 'Y';
    pin.node.setAttribute('aria-label', `Your comment: ${text}`);
    renderBoard();
    showComment(pin);
    burst(pin.node, 6);
    say('Comment added');
  }

  function showComment(pin) {
    if (popUp && popUp.pin !== pin) closePopUp();
    const { comment } = pin;
    const facts = el('dl');
    for (const [name, value] of [['Element', comment.what], ['Section', comment.section], ['Seen on', comment.seen]]) {
      facts.append(el('dt', { textContent: name }), el('dd', { textContent: value }));
    }
    const link = (href, textContent) => {
      const a = el('a', { href, textContent });
      a.addEventListener('click', () => setMode(false));
      return a;
    };
    openPopUp(
      pin,
      'You, just now',
      el('p', { className: 'said', textContent: comment.text }),
      el('div', { className: 'got' }, el('p', { textContent: 'You wrote one line. Your team also gets:' }), facts),
      el('div', { className: 'next' }, link('#board', 'See it on the board'), link('#ai', 'See it as an AI brief')),
    );
  }

  addEventListener('pointermove', (event) => {
    if (!commenting || popUp || event.pointerType === 'touch') return;
    const node = event.target instanceof Element ? event.target : null;
    if (!node || node.closest('[data-ui]') || node === document.documentElement || node === body) return void (outline.hidden = true);
    const box = meant(node).getBoundingClientRect();
    outline.hidden = false;
    Object.assign(outline.style, { left: `${box.left + scrollX}px`, top: `${box.top + scrollY}px`, width: `${box.width}px`, height: `${box.height}px` });
  });
  document.documentElement.addEventListener('pointerleave', () => (outline.hidden = true));

  // Before anything else on the page: in Comment mode a click never follows a link.
  addEventListener(
    'click',
    (event) => {
      if (!commenting || !(event.target instanceof Element) || event.target.closest('[data-ui]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.target === document.documentElement || event.target === body) return;
      const target = meant(event.target);
      const box = target.getBoundingClientRect();
      // From the keyboard there is no pointer: the pin goes to the element's top right corner.
      const byKey = event.detail === 0;
      startComment(target, byKey ? box.right - 8 : event.clientX, byKey ? box.top + 8 : event.clientY);
    },
    true,
  );

  addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (popUp) closePopUp();
      else if (commenting) setMode(false);
    }
  });

  new ResizeObserver(placePins).observe(body);
  addEventListener('resize', placePins);
  document.fonts?.ready.then(placePins);

  // --- The two bubbles in the hero do what they ask for ---

  /** A few stars fly out of an element. */
  function burst(from, count = 12, reach = 150) {
    if (calm.matches) return;
    const box = from.getBoundingClientRect();
    for (let i = 0; i < count; i++) {
      const star = icon('star');
      star.classList.add('spark');
      star.style.left = `${box.left + box.width / 2}px`;
      star.style.top = `${box.top + box.height / 2}px`;
      star.style.fill = ['#ffffff', '#1f5fe0', '#ffd449'][i % 3];
      body.append(star);
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const far = reach * (0.7 + Math.random() * 0.6) + box.width / 3;
      const end = `translate(${Math.cos(angle) * far}px, ${Math.sin(angle) * far * 0.7}px)`;
      star
        .animate([{ transform: 'scale(0.4)', opacity: 1 }, { transform: `${end} rotate(160deg) scale(1)`, opacity: 1, offset: 0.7 }, { transform: `${end} rotate(200deg) scale(0.6)`, opacity: 0 }], { duration: 750 + Math.random() * 250, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' })
        .finished.finally(() => star.remove());
    }
  }

  const logo = $('#logo');
  const logoSteps = [
    { size: 1, text: 'Make the logo bigger.' },
    { size: 1.4, text: 'Bigger.' },
    { size: 2, text: 'A bit more?' },
    { size: 2.8, text: 'OK, maybe too big.' },
  ];
  let step = 0;
  $('#say-logo').addEventListener('click', (event) => {
    step = (step + 1) % logoSteps.length;
    logo.style.transform = `scale(${logoSteps[step].size})`;
    $('.descriptor').style.opacity = step ? 0 : '';
    $('span', event.currentTarget).textContent = logoSteps[step].text;
  });

  $('#say-pop').addEventListener('click', (event) => {
    burst(event.currentTarget, 16, 260);
    if (calm.matches) return;
    $('#headline').animate([{ transform: 'none' }, { transform: 'scale(1.06) rotate(-1.5deg)', offset: 0.35 }, { transform: 'scale(0.99)', offset: 0.7 }, { transform: 'none' }], { duration: 650, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
  });

  // --- What people say and what arrives ---

  const REPORTS = [
    { element: 'Button “See the houses”', section: 'Quiet houses for loud places', seen: 'iPhone, Safari, 390 × 844', files: 'Screenshot' },
    { element: 'Heading “Quiet houses for loud places”', section: 'Quiet houses for loud places', seen: 'Mac, Chrome, 1440 × 900', files: 'Screenshot' },
    { element: 'Image “House in the forest”', section: 'Quiet houses for loud places', seen: 'Windows, Edge, 1920 × 1080', files: 'Screenshot, new-photo.jpg' },
    { element: 'Button “See the houses”', section: 'Quiet houses for loud places', seen: 'Mac, Safari, 1512 × 860', files: 'Screenshot' },
  ];
  const tabs = [...document.querySelectorAll('[role="tab"]')];

  // The frame and the pin sit on the real element of the little site, at any size.
  const site = $('.site');
  const TARGETS = ['.site-b', '.site-h', 'img', '.site-b'];
  function markSite() {
    const index = Number($('.shot').dataset.view);
    const target = $(TARGETS[index], site);
    const whole = index === 2;
    const pad = whole ? 0 : 5;
    const box = { left: target.offsetLeft - pad, top: target.offsetTop - pad, width: target.offsetWidth + 2 * pad, height: target.offsetHeight + 2 * pad };
    for (const [name, value] of Object.entries(box)) $('.mark', site).style[name] = `${value}px`;
    const pin = $('.site-pin', site);
    pin.style.left = `${whole ? box.width * 0.72 : box.left + box.width - 6}px`;
    pin.style.top = `${whole ? box.height * 0.6 : box.top + 8}px`;
  }
  new ResizeObserver(markSite).observe(site);
  document.fonts?.ready.then(markSite);

  function choose(index) {
    // Between views of one size the frame slides; while the site itself resizes it just follows.
    site.classList.toggle('moving', index !== 0 && $('.shot').dataset.view !== '0');
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
    });
    $('.shot').dataset.view = index;
    markSite();
    $('#report').setAttribute('aria-labelledby', tabs[index].id);
    for (const dd of document.querySelectorAll('[data-f]')) dd.textContent = REPORTS[index][dd.dataset.f];
  }
  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => choose(index));
    tab.addEventListener('keydown', (event) => {
      const move = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
      if (!move) return;
      event.preventDefault();
      const next = (index + move + tabs.length) % tabs.length;
      choose(next);
      tabs[next].focus();
    });
  });

  // --- The film: plays while it is in sight, and lights up the step it shows ---

  const film = $('#film');
  const toggle = $('#film-toggle');
  const steps = [...document.querySelectorAll('#steps li')];
  let stopped = calm.matches;

  const showState = () => (toggle.textContent = film.paused ? 'Play video' : 'Pause video');
  film.addEventListener('play', showState);
  film.addEventListener('pause', showState);
  film.addEventListener('timeupdate', () => {
    const now = film.currentTime < 3.4 ? 0 : film.currentTime < 5 ? 1 : 2;
    steps.forEach((item, i) => item.classList.toggle('now', i === now));
  });
  toggle.addEventListener('click', () => {
    stopped = !film.paused;
    if (stopped) film.pause();
    else film.play().catch(showState);
  });
  calm.addEventListener('change', () => {
    stopped = calm.matches;
    if (stopped) film.pause();
  });
  new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting && !stopped) film.play().catch(showState);
      else film.pause();
    },
    { threshold: 0.35 },
  ).observe(film);

  // --- The button at the bottom takes less room once the hero is gone ---

  new IntersectionObserver(([entry]) => body.classList.toggle('past', !entry.isIntersecting), { rootMargin: '-40% 0px 0px' }).observe($('.hero'));

  renderBoard();
})();
