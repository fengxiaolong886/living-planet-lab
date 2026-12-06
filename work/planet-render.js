// Terrain is an original, procedural illustration. The ecological model runs independently.
function noiseHash(x, y, z) {
  const mixed = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177);
  return ((Math.imul(mixed ^ (mixed >>> 13), 1274126177) ^ (mixed >>> 17)) >>> 0) / 4294967295;
}

function noise(x, y, z) {
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = a => a * a * (3 - 2 * a);
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const u = smooth(x - xi);
  const v = smooth(y - yi);
  const w = smooth(z - zi);
  const low = mix(mix(noiseHash(xi, yi, zi), noiseHash(xi + 1, yi, zi), u), mix(noiseHash(xi, yi + 1, zi), noiseHash(xi + 1, yi + 1, zi), u), v);
  const high = mix(mix(noiseHash(xi, yi, zi + 1), noiseHash(xi + 1, yi, zi + 1), u), mix(noiseHash(xi, yi + 1, zi + 1), noiseHash(xi + 1, yi + 1, zi + 1), u), v);
  return mix(low, high, w);
}

function makeTerrain() {
  const width = 800;
  const height = 400;
  const pixels = new Uint8ClampedArray(width * height * 3);
  for (let row = 0; row < height; row++) {
    const lat = (row + .5) / height * Math.PI - Math.PI / 2;
    const y = Math.sin(lat);
    const slice = Math.cos(lat);
    for (let col = 0; col < width; col++) {
      const lon = (col + .5) / width * TURN - Math.PI;
      const x = Math.sin(lon) * slice;
      const z = Math.cos(lon) * slice;
      const drift = noise(x * 4 + 48, y * 4 + 71, z * 4 + 33) - .5;
      const macro = noise(x * 3.0 + 9 + drift * .8, y * 3.0 + 28 - drift, z * 3.0 + 12);
      const ridge = noise(x * 7.5 + 18, y * 7.5 + 54, z * 7.5 + 19);
      const detail = noise(x * 16 + 25, y * 16 + 30, z * 16 + 63);
      const fine = noise(x * 35 + 85, y * 35 + 22, z * 35 + 37);
      const heightAt = macro * .66 + ridge * .22 + detail * .089 + fine * .031;
      const coast = .495;
      const index = (row * width + col) * 3;
      const grain = (noiseHash(col, row, 91) - .5) * 7;

      if (heightAt >= coast) {
        const elevation = clamp((heightAt - coast) * 2.8, 0, 1);
        const contour = Math.pow(1 - Math.abs(Math.sin(heightAt * 305)), 10) * 17;
        const shoreline = Math.max(0, 1 - (heightAt - coast) * 58) * 16;
        const folds = (ridge - .5) * 38 + (fine - .5) * 18 + grain;
        pixels[index] = 53 + elevation * 107 + contour + shoreline + folds;
        pixels[index + 1] = 109 + elevation * 79 + contour + shoreline + folds;
        pixels[index + 2] = 72 + elevation * 43 + contour * .56 + shoreline * .49 + folds * .65;
      } else {
        const shallow = Math.max(0, 1 - (coast - heightAt) * 8);
        const shore = Math.max(0, 1 - (coast - heightAt) * 91) * 27;
        const contour = Math.pow(1 - Math.abs(Math.sin(heightAt * 198)), 13) * shallow * 9;
        const texture = detail * 11 + grain;
        pixels[index] = 12 + shallow * 14 + shore + texture * .5;
        pixels[index + 1] = 46 + shallow * 46 + shore + contour + texture;
        pixels[index + 2] = 53 + shallow * 34 + shore * .63 + contour + texture;
      }
    }
  }
  return { width, height, pixels };
}

function cameraAt(yaw, pitch) {
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  const sp = Math.sin(pitch);
  const cp = Math.cos(pitch);
  return { right: [cy, 0, -sy], up: [-sp * sy, cp, -sp * cy], front: [cp * sy, sp, cp * cy] };
}

