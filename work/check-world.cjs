const fs = require('node:fs');
const assert = require('node:assert/strict');
const { join } = require('node:path');

const source = fs.readFileSync(join(__dirname, 'planet-world.js'), 'utf8');
const { newWorld, stepWorld, preset, step } = new Function(`${source}\nreturn {newWorld, stepWorld, preset: PRESETS, step: STEP};`)();

function run(day, environment = 'mild') {
  const world = newWorld();
  const { fertility, danger } = preset[environment];
  Object.assign(world, { fertility, danger });
  for (let tick = 0; tick < Math.ceil(day / step); tick++) stepWorld(world, 1);
  assert.equal(world.creatures.length + world.deaths, 48);
  for (const creature of world.creatures) {
    assert.ok(Math.abs(Math.hypot(...creature.at) - 1) < 1e-10);
    assert.ok(creature.energy > 0 && creature.energy <= 100);
    assert.ok(creature.hunger >= 0 && creature.hunger <= 100);
    assert.ok(creature.age < creature.life);
  }
  return world;
}

const mild = run(16);
const dry = run(16, 'drought');
assert.deepEqual(run(16), mild, 'same seed and settings produce the same ecology');
assert.ok(dry.food.length < mild.food.length, 'drought reduces food availability');
assert.ok(dry.deaths > mild.deaths, 'lower food increases mortality with the reference seed');
assert.ok(mild.creatures.some(creature => creature.meals > 0), 'creatures consume food');
assert.equal(run(70).creatures.length, 0, 'creatures expire once they reach their maximum age');
const zero = newWorld();
zero.fertility = 0;
zero.food = [];
for (let tick = 0; tick < 1000; tick++) stepWorld(zero, 1);
assert.equal(zero.food.length, 0, 'zero fertility stops resource regeneration');
console.log(JSON.stringify({ day: 17, mild: { food: mild.food.length, alive: mild.creatures.length }, drought: { food: dry.food.length, alive: dry.creatures.length } }));
