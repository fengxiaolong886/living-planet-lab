// Browser controls and local persistence. No network requests are required.
const STORE = 'ai-life-planet.v1';
const ALLOWED_RATES = [1, 2, 4, 8];
const $ = id => document.getElementById(id);
const percent = value => `${Math.round(value)}%`;
const specimenId = id => `#${String(id).padStart(3, '0')}`;
const dayText = day => String(day).padStart(2, '0');

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    const state = saved?.world;
    if (saved?.version === 1 && Number.isFinite(state?.time) && state.creatures instanceof Array && state.food instanceof Array && state.trend?.length) return saved;
  } catch {
    // A browser that blocks local storage can still run an unsaved simulation.
  }
  return null;
}

const saved = load();
let world = enableWorldReproduction(saved?.world ?? newWorld());
let rate = ALLOWED_RATES.includes(saved?.rate) ? saved.rate : 1;
let paused = saved?.paused ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
let selected = saved?.selected ?? world.creatures[0]?.id ?? null;
let previousEventSignature = '';
let previousChoices = '';
let previousTrend = '';

const canvas = $('planet');
const view = globeView(canvas);
const rates = [...document.querySelectorAll('[data-rate]')];
const presets = [...document.querySelectorAll('[data-preset]')];

function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ version: 1, world, rate, paused, selected }));
  } catch {
    $('saveState').textContent = '此浏览器无法保存进度';
  }
}

function syncEnvironment() {
  for (const name of ['fertility', 'danger']) {
    $(name).value = world[name];
    $(`${name}Value`).textContent = percent(world[name]);
    $(name).parentElement.style.setProperty('--fill', percent(world[name]));
  }
  for (const button of presets) {
    const preset = PRESETS[button.dataset.preset];
    button.setAttribute('aria-pressed', String(preset.fertility === world.fertility && preset.danger === world.danger));
  }
}

function syncPlayback() {
  $('playLabel').textContent = paused ? '继续' : '暂停';
  $('playIcon').textContent = paused ? '▶' : 'Ⅱ';
  $('runStatus').textContent = paused ? '已暂停' : '运行中';
  $('live').classList.toggle('paused', paused);
  for (const button of rates) button.setAttribute('aria-pressed', String(Number(button.dataset.rate) === rate));
}

function updateSpecimen() {
  const live = world.creatures.find(creature => creature.id === selected);
  const archive = !live && (world.archived?.id === selected ? world.archived : world.ecology.lineage[selected]);
  const choices = [...world.creatures];
  if (world.archived) choices.push(world.archived);
  if (archive && archive !== world.archived) choices.push(archive);
  const signature = `${world.creatures.map(creature => creature.id).join(',')}|${world.archived?.id ?? ''}|${archive ? archive.id : ''}`;
  const menu = $('specimen');
  if (previousChoices !== signature || menu.options.length === 0) {
    const options = choices.map(creature => {
      const detail = creature === archive || creature === world.archived ? '已死亡' : STRATEGIES[creature.strategy].name;
      const generation = creature.generation ? ` · 第 ${creature.generation} 代` : '';
      return new Option(`${specimenId(creature.id)} · ${detail}${generation}`, creature.id);
    });
    menu.replaceChildren(...(options.length ? options : [new Option('没有可观察的个体', '')]));
    menu.disabled = choices.length === 0;
    previousChoices = signature;
  }
  const creature = live ?? archive ?? choices[0];
  $('specimenBody').hidden = !creature;
  $('noSpecimen').hidden = Boolean(creature);
  $('specimenYoungest').hidden = !newestWorldOffspring();
  if (!creature) return;
  const record = world.ecology.lineage[creature.id];
  const traits = record?.traits ?? creature.traits ?? STRATEGIES[creature.strategy];
  const archived = creature === archive || creature === world.archived;
  const hasVitals = Number.isFinite(creature.energy);
  selected = creature.id;
  menu.value = String(selected);
  $('specimenTitle').textContent = `个体 ${specimenId(selected)}`;
  $('strategy').textContent = STRATEGIES[creature.strategy]?.name ?? '谱系记录';
  $('action').parentElement.toggleAttribute('data-archived', archived);
  let action = creature.action;
  if (archived) {
    const death = creature.cause ?? (Number.isFinite(record?.diedAt) ? `第 ${Math.floor(record.diedAt) + 1} 天` : '');
    action = death ? `已死亡 · ${death}` : '已死亡';
  }
  $('action').textContent = action;
  $('specimenVitals').hidden = !hasVitals;
  if (hasVitals) {
    for (const attribute of ['energy', 'hunger']) {
      $(attribute).value = creature[attribute];
      $(`${attribute}Value`).textContent = percent(creature[attribute]);
    }
    $('age').textContent = `${creature.age.toFixed(1)} / ${creature.life} 天`;
    $('resilience').textContent = `${creature.resilience}/100`;
  }
  $('specimenGeneration').textContent = `第 ${record?.generation ?? creature.generation ?? 0} 代`;
  $('specimenOffspring').textContent = record?.offspring ?? creature.offspring ?? 0;
  $('specimenSpeed').textContent = traits ? `${traits.speed.toFixed(3)} 弧度/天` : '—';
  $('specimenVision').textContent = traits ? `${traits.vision.toFixed(3)} 半径` : '—';
  const parentId = record?.parentId ?? creature.parentId;
  const parent = world.ecology.lineage[parentId];
  const parentButton = $('specimenParent');
  parentButton.hidden = !parent;
  $('specimenNoParent').hidden = Boolean(parent);
  if (parent) {
    parentButton.dataset.id = parent.id;
    parentButton.textContent = `${specimenId(parent.id)}${parent.diedAt === null ? '' : ' · 已死亡'}`;
  } else $('specimenNoParent').textContent = record?.origin === 'released' ? '手动投放' : record?.origin === 'founder' ? '初始种群' : '—';
}

