const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const core = ['planet-world.js', 'planet-ecology.js'].map(name => {
  const file = path.join(__dirname, name);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
}).join('\n');
const api = new Function(`${core}\nreturn typeof enableWorldReproduction === 'function' ? { enableWorldReproduction, newWorld, stepWorld, addCreatures, reproduceWorld } : null;`)();
assert.ok(api, 'The planet supports food-funded reproduction');

const { enableWorldReproduction, newWorld, stepWorld, addCreatures, reproduceWorld } = api;
const world = newWorld();
world.creatures = world.creatures.slice(0, 1);
enableWorldReproduction(world);
const parent = world.creatures[0];
Object.assign(parent, { age: 6, energy: 90, hunger: 15, meals: 2 });
world.time = 6;
reproduceWorld(world);
assert.equal(world.ecology.births, 1);
const child = world.creatures[1];
assert.equal(child.parentId, parent.id);
assert.equal(child.generation, 1);
assert.equal(world.ecology.lineage[parent.id].offspring, 1);
assert.equal(child.age, 0);
assert.ok(parent.energy + child.energy < 90);
assert.ok(Math.hypot(...child.at.map((value, i) => value - parent.at[i])) < .12);
reproduceWorld(world);
assert.equal(world.ecology.births, 1, 'cooldown and juvenile age block repeat births');

const noFood = enableWorldReproduction(newWorld());
noFood.creatures = noFood.creatures.slice(0, 1);
Object.assign(noFood.creatures[0], { age: 8, energy: 95, hunger: 10, meals: 0, action: '休息', decision: 1 });
noFood.fertility = 0;
noFood.food = [];
stepWorld(noFood, 1);
assert.equal(noFood.ecology.births, 0, 'stored starter energy alone does not permit birth');
assert.ok(noFood.creatures[0].energy < 95, 'rest does not create energy');

const ready = JSON.parse(JSON.stringify(world));
enableWorldReproduction(ready);
assert.deepEqual(ready, world, 'loading a current save must preserve its lineage');
addCreatures(ready, 2);
assert.equal(ready.ecology.released, 2);
assert.equal(ready.ecology.births, 1);
const markDeath = ready.creatures[0];
markDeath.age = markDeath.life;
stepWorld(ready, markDeath.id);
assert.ok(ready.ecology.lineage[markDeath.id].diedAt > 0);
assert.equal(ready.ecology.lineage[child.id].parentId, markDeath.id);
assert.equal(ready.ecology.founders + ready.ecology.released + ready.ecology.births, ready.creatures.length + ready.deaths);

const legacy = newWorld();
legacy.deaths = 4;
enableWorldReproduction(legacy);
assert.equal(legacy.ecology.founders, 52);
assert.equal(legacy.ecology.lineage[1].generation, 0);
assert.equal(legacy.ecology.births, 0);

function contest(reverse) {
  const scene = newWorld();
  scene.creatures = scene.creatures.slice(0, 2);
  enableWorldReproduction(scene);
  Object.assign(scene, { fertility: 0, danger: 0 });
  scene.food = [{ at: [0, 0, 1], size: 1 }];
  scene.creatures.forEach((creature, index) => {
    const angle = index === 0 ? .045 : .01;
    Object.assign(creature, { at: [Math.sin(angle), 0, Math.cos(angle)], hunger: 70, action: '休息', decision: 1 });
  });
  if (reverse) scene.creatures.reverse();
  stepWorld(scene, 1);
  return scene.creatures.find(creature => creature.meals === 1).id;
}
assert.equal(contest(false), 2);
assert.equal(contest(true), 2);

function runEcology(fertility) {
  const scene = enableWorldReproduction(newWorld());
  scene.fertility = fertility;
  while (scene.time < 100 && scene.creatures.length) stepWorld(scene, 1);
  assert.equal(scene.ecology.founders + scene.ecology.released + scene.ecology.births, scene.creatures.length + scene.deaths);
  return scene;
}
const mild = runEcology(65);
assert.ok(mild.ecology.highestGeneration >= 3 && mild.creatures.length > 0);
assert.ok(mild.creatures.some(child => child.parentId !== null && Object.keys(child.traits).some(key => child.traits[key] !== mild.ecology.lineage[child.parentId].traits[key])));
assert.equal(runEcology(0).creatures.length, 0);

console.log('PASS: food-funded budding, lineage, juvenile and repeat-birth checks, conserved energy, old saves, releases and deaths.');
