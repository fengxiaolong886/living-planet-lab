const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');

const loaded = ['planet-world.js', 'planet-training.js'].map(name => {
  const path = join(__dirname, name);
  return fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : '';
});
const api = new Function(`${loaded.join('\n')}\nreturn { createTrainingEpisode, observeTraining, stepTraining, createTrainingSession, stepTrainingSession, evaluateTraining, switchTrainingScenario, validateTrainingSession };`)();
assert.ok(api, 'The shared simulation exposes a single-creature training episode');

const { createTrainingEpisode, observeTraining, stepTraining, createTrainingSession, stepTrainingSession, evaluateTraining } = api;
const forage = createTrainingEpisode(374321, 'normal', { demo: true });
const rest = createTrainingEpisode(374321, 'normal', { demo: true });
const initialObservation = observeTraining(forage);
assert.deepEqual(initialObservation, observeTraining(rest));
assert.equal(forage.world.creatures.length, 1);
assert.deepEqual(forage.schedule, rest.schedule);
assert.notDeepEqual(forage.schedule, createTrainingEpisode(374322).schedule);
assert.ok(createTrainingEpisode(374321, 'sparse').schedule.length < forage.schedule.length);

const first = stepTraining(forage, 'forage');
const still = stepTraining(rest, 'rest');
assert.equal(first.info.meals, 1);
assert.equal(still.info.meals, 0);
assert.ok(first.info.movementEnergy > 0);
assert.equal(still.info.movementEnergy, 0);
assert.equal(first.info.rewardParts.food, 1);
assert.equal(still.reward, 0);
assert.equal(first.terminated, false);
assert.equal(first.truncated, false);
assert.deepEqual(stepTraining(createTrainingEpisode(374321, 'normal', { demo: true }), 'forage'), first);
assert.deepEqual(forage.schedule, rest.schedule, 'actions leave the exogenous food schedule intact');

const opening = createTrainingEpisode(374321);
assert.notDeepEqual(opening.world.creatures[0].heading, createTrainingEpisode(374321, 'normal', { demo: true }).world.creatures[0].heading);
assert.deepEqual(opening.world.creatures[0].heading, createTrainingEpisode(374321, 'sparse').world.creatures[0].heading);
assert.notEqual(observeTraining(opening).nearestFood, observeTraining(createTrainingEpisode(374322)).nearestFood);

function foodObservation(arc) {
  const episode = createTrainingEpisode(374321);
  episode.world.food = [{ at: [Math.sin(arc), 0, Math.cos(arc)], size: 1.2 }];
  return observeTraining(episode);
}
assert.equal(foodObservation(.083).foodBand, 2);
assert.equal(foodObservation(.18).foodBand, 1);
assert.equal(foodObservation(.9).foodBand, 0);

const lowStock = createTrainingEpisode(374321, 'normal', { initialFood: 2 });
const slowSupply = createTrainingEpisode(374321, 'normal', { spawnEvery: 11 });
const noFood = createTrainingEpisode(374321, 'normal', { initialFood: 0, spawnEvery: 0 });
const initial = episode => episode.schedule.filter(entry => entry.atStep === 0);
const replenished = episode => episode.schedule.filter(entry => entry.atStep > 0);
assert.equal(lowStock.world.food.length, 2);
assert.equal(noFood.schedule.length, 0);
assert.deepEqual(replenished(lowStock), replenished(opening));
assert.deepEqual(initial(slowSupply), initial(opening));
assert.deepEqual(replenished(slowSupply).map(entry => entry.at), replenished(opening).slice(0, replenished(slowSupply).length).map(entry => entry.at));
assert.throws(() => createTrainingEpisode(374321, 'normal', { initialFood: 25 }), RangeError);

const hungerCutoffs = [10, 20.99, 21, 30, 98.99, 99].map(hunger => {
  const episode = createTrainingEpisode(374321, 'normal', { demo: true });
  episode.world.creatures[0].hunger = hunger;
  return observeTraining(episode).hungerBand;
});
assert.deepEqual(hungerCutoffs, [0, 0, 1, 1, 1, 2]);

const emptyObservation = observeTraining(noFood);
assert.deepEqual(emptyObservation.availableActions, ['explore', 'rest']);
assert.deepEqual(initialObservation.availableActions, ['explore', 'forage', 'rest']);
assert.throws(() => stepTraining(noFood, 'forage'), RangeError);
assert.equal(noFood.stepCount, 0, 'unavailable actions do not advance the simulation');

