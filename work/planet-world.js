// Simulation time is measured in days. Positions are unit vectors on the globe.
const TURN = Math.PI * 2;
const STEP = 0.045;
const FOOD_CONTACT_DOT = .99835;
const FOOD_HUNGER_THRESHOLD = 21;
const STARVATION_HUNGER_THRESHOLD = 99;
const START_SEED = 374321;
const WORLD_CREATURE_LIMIT = 120;
const PRESETS = {
  mild: { name: '宜居', fertility: 65, danger: 24 },
  drought: { name: '干旱', fertility: 16, danger: 38 },
  storm: { name: '风暴', fertility: 52, danger: 88 },
};
const STRATEGIES = [
  { name: '觅食型', color: '#dfff88', speed: .20, vision: .64, caution: 1.0, hunger: 27 },
  { name: '探索型', color: '#88dfef', speed: .27, vision: .49, caution: .76, hunger: 43 },
  { name: '谨慎型', color: '#ffbcb0', speed: .16, vision: .55, caution: 1.35, hunger: 32 },
];

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => {
  const length = Math.hypot(...a) || 1;
  return a.map(value => value / length);
};

function random(world) {
  world.rng = (Math.imul(world.rng, 1664525) + 1013904223) >>> 0;
  return world.rng / 4294967296;
}

function position(world, minZ = -1) {
  const z = minZ + (1 - minZ) * random(world);
  const angle = TURN * random(world);
  const offset = Math.sqrt(1 - z * z);
  return [Math.cos(angle) * offset, Math.sin(angle) * offset, z];
}

function tangent(vector, surface) {
  const along = dot(vector, surface);
  return norm(vector.map((value, index) => value - along * surface[index]));
}

function record(world, label, detail, kind = 'world') {
  world.events.unshift({ day: Math.floor(world.time) + 1, label, detail, kind, count: 1 });
  world.events.length = Math.min(world.events.length, 24);
}

function addFood(world, amount, center = null) {
  const count = Math.min(amount, 160 - world.food.length);
  for (let index = 0; index < count; index++) {
    const from = position(world, world.time === 0 && index % 4 !== 0 ? .02 : -1);
    const source = center || (random(world) < .68 ? world.groves[Math.floor(random(world) * world.groves.length)] : null);
    const point = source ? norm(source.map((value, axis) => value + from[axis] * (.14 + random(world) * .24))) : from;
    world.food.push({ at: point, size: .75 + random(world) * .7 });
  }
  return count;
}

function addCreatures(world, amount, center = null) {
  const count = Math.min(amount, WORLD_CREATURE_LIMIT - world.creatures.length);
  for (let index = 0; index < count; index++) {
    const id = world.nextId++;
    const from = position(world, world.time === 0 && index % 5 !== 4 ? .075 : -1);
    const at = center ? norm(center.map((value, axis) => value + from[axis] * .72)) : from;
    world.creatures.push({
      id, at, heading: tangent(position(world), at), strategy: (id - 1) % STRATEGIES.length,
      hunger: 22 + random(world) * 26, energy: 66 + random(world) * 27,
      age: 0, life: 40 + Math.floor(random(world) * 28), resilience: 42 + Math.floor(random(world) * 51),
      action: '探索', decision: 0, meals: 0, lastMeal: -1, target: null,
    });
    if (world.ecology) registerWorldIndividual(world, world.creatures.at(-1), 'released');
  }
  if (world.ecology) world.ecology.released += count;
  return count;
}

function newWorld(seed = START_SEED) {
  const world = {
    time: 0, rng: seed, nextId: 1, creatures: [], food: [], groves: [], hazards: [],
    fertility: PRESETS.mild.fertility, danger: PRESETS.mild.danger,
    deaths: 0, events: [], trend: [], foodCredit: 0, archived: null,
  };
  for (let index = 0; index < 12; index++) world.groves.push(position(world, index < 8 ? .15 : -1));
  world.hazards = [[-.56, -.31, .76], [.63, .40, .67], [.21, -.77, .59], position(world), position(world)].map(norm);
  addCreatures(world, 48);
  addFood(world, 78);
  record(world, '星球开始运行', '48 个生物进入宜居环境');
  sample(world);
  return world;
}

function sample(world) {
  const point = { day: Math.floor(world.time) + 1, population: world.creatures.length, food: world.food.length };
  if (world.trend.at(-1)?.day === point.day) world.trend[world.trend.length - 1] = point;
  else world.trend.push(point);
  if (world.trend.length > 24) world.trend.shift();
}

function hazardRadius(world) {
  return .10 + world.danger * .0037;
}

function findFood(world, creature, radius) {
  let found = null;
  let nearest = 1 - radius * radius / 2;
  for (const food of world.food) {
    const score = dot(food.at, creature.at);
    if (score <= nearest) continue;
    found = food.at;
    nearest = score;
  }
  return found;
}

function worldRuleAction(creature, strategy, food, hazardDistance, radius, danger) {
  if (danger > 0 && hazardDistance < (radius * strategy.caution) ** 2) return '避险';
  if (food && (creature.hunger >= strategy.hunger || creature.energy < 32)) return '觅食';
  if (creature.energy < 57 && creature.hunger < 47) return '休息';
  return '探索';
}