function globeView(canvas) {
  const ctx = canvas.getContext('2d');
  const globe = document.createElement('canvas');
  const background = document.createElement('canvas');
  const terrain = makeTerrain();
  const disc = globe.getContext('2d');
  const stars = Array.from({ length: 190 }, (_, index) => [noiseHash(index, 32, 11), noiseHash(index, 64, 21), noiseHash(index, 96, 51)]);
  const light = norm([-.50, .46, .80]);
  let width = 0;
  let height = 0;
  let radius = 0;
  let cx = 0;
  let cy = 0;
  let yaw = 0;
  let pitch = 0;
  let camera = cameraAt(0, 0);
  let discDirty = true;
  let hits = [];

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx = width * .5;
    cy = height * .505;
    radius = Math.min(width * .406, height * .424);
    const size = Math.round(clamp(radius * 2.25, 212, 510));
    globe.width = size;
    globe.height = size;
    background.width = canvas.width;
    background.height = canvas.height;
    const backdrop = background.getContext('2d');
    backdrop.scale(dpr, dpr);

    const halo = backdrop.createRadialGradient(cx, cy, radius * .65, cx, cy, radius * 1.49);
    halo.addColorStop(0, '#5bba8954');
    halo.addColorStop(.6, '#4d9d794d');
    halo.addColorStop(1, '#234f3800');
    backdrop.fillStyle = halo;
    backdrop.fillRect(0, 0, width, height);

    for (const [x, y, shade] of stars) {
      backdrop.beginPath();
      backdrop.arc(x * width, y * height, .33 + shade * .75, 0, TURN);
      backdrop.fillStyle = `rgba(195,230,217,${.12 + shade * .48})`;
      backdrop.fill();
    }
    const orbitWidth = Math.min(radius * 1.73, width * .64);
    backdrop.strokeStyle = '#93c9a96b';
    backdrop.lineWidth = .75;
    backdrop.beginPath();
    backdrop.ellipse(cx, cy + radius * .06, orbitWidth, radius * .31, -.24, 0, TURN);
    backdrop.stroke();
    backdrop.strokeStyle = '#88ba9b31';
    backdrop.beginPath();
    backdrop.ellipse(cx, cy, radius * 1.085, radius * 1.085, 0, 0, TURN);
    backdrop.stroke();
    discDirty = true;
  }

  function paintDisc() {
    const size = globe.width;
    const image = disc.createImageData(size, size);
    const buffer = image.data;
    const { right, up, front } = camera;
    for (let row = 0; row < size; row++) {
      const y = 1 - (row + .5) / size * 2;
      for (let col = 0; col < size; col++) {
        const x = (col + .5) / size * 2 - 1;
        const radial = x * x + y * y;
        if (radial > 1) continue;
        const z = Math.sqrt(1 - radial);
        const latitude = Math.asin(clamp(x * right[1] + y * up[1] + z * front[1], -1, 1));
        const longitude = Math.atan2(x * right[0] + y * up[0] + z * front[0], x * right[2] + y * up[2] + z * front[2]);
        const ty = Math.min(terrain.height - 1, Math.floor((latitude / Math.PI + .5) * terrain.height));
        const tx = Math.min(terrain.width - 1, Math.floor((longitude / TURN + .5) * terrain.width));
        const source = (ty * terrain.width + tx) * 3;
        const index = (row * size + col) * 4;
        const shade = .42 + .69 * Math.max(0, x * light[0] + y * light[1] + z * light[2]);
        const rim = Math.pow(1 - z, 5) * (25 + Math.max(0, -x + y) * 18);
        buffer[index] = terrain.pixels[source] * shade + rim * .43;
        buffer[index + 1] = terrain.pixels[source + 1] * shade + rim * 1.32;
        buffer[index + 2] = terrain.pixels[source + 2] * shade + rim * 1.24;
        buffer[index + 3] = Math.min(255, (1 - Math.sqrt(radial)) * size * 140);
      }
    }
    disc.putImageData(image, 0, 0);
    discDirty = false;
  }

  function project(point) {
    return {
      x: cx + radius * dot(point, camera.right),
      y: cy - radius * dot(point, camera.up),
      depth: dot(point, camera.front),
    };
  }

  function drawZone(point, size, opacity) {
    const basis = tangent(Math.abs(point[1]) < .9 ? [0, 1, 0] : [1, 0, 0], point);
    const cross = [point[1] * basis[2] - point[2] * basis[1], point[2] * basis[0] - point[0] * basis[2], point[0] * basis[1] - point[1] * basis[0]];
    const angle = 2 * Math.asin(size / 2);
    const edge = Array.from({ length: 40 }, (_, index) => {
      const bearing = index / 40 * TURN;
      return project(point.map((value, axis) => value * Math.cos(angle) + (basis[axis] * Math.cos(bearing) + cross[axis] * Math.sin(bearing)) * Math.sin(angle)));
    });
    if (edge.every(p => p.depth >= 0)) {
      ctx.beginPath();
      edge.forEach(p => ctx.lineTo(p.x, p.y));
      ctx.closePath();
      ctx.fillStyle = `rgba(244,119,101,${opacity * .13})`;
      ctx.fill();
    }
    ctx.beginPath();
    for (let index = 0; index < edge.length; index++) {
      const a = edge[index];
      const b = edge[(index + 1) % edge.length];
      if (a.depth >= 0 && b.depth >= 0) {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    }
    ctx.lineWidth = 1.05;
    ctx.strokeStyle = `rgba(255,157,137,${opacity * .75})`;
    ctx.stroke();
  }

  function paint(world, selected) {
    if (!radius) resize();
    if (discDirty) paintDisc();
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(background, 0, 0, width, height);
    ctx.drawImage(globe, cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TURN);
    ctx.strokeStyle = '#9adfbb89';
    ctx.lineWidth = 1;
    ctx.stroke();
    if (world.danger > 0) {
      for (const hazard of world.hazards) drawZone(hazard, hazardRadius(world), .39 + world.danger * .006);
    }

    for (const food of world.food) {
      const p = project(food.at);
      if (p.depth < 0) continue;
      const size = food.size * (.8 + .45 * p.depth);
      ctx.fillStyle = `rgba(210,255,135,${.38 + .52 * p.depth})`;
      ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
    }

    hits = world.creatures.map(creature => ({ ...project(creature.at), creature }))
      .filter(p => p.depth > .02).sort((a, b) => a.depth - b.depth);
    for (const p of hits) {
      const { creature } = p;
      const color = STRATEGIES[creature.strategy].color;
      const growth = world.ecology ? .66 + .34 * Math.min(1, creature.age / BUD_MATURITY_DAYS) : 1;
      const size = (.7 + p.depth * .3) * 3.25 * growth;
      const isSelected = creature.id === selected;
      const heading = Math.atan2(-dot(creature.heading, camera.up), dot(creature.heading, camera.right));
      if (isSelected && creature.target) {
        const target = project(creature.target);
        if (target.depth > 0) {
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(target.x, target.y);
          ctx.setLineDash([2, 4]);
          ctx.strokeStyle = '#e6ffc8a5';
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(heading);
      ctx.fillStyle = color;
      ctx.globalAlpha = .64 + .36 * p.depth;
      ctx.shadowColor = color;
      ctx.shadowBlur = isSelected ? 10 : 6;
      ctx.beginPath();
      ctx.ellipse(0, 0, size * 1.32, size * .73, 0, 0, TURN);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#27413b';
      ctx.beginPath();
      ctx.arc(size * .58, -.3, .78, 0, TURN);
      ctx.fill();
      ctx.restore();

      const freshMeal = world.time - creature.lastMeal;
      if (creature.lastMeal >= 0 && freshMeal < .16) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5 + freshMeal * 58, 0, TURN);
        ctx.strokeStyle = `rgba(211,252,145,${1 - freshMeal / .16})`;
        ctx.stroke();
      }
      if (!isSelected) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9, 0, TURN);
      ctx.strokeStyle = '#f1fce1';
      ctx.stroke();
      const tag = `#${String(creature.id).padStart(3, '0')}`;
      const tx = p.x + 13;
      const ty = p.y - 20;
      ctx.fillStyle = '#102a23e8';
      ctx.beginPath();
      ctx.roundRect(tx, ty, 40, 18, 4);
      ctx.fill();
      ctx.fillStyle = '#f2ffdf';
      ctx.font = '600 11px Segoe UI, sans-serif';
      ctx.fillText(tag, tx + 5, ty + 12.5);
    }
  }

  function rotate(dx, dy) {
    yaw = (yaw + dx) % TURN;
    pitch = clamp(pitch + dy, -Math.PI / 2, Math.PI / 2);
    camera = cameraAt(yaw, pitch);
    discDirty = true;
  }

  return {
    resize, paint, rotate,
    reset() { rotate(-yaw, -pitch); },
    focus(point) { rotate(Math.atan2(point[0], point[2]) - yaw, Math.asin(clamp(point[1], -1, 1)) - pitch); },
    front() { return camera.front; },
    hit(x, y) {
      let closest = null;
      let distance = 13;
      for (const p of hits) {
        const gap = Math.hypot(p.x - x, p.y - y);
        if (gap >= distance) continue;
        closest = p.creature;
        distance = gap;
      }
      return closest;
    },
  };
}

