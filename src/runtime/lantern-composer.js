// An inset painting and a separate, click-through parade along the rim.
// Keep the legacy CDP API for replacing and removing earlier skins.
(function (root) {
  'use strict';

  const STYLE_ID = 'ag-cny27-voxel-css';
  const OWNED_ATTR = 'data-ag-cny27-owned';

  function detectLightTheme(doc) {
    try {
      const html = doc.documentElement;
      const body = doc.body;
      if (!html) return false;
      const explicit = html.getAttribute('data-ag-cs-theme') || html.getAttribute('data-theme') || '';
      if (explicit === 'light') return true;
      if (explicit === 'dark') return false;
      // Antigravity keeps the selected theme in body classes (theme-light /
      // theme-dark). Read it before any computed color: full-UI paints the
      // body itself, so its background can no longer reveal the host theme.
      const classSets = [html.classList, body?.classList].filter(Boolean);
      if (classSets.some((list) => list.contains('light') || list.contains('vscode-light') || list.contains('theme-light'))) return true;
      if (classSets.some((list) => list.contains('dark') || list.contains('vscode-dark') || list.contains('theme-dark'))) return false;
      const inlineScheme = String(html.style?.colorScheme || '').toLowerCase();
      const scheme = inlineScheme || String(getComputedStyle(html).colorScheme || '').toLowerCase();
      if (/\blight\b/.test(scheme) && !/\bdark\b/.test(scheme)) return true;
      if (/\bdark\b/.test(scheme) && !/\blight\b/.test(scheme)) return false;
      const bg = getComputedStyle(body || html).backgroundColor || '';
      const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (m) {
        const lum = (Number(m[1]) * 0.299 + Number(m[2]) * 0.587 + Number(m[3]) * 0.114) / 255;
        return lum > 0.55;
      }
    } catch {}
    return false;
  }

  function findComposerCard(doc) {
    const selectors = [
      '[data-testid="agent-input-box"] .surface-composer-card',
      '.surface-composer .surface-composer-card',
      '.surface-composer-card',
      '[data-testid="agent-input-box"]',
      '#antigravity\\.agentSidePanelInputBox',
    ];
    for (const sel of selectors) {
      try {
        const list = doc.querySelectorAll(sel);
        for (const el of list) {
          const r = el.getBoundingClientRect();
          if (r && r.width >= 220 && r.height >= 40) return el;
        }
      } catch {}
    }
    return null;
  }

  const FOOTER = '.agy-composer-footer, [data-testid="composer-footer"]';
  const EDITOR = '[contenteditable="true"], textarea, [role="textbox"]';
  const STOP = '[data-testid="input-cancel-button"], [data-testid="stop-generation-button"], ' +
    'button[aria-label*="stop generation" i], button[aria-label*="stop generating" i], ' +
    'button[aria-label*="停止生成"]';
  const SEND = '[data-testid="send-button"], [data-testid="input-send-button"]';

  function conversationOf(card) {
    // The sidebar also contains data-cascade-id entries. Only take the owner.
    return card?.closest('[data-cascade-id]')?.dataset.cascadeId ||
      document.location.pathname.match(/\b[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}\b/i)?.[0] || '';
  }

  function dashboardLevel(panel) {
    const chip = (panel?.shadowRoot || panel)?.querySelector(
      '[aria-label="Context window"], [aria-label="上下文窗口"], .context-label'
    );
    const title = chip?.closest('[title]')?.title || '';
    const number = title.match(/(?:Ctx|Context|上下文)\s*([0-9.]+)\s*%/i) ||
      chip?.querySelector('.context-label')?.textContent.match(/([0-9.]+)\s*%/) ||
      chip?.textContent.match(/^\s*([0-9.]+)\s*%/);
    if (!number || Number(number[1]) > 100) return null;
    const capacity = title.match(/\/\s*([\d.,]+\s*[km]?)/i)?.[1] || '';
    return { pct: Number(number[1]), capacity };
  }

  const spriteCache = new WeakMap();
  function getSprites(doc) {
    let set = spriteCache.get(doc);
    if (set) return set;
    const radial = (size, stops) => {
      const c = doc.createElement('canvas');
      c.width = c.height = size;
      const ctx = c.getContext('2d');
      if (ctx) {
        const r = size / 2;
        const grad = ctx.createRadialGradient(r, r, 0, r, r, r);
        for (const [o, col] of stops) grad.addColorStop(o, col);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
      }
      return c;
    };
    set = {
      warm: radial(64, [[0, 'rgba(255,237,148,1)'], [.37, 'rgba(255,139,38,.57)'], [1, 'rgba(255,96,6,0)']]),
      steam: radial(32, [[0, 'rgba(255,239,202,1)'], [1, 'rgba(253,227,190,0)']]),
      orange: radial(64, [[0, 'rgba(255,119,12,1)'], [1, 'rgba(255,119,12,0)']]),
      fire: radial(64, [[0, 'rgba(255,134,30,1)'], [1, 'rgba(255,122,22,0)']]),
      gold: radial(48, [[0, 'rgba(255,244,157,1)'], [.45, 'rgba(255,191,40,.62)'], [1, 'rgba(255,191,40,0)']]),
    };
    spriteCache.set(doc, set);
    return set;
  }

  function blit(ctx, sprite, x, y, r, alpha = 1) {
    if (r <= 0 || alpha <= 0) return;
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = prev * alpha;
    ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = prev;
  }

  function blitOval(ctx, sprite, x, y, rx, ry, alpha = 1) {
    if (rx <= 0 || ry <= 0 || alpha <= 0) return;
    const prev = ctx.globalAlpha;
    ctx.globalAlpha = prev * alpha;
    ctx.drawImage(sprite, x - rx, y - ry, rx * 2, ry * 2);
    ctx.globalAlpha = prev;
  }

  // Orthographic parts from art/garland.py. Only the articulated braid moves.
  // This shares the market's clock and does no extra painting when settled.
  function createGarland(canvas, motion, config, sprites) {
    const pen = canvas.getContext('2d');
    const sheet = new Image();
    const anchor = 35, top = 31, pitch = 4.18;
    const clamp = x => Math.max(0, Math.min(x, 1));
    canvas.width = 192;
    canvas.height = 402;
    pen?.scale(3, 3);
    let ready = false, room = false, visible = false, dirty = true;
    let shown = 0, target = 0, start = 0, age = 0, duration = 0;
    let burning = false, wind = 0, light = 0;
    const flecks = [];

    function place(available, clipped) {
      // When the right margin vanishes, remove the box immediately so a
      // fading strand cannot create horizontal overflow during a resize.
      if (clipped !== undefined) canvas.toggleAttribute('data-clipped', clipped);
      room = available;
      const next = ready && room && config.contextMeterEnabled !== false;
      if (next === visible) return;
      visible = next;
      canvas.toggleAttribute('data-visible', visible);
      settle();
      if (visible) draw(0);
    }
    sheet.onload = () => {
      ready = Boolean(pen);
      place(room);
    };
    sheet.src = '/src/runtime/garland.webp';

    function settle() {
      duration = 0;
      burning = false;
      shown = target;
      flecks.length = 0;
      dirty = true;
      canvas.dataset.action = 'still';
    }

    function update(pct, reset, compressed) {
      const next = pct / 5;
      place(room);
      if (!reset && next === target) return;
      target = next;
      canvas.dataset.pct = String(pct);
      canvas.dataset.whole = String(Math.floor(target));
      if (!visible || reset || motion.matches || document.hidden || target === shown) {
        settle();
        draw(0);
        return;
      }
      start = shown;
      age = 0;
      burning = compressed && target < start && config.fireworksEnabled !== false;
      duration = burning ? Math.min(1.35, .42 + (start - target) * .053) :
        Math.min(.72, .22 + Math.abs(start - target) * .08);
      canvas.dataset.action = burning ? 'compact' : target > start ? 'grow' : 'adjust';
      dirty = true;
    }

    function pieces(index) {
      const side = index % 2 ? 1 : -1;
      const x = anchor + side * 6, y = top + pitch * index + 4;
      for (let i = 0; i < 12; i++) {
        flecks.push({
          x, y, vx: side * Math.random() * 36 + Math.random() * 16 - 8,
          vy: -8 - Math.random() * 46, age: 0, life: .28 + Math.random() * .44,
          spin: Math.random() * 18 + 5, paper: i % 3 === 0
        });
      }
    }
    function stroke(x, y, x1, y1, w, color) {
      pen.beginPath();
      pen.moveTo(x, y);
      pen.lineTo(x1, y1);
      pen.lineWidth = w;
      pen.strokeStyle = color;
      pen.stroke();
    }
    function debris(dt) {
      for (let j = flecks.length - 1; j >= 0; j--) {
        const f = flecks[j];
        f.age += dt;
        if (f.age >= f.life) {
          flecks[j] = flecks[flecks.length - 1];
          flecks.pop();
          continue;
        }
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.vy += 175 * dt;
        const a = clamp((f.life - f.age) * 5);
        if (f.paper) {
          pen.save();
          pen.globalAlpha = a;
          pen.translate(f.x, f.y);
          const ang = f.spin * f.age;
          pen.rotate(ang);
          const ca = Math.cos(ang);
          pen.fillStyle = ca > 0 ? '#d63911' : '#ff9254';
          pen.fillRect(-1, -1.8, ca * 2, 3.6);
          pen.restore();
        } else {
          pen.globalAlpha = a;
          blit(pen, sprites.orange, f.x, f.y, 3, 1);
          stroke(f.x, f.y, f.x - f.vx * .035, f.y - f.vy * .035, .98, '#ffda75');
          pen.globalAlpha = 1;
        }
      }
    }

    function draw(dt, intensity = light) {
      if (light !== intensity) {
        light = intensity;
        dirty = true;
      }
      if (!visible) return;
      if (motion.matches) settle();
      const thinking = light > 0 && !motion.matches;
      if (!dirty && !duration && !thinking && !flecks.length) return;
      wind += dt;
      let swing = thinking ? light * 1.6 * Math.sin(wind * 4.2) : 0;
      if (duration) {
        age += dt;
        const t = clamp(age / duration);
        const old = shown;
        const progress = burning ? t * (1.35 - .35 * t) : 1 - (1 - t) ** 3;
        shown = t === 1 ? target : start + (target - start) * progress;
        swing += Math.sin(t * Math.PI * 2) * (1 - t) * 3.8;
        if (burning && config.sparksEnabled !== false) {
          for (let i = Math.ceil(old) - 1; i >= Math.ceil(shown); i--) pieces(i);
        }
        if (t === 1) {
          duration = 0;
          burning = false;
          canvas.dataset.action = 'still';
        }
      }
      pen.clearRect(0, 0, 64, 134);
      pen.lineCap = 'round';
      pen.drawImage(sheet, 0, 0, 44*8, 24*8, 0, 9, 44, 24);
      const xAt = y => anchor + swing * (y - top) / 85;
      const end = top + shown * pitch;
      const tip = xAt(end);
      stroke(anchor, top, tip, end + 4, 2.1, '#801607');
      stroke(anchor - .3, top, tip - .3, end + 4, .86, '#ef6629');
      if (target >= 16) blit(pen, sprites.orange, tip, end + 7, 10, .73);
      pen.drawImage(sheet, 92*8, 0, 20*8, 20*8, tip - 10, end + 2, 20, 20);
      for (let i = Math.ceil(shown) - 1; i >= 0; i--) {
        const y = top + pitch * i;
        const portion = clamp(shown - i);
        const right = i % 2;
        pen.save();
        pen.translate(xAt(y), y);
        pen.rotate(-swing / 85);
        pen.globalAlpha = Math.sqrt(portion);
        pen.drawImage(sheet, (right ? 68 : 48)*8, (i & 2 ? 20 : 0)*8, 160, 160,
          right ? -4 : -16, -4, 20, 20);
        pen.restore();
      }
      if (burning) {
        blit(pen, sprites.orange, tip, end + 4, 15, 1);
        blit(pen, sprites.gold, tip, end + 4, 7, 1);
      } else if (thinking) {
        const u = (wind * .85) % 1;
        const y = top - 5 + u * (end - top + 11);
        const a = light * Math.min(1, u*7, (1-u)*7);
        blit(pen, sprites.orange, xAt(y), y, 11, a * .96);
        blit(pen, sprites.gold, xAt(y), y, 4.5, a);
      }
      debris(dt);
      dirty = false;
    }
    return {
      draw, place, update, settle,
      destroy() { sheet.onload = null; flecks.length = 0; }
    };
  }

  // The rear street keeps its own time on the shared animation clock. A
  // customer can finish an errand while the main lantern bearer is at rest.
  function createBazaar(canvas, walkers, glow, repaint, sprites) {
    const stalls = new Image(), vendors = new Image(), shoppers = new Image();
    let seconds = 0, bustle = 0, energy = 0, busyFor = 0, span = 0, booths = [], scale = 1;
    const clamp = v => Math.max(0, Math.min(1, v));
    const smooth = v => clamp(v)**2 * (3-2*clamp(v));
    const people = [
      // The basket carrier browses the flowers. The child runs to the candy cart.
      { image: shoppers, row: 0, size: .82, speed: 10, x: .34, way: [.72,.88,.39,.12], y: 51.1 },
      { image: shoppers, row: 3, size: .61, speed: 13, x: .66, way: [.56,.29,.7,.89], y: 53 },
      // Stagger arrivals so a short pulse of activity doesn't flash a crowd.
      { image: walkers, row: 6, size: .79, speed: 14, x: 0, way: [.33,.135], home: 0, delay: .24, y: 52.1 },
      { image: walkers, row: 3, size: .78, speed: 13, x: 1, way: [.68,.85], home: 1, delay: .81, y: 51.6 }
    ];
    for (const p of people) {
      Object.assign(p, { next: 0, covered: 0, wait: 0, face: p.way[0] < p.x ? 1 : 0,
        opacity: p.home == null ? 1 : 0 });
    }

    function arrange(width) {
      span = width;
      const choices = width >= 190 ? [[0,.21],[1,.49],[2,.789]] :
        width >= 124 ? [[0,.275],[2,.73]] : width >= 64 ? [[1,.5]] : [];
      scale = Math.min(.97, width / (choices.length === 3 ? 224 : choices.length === 2 ? 151 : 81));
      booths = choices.map(([index, at]) => ({ index, x: at*width }));
    }

    function walk(p, dt, busy) {
      const visitor = p.home != null;
      if (visitor && !p.opacity && busyFor < p.delay) return;
      const leaving = visitor && !busy;
      const target = leaving ? p.home : p.way[p.next];
      const dx = (target-p.x)*span;
      const speed = leaving ? Math.max(p.speed*1.4, span*(p.home ? .11 : .095)) : p.speed*(1+energy*.28);
      // Pause to look at the wares, then pivot towards the next stall.
      if (leaving) p.next = p.wait = 0;
      const face = p.wait > .4 ? .5 : dx < 0 ? 1 : 0;
      p.face += Math.max(-dt*1.9, Math.min(dt*1.9,face-p.face));
      p.walking = p.wait <= 0 && p.face === face && dx !== 0;
      if (p.wait > 0) p.wait -= dt;
      if (!p.walking) return;
      const step = Math.min(Math.abs(dx), dt*speed);
      p.x += Math.sign(dx)*step / span;
      p.covered += step;
      const arrived = Math.abs(dx)-step < .01;
      if (arrived) p.x = target;
      // Opacity follows the walk through the lamppost, not a timer. Turning
      // around during a cancellation or restart preserves the current fade.
      if (visitor) {
        p.opacity = smooth(Math.abs(p.x-p.home)*span / Math.max(24,span*.105));
        if (!p.opacity) {
          p.covered = 0;
          p.face = p.home;
        }
      }
      if (arrived && !leaving) {
        p.next = (p.next+1) % p.way.length;
        p.wait = (p.size < .7 ? 1.7 : 2.4) - .7*energy;
      }
    }

    const guests = [];
    function steam(g) {
      // Faint warm plumes unfurl independently and disperse above the baskets.
      const drift = 2 + 1.8 * Math.sin(seconds * 1.14);
      const liftY = 14 + 4 * energy;
      const baseA = .18 + .11 * energy;
      const prev = g.globalAlpha;
      for (let i = 0; i < 3; i++) {
        const age = (bustle * .29 + i / 3) % 1;
        for (let j = 0; j < 6; j++) {
          const t = age - j * .042;
          if (t < 0) continue;
          const x = 41 + i + t * (drift + 2.8 * Math.sin(t * 7 + seconds * 1.6 + i));
          const y = 20.4 - t * liftY;
          const r = 1.9 + t * 3.3;
          g.globalAlpha = prev * (Math.sin(Math.PI * t) ** .7) * baseA * (1 - j / 8);
          g.drawImage(sprites.steam, x - r, y - r, r * 2, r * 2);
        }
      }
      g.globalAlpha = prev;
    }

    function stand(g, {index, x}, guests) {
      g.save();
      g.translate(x,51.4);
      g.scale(scale,scale);
      g.translate(-32,-38);
      // Lift the awning over the steamer, keeping the posts planted on the paving.
      const drawLayer = row => {
        const rise = !row && index === 0 ? 3 : 0;
        g.drawImage(stalls,index*256,row*160,256,160,0,-rise,64,40+rise);
      };
      if (index !== 1) drawLayer(0);
      const interest = guests.reduce((v,p) => Math.max(v,
        p.opacity * smooth(1-Math.abs(p.x*span-x)/23)), 0);
      const phase = bustle * [1.16,.89,.75][index] + index*2.45;
      const lift = smooth(.32 - .42*Math.cos(phase) + .34*interest + .12*energy);
      const frame = Math.round(11*lift);
      const size = (index === 1 ? 18.5 : 17)/18;
      const anchor = [26,28,34][index];
      g.drawImage(vendors,frame*96,index*112,96,112,anchor-10*size,35.5-25*size,24*size,28*size);
      drawLayer(1);
      const wick = .4 + .12*Math.sin(phase*2.3) + .18*energy;
      if (!index) {
        steam(g);
        glow(g,15.8,22,8,wick);
        glow(g,49,22,8,wick);
      } else if (index === 1) glow(g,19.3,25.6,8,wick);
      else glow(g,15,23.8,9,wick);
      g.restore();
    }

    function customer(g,p,bearer) {
      const x = p.x*span;
      const y = p.y - 2.4*(1-p.opacity);
      const size = p.size*Math.min(1,span/110);
      const row = p.row + (p.walking ? p.face : 2);
      const frame = p.walking ? Math.round(p.covered*16/(14.55*size))%16 : Math.round(15*p.face);
      // Keep the front lantern readable even when the traffic crosses it.
      const prev = g.globalAlpha;
      g.globalAlpha = prev * p.opacity*(1-.35*smooth(1-Math.abs(bearer-x)/15));
      g.fillStyle = '#37170885';
      g.beginPath();
      g.ellipse(x,y,4.5*size,.85*size,0,0,Math.PI*2);
      g.fill();
      g.drawImage(p.image,frame*112,row*128,112,128,x-14*size,y-28*size,28*size,32*size);
      g.globalAlpha = prev;
    }

    function count(key,n) {
      if (canvas.dataset[key] !== String(n)) canvas.dataset[key] = String(n);
    }
    stalls.onload = vendors.onload = shoppers.onload = repaint;
    stalls.src = '/src/runtime/stalls.webp';
    vendors.src = '/src/runtime/vendors.webp';
    shoppers.src = '/src/runtime/shoppers.webp';
    return {
      get time() { return seconds; },
      get energy() { return energy; },
      counter(g) {
        // The spare cell above the sugar cart holds the west lantern counter.
        if (stalls.naturalWidth) g.drawImage(stalls,256,0,256,160,115,18,64,40);
      },
      tick(dt, busy) {
        seconds += dt;
        busyFor = busy ? busyFor+dt : 0;
        energy = clamp(energy + dt*(busy ? .72 : -.47));
        bustle += dt*(1+energy*.9);
        if (span < 85) return;
        for (const p of people) walk(p,dt,busy);
      },
      paint(g, width, bearer) {
        if (span !== width) arrange(width);
        if (!stalls.naturalWidth || !vendors.naturalWidth || !shoppers.naturalWidth) return;
        const limit = span >= 190 ? 4 : span >= 124 ? 2 : span >= 85 ? 1 : 0;
        guests.length = 0;
        for (let i = 0; i < limit; i++) {
          if (people[i].opacity > 0) guests.push(people[i]);
        }
        if (guests.length > 1) guests.sort((a,b) => a.y-b.y);
        count('stalls',booths.length);
        count('shoppers',guests.length);
        for (const booth of booths) stand(g, booth, guests);
        for (const p of guests) customer(g,p,bearer);
      },
      destroy() { stalls.onload = vendors.onload = shoppers.onload = null; }
    };
  }

  // The lotus lamp and the market share a single, frame-limited clock.
  // The far rail is part of the street. The near rail, rendered from the
  // same camera, goes on last so the walkers pass behind individual posts.
  function createWalkers(bridge, tower, passage, motion, sprites) {
    const doc = bridge.ownerDocument;
    const sheet = new Image();
    const east = bridge.getContext('2d'), west = tower.getContext('2d');
    bridge.width = 1024;
    bridge.height = 224;
    east?.scale(4, 4);
    let towerScale = 0;
    function syncTowerScale() {
      const tk = Math.min(2, root.devicePixelRatio || 1);
      if (tk === towerScale) return;
      towerScale = tk;
      tower.width = Math.round(256 * tk);
      tower.height = Math.round(56 * tk);
      west?.setTransform(tk, 0, 0, tk, 0, 0);
    }
    syncTowerScale();
    const clamp = x => Math.min(1, Math.max(0, x));
    const ease = x => clamp(x) ** 2 * (3 - 2 * clamp(x));
    const neighbors = new Image(), ram = new Image();
    const visitors = [
      { row: 3, path: 134, size: .91, courtesy: 0 },
      { row: 6, path: 21, size: .98, courtesy: 0 }
    ];
    let ready = false, pace = 0, elapsed = 0;
    let greeting = 0, approach = 0, nod = 0, glance = 0, welcome = 0;

    function glow(g, x, y, r, opacity) {
      blit(g, sprites.warm, x, y, r, opacity);
    }

    // The stretch under the silk lamps changes length with the composer.
    // On the far bank we switch to the bridge model's coordinates, so the
    // same traveller can go behind the stone rail and through the tea door.
    const street = passage.getContext('2d');
    const props = new Image();
    const join = 20, steps = 159, departure = 215;
    let layout, laneCache = null, road = 0, direction = 1, stride = 0;
    let stop = 'turn', clock = 0;
    const offering = 1.85, turnTime = .78;

    function rebuildLaneCache() {
      laneCache = null;
      if (!layout || layout.hidden || !props.naturalWidth) return;
      const { start, end, a, b, scale, pk } = layout;
      const left = start + (244 - departure) * a, right = end - (join - 11) * b;
      const span = (right - left) / scale;
      if (span < 1) return;
      const res = scale * pk;
      const depth = span >= 64 ? 6 : 4;
      const pavingCanvas = doc.createElement('canvas');
      pavingCanvas.width = Math.max(1, Math.ceil((span + 2) * res));
      pavingCanvas.height = Math.max(1, Math.ceil((depth + 1) * res));
      const pc = pavingCanvas.getContext('2d');
      if (pc) {
        pc.scale(res, res);
        pc.translate(1, 0);
        const n = Math.max(1, Math.round(span / 64));
        for (let i = 0; i < n; i++) {
          pc.drawImage(props, 128 * 4, 50 * 4, 64 * 4, 6 * 4, i * span / n - .35, 0, span / n + .7, depth);
        }
      }
      let wireCanvas = null, wireW = 0, wireH = 0;
      const lamps = [];
      if (span >= 58) {
        const inset = Math.min(14, span * .12), length = span - 2 * inset;
        const sag = Math.min(4.5, length * .04);
        wireCanvas = doc.createElement('canvas');
        wireCanvas.width = Math.max(1, Math.ceil((span + 32) * res));
        wireCanvas.height = Math.max(1, Math.ceil(56 * res));
        wireW = wireCanvas.width / res;
        wireH = wireCanvas.height / res;
        const wc = wireCanvas.getContext('2d');
        if (wc) {
          wc.scale(res, res);
          wc.translate(16, 0);
          for (const post of [inset, span - inset]) {
            wc.drawImage(props, 0, 0, 32 * 4, 56 * 4, post - 16, 0, 32, 56);
          }
          wc.lineWidth = 1.05;
          wc.strokeStyle = '#784120';
          wc.beginPath();
          wc.moveTo(inset, 9);
          wc.quadraticCurveTo(span / 2, 9 + 2 * sag, span - inset, 9);
          wc.stroke();
          wc.lineWidth = .44;
          wc.strokeStyle = '#e7aa5c';
          wc.stroke();
        }
        // Odd count leaves a wider central bay for the suspended carp.
        const pairs = Math.min(10, Math.max(0, Math.floor((length - 35) / 46)));
        for (let i = -pairs; i <= pairs; i++) {
          const fish = !i, red = Math.abs(i) % 2 === 1;
          const u = .5 + i / (2 * pairs + 2);
          lamps.push({
            i, fish, red,
            at: inset + u * length,
            y: 9 + 4 * sag * u * (1 - u),
            size: fish ? .8 : .88
          });
        }
      }
      laneCache = {
        left, span, depth,
        pavingCanvas, pavingW: pavingCanvas.width / res, pavingH: pavingCanvas.height / res,
        wireCanvas, wireW, wireH, lamps
      };
    }

    function resize() {
      syncTowerScale();
      const rect = passage.getBoundingClientRect();
      if (!rect.width) {
        if (layout) layout.hidden = true;
        laneCache = null;
        paint();
        return;
      }
      const left = tower.parentElement.getBoundingClientRect();
      const right = bridge.parentElement.getBoundingClientRect();
      const width = passage.clientWidth;
      const ratio = width / rect.width;
      const a = left.width * ratio / 256, b = right.width * ratio / 256;
      const start = (left.left - rect.left) * ratio + departure*a;
      const end = (right.left - rect.left) * ratio + join*b;
      const scale = (a+b)/2, length = (end-start)/scale;
      // Preserve normalized progress on the variable span and the absolute
      // location on the fixed bridge, even across container breakpoints.
      if (layout) road = stop === 'offer' ? length + 2 - join :
        road < layout.length ? road / layout.length * length : length + road - layout.length;
      const pk = Math.min(2, root.devicePixelRatio || 1);
      layout = { start, end, a, b, length, scale, width, pk };
      passage.width = Math.max(1, Math.round(width * pk));
      passage.height = Math.round(56 * pk);
      street?.setTransform(pk, 0, 0, pk, 0, 0);
      rebuildLaneCache();
      paint();
    }

    function advance(dt) {
      if (!layout || layout.hidden) return;
      const limit = layout.length + steps - join;
      if (stop === 'walk') {
        const delta = dt*pace*22;
        const bank = layout.length + 2 - join;
        const next = Math.max(0, Math.min(limit, road + delta*direction));
        if (direction > 0 && road < bank && next >= bank) {
          // The lamp reaches the ram's muzzle at x=13 on the east bank.
          stop = 'offer';
          road = bank;
        } else road = next;
        stride += delta;
        if (direction > 0 && road === limit) stop = 'enter';
        if (direction < 0 && road === 0) stop = 'turn';
        clock = 0;
      } else {
        // Finish a threshold crossing before resting. Time inside the shop
        // advances only while the host is thinking.
        clock += dt * (stop === 'inside' || stop === 'turn' ? pace : 1);
        const duration = stop === 'inside' ? 2.7 : stop === 'turn' ? turnTime :
          stop === 'offer' ? offering : 1.65;
        if (clock < duration) return;
        if (stop === 'enter') stop = 'inside';
        else if (stop === 'inside') stop = 'exit';
        else {
          direction = stop === 'exit' ? -1 : 1;
          stop = 'walk';
          stride = 0;
        }
        clock = 0;
      }
    }

    function lane(x) {
      if (!laneCache) return;
      const { scale } = layout;
      const { left, span, depth, pavingCanvas, pavingW, pavingH, wireCanvas, wireW, wireH, lamps } = laneCache;
      const g = street;
      g.save();
      g.translate(left, 56 * (1 - scale));
      g.scale(scale, scale);
      g.drawImage(pavingCanvas, -1, 56 - depth, pavingW, pavingH);
      const lightX = (x - left) / scale;
      bazaar.paint(g, span, lightX);
      if (wireCanvas) {
        g.drawImage(wireCanvas, -16, 0, wireW, wireH);
        const bt = bazaar.time * 1.55;
        const be = bazaar.energy;
        const swayAmp = .036 + .045 * be;
        const reduced = motion.matches;
        for (let idx = 0; idx < lamps.length; idx++) {
          const item = lamps[idx];
          const near = Math.max(0, 1 - Math.abs(lightX - item.at) / 37);
          const angle = reduced ? 0 :
            swayAmp * Math.sin(bt + item.i * .65) + pace * near * .09 * direction;
          g.save();
          g.translate(item.at, item.y);
          if (angle) g.rotate(angle);
          g.scale(item.size, item.size);
          if (item.fish) {
            glow(g, 0, 10, 18, .20 + near * .55 + .14 * be);
            g.drawImage(props, 80 * 4, 0, 48 * 4, 24 * 4, -24, -2, 48, 24);
            glow(g, 0, 10, 8, .14 + near * .48);
          } else {
            glow(g, 0, 7, 12, .20 + near * .55 + .14 * be);
            g.drawImage(props, (item.red ? 32 : 56) * 4, 0, 24 * 4, 20 * 4, -12, -2, 24, 20);
            glow(g, 0, 7, 5, .14 + near * .48);
          }
          g.restore();
          blitOval(g, sprites.warm, item.at, 53, 16, 3.84, .12 + near * .28);
        }
      }
      if (lightX > -12 && lightX < span + 12) {
        blitOval(g, sprites.warm, lightX + 5 * direction, 53.4, 16, 3.2, .55);
      }
      g.restore();
    }

    // A pair of sliding lattice panels. The doorway follows the angled
    // storefront. The light falls onto the steps before the visitor turns.
    function doors(open, occupied) {
      east.save();
      east.translate(164.4,49.25);
      east.transform(1,.079,0,1,0,0);
      east.beginPath();
      east.rect(-6.15,-21.6,12.3,21.9);
      east.clip();
      for (const sign of [-1,1]) {
        east.save();
        east.scale(sign,1);
        east.drawImage(sheet,176*4,384*4,16*4,32*4,-6.4*open-10.85,-28.7,15.5,31.5);
        east.restore();
      }
      east.restore();
      if (open || occupied) {
        glow(east,164,39,14,.10*open+.21*occupied);
        glow(east,162,51,10,.32*open);
      }
    }

    function traveller(drawMid) {
      if (!layout || layout.hidden) return;
      const { start, end, length, a, b, width } = layout;
      const local = join + road-length;
      const u = clamp(road/length);
      const x = start + (end-start)*u + Math.max(0,road-length)*b;
      const region = stop === 'inside' ? 'inside' : local >= 139 ? 'door' :
        local >= 50 ? 'bridge' : road > 244-departure ? 'street' : 'stall';
      if (passage.dataset.region !== region) passage.dataset.region = region;
      const carrierX = road < length ? x.toFixed(2) : '';
      if (passage.dataset.bearerX !== carrierX) passage.dataset.bearerX = carrierX;
      if (drawMid) {
        street.clearRect(0, 0, width, 56);
        lane(x);
      }
      if (stop === 'inside') return;
      if (stop === 'enter' || stop === 'exit') {
        const arriving = stop === 'enter';
        const t = clamp((clock-(arriving ? 0 : .43))/1.22);
        const up = arriving ? t : 1-t;
        return { x: steps+5.5*ease(up), y: 54.1-6.5*up,
          row: arriving ? 10 : 11, frame: Math.round(t*15), size: 1-.17*up,
          depth: 0, doorway: ease((up-.57)/.43) };
      }
      const turn = stop === 'turn';
      const walking = stop === 'walk' && pace > .15;
      const row = turn ? 9 : walking ? Number(direction < 0) : 2;
      const frame = turn ? Math.round(15*(1-ease(clock/turnTime))) :
        walking ? Math.round(stride*16/14.55)%16 : direction > 0 ? 0 : 15;
      if (road < length) {
        if (!drawMid) return;
        const size = a + (b-a)*u;
        const y = 56-1.9*size;
        if (stop === 'offer' && neighbors.naturalWidth) {
          const reach = ease(clock/.7) * ease((offering-clock)/.56);
          neighbor(street,6,reach,x,y,size);
          const fx = x + (6.55+4.43*reach)*size;
          const fy = y - (10.92+.49*reach+.91*Math.sin(Math.PI*reach))*size;
          glow(street,fx,fy,10*size,.73);
          glow(street,fx,fy,2.6*size,.94);
        } else person(street, { x, y, row, frame, size });
        return;
      }
      const arch = 9.5*Math.max(0,1-((local-92)/41)**2);
      const level = ease((local-40)/11)*ease((143-local)/10);
      return { x: local, y: 54.1 - 2*level - arch*.96126, size: 1, row, frame, depth: 6 };
    }

    function toward(value, target, amount) {
      return value + Math.max(-amount,Math.min(amount,target-value));
    }

    // Spread the welcome over a few beats. Only an actual encounter changes
    // the pose: a long answer at the tea house never wakes the west stall.
    function updateBanks(dt) {
      elapsed += dt;
      const compact = !layout || layout.hidden;
      const active = pace > .05 && passage.getAttribute('data-obstructed') !== 'hard';
      const x = compact ? position(compactVisitor).x : join + road-layout.length;
      const atStall = active && (compact || road < 33);
      greeting = toward(greeting, atStall ? 1 : 0, dt*(atStall ? 1.05 : .68));
      welcome = toward(welcome, !compact && (stop === 'enter' || stop === 'exit' ||
        (active && x > 134 && stop !== 'inside')) ? 1 : 0, dt*1.06);

      // One short approach, a sniff of the lantern, then a glance over
      // the shoulder. Return to the keeper after the light has passed.
      const offeringLight = !compact && stop === 'offer';
      const coming = active && !compact && x > -35 && x < 55;
      const approaching = offeringLight || coming;
      const target = approaching ? 1 : 0;
      const walking = Math.abs(target-approach) > .001;
      // Raise the head to spot the light, then lower the muzzle to the wick.
      const look = offeringLight ? .67-.65*ease(clock/.7)*ease((offering-clock)/.56) :
        coming && x > -12 && x < 14 ? .67 : 0;
      const follow = coming && x >= 19 && x < 49;
      const sniff = .5-.5*Math.cos(elapsed*1.14);
      nod = toward(nod, walking || follow ? 0 : look ? look :
        approaching ? 0 : -.88*sniff*sniff, 2.25*dt);
      glance = toward(glance, follow ? 1 : 0, dt*2.1);
      if (Math.abs(nod) < .1 && glance < .1) {
        approach = toward(approach, target, dt*(approaching ? 1.04 : .64));
      }

      compactVisitor.path = (compactVisitor.path + dt*16*pace) % (2*legLength);
      for (const v of visitors) {
        const guest = position(v);
        const gap = Math.abs(guest.x-x);
        const passing = active && (compact || stop === 'walk') && gap < 31 &&
          v.path % legLength < crossingLength && (x < 145 || v.courtesy > 0);
        v.courtesy = toward(v.courtesy, passing ? 1 : 0, dt*(passing ? 1.58 : 1.22));
        if (!v.courtesy) v.path = (v.path + dt*(8.2+5.7*pace)) % (2*legLength);
      }
    }

    function neighbor(g,row,amount,x,y,size,flip=false) {
      if (!neighbors.naturalWidth) return;
      g.save();
      g.translate(x,y);
      g.scale(flip ? -size : size,size);
      if (row !== 2) shadow(g,0,0,4.6);
      g.drawImage(neighbors,Math.round(15*clamp(amount))*112,row*128,112,128,-14,-28,28,32);
      g.restore();
    }

    function shadow(g,x,y,r) {
      g.fillStyle = '#270e0699';
      g.beginPath();
      g.ellipse(x,y,r,r*.18,0,0,Math.PI*2);
      g.fill();
    }

    function tag(node,key,value) {
      if (node.dataset[key] !== value) node.dataset[key] = value;
    }

    function lanternStall(compact) {
      west.clearRect(114, 16, 142, 40);
      // Normally the three are taking turns looking at the wares.
      const lift = Math.max(ease(greeting*1.7), .42+.38*Math.sin(1.36*elapsed));
      const jade = Math.max(ease((greeting-.21)*1.45), .21+.2*Math.sin(.97*elapsed-1));
      const bow = Math.max(ease((greeting-.37)*1.6), .12+.12*Math.sin(1.63*elapsed+1));
      neighbor(west,2,lift,146.9,50.4,.76);
      bazaar.counter(west);
      glow(west,151.3+1.9*lift,43.83-5.3*lift,7,.35+lift*.45);
      neighbor(west,1,bow,158,54.2,.86);
      neighbor(west,0,jade,137,54.4,.9);
      tag(tower,'greeting',String(greeting > .25));

      // The scholar steps out of the near lane and follows the lamp.
      const near = compact ? greeting : ease(1-Math.abs(road-19)/28)*pace;
      const turn = compact ? greeting : ease((road-7)/24);
      person(west,{x:compact ? 217 : 234, y:53.35-2.9*near, size:.96,
        row:8, frame:Math.round(15*(1-turn))});
      if (compact) person(west,{x:232,y:54.2,size:.94,row:9,frame:Math.round(15*greeting)});
    }

    function riverbank() {
      // Leave the animal in front of its keeper, behind the lamp bearer.
      const beckon = Math.max(.21+.19*Math.sin(elapsed*1.49+.9),ease(approach));
      neighbor(east,3,beckon,46.5,53.55,.96);
      if (ram.naturalWidth) {
        const x = 33-4.1*approach;
        const walking = approach > 0 && approach < 1;
        const row = walking ? 2 : glance > .01 ? 3 : nod > 0 ? 1 : 0;
        const frame = walking ? Math.round(approach*8) :
          Math.round(15*(row === 3 ? glance : Math.abs(nod)));
        shadow(east,x,54,9);
        east.drawImage(ram,frame*160,row*128,160,128,x-20,26.3,40,32);
        if (nod > 0) glow(east,x-12,40,7,.29*nod);
        tag(bridge,'ram',walking ? 'step' : row === 3 ? 'watch' :
          nod > .35 || stop === 'offer' ? 'curious' : 'rest');
      }
      // A guest by the tea counter turns to acknowledge the new arrival.
      neighbor(east,5,.1+.1*Math.sin(elapsed*.92)+.8*welcome,208,54.3,.94,true);
    }

    // Independent round trips between the plum and the tea house. The
    // last 18 units of each leg turn the walker into the opposite lane.
    const crossingLength = 82, legLength = crossingLength + 18;
    const compactVisitor = {row:0,path:15,size:1.03,courtesy:0};
    function position(visitor) {
      const {path,courtesy,size} = visitor;
      const back = path >= legLength;
      const leg = path % legLength;
      const track = Math.min(crossingLength,leg);
      const x = 55+(back ? crossingLength-track : track);
      const turn = ease((leg-crossingLength)/18);
      const facing = back ? 1-turn : turn;
      // Match the bridge's 16-degree camera tilt. Step back to the far rail.
      const arch = 2.1 + 9.5*Math.max(0,1-((x-92)/41)**2);
      const lane = 7.6+6.8*facing;
      const depth = lane + (16-lane)*ease(courtesy) - 4*ease((x-132)/14);
      const y = 56-arch*.96126-depth*.27564;
      const walking = leg < crossingLength && (visitor.row !== 0 || pace > .15);
      const row = visitor.row + (walking ? Number(back) : 2);
      const frame = walking ? Math.round(track/(14.55*size)*16)%16 : Math.round(facing*15);
      return {x,y,depth,row,frame,size,courtesy,back};
    }

    function person(g, { x, y, size, row, frame, doorway = 0 }) {
      // Let the warm interior soften the silhouette as the doors slide
      // across it. Retain the figure until the panels meet.
      if (doorway) {
        g.save();
        g.globalAlpha = 1-.52*doorway;
      }
      shadow(g,x,y,4.6*size);
      g.drawImage(sheet, frame*112, row*128, 112, 128,
        x-14*size, y-28*size, 28*size, 32*size);
      if (row > 2 && row < 9) return;
      // Follow the wrist through each stride and the turn towards the tower.
      const u = frame / 15;
      const yaw = row === 10 ? 1.36 + (Math.PI-.28-1.36)*ease(u) :
        row === 11 ? -.28-1.08*ease(u) :
        row === 9 ? .84-2.2*u : row === 2 ? 1.36*(1-2*u) : row ? -1.36 : 1.36;
      const lift = row === 9 ? .235 * Math.sin(u*Math.PI*.7) : 0;
      const reach = .236 + (row < 2 ? .073*Math.cos(frame*Math.PI/8) : .19*lift);
      const fx = x + 24*size*(.201*Math.cos(yaw) + reach*Math.sin(yaw));
      const fy = y - 24*size*((.431+lift)*.96126 + (.201*Math.sin(yaw)-reach*Math.cos(yaw))*.27564);
      glow(g, fx, fy, 9*size, row >= 10 ? .31 : .54 + pace*.31);
      glow(g, fx, fy, 2.6*size, .93);
      if (doorway) g.restore();
      return { x: fx, y };
    }

    const crowd = [];
    function paint() {
      if (!ready) return;
      const midVisible = passage.getAttribute('data-obstructed') !== 'hard';
      const eastVisible = bridge.parentElement.getAttribute('data-obstructed') !== 'hard' && bridge.clientWidth > 0;
      const westVisible = tower.parentElement.getAttribute('data-obstructed') !== 'hard' && tower.clientWidth > 0;
      const bearer = traveller(midVisible);
      const compact = !layout || layout.hidden;
      if (eastVisible) {
        east.clearRect(0, 0, 256, 56);
        const crossing = stop === 'enter' || stop === 'exit';
        const open = stop === 'inside' ? 0 : stop === 'enter' ? 1-ease((clock-1.22)/.43) :
          stop === 'exit' ? ease(clock/.43) :
          direction > 0 && layout && !layout.hidden ? ease((road-layout.length+join-148)/11) : 0;
        if (!crossing) doors(open, stop === 'inside' ? 1 : 0);
        riverbank();
        crowd.length = 0;
        let yielding = false;
        for (let i = 0; i < visitors.length; i++) {
          const v = position(visitors[i]);
          if (v.courtesy > .25) yielding = true;
          crowd.push(v);
        }
        tag(bridge, 'yielding', String(yielding));
        if (bearer) crowd.push(bearer);
        else if (compact) crowd.push(position(compactVisitor));
        crowd.sort((a,b) => b.depth - a.depth);
        let light;
        for (let i = 0; i < crowd.length; i++) {
          const v = crowd[i];
          if (v.courtesy && neighbors.naturalWidth) {
            const jade = v.row < 6;
            neighbor(east,jade ? 4 : 5,ease(v.courtesy),v.x,v.y,v.size,jade !== v.back);
          } else {
            const carried = person(east,v);
            if (carried) light = carried;
          }
        }
        east.drawImage(sheet, 0, 1536, 576, 128, 0, 24, 144, 32);
        if (crossing) doors(open, bearer?.doorway || 0);
        // The rail catches the warm pool from the moving lantern.
        if (light && !crossing) glow(east, light.x, light.y-2, 8, .17 + .24*pace);
        if (pace) {
          for (let i = 0; i < 7; i++) {
            const age = (elapsed*.34 + i*.618) % 1;
            const x = 33 + (i*19)%40 + 18*age + 4*Math.sin(7*age+i);
            const y = 13 + 39*age;
            east.save();
            east.globalAlpha = pace*Math.sin(age*Math.PI)*.9;
            east.translate(x,y);
            east.rotate(i+age*8);
            east.fillStyle = i%2 ? '#ff9676' : '#d95233';
            east.beginPath();
            east.ellipse(0,0,1.26,.54,0,0,Math.PI*2);
            east.fill();
            east.restore();
          }
        }
      }
      if (westVisible) lanternStall(compact);
    }

    const bazaar = createBazaar(passage, sheet, glow, paint, sprites);
    sheet.onload = () => {
      ready = Boolean(east && west && street);
      paint();
    };
    sheet.src = '/src/runtime/walkers.webp';
    props.onload = () => { rebuildLaneCache(); paint(); };
    neighbors.onload = ram.onload = paint;
    props.src = '/src/runtime/lane.webp';
    neighbors.src = '/src/runtime/neighbors.webp';
    ram.src = '/src/runtime/ram-poses.webp';
    return {
      resize,
      paint,
      draw(state, dt) {
        // Resize and image load already paint a still frame. Leave it intact
        // across host state updates when animation is disabled.
        if (!ready || motion.matches) return;
        const busy = state === 'thinking';
        if (layout && !layout.hidden && passage.getAttribute('data-obstructed') !== 'hard') {
          bazaar.tick(dt,busy);
        }
        pace = toward(pace,busy ? 1 : 0,dt*(busy ? 3.5 : 2.7));
        advance(dt);
        updateBanks(dt);
        paint();
      },
      destroy() {
        sheet.onload = props.onload = neighbors.onload = ram.onload = null;
        laneCache = null;
        bazaar.destroy();
      }
    };
  }

  function createProcession(canvas, motion, embers, garland, walkers, sprites, fullUi) {
    const doc = canvas.ownerDocument;
    const g = canvas.getContext('2d');
    const lamp = embers.getContext('2d');
    embers.width = 128;
    embers.height = 112;
    lamp?.scale(2, 2);
    let w = 0, h = 0, stall = 0, count = 0, request = 0, last = 0, time = 0;
    let state = 'idle', config = {}, visible = false, stream = 0, embersDirty = false;
    let lead = 1.1, bloom = -10, activity = 0, intensity = 0, emberPhase = 0;
    let cordPath = null, lampPos = [], lampRadius = 0, lampDrawW = 0, lampDrawH = 0;
    let lampBase = null, lampLit = null, lampHot = null;
    const sparks = [];
    const sparkBuckets = [[], [], [], [], [], [], [], []];
    const tau = Math.PI * 2;

    function rebuildCanopy(dpr) {
      lampPos = [];
      cordPath = null;
      lampBase = lampLit = lampHot = null;
      if (!count || !w || !h) return;
      const x0 = w * .287, span = w - stall * .77 - x0;
      lampRadius = Math.min(6.1, h * .127, span / count * .332);
      const strand = u => -1 + Math.sin(Math.PI * u) * h * .285;
      cordPath = new Path2D();
      for (let i = 0; i <= 60; i++) cordPath.lineTo(x0 + span * i / 60, strand(i / 60));
      for (let i = 0; i < count; i++) {
        const u = (i + .5) / count;
        lampPos.push({ u, x: x0 + span * u, y: strand(u) });
      }
      const s = Math.max(1, lampRadius * dpr);
      const cw = Math.ceil(2.8 * s), ch = Math.ceil(4.3 * s);
      lampDrawW = cw * lampRadius / s;
      lampDrawH = ch * lampRadius / s;
      const make = (fn) => {
        const c = doc.createElement('canvas');
        c.width = cw;
        c.height = ch;
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.scale(s, s);
          ctx.translate(1.4, .2);
          fn(ctx);
        }
        return c;
      };
      lampBase = make(ctx => {
        ctx.fillStyle = '#482117';
        ctx.fillRect(-.07, 0, .14, .92);
        ctx.fillStyle = '#f5aa47';
        ctx.fillRect(-.36, .68, .72, .24);
        ctx.fillRect(-.36, 2.65, .72, .22);
        ctx.fillStyle = '#eb5121';
        ctx.fillRect(-.12, 2.88, .24, 1.01);
        ctx.fillStyle = '#ffc966';
        ctx.fillRect(-.15, 3.08, .3, .18);
        const ink = ctx.createRadialGradient(-.11, 1.65, 0, 0, 1.77, 1.19);
        ink.addColorStop(0, '#ad4833');
        ink.addColorStop(.7, '#701f1b');
        ink.addColorStop(1, '#481619');
        ctx.beginPath();
        ctx.ellipse(0, 1.76, 1.04, 1, 0, 0, tau);
        ctx.fillStyle = ink;
        ctx.fill();
      });
      const makeSilk = (hot) => make(ctx => {
        const silk = ctx.createRadialGradient(-.11, 1.65, .05, 0, 1.77, 1.16);
        silk.addColorStop(0, hot ? '#fffece' : '#ffcd64');
        silk.addColorStop(.46, '#ff6517');
        silk.addColorStop(.84, '#d8270b');
        silk.addColorStop(1, '#9e2b10');
        ctx.beginPath();
        ctx.ellipse(0, 1.76, 1.04, 1, 0, 0, tau);
        ctx.fillStyle = silk;
        ctx.fill();
        ctx.lineWidth = .09;
        ctx.strokeStyle = '#ffbc6380';
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(0, 1.76, .54, .97, 0, 0, tau);
        ctx.strokeStyle = '#83251277';
        ctx.stroke();
      });
      lampLit = makeSilk(false);
      lampHot = makeSilk(true);
    }

    function spray(n, force) {
      // The performer's two hands are at 36% and 43% in the market artwork.
      for (let i = 0; i < n && sparks.length < 150; i++) {
        const side = Math.random() > .5 ? 1 : -1;
        const speed = (.54 + Math.random() * .7) * force * h;
        const angle = Math.random() * 1.34;
        sparks.push({
          x: w - stall * (.605 - side * .03), y: h * (.65 - side * .02),
          dx: side * Math.sin(angle) * speed, dy: -Math.cos(angle) * speed,
          life: .32 + Math.random() * .65, pale: Math.random() < .33
        });
      }
    }

    function fire(t, dt) {
      if (config.sparksEnabled !== false && !motion.matches) {
        stream += dt * (10 + intensity*36);
        if (stream >= 1) {
          spray(Math.floor(stream), 1 + intensity*.35);
          stream %= 1;
        }
      }
      g.save();
      g.globalCompositeOperation = 'lighter';
      const pulse = Math.max(0, 1 - (t - bloom) * 1.6);
      blit(g, sprites.fire, w - stall * .265, h * .46, h * .58, .16 + .09 * Math.sin(3*t) + pulse * .52);
      if (pulse) blit(g, sprites.fire, w - stall * .605, h * .65, h * .6, pulse * .72);
      if (sparks.length) {
        for (let b = 0; b < 8; b++) sparkBuckets[b].length = 0;
        for (let i = sparks.length - 1; i >= 0; i--) {
          const p = sparks[i];
          p.life -= dt;
          p.x += p.dx * dt;
          p.y += p.dy * dt;
          p.dy += 2.05 * h * dt;
          if (p.life <= 0 || p.y > h) {
            sparks[i] = sparks[sparks.length - 1];
            sparks.pop();
            continue;
          }
          const a = Math.min(1, p.life * 2.5);
          const tier = a >= .75 ? 3 : a >= .5 ? 2 : a >= .25 ? 1 : 0;
          sparkBuckets[(p.pale ? 4 : 0) + tier].push(p);
        }
        g.lineCap = 'round';
        const alphas = [.18, .38, .63, .92];
        for (let c = 0; c < 2; c++) {
          g.strokeStyle = c ? '#fff4bc' : '#ff9724';
          g.lineWidth = c ? 1.1 : .75;
          for (let tier = 0; tier < 4; tier++) {
            const list = sparkBuckets[c * 4 + tier];
            if (!list.length) continue;
            g.globalAlpha = alphas[tier];
            g.beginPath();
            for (let j = 0; j < list.length; j++) {
              const p = list[j];
              g.moveTo(p.x, p.y);
              g.lineTo(p.x - p.dx * .035, p.y - p.dy * .035);
            }
            g.stroke();
          }
        }
      }
      g.restore();
    }

    function canopy(t) {
      if (!cordPath || !lampBase) return;
      g.lineWidth = 1.45;
      g.strokeStyle = '#47251d';
      g.stroke(cordPath);
      g.lineWidth = .62;
      g.strokeStyle = '#ffbb60';
      g.stroke(cordPath);
      const drawX = -1.4 * lampRadius, drawY = -.2 * lampRadius;
      const auraY = 1.8 * lampRadius, auraR = 3.3 * lampRadius;
      for (let i = 0; i < lampPos.length; i++) {
        const p = lampPos[i];
        const shine = Math.max(0, 1 - Math.abs(p.u - lead) * 7);
        const strength = Math.max(.78 + .05 * Math.sin(t * 2.55 + i), shine);
        const tilt = .085 * Math.sin(t * 1.6 - i * .52) + shine * .15;
        g.save();
        g.translate(p.x, p.y);
        g.rotate(tilt);
        blit(g, sprites.orange, 0, auraY, auraR, .63 * strength);
        g.drawImage(lampBase, drawX, drawY, lampDrawW, lampDrawH);
        g.globalAlpha = strength;
        g.drawImage(shine > .35 ? lampHot : lampLit, drawX, drawY, lampDrawW, lampDrawH);
        g.restore();
      }
      if (lead > 0 && lead < 1) {
        const x0 = w * .287, span = w - stall * .77 - x0;
        const x = x0 + span * lead, y = -1 + Math.sin(Math.PI * lead) * h * .285;
        const a = Math.min(1, lead * 10, (1 - lead) * 10);
        blit(g, sprites.gold, x, y, 12, a * .9);
        g.globalAlpha = a;
        g.fillStyle = '#fffce4';
        g.beginPath();
        g.arc(x, y, 1.65, 0, tau);
        g.fill();
        g.globalAlpha = 1;
      }
    }

    // A pair of distant swifts crosses the moon, then disappears among
    // the rooftops. The more frequent sky lanterns signal ongoing work.
    function nightSky(t) {
      if (!count || motion.matches) return;
      const phase = (t + 1) % 14;
      if (phase < 6) {
        g.lineWidth = 1;
        g.strokeStyle = '#261613';
        for (let i = 0; i < 3; i++) {
          const u = phase / 6 - i * .071;
          const a = .88 * Math.max(0, Math.min(1, u * 6, (1 - u) * 8));
          if (a <= 0) continue;
          const x = (.048 + u * .23) * w;
          const y = (.61 - u * .35 + Math.sin(i * 4.45 + u) * .115) * h;
          const wing = 1.3 + Math.cos(7.6 * t + i) * 1.8;
          g.globalAlpha = a;
          g.beginPath();
          g.moveTo(x - 4, y - wing);
          g.quadraticCurveTo(x - 2, y - wing - .8, x, y);
          g.quadraticCurveTo(x + 1.5, y - wing - .5, x + 3, y - wing);
          g.stroke();
        }
      }
      if (intensity) {
        for (let i = 0; i < 4; i++) {
          const age = (t * .28 + i * .25) % 1;
          const x = (.255 + i * .062 + age * .045) * w;
          const y = h * (.97 - .96 * age);
          const a = intensity * Math.sin(age * Math.PI);
          blit(g, sprites.orange, x, y, 6, a * .88);
          g.globalAlpha = a;
          g.fillStyle = '#ff9936';
          g.fillRect(x - 1.6, y - 2, 3.2, 4);
          g.fillStyle = '#fff7c3';
          g.fillRect(x - 1, y, 2, 1.6);
        }
      }
      g.globalAlpha = 1;
    }

    // Falling gold from the lotus crown. Its wick is at (188,33) in the
    // western half of the model. Ballistic arcs start at the petal tips.
    const lotusHalo = [], lotusWarm = [], lotusPale = [];
    function lotus(t) {
      if (!lamp) return;
      if (motion.matches || !embers.isConnected || !embers.clientWidth ||
          embers.parentElement?.getAttribute('data-obstructed') === 'hard') {
        if (embersDirty) {
          lamp.clearRect(0, 0, 64, 56);
          embersDirty = false;
        }
        return;
      }
      const celebrating = t - bloom;
      const steady = config.sparksEnabled === false ? 0 : intensity ? 24 : 7;
      const burst = celebrating < 1.19 ? 52 : 0;
      const total = steady + burst;
      if (!total) {
        if (embersDirty) {
          lamp.clearRect(0, 0, 64, 56);
          embersDirty = false;
        }
        return;
      }
      lamp.clearRect(0, 0, 64, 56);
      embersDirty = true;
      lotusHalo.length = lotusWarm.length = lotusPale.length = 0;
      for (let i = 0; i < total; i++) {
        const flare = i >= steady;
        const seed = i * 2.39996;
        const age = flare ? celebrating - .095 * (1 + Math.cos(seed)) :
          (emberPhase + i * .618) % 1;
        if (age < 0 || age > 1) continue;
        const alpha = Math.min(1, age * 10, (1 - age) * 3) * (flare || i < 7 ? 1 : intensity);
        if (alpha < .03) continue;
        const vx = Math.sin(seed) * (flare ? 27 : 16);
        const vy = (flare ? -29 : -11) + Math.cos(i * 7) * 8;
        const x = 32 + Math.sign(vx) * 5 + vx * age;
        const y = 18 + vy * age + 51 * age * age;
        const x2 = x - vx * .034, y2 = y - (vy + 102 * age) * .034;
        const tier = alpha > .62 ? 1 : 0;
        lotusHalo.push(tier, x, y, x2, y2);
        (i % 3 ? lotusWarm : lotusPale).push(tier, x, y, x2, y2);
      }
      lamp.lineCap = 'round';
      const flush = (list, color, width, a0, a1) => {
        if (!list.length) return;
        lamp.strokeStyle = color;
        lamp.lineWidth = width;
        for (let tier = 0; tier < 2; tier++) {
          let open = false;
          for (let k = 0; k < list.length; k += 5) {
            if (list[k] !== tier) continue;
            if (!open) { lamp.beginPath(); open = true; }
            lamp.moveTo(list[k + 1], list[k + 2]);
            lamp.lineTo(list[k + 3], list[k + 4]);
          }
          if (open) {
            lamp.globalAlpha = tier ? a1 : a0;
            lamp.stroke();
          }
        }
      };
      flush(lotusHalo, '#ff8f1d', 2.4, .14, .34);
      flush(lotusWarm, '#ffd07a', .86, .45, .95);
      flush(lotusPale, '#fff3b6', .86, .45, .95);
      lamp.globalAlpha = 1;
    }

    function draw(dt) {
      if (!g || !w || !h) return;
      // Integrate phase instead of multiplying absolute time by a speed
      // that changes mid-flight. Reversals pick up at the current brightness.
      const active = state === 'sending' || state === 'thinking';
      activity = Math.min(1, Math.max(0, activity + dt*(active ? 1/.55 : -1/.84)));
      intensity = activity*activity*(3-2*activity);
      emberPhase += dt*(.72 + intensity*.5);
      if (lead < 1.09) lead += dt*(state === 'sending' ? 1.53 : .56);
      if (lead >= 1.09 && state === 'thinking' && !motion.matches) lead -= 1.18;
      g.clearRect(0, 0, w, h);
      nightSky(time);
      canopy(time);
      fire(time, dt);
      lotus(time);
      garland.draw(dt, intensity);
      walkers.draw(state, dt);
      fullUi?.draw(dt, intensity, time, bloom);
    }
    function frame(now) {
      request = requestAnimationFrame(frame);
      const interval = 1000 / Math.min(120, Math.max(15, Number(config.targetFps) || 30));
      if (now - last < interval - 1) return;
      const dt = Math.min(.08, (now - last) / 1000);
      last = now;
      time += dt;
      draw(dt);
    }
    function sync() {
      if (!g || !w || !visible || motion.matches || document.hidden) {
        cancelAnimationFrame(request);
        request = 0;
        sparks.length = 0;
        garland.settle();
        if (motion.matches) {
          lead = 1.1;
          activity = intensity = 0;
          bloom = -10;
          draw(0);
        }
      } else if (!request) {
        last = performance.now();
        request = requestAnimationFrame(frame);
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(canvas);
    document.addEventListener('visibilitychange', sync);
    motion.addEventListener('change', sync);
    return {
      resize(width, height, marketWidth) {
        walkers.resize();
        const dpr = Math.min(2, root.devicePixelRatio || 1);
        w = width;
        h = height;
        stall = marketWidth;
        count = w >= 295 ? 10 : 0;
        canvas.dataset.lit = String(count);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        g?.setTransform(dpr, 0, 0, dpr, 0, 0);
        rebuildCanopy(dpr);
        sparks.length = 0;
        sync();
      },
      reveal() {
        walkers.paint();
      },
      update(next, options) {
        config = options;
        if (state !== next && (next === 'thinking' || next === 'sending') &&
          lead >= 1.09 && !motion.matches) lead = -.09;
        state = next;
        if (motion.matches) draw(0);
      },
      burst() {
        if (motion.matches || !visible || document.hidden) return;
        spray(96, 1.63);
        bloom = time;
      },
      destroy() {
        observer.disconnect();
        garland.destroy();
        walkers.destroy();
        motion.removeEventListener('change', sync);
        document.removeEventListener('visibilitychange', sync);
        w = 0;
        sync();
      }
    };
  }

  root.__agCny27VoxelFactory = function createLanternComposer(options = {}) {
    const doc = root.document;
    const config = { enabled: true, ...options.config };
    const motion = root.matchMedia('(prefers-reduced-motion: reduce)');
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.setAttribute(OWNED_ATTR, '1');
    style.textContent = options.cssText || '';
    (doc.head || doc.documentElement).appendChild(style);

    const sprites = getSprites(doc);
    let card, shell, stage, painting, stall, scene, resize, editor, footer, changes;
    let frieze, tablet, parade, garden, garland, passage, lastProbe = 0, scrollProbe;
    let panelRef = null, modelRef = null, nextTabletAt = 0;
    let textRange = null, lastText = null, lastTextDims = '', lastMask = '', lastFilled = false;
    let levelKey = '', pendingDrop = null, fallbackCapacity = 0;
    let pct = options.initialContextPct || 0, fallback = pct, dashboard = null;
    let conversation = '', requestId = '', telemetryReady = false, awaitingCache = false;
    let state = 'idle', timer, finish, cancelled = false, lastSend = -Infinity;
    let destroyed = false, dims = '', scheduled = 0, textScheduled = 0;
    let leaseOwner = '', leaseMs = 0, leaseDeadline = Infinity;
    const hitCache = new Map();
    const litState = () => scene?.update(state, config);

    // Full-UI Lantern Fair extension: discovers host layout landmarks by
    // geometry/semantics without fragile class names, harmonizes neutral opaque
    // wrappers, and mounts click-through ambient ornaments & side-margin sky lanterns.
    function createFullUi() {
      const tagged = new Set();
      let mainEl = null, sideEl = null, backdrop = null, frameEl = null, skyCanvas = null, skyCtx = null;
      let sideOrnament = null, skyW = 0, skyH = 0, skyDpr = 1, skyDirty = false;
      let skyGutter = 0, frameTop = 0, uiResize = null, lastScan = 0, themeOnly = false;

      // Four distant sky lanterns that stay in the empty gutters beside the
      // transcript column. Positions are fractions of the measured gutter, so
      // they never drift over message text or under a side panel.
      const skyLanterns = [
        { side: -1, u: 0.26, phase: 0.08, speed: 0.022, sway: 5, size: 1.34 },
        { side: -1, u: 0.72, phase: 0.54, speed: 0.017, sway: 4, size: 1.02 },
        { side: 1, u: 0.24, phase: 0.27, speed: 0.020, sway: 6, size: 1.28 },
        { side: 1, u: 0.69, phase: 0.69, speed: 0.016, sway: 5, size: 0.98 },
      ];

      function mark(el, attr, value) {
        if (!el) return;
        if (el.getAttribute(attr) !== value) el.setAttribute(attr, value);
        tagged.add(el);
      }

      function isNeutralColorString(bg) {
        if (!bg || bg === 'transparent' || bg === 'none') return false;
        // rgb(r, g, b[, a]) or CSS4 space syntax rgb(r g b / a)
        let m = bg.match(/^rgba?\(\s*([0-9.]+)[,\s]+([0-9.]+)[,\s]+([0-9.]+)(?:\s*[,/]\s*([0-9.%]+))?\s*\)$/);
        if (m) {
          const rawA = m[4];
          const a = rawA === undefined ? 1 : rawA.endsWith('%') ? parseFloat(rawA) / 100 : parseFloat(rawA);
          if (!(a >= 0.5)) return false;
          const r = parseFloat(m[1]), g = parseFloat(m[2]), b = parseFloat(m[3]);
          return Math.max(r, g, b) - Math.min(r, g, b) <= 26;
        }
        // oklch(L C H [/ a]) or lch(L C H [/ a])
        m = bg.match(/^(ok)?lch\(\s*[0-9.%-]+\s+([0-9.%]+)\s+[0-9.a-z-]+(?:\s*\/\s*([0-9.%]+))?\s*\)$/i);
        if (m) {
          const rawA = m[3];
          const a = rawA === undefined ? 1 : rawA.endsWith('%') ? parseFloat(rawA) / 100 : parseFloat(rawA);
          if (!(a >= 0.5)) return false;
          const c = parseFloat(m[2]);
          return m[1] ? c <= 0.04 : c <= 7;
        }
        // oklab(L a b [/ alpha]) or lab(L a b [/ alpha])
        m = bg.match(/^(ok)?lab\(\s*[0-9.%-]+\s+([0-9.%-]+)\s+([0-9.%-]+)(?:\s*\/\s*([0-9.%]+))?\s*\)$/i);
        if (m) {
          const rawA = m[4];
          const a = rawA === undefined ? 1 : rawA.endsWith('%') ? parseFloat(rawA) / 100 : parseFloat(rawA);
          if (!(a >= 0.5)) return false;
          const chroma = Math.hypot(parseFloat(m[2]), parseFloat(m[3]));
          return m[1] ? chroma <= 0.04 : chroma <= 7;
        }
        // color(srgb r g b [/ alpha]) or color(display-p3 r g b [/ alpha])
        m = bg.match(/^color\(\s*[a-z0-9-]+\s+([0-9.-]+)\s+([0-9.-]+)\s+([0-9.-]+)(?:\s*\/\s*([0-9.%]+))?\s*\)$/i);
        if (m) {
          const rawA = m[4];
          const a = rawA === undefined ? 1 : rawA.endsWith('%') ? parseFloat(rawA) / 100 : parseFloat(rawA);
          if (!(a >= 0.5)) return false;
          const r = parseFloat(m[1]), g = parseFloat(m[2]), b = parseFloat(m[3]);
          return Math.max(r, g, b) - Math.min(r, g, b) <= 0.1;
        }
        return false;
      }

      function parseNeutralOpaqueBg(el) {
        if (!el || typeof root.getComputedStyle !== 'function') return null;
        if (el.shadowRoot) return null;
        if (el.hasAttribute(OWNED_ATTR) || el.hasAttribute('data-ag-cny27-card') || el.hasAttribute('data-ag-cny27-shell')) return null;
        if (el.matches?.('button, a, input, textarea, select, pre, code, img, svg, canvas, kbd, blockquote, table, tr, td, th, [role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"], [data-ag-pulse-bar], [id^="ag-pulse"], [data-ag-pulse-settings-panel], [data-ag-pulse-dashboard-frame], [data-ag-pulse-turn-footer]')) return null;
        if (el.closest?.('[role="dialog"], [role="menu"], [role="listbox"], [data-ag-cny27-card], [data-ag-pulse-bar], [id^="ag-pulse"], [data-ag-pulse-settings-panel], [data-ag-pulse-dashboard-frame]')) return null;
        const cs = root.getComputedStyle(el);
        if (el.hasAttribute('data-ag-cny27-surface')) return cs;
        if (isNeutralColorString(cs.backgroundColor || '')) return cs;
        const img = cs.backgroundImage || '';
        if (img.startsWith('linear-gradient(') &&
            /(?:rgb\(\s*(?:2[3-5]\d|[0-4]\d)\s*,\s*(?:2[3-5]\d|[0-4]\d)\s*,\s*(?:2[3-5]\d|[0-4]\d)|oklch\(\s*0?\.\d+\s+0(?:\.0[0-3]\d*)?\s|color\(srgb\s+(?:0\.9|1\b|0\.[01]))/i.test(img)) {
          return cs;
        }
        return null;
      }

      function clearOrnaments() {
        uiResize?.disconnect();
        uiResize = null;
        backdrop?.remove();
        frameEl?.remove();
        sideOrnament?.remove();
        backdrop = frameEl = skyCanvas = skyCtx = sideOrnament = null;
        mainEl = sideEl = null;
        skyW = skyH = 0;
        skyGutter = 0;
        frameTop = 0;
        skyDirty = false;
        for (const el of tagged) {
          try {
            el.removeAttribute('data-ag-cny27-ui');
            el.removeAttribute('data-ag-cny27-ui-pos');
            el.removeAttribute('data-ag-cny27-surface');
          } catch {}
        }
        tagged.clear();
      }

      function clearAll() {
        clearOrnaments();
        themeOnly = false;
        try {
          doc.documentElement?.removeAttribute('data-ag-cny27-full-ui');
          doc.documentElement?.removeAttribute('data-ag-cny27-ui-state');
        } catch {}
      }

      function syncSkySize() {
        const host = frameEl || backdrop;
        if (!skyCanvas || !host) return;
        const w = host.clientWidth || 0;
        const h = host.clientHeight || 0;
        if (!w || !h) return;
        const dpr = Math.min(1.5, root.devicePixelRatio || 1);
        if (w === skyW && h === skyH && dpr === skyDpr) return;
        skyW = w;
        skyH = h;
        skyDpr = dpr;
        skyCanvas.width = Math.max(1, Math.round(w * dpr));
        skyCanvas.height = Math.max(1, Math.round(h * dpr));
        skyCtx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      function mountBackdrop(targetMain, targetTop = 0) {
        if (mainEl === targetMain && backdrop?.isConnected && frameEl?.isConnected) {
          if (frameTop !== targetTop) {
            frameTop = targetTop;
            frameEl.style.top = targetTop + 'px';
          }
          return;
        }
        backdrop?.remove();
        frameEl?.remove();
        uiResize?.disconnect();
        uiResize = null;
        mainEl = targetMain;
        frameTop = targetTop;
        if (!mainEl) return;
        const pos = root.getComputedStyle(mainEl).position;
        if (pos === 'static') mark(mainEl, 'data-ag-cny27-ui-pos', 'static');

        // Base warm paper / night ink layer sits behind content.
        backdrop = doc.createElement('div');
        backdrop.className = 'ag-cny27-ui-backdrop';
        backdrop.setAttribute(OWNED_ATTR, '1');
        backdrop.setAttribute('data-ag-i18n-ignore', '1');
        backdrop.setAttribute('aria-hidden', 'true');
        backdrop.contentEditable = 'false';
        const paper = doc.createElement('div');
        paper.className = 'ag-cny27-ui-paper';
        backdrop.appendChild(paper);
        mainEl.appendChild(backdrop);

        // Click-through decorative frame stays visible above inner containers
        // (using multiply/screen blend on the watermark and margin-only lanterns).
        frameEl = doc.createElement('div');
        frameEl.className = 'ag-cny27-ui-frame';
        frameEl.style.top = frameTop + 'px';
        frameEl.setAttribute(OWNED_ATTR, '1');
        frameEl.setAttribute('data-ag-i18n-ignore', '1');
        frameEl.setAttribute('aria-hidden', 'true');
        frameEl.contentEditable = 'false';
        for (const cls of ['moon', 'eave']) {
          const n = doc.createElement('div');
          n.className = 'ag-cny27-ui-' + cls;
          frameEl.appendChild(n);
        }
        for (const corner of ['tl', 'tr', 'bl', 'br']) {
          const c = doc.createElement('div');
          c.className = 'ag-cny27-ui-corner ag-cny27-ui-c-' + corner;
          frameEl.appendChild(c);
        }
        skyCanvas = doc.createElement('canvas');
        skyCanvas.className = 'ag-cny27-ui-sky';
        skyCtx = skyCanvas.getContext('2d');
        frameEl.appendChild(skyCanvas);

        mainEl.appendChild(frameEl);
        if (typeof root.ResizeObserver === 'function') {
          uiResize = new root.ResizeObserver(syncSkySize);
          uiResize.observe(frameEl);
        }
        syncSkySize();
      }

      function mountSidebarOrnament(targetSide) {
        if (sideEl === targetSide && sideOrnament?.isConnected) return;
        sideOrnament?.remove();
        sideEl = targetSide;
        if (!sideEl) return;
        const pos = root.getComputedStyle(sideEl).position;
        if (pos === 'static') mark(sideEl, 'data-ag-cny27-ui-pos', 'static');
        sideOrnament = doc.createElement('div');
        sideOrnament.className = 'ag-cny27-sidebar-ornament';
        sideOrnament.setAttribute(OWNED_ATTR, '1');
        sideOrnament.setAttribute('data-ag-i18n-ignore', '1');
        sideOrnament.setAttribute('aria-hidden', 'true');
        sideOrnament.contentEditable = 'false';
        sideEl.appendChild(sideOrnament);
      }

      function isStructuralContainer(el) {
        if (!el || el.nodeType !== 1 || el.hasAttribute(OWNED_ATTR)) return false;
        if (el.matches?.('script, style, link, meta, svg, canvas, img, video, audio, p, pre, code, span, a, button, input, textarea, select, kbd, h1, h2, h3, h4, h5, h6, ul, ol, li, table, blockquote, hr, [role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"]')) {
          return false;
        }
        return true;
      }

      function scan(activeCard, force = false) {
        if (!config.enabled || config.fullUiEnabled === false) {
          clearAll();
          return;
        }
        if (!activeCard) {
          // Non-composer screens (Customizations, plugin details, settings)
          // keep the palette but drop ornaments that referenced the old card.
          if (!themeOnly) {
            clearOrnaments();
            themeOnly = true;
          }
          doc.documentElement?.setAttribute('data-ag-cny27-full-ui', '1');
          doc.documentElement?.setAttribute('data-ag-cny27-ui-state', state);
          return;
        }
        themeOnly = false;
        if (typeof root.getComputedStyle !== 'function' || typeof activeCard.getBoundingClientRect !== 'function') return;
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (!force && now - lastScan < 450 && backdrop?.isConnected && frameEl?.isConnected) return;
        lastScan = now;

        const vw = root.innerWidth || doc.documentElement?.clientWidth || 0;
        const vh = root.innerHeight || doc.documentElement?.clientHeight || 0;
        if (vw < 240 || vh < 240) return;

        doc.documentElement.setAttribute('data-ag-cny27-full-ui', '1');
        doc.documentElement.setAttribute('data-ag-cny27-ui-state', state);

        // 1. Walk UP from activeCard (works at ANY React provider nesting depth!)
        //    to discover sibling sidebar, titlebar, mainPane, and full-viewport root.
        const minPaneH = Math.max(300, vh * 0.55);
        let foundSide = null, foundTitle = null, foundMain = null, fallbackMain = null, foundRoot = null;

        const inspectBranchForRole = (branch, role) => {
          const bq = [[branch, 0]];
          let seen = 0;
          while (bq.length && seen < 24) {
            const [node, depth] = bq.shift();
            seen += 1;
            if (!isStructuralContainer(node) || node.contains(activeCard) || activeCard.contains(node)) continue;
            const r = node.getBoundingClientRect();
            if (!r.width || !r.height) continue;
            if (role === 'sidebar' && r.left <= 24 && r.width >= 140 && r.width <= Math.min(440, vw * 0.42) && r.height >= minPaneH) {
              return node;
            }
            if (role === 'titlebar' && r.top <= 8 && r.height >= 24 && r.height <= 68 && r.width >= vw * 0.45) {
              return node;
            }
            if (depth < 3 && node.children) {
              for (let i = 0; i < node.children.length; i++) bq.push([node.children[i], depth + 1]);
            }
          }
          return null;
        };

        const chain = [];
        for (let el = activeCard.parentElement; el && el !== doc.body && el !== doc.documentElement; el = el.parentElement) {
          chain.push(el);
          const parent = el.parentElement;
          const r = el.getBoundingClientRect();
          if (r.width >= vw - 8 && r.height >= vh - 8 && r.left <= 4 && r.top <= 4) {
            foundRoot = el;
          }
          if (parent && parent !== doc.documentElement && parent.children) {
            for (let i = 0; i < parent.children.length; i++) {
              const sib = parent.children[i];
              if (sib === el) continue;
              if (!foundSide) {
                const s = inspectBranchForRole(sib, 'sidebar');
                if (s) foundSide = s;
              }
              if (!foundTitle && sib !== foundSide) {
                const t = inspectBranchForRole(sib, 'titlebar');
                if (t) foundTitle = t;
              }
            }
          }
        }

        // Semantic fallback for sidebar/titlebar if nested separately.
        if (!foundSide) {
          for (const el of doc.querySelectorAll('aside, nav, [role="navigation"]')) {
            if (el.contains(activeCard) || activeCard.contains(el) || el.hasAttribute(OWNED_ATTR)) continue;
            const r = el.getBoundingClientRect();
            if (r.left <= 24 && r.width >= 140 && r.width <= Math.min(440, vw * 0.42) && r.height >= minPaneH) {
              foundSide = el;
              break;
            }
          }
        }
        if (!foundTitle) {
          for (const el of doc.querySelectorAll('header, [role="banner"]')) {
            if (el.contains(activeCard) || el === foundSide || el.hasAttribute(OWNED_ATTR)) continue;
            const r = el.getBoundingClientRect();
            if (r.top <= 8 && r.height >= 24 && r.height <= 68 && r.width >= vw * 0.45) {
              foundTitle = el;
              break;
            }
          }
        }

        // 2. Pick mainPane from the ancestor chain above activeCard.
        const sideRight = foundSide ? foundSide.getBoundingClientRect().right : 0;
        const titleBottom = foundTitle ? foundTitle.getBoundingClientRect().bottom : 0;
        for (let i = 0; i < chain.length; i++) {
          const el = chain[i];
          if (el === foundRoot || el === foundSide || el === foundTitle) continue;
          const r = el.getBoundingClientRect();
          if (r.height < minPaneH) continue;
          if (foundSide && r.left >= Math.max(100, sideRight - 14) && r.width >= Math.max(260, vw * 0.25)) {
            foundMain = el;
          } else if (r.width >= Math.max(300, vw * 0.5) && r.top >= titleBottom - 4 && r.top <= 80) {
            fallbackMain = el;
          }
        }
        foundMain = foundMain || fallbackMain;

        // Clean stale tags from elements that changed role or disconnected.
        const keep = new Set();
        const applyRole = (el, attr, val) => {
          if (!el) return;
          keep.add(el);
          mark(el, attr, val);
        };

        // The transcript column is the composer's own width; ambient lanterns
        // may only use the empty gutters outside it. A side panel shrinks one
        // gutter, so the minimum of the two keeps both lanes clear.
        skyGutter = 0;
        frameTop = 0;
        if (foundMain) {
          const mainRect = foundMain.getBoundingClientRect();
          const cardRect = activeCard.getBoundingClientRect();
          if (mainRect.width > 0 && cardRect.width > 0) {
            skyGutter = Math.max(0, Math.min(cardRect.left - mainRect.left, mainRect.right - cardRect.right) - 24);
          }
          // Some builds place the titlebar inside the main pane. Keep the
          // ornament's eave and watermark below it instead of over the chrome.
          if (foundTitle) {
            frameTop = Math.max(0, Math.round(foundTitle.getBoundingClientRect().bottom - mainRect.top));
          }
        }
        applyRole(foundRoot, 'data-ag-cny27-ui', 'root');
        applyRole(foundTitle, 'data-ag-cny27-ui', 'titlebar');
        applyRole(foundSide, 'data-ag-cny27-ui', 'sidebar');
        applyRole(foundMain, 'data-ag-cny27-ui', 'main');
        // Also clear intermediate full-viewport neutral wrappers above foundMain.
        if (foundMain) {
          for (let el = foundMain.parentElement; el && el !== doc.body && el !== doc.documentElement; el = el.parentElement) {
            if (el === foundRoot || el === foundTitle || el === foundSide) continue;
            if (parseNeutralOpaqueBg(el)) applyRole(el, 'data-ag-cny27-surface', 'canvas');
          }
        }

        // 3. Deep-harmonize neutral opaque wrappers inside main, sidebar & titlebar.
        const harmonizeTree = (rootContainer, surfaceKind, maxDepth, maxNodes, minWRatio, minHRatio) => {
          if (!rootContainer) return;
          const baseRect = rootContainer.getBoundingClientRect();
          const q = [];
          for (let i = 0; i < rootContainer.children.length; i++) q.push([rootContainer.children[i], 1]);
          let inspected = 0;
          while (q.length && inspected < maxNodes) {
            const [el, depth] = q.shift();
            if (!isStructuralContainer(el)) continue;
            if (el === activeCard || el.hasAttribute('data-ag-cny27-shell')) continue;
            inspected += 1;
            const cs = parseNeutralOpaqueBg(el);
            if (cs) {
              const r = el.getBoundingClientRect();
              const sticky = cs.position === 'sticky' || cs.position === 'fixed';
              if (surfaceKind === 'canvas' && sticky && r.width >= baseRect.width * 0.4 && r.height <= 110) {
                applyRole(el, 'data-ag-cny27-surface', 'frosted');
              } else if (r.width >= baseRect.width * minWRatio && r.height >= baseRect.height * minHRatio) {
                applyRole(el, 'data-ag-cny27-surface', surfaceKind);
              }
            }
            if (depth < maxDepth && el.children) {
              for (let i = 0; i < el.children.length; i++) q.push([el.children[i], depth + 1]);
            }
          }
        };

        if (foundMain) {
          // Clear EVERY neutral opaque ancestor between activeCard and foundMain (no depth limit).
          for (let el = activeCard.parentElement; el && el !== foundMain; el = el.parentElement) {
            const cs = parseNeutralOpaqueBg(el);
            if (!cs) continue;
            const kind = cs.position === 'sticky' || cs.position === 'fixed' ? 'frosted' : 'canvas';
            applyRole(el, 'data-ag-cny27-surface', kind);
          }
          harmonizeTree(foundMain, 'canvas', 12, 220, 0.45, 0.22);
        }
        harmonizeTree(foundSide, 'sidebar-inner', 10, 120, 0.65, 0.25);
        harmonizeTree(foundTitle, 'titlebar-inner', 6, 48, 0.35, 0.5);

        for (const el of [...tagged]) {
          if (!keep.has(el) || !el.isConnected) {
            try {
              el.removeAttribute('data-ag-cny27-ui');
              el.removeAttribute('data-ag-cny27-ui-pos');
              el.removeAttribute('data-ag-cny27-surface');
            } catch {}
            tagged.delete(el);
          }
        }

        mountBackdrop(foundMain, frameTop);
        mountSidebarOrnament(foundSide);
      }

      function draw(dt, intensity, time, bloom) {
        if (!skyCtx || !skyW || !skyH) return;
        const allowSky = config.enabled && config.fullUiEnabled !== false &&
          config.fullUiAmbientLanterns !== false && config.sparksEnabled !== false &&
          !motion.matches && skyW >= 540 && skyGutter >= 80;
        if (!allowSky) {
          if (skyDirty) {
            skyCtx.clearRect(0, 0, skyW, skyH);
            skyDirty = false;
          }
          return;
        }
        skyCtx.clearRect(0, 0, skyW, skyH);
        skyDirty = true;
        const lightMode = doc.documentElement.getAttribute('data-ag-cny27-theme') === 'light';
        const baseAlpha = lightMode ? 0.46 : 0.78;
        const pulse = Math.max(0, 1 - (time - bloom) * 1.15);
        const speedMul = 1 + intensity * 0.45;
        for (let i = 0; i < skyLanterns.length; i++) {
          const item = skyLanterns[i];
          item.phase = (item.phase + dt * item.speed * speedMul) % 1;
          const p = item.phase;
          const fade = Math.min(1, p * 6.5, (1 - p) * 5.2);
          if (fade <= 0.01) continue;
          const lane = 12 + skyGutter * item.u;
          const marginX = item.side < 0 ? lane : skyW - lane;
          const x = marginX + Math.sin(time * 0.72 + i * 2.1) * item.sway * 0.6;
          const y = skyH * (0.92 - p * 0.82);
          const s = item.size * (0.85 + 0.25 * (1 - p));
          const alpha = fade * baseAlpha * (0.72 + 0.28 * intensity + 0.22 * pulse);
          blit(skyCtx, sprites.orange, x, y, 13 * s, alpha * (lightMode ? 0.34 : 0.48));
          skyCtx.save();
          skyCtx.globalAlpha = Math.min(1, alpha);
          skyCtx.translate(x, y);
          skyCtx.beginPath();
          skyCtx.moveTo(-4.4 * s, -5.8 * s);
          skyCtx.quadraticCurveTo(0, -7.2 * s, 4.4 * s, -5.8 * s);
          skyCtx.lineTo(3.2 * s, 4.2 * s);
          skyCtx.quadraticCurveTo(0, 5.2 * s, -3.2 * s, 4.2 * s);
          skyCtx.closePath();
          skyCtx.fillStyle = lightMode ? '#d96b27' : '#ff9838';
          skyCtx.fill();
          skyCtx.fillStyle = '#fff5c8';
          skyCtx.fillRect(-1.5 * s, 0.8 * s, 3 * s, 2.4 * s);
          skyCtx.restore();
        }
      }

      function syncState(next) {
        if (config.enabled && config.fullUiEnabled !== false) {
          doc.documentElement?.setAttribute('data-ag-cny27-ui-state', next);
        }
      }

      return { scan, draw, syncState, clearAll };
    }

    const fullUi = createFullUi();

    function layer(parent, name, tag = 'div') {
      const node = doc.createElement(tag);
      node.className = 'ag-cny27-' + name;
      parent.appendChild(node);
      return node;
    }

    function createFrieze() {
      // The painting clips at the corners. Its sibling is free to sit on the
      // outside edge, without participating in the host's flex layout.
      frieze = layer(card, 'frieze');
      frieze.setAttribute(OWNED_ATTR, '1');
      frieze.setAttribute('data-ag-i18n-ignore', '1');
      frieze.setAttribute('aria-hidden', 'true');
      frieze.contentEditable = 'false';
      parade = layer(frieze, 'parade');
      tablet = layer(parade, 'tablet');
      layer(tablet, 'days');
      garden = layer(frieze, 'garden');
      passage = layer(frieze, 'passage', 'canvas');
      garland = createGarland(layer(garden, 'garland', 'canvas'), motion, config, sprites);
      const walkers = createWalkers(layer(garden, 'walkers', 'canvas'),
        layer(parade, 'visitors', 'canvas'), passage, motion, sprites);
      return { embers: layer(parade, 'embers', 'canvas'), walkers };
    }

    const SPRING_FESTIVALS = [
      Date.UTC(2027, 1, 6),
      Date.UTC(2028, 0, 26),
      Date.UTC(2029, 1, 13),
      Date.UTC(2030, 1, 3),
      Date.UTC(2031, 0, 23),
    ];
    function updateTablet(force = false) {
      const now = Date.now();
      if (!force && now < nextTabletAt) return;
      // Count civil days in China, including when a window stays open overnight.
      const day = 86400000;
      const bj = now + 8 * 3600000;
      const bjDay = Math.floor(bj / day);
      nextTabletAt = (bjDay + 1) * day - 8 * 3600000;
      let targetDay = SPRING_FESTIVALS[SPRING_FESTIVALS.length - 1] / day;
      for (let i = 0; i < SPRING_FESTIVALS.length; i++) {
        const festivalDay = SPRING_FESTIVALS[i] / day;
        // Keep festive greeting through Lantern Festival (Day 15, +14 days), then count down to next year.
        if (bjDay <= festivalDay + 14) {
          targetDay = festivalDay;
          break;
        }
      }
      const days = targetDay - bjDay;
      const label = days > 0 ? String(days) : days === 0 ? '新春大吉' : '喜气洋洋';
      if (tablet.firstElementChild.dataset.value === label) return;
      tablet.firstElementChild.dataset.value = label;
      tablet.toggleAttribute('data-counting', days > 0);
    }

    const POPUP_SEL = '[role="menu"], [role="dialog"], [role="listbox"]';
    const CONTROL_SEL = 'a, button, input, textarea, [role="button"], [contenteditable="true"]';
    const PROSE_SEL = 'p, pre, li, code, table, blockquote, figure, img, video';
    // Returns 0 (clear) or 2 (anything the user needs to read or click).
    function obstructionLevel(x, y) {
      const hit = doc.elementFromPoint(x, y);
      if (!hit) return 0;
      if (hit.closest?.('[data-ag-cny27-owned="1"]')) return 0;
      const cached = hitCache.get(hit);
      if (cached !== undefined) return cached;
      let level = 0;
      if (!hit.contains(card)) {
        if (hit.closest(POPUP_SEL)) {
          level = 2;
        } else {
          const ctrl = hit.closest(CONTROL_SEL);
          if (ctrl) {
            // Any real control wins over decoration, including small toolbar
            // icon buttons; a 24px button is still something the user must see.
            level = 2;
          } else if (hit.closest(PROSE_SEL)) {
            level = 2;
          } else {
            for (let n = hit.firstChild; n; n = n.nextSibling) {
              if (n.nodeType === 3 && n.nodeValue && n.nodeValue.trim().length) { level = 2; break; }
            }
          }
        }
      }
      hitCache.set(hit, level);
      return level;
    }
    function occupied(x, y) {
      return obstructionLevel(x, y) >= 2;
    }

    function garlandFits(box) {
      // Children scale with the east street. Check clipping ancestors too:
      // the pane can be narrower than the window and must never gain a scrollbar.
      const scale = box.width / 256;
      if (!scale || box.top + scale * 134 > card.getBoundingClientRect().bottom + 1) return false;
      const edge = box.right + scale * 48;
      if (edge > doc.documentElement.clientWidth) return false;
      for (let el = card.parentElement; el; el = el.parentElement) {
        if (getComputedStyle(el).overflowX !== 'visible' && edge > el.getBoundingClientRect().right) return false;
      }
      for (let y = 14; y < 134; y += 28) {
        if (occupied(box.right + 10 * scale, box.top + y * scale) ||
            occupied(box.right + 28 * scale, box.top + y * scale)) return false;
      }
      return true;
    }

    function setObstructed(node, level) {
      const next = level > 0 ? 'hard' : '';
      const prev = node.getAttribute('data-obstructed') || '';
      if (prev === next) return false;
      if (next) node.setAttribute('data-obstructed', next);
      else node.removeAttribute('data-obstructed');
      return !next;
    }

    function checkClearance() {
      // Yield either end independently as soon as text, media, a control or a
      // popup approaches the art; readability always beats showing the street.
      if (!frieze || doc.hidden) return;
      lastProbe = performance.now();
      hitCache.clear();
      let maxSideLevel = 0;
      let revealed = false;
      const west = parade.getBoundingClientRect();
      const east = garden.getBoundingClientRect();
      for (const [side, box] of [[parade, west], [garden, east]]) {
        let level = box.top < 0 ? 2 : 0;
        if (!config.friezeAlwaysVisible) {
          const y0 = box.bottom - 10, y1 = box.top + 14;
          for (let x = box.left + 12; level < 2 && x < box.right; x += 48) {
            level = Math.max(level, obstructionLevel(x, y0), obstructionLevel(x, y1));
          }
        } else {
          // Even in always-visible mode, respect actual popups/menus/dialogs.
          const y0 = box.bottom - 10, y1 = box.top + 14;
          for (let x = box.left + 12; level < 2 && x < box.right; x += 48) {
            const h0 = doc.elementFromPoint(x, y0), h1 = doc.elementFromPoint(x, y1);
            if (h0?.closest?.(POPUP_SEL) || h1?.closest?.(POPUP_SEL)) level = 2;
          }
        }
        if (setObstructed(side, level)) revealed = true;
        if (side === garden) {
          const fits = garlandFits(box);
          garland.place(level < 2 && fits, !fits);
        }
        maxSideLevel = Math.max(maxSideLevel, level);
      }
      let midLevel = maxSideLevel;
      if (midLevel < 2 && !config.friezeAlwaysVisible && east.left > west.right) {
        const y0 = west.bottom - 10, y1 = west.top + 14;
        for (let x = west.right + 10; midLevel < 2 && x < east.left; x += 40) {
          midLevel = Math.max(midLevel, obstructionLevel(x, y0), obstructionLevel(x, y1));
        }
      }
      if (setObstructed(passage, midLevel)) revealed = true;
      hitCache.clear();
      if (revealed) scene?.reveal();
    }

    function transition(next, duration = 0) {
      if (!stage) return;
      clearTimeout(timer);
      state = next;
      stage.dataset.state = next;
      stage.toggleAttribute('data-busy', next === 'thinking');
      fullUi.syncState(next);
      litState();
      if (duration) timer = setTimeout(() => transition('idle'), duration);
    }

    function showLevel(value, reset = false, compressed = false) {
      pct = Math.max(0, Math.min(100, Number(value) || 0));
      if (!stage) return;
      garland.update(pct, reset, compressed);
      litState();
    }

    function readLevel(reset) {
      if (!panelRef?.isConnected) panelRef = card.querySelector('#ag-pulse-status-bar');
      const reading = panelRef ? dashboardLevel(panelRef) : null;
      dashboard = reading?.pct ?? null;
      const value = dashboard ?? fallback;
      if (!modelRef?.isConnected) modelRef = card.querySelector('[data-testid="model-selector-trigger"]');
      const model = modelRef?.textContent || '';
      const key = [conversation, model, reading ? 'panel' : 'db', reading?.capacity ?? fallbackCapacity].join('|');
      const changed = reset || key !== levelKey;
      levelKey = key;

      // There is no explicit compaction notification. Ignore missing values,
      // small corrections and changes of model, source or context capacity.
      const drop = !changed && conversation && value > 0 && pct - value >= 15;
      if (drop) {
        const now = performance.now();
        if (!pendingDrop || Math.abs(value - pendingDrop.value) > 2) {
          pendingDrop = { value, since: now };
          return;
        }
        if (now - pendingDrop.since < 350) return;
      }
      pendingDrop = null;
      if (changed || value !== pct) showLevel(value, changed || !value, Boolean(drop));
    }

    function updateText() {
      if (!stage) return;
      // Range measurement leaves the selection and IME untouched. Blanking
      // the whole painting is unnecessary when the text ends left of the moon.
      const raw = editor ? (editor.value !== undefined ? editor.value : editor.textContent || '') : '';
      if (raw === lastText && dims === lastTextDims) return;
      lastText = raw;
      lastTextDims = dims;
      const placeholder = editor?.nextElementSibling;
      const filled = Boolean(raw.trim());
      const element = filled ? editor : placeholder?.matches('p') ? placeholder : null;
      let overlap = Boolean(editor?.value);
      let inset = 0;
      const pw = painting.clientWidth;
      if (element && !overlap) {
        if (!textRange) textRange = doc.createRange();
        textRange.selectNodeContents(element);
        const bounds = painting.getBoundingClientRect();
        const end = Math.min(textRange.getBoundingClientRect().right, element.getBoundingClientRect().right);
        const scale = pw / (bounds.width || 1);
        inset = Math.max(0, Math.ceil((end + 5 - bounds.left) * scale));
        overlap = inset > pw * .59;
      }
      // Never uncover the text when crossing the fade threshold.
      const mask = Math.min(inset, Math.ceil(pw * .59)) + 'px';
      if (lastMask !== mask) {
        lastMask = mask;
        painting.style.setProperty('--cny-inset', mask);
      }
      if (lastFilled !== overlap) {
        lastFilled = overlap;
        stage.toggleAttribute('data-filled', overlap);
      }
    }

    function fit() {
      if (!stage) return;
      const box = stage.getBoundingClientRect();
      const w = stage.clientWidth, h = stage.clientHeight;
      if (!w || !h) return;
      // Work in local CSS pixels, also when the host applies zoom. The
      // dashboard, model and voice controls always get an opaque background.
      const y = footer?.getBoundingClientRect().top;
      const bottom = y > box.top ? (y - box.top) * h / box.height : h - 36;
      const cut = Math.max(0, Math.min(h, Math.floor(bottom) - 1));
      const span = Math.round(w * .64);
      const height = Math.min(cut, 82, Math.round(span / 2.8));
      const width = Math.min(span, Math.round(height * (span < 295 ? 3.55 : 10.9)), 520);
      const marketWidth = width < 295 ? width : Math.round(width * .355);
      // New chats have a workspace selector inside the shell or as an in-flow
      // strip right above it. Rise by the actual header height, never by popups.
      let above = shell ? (box.top - shell.getBoundingClientRect().top) * h / box.height : 0;
      if (above < 16) {
        const hostEl = shell || card;
        const prev = hostEl?.previousElementSibling;
        if (prev && typeof prev.getBoundingClientRect === 'function' && typeof root.getComputedStyle === 'function') {
          const prevPos = root.getComputedStyle(prev).position;
          if (prevPos !== 'absolute' && prevPos !== 'fixed') {
            const pr = prev.getBoundingClientRect();
            const gap = box.top - pr.bottom;
            if (pr.height >= 18 && pr.height <= 44 && gap >= -2 && gap <= 14 &&
                prev.querySelector?.('button, [role="button"]')) {
              above = (box.top - pr.top) * h / box.height;
            }
          }
        }
      }
      const shelf = above >= 16 ? Math.round(above) : 0;
      const next = [w, h, cut, shelf, root.devicePixelRatio].join('/');
      if (dims !== next) {
        dims = next;
        frieze.style.setProperty('--cny-shelf', shelf + 'px');
        stage.style.setProperty('--cny-cut', cut + 'px');
        painting.style.width = width + 'px';
        painting.style.height = height + 'px';
        stall.style.width = marketWidth + 'px';
        stage.toggleAttribute('data-small', width < 295);
        stage.toggleAttribute('data-tall', cut > height);
        scene.resize(width, height, marketWidth);
        checkClearance();
      }
      updateText();
    }

    function illuminate() {
      if (config.cacheGlowEnabled !== false && !motion.matches) {
        stall?.animate([{ filter: 'brightness(1.46)' }, { filter: 'brightness(1)' }],
          { duration: 950, easing: 'ease-out' });
      }
    }
    function celebrate() {
      if (!stage || config.fireworksEnabled === false) return;
      scene.burst();
      if (state !== 'thinking') transition('complete', 1220);
    }
    function send() {
      const now = performance.now();
      if (!stage || state === 'thinking' || now - lastSend < 260) return;
      cancelled = false;
      lastSend = now;
      transition('sending', 1150);
    }
    function stopVisible() {
      const list = card.querySelectorAll(STOP);
      for (let i = 0; i < list.length; i++) {
        const node = list[i];
        if (node.hidden) continue;
        if (node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden') return true;
      }
      return false;
    }
    function observeThinking() {
      if (stopVisible()) {
        clearTimeout(finish);
        finish = 0;
        if (state !== 'thinking') {
          cancelled = false;
          transition('thinking');
        }
      } else if (state === 'thinking' && !finish) {
        // React can replace the stop control momentarily between tool calls.
        finish = setTimeout(() => {
          finish = 0;
          if (!card?.isConnected || stopVisible() || state !== 'thinking') return;
          transition('idle');
          if (!cancelled && !doc.hidden) celebrate();
          cancelled = false;
        }, 380);
      }
    }
    function release() {
      clearTimeout(timer);
      clearTimeout(finish);
      clearTimeout(scrollProbe);
      finish = 0;
      changes?.disconnect();
      resize?.disconnect();
      scene?.destroy();
      fullUi.clearAll();
      stage?.remove();
      frieze?.remove();
      shell?.removeAttribute('data-ag-cny27-shell');
      card?.removeAttribute('data-ag-cny27-card');
      try {
        doc.querySelectorAll('[data-ag-cny27-unclip]').forEach(el => el.removeAttribute('data-ag-cny27-unclip'));
      } catch {}
      shell = frieze = tablet = parade = garden = garland = passage = null;
      panelRef = modelRef = textRange = null;
      lastText = null;
      lastTextDims = lastMask = '';
      lastFilled = false;
      nextTabletAt = 0;
      levelKey = '';
      pendingDrop = null;
      card = stage = painting = stall = scene = resize = changes = editor = footer = null;
      dims = '';
      state = 'idle';
      cancelled = false;
    }
    function queueRefresh() {
      if (!scheduled && !doc.hidden && !destroyed) {
        scheduled = requestAnimationFrame(() => {
          scheduled = 0;
          refresh(false);
        });
      }
    }
    function queueText() {
      if (!textScheduled && !doc.hidden && !destroyed) {
        textScheduled = requestAnimationFrame(() => {
          textScheduled = 0;
          updateText();
        });
      }
    }
    function mount(next) {
      release();
      if (!next) return;
      card = next;
      shell = card.closest('.surface-composer');
      if (shell === card) shell = null;
      shell?.setAttribute('data-ag-cny27-shell', '');
      // Unclip tight non-scrolling composer dock wrappers that would slice the 56px rim frieze.
      if (typeof root.getComputedStyle === 'function' && typeof card.getBoundingClientRect === 'function') {
        const cardH = card.getBoundingClientRect().height || 0;
        let cur = (shell || card).parentElement;
        for (let i = 0; i < 6 && cur && cur !== doc.body && cur !== doc.documentElement; i++, cur = cur.parentElement) {
          const cs = root.getComputedStyle(cur);
          if (cs.overflowY === 'auto' || cs.overflowY === 'scroll' || cs.overflowX === 'auto' || cs.overflowX === 'scroll') break;
          const r = cur.getBoundingClientRect();
          if (r.height > cardH + 140) break;
          if (cs.overflowY === 'hidden' || cs.overflowX === 'hidden' || cs.overflow === 'hidden' ||
              cs.overflowY === 'clip' || cs.overflowX === 'clip') {
            cur.setAttribute('data-ag-cny27-unclip', '1');
          }
        }
      }
      const positioned = getComputedStyle(card).position !== 'static';
      card.setAttribute('data-ag-cny27-card', positioned ? 'positioned' : 'static');
      stage = layer(card, 'stage');
      stage.setAttribute(OWNED_ATTR, '1');
      stage.setAttribute('data-ag-i18n-ignore', '1');
      stage.setAttribute('aria-hidden', 'true');
      stage.contentEditable = 'false';
      stage.dataset.state = 'idle';
      painting = layer(stage, 'painting');
      layer(painting, 'sky');
      layer(painting, 'eaves');
      stall = layer(painting, 'market');
      const { embers, walkers } = createFrieze();
      scene = createProcession(layer(painting, 'sparks', 'canvas'), motion, embers, garland, walkers, sprites, fullUi);
      layer(stage, 'rail');
      resize = new ResizeObserver(fit);
      resize.observe(stage);
      if (shell) resize.observe(shell);
      changes = new MutationObserver(records => {
        let structural = false, edited = false;
        for (let i = 0; i < records.length; i++) {
          const target = records[i].target;
          if (stage.contains(target) || frieze.contains(target)) continue;
          if (editor?.contains(target)) edited = true;
          else { structural = true; break; }
        }
        if (structural) queueRefresh();
        else if (edited) queueText();
      });
      changes.observe(card, { childList: true, subtree: true, attributes: true,
        attributeFilter: ['data-testid', 'aria-label', 'hidden', 'aria-busy'] });
    }
    function syncTheme() {
      const tone = detectLightTheme(doc) ? 'light' : 'dark';
      if (doc.documentElement.getAttribute('data-ag-cny27-theme') !== tone) {
        doc.documentElement.setAttribute('data-ag-cny27-theme', tone);
      }
    }
    function refresh(full = true) {
      if (destroyed || !config.enabled || doc.hidden) return;
      const next = full || !card?.isConnected ? findComposerCard(doc) : card;
      const id = conversationOf(next);
      const switched = id !== conversation;
      if (switched) {
        if (conversation || telemetryReady) fallback = 0;
        fallbackCapacity = 0;
        conversation = id;
        requestId = '';
        awaitingCache = false;
        telemetryReady = false;
      }
      const reset = switched || card !== next || (next && (!stage?.isConnected || !frieze?.isConnected));
      if (reset) mount(next);
      syncTheme();
      if (!card) {
        fullUi.scan(null, true);
        return;
      }
      fullUi.scan(card, reset);
      editor = card.querySelector(EDITOR);
      const tools = card.querySelector(FOOTER);
      if (footer !== tools) {
        if (footer) resize.unobserve(footer);
        footer = tools;
        if (footer) resize.observe(footer);
      }
      readLevel(reset);
      fit();
      updateTablet(reset);
      if (reset || (full && performance.now() - lastProbe > 350)) checkClearance();
      observeThinking();
    }
    function poll() {
      if (destroyed || doc.hidden) return;
      if (leaseMs > 0 && performance.now() > leaseDeadline) {
        api.destroy();
        return;
      }
      if (!config.enabled) return;
      if (!card?.isConnected || !stage?.isConnected || !frieze?.isConnected ||
          conversationOf(card) !== conversation) {
        refresh(true);
        return;
      }
      syncTheme();
      fullUi.scan(card, false);
      readLevel(false);
      updateTablet(false);
      observeThinking();
      if (performance.now() - lastProbe > 2000) checkClearance();
    }
    function syncConfig(next = {}) {
      const toggle = config.contextMeterEnabled;
      const fullUiToggle = config.fullUiEnabled;
      const friezeToggle = config.friezeAlwaysVisible;
      Object.assign(config, next);
      if (config.enabled) {
        refresh(true);
        if (fullUiToggle !== config.fullUiEnabled) {
          fullUi.scan(card, true);
        }
        if (friezeToggle !== config.friezeAlwaysVisible) checkClearance();
        if (toggle !== config.contextMeterEnabled) showLevel(pct, true);
        else litState();
      } else {
        release();
        doc.documentElement.removeAttribute('data-ag-cny27-theme');
      }
      return { ok: true };
    }
    function onKey(event) {
      if (!card?.contains(event.target) || event.isComposing) return;
      if (event.key === 'Escape' && state === 'thinking') cancelled = true;
      if (event.key === 'Enter' && editor?.contains(event.target) && !event.shiftKey &&
        !event.altKey && !event.metaKey && !event.ctrlKey) send();
    }
    function onClick(event) {
      if (!card?.contains(event.target)) return;
      if (event.target.closest?.(STOP)) cancelled = true;
      const button = event.target.closest?.(SEND);
      if (button && !button.disabled) send();
    }
    function onInput(event) {
      if (card?.contains(event.target)) updateText();
    }
    function onScroll() {
      if (!frieze || doc.hidden) return;
      clearTimeout(scrollProbe);
      const wait = 70 - (performance.now() - lastProbe);
      if (wait <= 0) checkClearance();
      else scrollProbe = setTimeout(checkClearance, wait);
    }
    const onVisibility = () => {
      if (!doc.hidden && leaseMs > 0) {
        // Grant a grace window after system sleep or hidden-tab timer throttling.
        leaseDeadline = Math.max(leaseDeadline, performance.now() + Math.min(leaseMs, 15000));
      }
      refresh(true);
    };
    const onResize = () => {
      checkClearance();
      if (card) fullUi.scan(card, true);
    };
    const listeners = { input: onInput, click: onClick, keydown: onKey, scroll: onScroll, visibilitychange: onVisibility };
    root.addEventListener('resize', onResize);
    for (const [name, handler] of Object.entries(listeners)) doc.addEventListener(name, handler, true);
    refresh(true);
    const interval = setInterval(poll, 520);
    const api = {
      ok: true,
      syncConfig,
      getActiveConversationId: () => card?.isConnected ? conversationOf(card) : '',
      heartbeat(ownerToken = '', ttlMs = 0) {
        if (destroyed) return { ok: false, unmounted: true };
        const ttl = Number(ttlMs) || 0;
        if (ttl > 0) {
          leaseOwner = String(ownerToken || leaseOwner);
          leaseMs = Math.max(10000, ttl);
          leaseDeadline = performance.now() + leaseMs;
        } else {
          leaseMs = 0;
          leaseDeadline = Infinity;
        }
        return { ok: true, owner: leaseOwner };
      },
      setDemoContext(value, compressed = false) {
        fallback = value;
        if (dashboard == null) showLevel(value, false, compressed);
      },
      launchFirework: celebrate,
      updateTelemetry(data = {}) {
        if (destroyed) return { ok: false };
        if (data.conversationId && conversation && data.conversationId !== conversation) {
          refresh(true);
          if (conversation && data.conversationId !== conversation) return { ok: false, changed: true };
        }
        if (Number.isFinite(data.contextPct)) {
          fallback = data.contextPct;
          fallbackCapacity = data.maxTokens || 0;
          if (card && !doc.hidden) readLevel(!telemetryReady && dashboard == null);
        }
        if (data.latestRequestId && data.latestRequestId !== requestId) {
          requestId = data.latestRequestId;
          awaitingCache = telemetryReady;
        }
        if (awaitingCache && requestId === data.latestRequestId && Number.isFinite(data.cacheHitPct)) {
          awaitingCache = false;
          if (data.cacheHitPct >= 70) illuminate();
        }
        telemetryReady = true;
        return { ok: true };
      },
      destroy() {
        if (destroyed) return;
        destroyed = true;
        clearInterval(interval);
        cancelAnimationFrame(scheduled);
        cancelAnimationFrame(textScheduled);
        root.removeEventListener('resize', onResize);
        for (const [name, handler] of Object.entries(listeners)) doc.removeEventListener(name, handler, true);
        release();
        style.remove();
        doc.documentElement.removeAttribute('data-ag-cny27-theme');
        if (root.__agCny27Voxel === api) {
          try { delete root.__agCny27Voxel; } catch {}
        }
      }
    };
    return api;
  };
})(globalThis);