const masked = createTrainingSession(374321, 'normal', { initialFood: 0, spawnEvery: 0 });
masked.q.epsilon = 0;
masked.q.table[observeTraining(masked.episode).state][1] = 99;
const maskedStep = stepTrainingSession(masked);
assert.equal(maskedStep.action, 'explore');
assert.equal(maskedStep.qAfter, masked.q.alpha * maskedStep.reward, 'bootstrapping must also ignore unavailable actions');
masked.q.epsilon = 1;
for (let i = 0; i < 20; i++) assert.notEqual(stepTrainingSession(masked).action, 'forage');

const spread = createTrainingEpisode(374321, 'normal', { distribution: 'dispersed' });
const paired = createTrainingEpisode(374321, 'normal', { distribution: 'dispersed' });
assert.deepEqual(spread.schedule, paired.schedule);
assert.deepEqual(spread.schedule.map(entry => entry.atStep), opening.schedule.map(entry => entry.atStep));
assert.notDeepEqual(replenished(spread), replenished(opening));
const firstPatches = replenished(spread).slice(0, 3).map(entry => entry.at);
for (let i = 0; i < firstPatches.length; i++) {
  const next = firstPatches[(i + 1) % firstPatches.length];
  const distance = Math.hypot(...firstPatches[i].map((value, axis) => value - next[axis]));
  assert.ok(distance > .4, 'consecutive patch placements are spatially separated');
}
assert.throws(() => createTrainingEpisode(374321, 'normal', { distribution: 'invalid' }), RangeError);

const death = createTrainingEpisode(374321);
death.world.creatures[0].energy = .001;
death.world.creatures[0].hunger = 100;
const failed = stepTraining(death, 'explore');
assert.ok(failed.terminated && !failed.truncated);
assert.ok(failed.reward < 0);
assert.throws(() => stepTraining(death, 'rest'));

const session = createTrainingSession(374321);
while (session.episodes < 4) stepTrainingSession(session);
assert.ok(session.steps > 0);
assert.ok(session.q.table.some(row => row.some(value => value !== 0)));
const restored = JSON.parse(JSON.stringify(session));
assert.deepEqual(stepTrainingSession(restored), stepTrainingSession(session));
assert.deepEqual(restored, session);

const before = JSON.stringify(session);
const comparison = evaluateTraining(session, 3);
assert.deepEqual(comparison.map(row => row.policy), ['learned', 'rule', 'rest']);
assert.ok(comparison.every(row => row.count === 3));
assert.ok(evaluateTraining(session, 3, { distribution: 'dispersed' }).every(row => row.count === 3));
assert.throws(() => evaluateTraining(session, 3, { distribution: 'invalid' }), RangeError);
assert.equal(JSON.stringify(session), before, 'evaluation does not update the learner');
assert.ok(api.switchTrainingScenario, 'A learner can carry its Q table to a food scarcity scenario');
assert.ok(api.validateTrainingSession?.(JSON.parse(before)), 'A saved training session can be validated before importing');
assert.equal(api.validateTrainingSession({ version: 1, q: { table: [] } }), false);
const corruptEvent = JSON.parse(before);
corruptEvent.episode.world.events.push(null);
assert.equal(api.validateTrainingSession(corruptEvent), false);
const corruptResult = JSON.parse(before);
corruptResult.last.info.rewardParts = {};
assert.equal(api.validateTrainingSession(corruptResult), false);
const oldTable = JSON.stringify(session.q.table);
const oldSteps = session.steps;
api.switchTrainingScenario(session, 'sparse');
assert.equal(session.scenario, 'sparse');
assert.equal(session.episode.world.food.length, 4);
assert.equal(session.episode.stepCount, 0);
assert.equal(JSON.stringify(session.q.table), oldTable);
assert.equal(session.steps, oldSteps);
assert.ok(api.validateTrainingSession(session));
api.switchTrainingScenario(session, 'sparse', { initialFood: 7, spawnEvery: 0 });
assert.deepEqual(session.settings, { initialFood: 7, spawnEvery: 0, distribution: 'clustered' });
assert.equal(session.episode.world.food.length, 7);
assert.deepEqual(session.episode.settings, session.settings);
assert.equal(JSON.stringify(session.q.table), oldTable);
assert.ok(api.validateTrainingSession(session));
assert.equal(api.validateTrainingSession({ ...session, version: 1 }), false);
assert.equal(api.validateTrainingSession({ ...session, version: 2 }), false);
api.switchTrainingScenario(session, 'sparse', { ...session.settings, distribution: 'dispersed' });
assert.equal(session.episode.settings.distribution, 'dispersed');
assert.equal(session.steps, oldSteps);
assert.equal(JSON.stringify(session.q.table), oldTable);
console.log('PASS: seeded transitions, food schedule, hunger thresholds, legal actions, masked Q updates, checkpoint recovery and paired distributions.');