function newestWorldOffspring() {
  return world.creatures.findLast(creature => creature.parentId !== null && creature.parentId !== undefined);
}

function observeSpecimen(id) {
  selected = id;
  const creature = world.creatures.find(item => item.id === id);
  if (creature) view.focus(creature.at);
  refresh();
}

function updateEvents() {
  const visible = world.events.slice(0, 5);
  const signature = JSON.stringify(visible);
  if (signature === previousEventSignature) return;
  previousEventSignature = signature;
  const items = visible.map(event => {
    const li = document.createElement('li');
    li.dataset.kind = event.kind;
    const time = document.createElement('time');
    time.textContent = `第 ${event.day} 天`;
    const copy = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = event.label;
    const detail = document.createElement('p');
    detail.textContent = event.detail;
    copy.append(title, detail);
    li.append(time, copy);
    return li;
  });
  $('events').replaceChildren(...items);
}

function updateStats(forceChart = false) {
  const population = world.creatures.length;
  const energy = world.creatures.reduce((sum, creature) => sum + creature.energy, 0);
  $('population').textContent = population;
  $('birthCount').textContent = world.ecology.births;
  $('worldGeneration').textContent = world.ecology.highestGeneration;
  $('foodCount').textContent = world.food.length;
  $('deathCount').textContent = world.deaths;
  $('meanEnergy').textContent = population ? Math.round(energy / population) : '—';
  $('day').textContent = dayText(Math.floor(world.time) + 1);
  $('feed').disabled = world.food.length >= 160;
  $('release').disabled = population >= WORLD_CREATURE_LIMIT;
  updateSpecimen();
  updateEvents();
  const signature = `${world.trend.length}:${Math.floor(world.time)}:${population}:${world.food.length}`;
  if (forceChart || signature !== previousTrend) {
    sample(world);
    drawTrend($('trend'), world.trend);
    previousTrend = signature;
  }
}

function refresh() {
  updateStats();
  view.paint(world, selected);
  save();
}

$('play').addEventListener('click', () => {
  paused = !paused;
  accum = 0;
  syncPlayback();
  refresh();
});

for (const button of rates) {
  button.addEventListener('click', () => {
    rate = Number(button.dataset.rate);
    syncPlayback();
    save();
  });
}

for (const button of presets) {
  button.addEventListener('click', () => {
    const { name, fertility, danger } = PRESETS[button.dataset.preset];
    if (world.fertility === fertility && world.danger === danger) return;
    Object.assign(world, { fertility, danger });
    record(world, `切换到${name}环境`, `食物再生 ${percent(fertility)}，危险强度 ${percent(danger)}`, 'environment');
    syncEnvironment();
    refresh();
  });
}

for (const key of ['fertility', 'danger']) {
  $(key).addEventListener('input', event => {
    world[key] = Number(event.target.value);
    syncEnvironment();
    view.paint(world, selected);
  });
  $(key).addEventListener('change', () => {
    const label = key === 'fertility' ? '食物再生' : '危险强度';
    record(world, `调整${label}`, `${label}设为 ${percent(world[key])}`, 'environment');
    refresh();
  });
}

