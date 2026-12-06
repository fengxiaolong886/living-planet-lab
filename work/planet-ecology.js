const BUD_MATURITY_DAYS = 5;
const BUD_RECOVERY_DAYS = 8;
const BUD_ENERGY_REQUIRED = 83;
const BUD_ENERGY_COST = 36;
const BUD_NEWBORN_ENERGY = 30;
const BUD_MUTATION_CHANCE = .12;

function registerWorldIndividual(world, creature, origin, parent = null) {
  const traits = creature.traits ?? { speed: STRATEGIES[creature.strategy].speed, vision: STRATEGIES[creature.strategy].vision };
  Object.assign(creature, {
    traits, parentId: parent?.id ?? null, generation: parent ? parent.generation + 1 : 0,
    offspring: 0, nextBirthAge: BUD_MATURITY_DAYS, lastBirthMeals: 0,
  });
  const ecology = world.ecology;
  ecology.highestGeneration = Math.max(ecology.highestGeneration, creature.generation);
  ecology.lineage[creature.id] = {
    id: creature.id, parentId: creature.parentId, generation: creature.generation,
    bornAt: Math.max(0, world.time - creature.age), diedAt: null, offspring: 0, traits: { ...traits }, origin,
  };
}

function enableWorldReproduction(world) {
  if (world.ecology) return world;
  world.ecology = {
    births: 0, released: 0, founders: world.creatures.length + world.deaths, highestGeneration: 0,
    rng: (world.rng ^ 0x7c1e61db) >>> 0, lineage: {},
  };
  for (const creature of world.creatures) registerWorldIndividual(world, creature, 'founder');
  return world;
}

function ecologicalStrategy(creature) {
  const original = STRATEGIES[creature.strategy];
  const growth = .7 + .3 * Math.min(1, creature.age / BUD_MATURITY_DAYS);
  return { ...original, speed: creature.traits.speed * growth, vision: creature.traits.vision * (.8 + .2 * growth) };
}

function inheritedWorldTraits(ecology, parent) {
  const traits = { ...parent.traits };
  if (random(ecology) >= BUD_MUTATION_CHANCE) return traits;
  const key = random(ecology) < .5 ? 'speed' : 'vision';
  const factor = 1 + (random(ecology) < .5 ? -1 : 1) * (.05 + .08 * random(ecology));
  const [lower, upper] = key === 'speed' ? [.10, .34] : [.32, .78];
  traits[key] = clamp(traits[key] * factor, lower, upper);
  return traits;
}

function reproduceWorld(world) {
  const ecology = world.ecology;
  const newborns = [];
  const unsafe = world.danger > 0 ? 1 - hazardRadius(world) ** 2 / 2 : 1;
  for (const parent of world.creatures) {
    if (world.creatures.length + newborns.length >= WORLD_CREATURE_LIMIT) break;
    if (parent.age < parent.nextBirthAge || parent.energy < BUD_ENERGY_REQUIRED || parent.hunger > 30 || parent.meals - parent.lastBirthMeals < 2) continue;
    if (world.hazards.some(zone => dot(parent.at, zone) > unsafe)) continue;
    const direction = tangent(position(ecology), parent.at);
    const at = norm(parent.at.map((value, axis) => value + direction[axis] * .055));
    const child = {
      id: world.nextId++, at, heading: tangent(position(ecology), at), strategy: parent.strategy,
      age: 0, life: parent.life, resilience: parent.resilience, traits: inheritedWorldTraits(ecology, parent),
      energy: BUD_NEWBORN_ENERGY, hunger: 29, action: '探索', decision: 0, meals: 0, lastMeal: -1, target: null,
    };
    parent.energy -= BUD_ENERGY_COST;
    parent.lastBirthMeals = parent.meals;
    parent.nextBirthAge = parent.age + BUD_RECOVERY_DAYS;
    parent.offspring++;
    ecology.lineage[parent.id].offspring = parent.offspring;
    registerWorldIndividual(world, child, 'birth', parent);
    newborns.push(child);
  }
  if (!newborns.length) return;
  world.creatures.push(...newborns);
  ecology.births += newborns.length;
  const day = Math.floor(world.time) + 1;
  const event = world.events.find(entry => entry.day === day && entry.kind === 'birth');
  if (event) {
    event.count += newborns.length;
    event.label = `诞生 ${event.count} 个幼体`;
  } else {
    const latest = newborns[0];
    record(world, `诞生 ${newborns.length} 个幼体`, `亲代示例 #${String(latest.parentId).padStart(3, '0')}`, 'birth');
    world.events[0].count = newborns.length;
  }
}

function feedEcologicalWorld(world) {
  // Resolve contact after all individuals move, with nearest-first access to each food item.
  const candidates = world.creatures.filter(creature => creature.age < creature.life && creature.hunger >= FOOD_HUNGER_THRESHOLD);
  const fed = new Set();
  world.food = world.food.filter(food => {
    let closest = null;
    let contact = FOOD_CONTACT_DOT;
    let ties = 0;
    for (const creature of candidates) {
      if (fed.has(creature.id)) continue;
      const alignment = dot(food.at, creature.at);
      if (alignment > contact) {
        closest = creature;
        contact = alignment;
        ties = 1;
      } else if (closest && alignment === contact && random(world.ecology) < 1 / ++ties) closest = creature;
    }
    if (!closest) return true;
    feedCreature(world, closest);
    fed.add(closest.id);
    return false;
  });
}
