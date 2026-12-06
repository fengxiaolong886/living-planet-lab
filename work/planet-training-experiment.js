const TRAINING_EXPERIMENT_VERSION = 1;
const TRAINING_EXPERIMENT_INTERVAL = 600;
const TRAINING_EXPERIMENT_MAX_STEPS = 12000;

function defaultTrainingExperimentSeed(session) {
  return (session.seed ^ 0x41c6ce57) >>> 0;
}

function validExperimentConfig(config) {
  const integerIn = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
  return Boolean(config) && Array.isArray(config.rates) && config.rates.length === 2
    && config.rates.every(rate => Number.isFinite(rate) && rate >= 0 && rate <= 1)
    && integerIn(config.steps, 1, TRAINING_EXPERIMENT_MAX_STEPS)
    && integerIn(config.interval, 1, TRAINING_EXPERIMENT_MAX_STEPS)
    && Math.ceil(config.steps / config.interval) <= 120
    && Object.hasOwn(TRAINING_DISTRIBUTIONS, config.distribution)
    && integerIn(config.evaluationSeed, 0, 0xffffffff)
    && integerIn(config.evaluationCount, 1, 40);
}

function scoreExperimentPolicy(session, config) {
  const choose = episode => trainingGreedyAction(session.q.table, observeTraining(episode));
  return Object.fromEntries(Object.keys(TRAINING_DISTRIBUTIONS).map(distribution => {
    const settings = { ...session.settings, distribution };
    const score = measureTrainingPolicy(session.scenario, settings, config.evaluationSeed, config.evaluationCount, choose);
    return [distribution, { policy: 'learned', ...score }];
  }));
}

function createTrainingExperiment(source, options = {}) {
  if (!validateTrainingSession(source)) throw new RangeError('需要有效的当前训练检查点');
  const config = {
    rates: options.rates ?? [.18, .06],
    distribution: options.distribution ?? (source.settings.distribution === 'clustered' ? 'dispersed' : 'clustered'),
    steps: options.steps ?? 3000,
    interval: options.interval ?? TRAINING_EXPERIMENT_INTERVAL,
    evaluationSeed: options.evaluationSeed ?? defaultTrainingExperimentSeed(source),
    evaluationCount: options.evaluationCount ?? 8,
  };
  if (!validExperimentConfig(config)) throw new RangeError('续训步数、学习率、分布或评估设置超出可用范围');
  config.rates = config.rates.slice();
  const frozen = structuredClone(source);
  const settings = { ...source.settings, distribution: config.distribution };
  const branches = config.rates.map(rate => {
    const branch = structuredClone(frozen);
    branch.q.alpha = rate;
    // Compare both learners from the same fresh episode, even if the source was mid-round.
    branch.episode = createTrainingEpisode(trainingRoundSeed(branch), branch.scenario, settings);
    branch.settings = { ...branch.episode.settings };
    branch.last = null;
    return branch;
  });
  const baseline = scoreExperimentPolicy(frozen, config);
  const checkpoints = [{
    steps: 0, scores: [baseline, baseline], tables: branches.map(branch => branch.q.table.map(row => row.slice())),
  }];
  return {
    version: TRAINING_EXPERIMENT_VERSION, trainingVersion: TRAINING_VERSION, source: frozen,
    config, progress: 0, branches, baseline, checkpoints,
  };
}

function advanceTrainingExperiment(experiment, batchSize = 150) {
  if (!Number.isInteger(batchSize) || batchSize < 1) throw new RangeError('批量步数必须为正整数');
  const { config, branches } = experiment;
  if (experiment.progress === config.steps) return true;
  const boundary = Math.min(config.steps, (Math.floor(experiment.progress / config.interval) + 1) * config.interval);
  const target = Math.min(boundary, experiment.progress + batchSize);
  while (experiment.progress < target) {
    for (const branch of branches) stepTrainingSession(branch);
    experiment.progress++;
  }
  if (experiment.progress === boundary) {
    experiment.checkpoints.push({
      steps: boundary,
      scores: branches.map(branch => scoreExperimentPolicy(branch, config)),
      tables: branches.map(branch => branch.q.table.map(row => row.slice())),
    });
  }
  return experiment.progress === config.steps;
}

function validateTrainingExperiment(experiment) {
  if (experiment?.version !== TRAINING_EXPERIMENT_VERSION || experiment.trainingVersion !== TRAINING_VERSION) return false;
  const { source, config, progress, branches, baseline, checkpoints } = experiment;
  if (!validExperimentConfig(config) || !validateTrainingSession(source)) return false;
  if (!Number.isInteger(progress) || progress < 0 || progress > config.steps) return false;
  const settings = { ...source.settings, distribution: config.distribution };
  if (!Array.isArray(branches) || branches.length !== 2) return false;
  if (!branches.every((branch, index) => validateTrainingSession(branch) && branch.seed === source.seed && branch.scenario === source.scenario
    && sameTrainingSettings(branch.settings, settings) && branch.steps === source.steps + progress && branch.q.alpha === config.rates[index]
    && branch.q.gamma === source.q.gamma && branch.q.epsilon === source.q.epsilon)) return false;
  const validScores = scores => Object.keys(TRAINING_DISTRIBUTIONS).every(distribution => {
    const value = scores?.[distribution];
    return value?.count === config.evaluationCount && Number.isInteger(value.survived)
      && value.survived >= 0 && value.survived <= value.count
      && [value.averageMeals, value.averageDays, value.averageReward].every(Number.isFinite);
  });
  if (!validScores(baseline) || !Array.isArray(checkpoints)) return false;
  const expected = progress === config.steps ? Math.ceil(progress / config.interval) + 1 : Math.floor(progress / config.interval) + 1;
  return checkpoints.length === expected && checkpoints.every((entry, index) => entry?.steps === Math.min(config.steps, index * config.interval)
    && Array.isArray(entry.scores) && entry.scores.length === 2 && entry.scores.every(validScores)
    && Array.isArray(entry.tables) && entry.tables.length === 2 && entry.tables.every(validateTrainingTable));
}