$('feed').addEventListener('click', () => {
  const count = addFood(world, 15, view.front());
  record(world, '补充食物', `${count} 份食物投放至当前视野`, 'environment');
  refresh();
});
$('release').addEventListener('click', () => {
  const firstId = world.nextId;
  const count = addCreatures(world, 8, view.front());
  if (!world.creatures.some(creature => creature.id === selected)) selected = firstId;
  record(world, '投放生物', `${count} 个投放个体进入当前视野`, 'environment');
  refresh();
});
$('specimen').addEventListener('change', event => {
  observeSpecimen(Number(event.target.value));
});
$('specimenYoungest').addEventListener('click', () => {
  const creature = newestWorldOffspring();
  if (creature) observeSpecimen(creature.id);
});
$('specimenParent').addEventListener('click', event => {
  observeSpecimen(Number(event.currentTarget.dataset.id));
  $('specimen').focus({ preventScroll: true });
});

$('guide').addEventListener('click', () => $('helpDialog').showModal());
$('reset').addEventListener('click', () => {
  $('resetDialog').returnValue = '';
  $('resetDialog').showModal();
});
$('resetDialog').addEventListener('close', () => {
  if ($('resetDialog').returnValue !== 'reset') return;
  world = enableWorldReproduction(newWorld());
  rate = 1;
  selected = world.creatures[0].id;
  accum = 0;
  view.reset();
  syncEnvironment();
  syncPlayback();
  refresh();
});

let pointer = null;
canvas.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, originX: event.clientX, originY: event.clientY, dragged: false };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', event => {
  if (pointer?.id !== event.pointerId) return;
  const { clientX, clientY } = event;
  if (!pointer.dragged && Math.hypot(clientX - pointer.originX, clientY - pointer.originY) < 5) return;
  pointer.dragged = true;
  canvas.classList.add('dragging');
  view.rotate((pointer.x - clientX) * .007, (clientY - pointer.y) * .007);
  Object.assign(pointer, { x: clientX, y: clientY });
  needsPaint = true;
});
canvas.addEventListener('pointerup', event => {
  if (pointer?.id !== event.pointerId) return;
  if (!pointer.dragged) {
    const rect = canvas.getBoundingClientRect();
    const hit = view.hit(event.clientX - rect.left, event.clientY - rect.top);
    if (hit) {
      selected = hit.id;
      refresh();
    }
  }
  clearPointer();
});
canvas.addEventListener('pointercancel', clearPointer);
canvas.addEventListener('lostpointercapture', clearPointer);

function clearPointer() {
  pointer = null;
  canvas.classList.remove('dragging');
}

const directions = { ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, .12], ArrowDown: [0, -.12] };
canvas.addEventListener('keydown', event => {
  const move = directions[event.key];
  if (!move) return;
  event.preventDefault();
  view.rotate(...move);
  needsPaint = true;
});
$('center').addEventListener('click', () => {
  view.reset();
  needsPaint = true;
});

let accum = 0;
let prevFrame = 0;
let prevPaint = 0;
let prevStats = 0;
let prevSave = 0;
let needsPaint = true;

function frame(now) {
  const delta = prevFrame ? Math.min((now - prevFrame) / 1000, .14) : 0;
  prevFrame = now;
  const running = !paused && !document.hidden && !$('worldPage').hidden && !$('resetDialog').open && !$('helpDialog').open;
  if (running) {
    accum += delta * rate / 2.8;
    while (accum >= STEP) {
      stepWorld(world, selected);
      accum -= STEP;
      needsPaint = true;
    }
    if (now - prevStats >= 180) {
      updateStats();
      prevStats = now;
    }
    if (now - prevSave >= 3000) {
      save();
      prevSave = now;
    }
  }
  if (needsPaint && now - prevPaint >= (pointer?.dragged ? 30 : 16)) {
    view.paint(world, selected);
    needsPaint = false;
    prevPaint = now;
  }
  requestAnimationFrame(frame);
}

function resizeView() {
  view.resize();
  view.paint(world, selected);
  drawTrend($('trend'), world.trend);
}

new ResizeObserver(resizeView).observe($('sky'));
new ResizeObserver(() => drawTrend($('trend'), world.trend)).observe($('trend'));
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => {
  prevFrame = 0;
  if (document.hidden) save();
});

syncEnvironment();
syncPlayback();
updateStats(true);
resizeView();
save();
requestAnimationFrame(frame);
