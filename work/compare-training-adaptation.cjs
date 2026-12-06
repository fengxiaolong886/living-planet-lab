const fs = require('node:fs');
const { join } = require('node:path');

const files = ['planet-world.js', 'planet-training.js'];
const core = files.map(name => fs.readFileSync(join(__dirname, name), 'utf8')).join('\n');
const api = new Function(`${core}\nreturn { createTrainingSession, stepTrainingSession, switchTrainingScenario, evaluateTraining };`)();

function train(session, additionalRounds) {
  const target = session.episodes + additionalRounds;
  while (session.episodes < target) api.stepTrainingSession(session);
}

const seeds = [374321, 90311, 20261123, 1098329];
const runs = seeds.map(seed => {
  const frozen = api.createTrainingSession(seed, 'normal');
  train(frozen, 25);
  api.switchTrainingScenario(frozen, 'sparse');
  const adaptive = structuredClone(frozen);
  train(adaptive, 25);
  return {
    seed,
    frozen: api.evaluateTraining(frozen, 8)[0],
    continued: api.evaluateTraining(adaptive, 8)[0],
  };
});

function summarize(policy) {
  const rows = runs.map(run => run[policy]);
  return {
    tests: rows.reduce((sum, row) => sum + row.count, 0),
    survived: rows.reduce((sum, row) => sum + row.survived, 0),
    averageMeals: rows.reduce((sum, row) => sum + row.averageMeals, 0) / rows.length,
    averageReward: rows.reduce((sum, row) => sum + row.averageReward, 0) / rows.length,
  };
}

console.log(JSON.stringify({ frozen: summarize('frozen'), continued: summarize('continued'), runs }, null, 2));