function applyWorldAction(world, creature, action, food, hazard) {
  creature.action = action;
  creature.target = null;
  if (action === '休息') return;
  if (action === '避险' && hazard) {
    creature.heading = tangent(hazard.map(value => -value), creature.at);
  } else if (action === '觅食' && food) {
    creature.target = food;
    creature.heading = tangent(food, creature.at);
  } else {
    creature.action = '探索';
    const bearing = tangent(position(world), creature.at);
    creature.heading = norm(creature.heading.map((value, index) => value * .74 + bearing[index] * .43));
  }
}

function feedCreature(world, creature) {
  creature.hunger = Math.max(0, creature.hunger - 51);
  creature.energy = Math.min(100, creature.energy + 17);
  creature.meals++;
  creature.lastMeal = world.time;
  creature.decision = 0;
}

function surviveWorldTick(world, creature, observedId, injury, starvation) {
  if (creature.age < creature.life && creature.energy > 0) return true;
  const cause = creature.age >= creature.life ? '寿命耗尽' : injury > starvation ? '环境伤害' : creature.hunger >= STARVATION_HUNGER_THRESHOLD ? '饥饿' : '能量耗尽';
  world.deaths++;
  if (world.ecology) world.ecology.lineage[creature.id].diedAt = world.time;
  if (creature.id === observedId) world.archived = { ...creature, action: '已死亡', cause };
  const today = Math.floor(world.time) + 1;
  const event = world.events.find(entry => entry.kind === 'death' && entry.day === today && entry.detail === cause);
  if (event) {
    event.count++;
    event.label = `${event.count} 个生物死亡`;
  } else record(world, '1 个生物死亡', cause, 'death');
  return false;
}

function stepWorld(world, observedId, control = null) {
  const day = Math.floor(world.time);
  world.time += STEP;
  const naturalLimit = Math.round(22 + 1.1 * world.fertility);
  if (world.food.length < naturalLimit) {
    world.foodCredit += STEP * world.fertility * .12;
    const incoming = Math.min(Math.floor(world.foodCredit), naturalLimit - world.food.length);
    world.foodCredit -= addFood(world, incoming);
  }

  const radius = hazardRadius(world);
  const survivors = [];
  const ecological = Boolean(world.ecology);
  const outcomes = [];
  for (const creature of world.creatures) {
    const strategy = ecological ? ecologicalStrategy(creature) : STRATEGIES[creature.strategy];
    const resilience = creature.resilience / 100;
    let hazard = null;
    let hazardDistance = 2;
    for (const zone of world.hazards) {
      const distance = 2 - 2 * dot(zone, creature.at);
      if (distance >= hazardDistance) continue;
      hazardDistance = distance;
      hazard = zone;
    }
    const exposure = world.danger > 0 ? clamp(1 - Math.sqrt(Math.max(0, hazardDistance)) / radius, 0, 1) : 0;

    const controlled = control?.creatureId === creature.id;
    creature.decision -= STEP;
    if (controlled) {
      if (control.action) {
        const food = control.action === '觅食' ? findFood(world, creature, strategy.vision) : null;
        applyWorldAction(world, creature, control.action, food, hazard);
        control.executedAction = creature.action;
      }
    } else if (creature.decision <= 0) {
      const food = findFood(world, creature, strategy.vision);
      creature.decision = .25 + random(world) * .25;
      applyWorldAction(world, creature, worldRuleAction(creature, strategy, food, hazardDistance, radius, world.danger), food, hazard);
    }

    const moving = creature.action !== '休息';
    const pace = strategy.speed * (creature.action === '避险' ? 1.3 : 1);
    if (moving) {
      const direction = tangent(creature.heading, creature.at);
      creature.at = norm(creature.at.map((value, index) => value + direction[index] * STEP * pace));
      creature.heading = tangent(direction, creature.at);
    }

    creature.age += STEP;
    creature.hunger = clamp(creature.hunger + STEP * (moving ? 8.8 : 5.1), 0, 100);
    const sensingCost = ecological ? creature.traits.vision * .55 : 0;
    const movementCost = ecological ? .65 + 3.1 * pace + sensingCost - .4 * resilience : controlled ? 1.1 + 7.5 * pace : 2.4 - resilience;
    const metabolism = moving ? -movementCost : ecological ? -.3 - sensingCost : 4.6;
    if (controlled && moving) control.movementEnergy += movementCost * STEP;
    const starvation = creature.hunger >= STARVATION_HUNGER_THRESHOLD ? 11.5 : 0;
    const injury = exposure * (world.danger / 100) * (25 - 15 * resilience);
    creature.energy = clamp(creature.energy + STEP * (metabolism - starvation - injury), 0, 100);

    if (ecological) {
      outcomes.push({ creature, injury, starvation });
      continue;
    }
    if (creature.hunger >= FOOD_HUNGER_THRESHOLD) {
      const meal = world.food.findIndex(food => dot(food.at, creature.at) > FOOD_CONTACT_DOT);
      if (meal !== -1) {
        world.food.splice(meal, 1);
        feedCreature(world, creature);
      }
    }

    if (surviveWorldTick(world, creature, observedId, injury, starvation)) survivors.push(creature);
  }
  if (ecological) {
    feedEcologicalWorld(world);
    for (const { creature, injury, starvation } of outcomes) {
      if (surviveWorldTick(world, creature, observedId, injury, starvation)) survivors.push(creature);
    }
  }
  world.creatures = survivors;
  if (ecological) reproduceWorld(world);
  if (Math.floor(world.time) !== day) sample(world);
}