function drawTrend(canvas, series) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height || !series.length) return;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  const gap = 30;
  const bottom = height - 23;
  const right = width - 15;
  const max = Math.max(30, Math.ceil(Math.max(...series.map(point => Math.max(point.food, point.population))) / 30) * 30);
  const x = index => gap + 7 + (right - gap - 14) * index / Math.max(1, series.length - 1);
  const y = value => bottom - (bottom - 13) * value / max;
  ctx.font = '12px Segoe UI, Microsoft YaHei, sans-serif';
  for (let index = 0; index <= 3; index++) {
    const level = max / 3 * index;
    const py = y(level);
    ctx.strokeStyle = '#dfe7de';
    ctx.beginPath();
    ctx.moveTo(gap, py);
    ctx.lineTo(right, py);
    ctx.stroke();
    ctx.fillStyle = '#5d7065';
    ctx.textAlign = 'right';
    ctx.fillText(String(level), gap - 6, py + 4);
  }
  for (const [key, color] of [['food', '#849a40'], ['population', '#4c8468']]) {
    ctx.beginPath();
    series.forEach((point, index) => ctx.lineTo(x(index), y(point[key])));
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x(series.length - 1), y(series.at(-1)[key]), 3, 0, TURN);
    ctx.fillStyle = color;
    ctx.fill();
  }
  ctx.fillStyle = '#5d7065';
  ctx.textAlign = 'left';
  ctx.fillText(`第 ${series[0].day} 天`, gap, height - 4);
  if (series.length > 1) {
    ctx.textAlign = 'right';
    ctx.fillText(`第 ${series.at(-1).day} 天`, right, height - 4);
  }
  canvas.setAttribute('aria-label', `第 ${series.at(-1).day} 天，存活生物 ${series.at(-1).population} 个，可用食物 ${series.at(-1).food} 份`);
}
