const assert = require('node:assert/strict');
const fs = require('node:fs');
const { join } = require('node:path');

const files = ['planet-world.js', 'planet-training.js', 'planet-training-experiment.js'];
const core = files.map(name => {
  const path = join(__dirname, name);
  return fs.existsSync(path) ? fs.readFileSync(path, 'utf8') : '';
}).join('\n');
const api = new Function(`${core}\nreturn typeof createTrainingExperiment === 'undefined' ? null : { createTrainingSession, stepTrainingSession, createTrainingExperiment, advanceTrainingExperiment, validateTrainingExperiment, defaultTrainingExperimentSeed };`)();
assert.ok(api, 'The shared training core should implement paired checkpoint branches');

const source = api.createTrainingSession(374321, 'normal', { initialFood: 9, spawnEvery: 6 });
while (source.episodes < 2) api.stepTrainingSession(source);
api.stepTrainingSession(source);
const original = JSON.stringify(source);

const experiment = api.createTrainingExperiment(source, { rates: [.18, .06], steps: 27, interval: 10, evaluationCount: 2 });
assert.equal(experiment.version, 1);
assert.equal(experiment.trainingVersion, source.version);
assert.equal(experiment.config.evaluationSeed, api.defaultTrainingExperimentSeed(source));
assert.notEqual(experiment.config.evaluationSeed, (source.seed ^ 0x80000000) >>> 0);
assert.equal(experiment.config.distribution, 'dispersed');
assert.notEqual(experiment.source, source);
assert.deepEqual(experiment.checkpoints[0].scores, [experiment.baseline, experiment.baseline]);
assert.deepEqual(experiment.branches[0].episode, experiment.branches[1].episode);
assert.equal(experiment.branches[0].episode.stepCount, 0, 'branches start on the same fresh scenario even mid-episode');
assert.deepEqual(experiment.branches[0].settings, { initialFood: 9, spawnEvery: 6, distribution: 'dispersed' });
assert.deepEqual(experiment.branches.map(branch => branch.q.alpha), [.18, .06]);
assert.equal(api.advanceTrainingExperiment(experiment, 5), false);
assert.equal(experiment.progress, 5);
assert.ok(api.validateTrainingExperiment(experiment));

const resumed = JSON.parse(JSON.stringify(experiment));
while (!api.advanceTrainingExperiment(experiment, 12)) {}
while (!api.advanceTrainingExperiment(resumed, 3)) {}
assert.deepEqual(resumed, experiment, 'refresh and different batch sizes produce the same experiment');
assert.deepEqual(experiment.checkpoints.map(row => row.steps), [0, 10, 20, 27]);
assert.equal(experiment.progress, 27);
assert.equal(api.advanceTrainingExperiment(experiment), true);
assert.ok(api.validateTrainingExperiment(experiment));
assert.ok(experiment.branches.every(branch => branch.steps - source.steps === 27));
assert.deepEqual(experiment.checkpoints[0].tables[0], source.q.table);
assert.equal(JSON.stringify(experiment.source), original, 'the frozen branch stays unchanged');
assert.equal(JSON.stringify(source), original, 'the current learner stays unchanged');
assert.ok(experiment.checkpoints.every(checkpoint => checkpoint.scores.every(score => score.clustered.count === 2 && score.dispersed.count === 2)));
assert.notDeepEqual(experiment.checkpoints.at(-1).tables[0], experiment.checkpoints.at(-1).tables[1]);

const sameRates = api.createTrainingExperiment(source, { rates: [.1, .1], distribution: 'clustered', steps: 6, interval: 6, evaluationCount: 2 });
assert.equal(sameRates.branches[0].episode.stepCount, 0);
api.advanceTrainingExperiment(sameRates);
assert.deepEqual(sameRates.branches[0], sameRates.branches[1]);
assert.throws(() => api.createTrainingExperiment(source, { rates: [.06, 1.1] }), RangeError);
assert.throws(() => api.createTrainingExperiment(source, { steps: 0 }), RangeError);
assert.equal(api.validateTrainingExperiment({ ...experiment, progress: -1 }), false);
assert.equal(api.validateTrainingExperiment({ ...experiment, baseline: null }), false);

console.log('PASS: same checkpoint, fresh paired seeds, equal updates, periodic frozen evaluations, resume and validation.');
