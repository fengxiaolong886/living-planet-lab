// The training environment runs the same movement, feeding and survival rules
// as the planet. Food placement and policy exploration use separate streams.
const TRAINING_VERSION = 3;
const TRAINING_ACTIONS = ['explore', 'forage', 'rest'];
const TRAINING_ACTIONS_WITHOUT_FOOD = ['explore', 'rest'];
const TRAINING_LABELS = { explore: '探索', forage: '觅食', rest: '休息' };
const TRAINING_DISTRIBUTIONS = { clustered: '集中', dispersed: '分散' };
const TRAINING_SCENARIOS = {
  normal: { name: '常规供给', initialFood: 10, spawnEvery: 5 },
  sparse: { name: '稀缺供给', initialFood: 4, spawnEvery: 13 },
};
const TRAINING_TICKS = 6;
const TRAINING_LIMIT = 120;
const TRAINING_STATES = 27;
const TRAINING_MAX_INITIAL_FOOD = 24;

function validateTrainingSettings(settings) {
  return Number.isInteger(settings?.initialFood) && settings.initialFood >= 0 && settings.initialFood <= TRAINING_MAX_INITIAL_FOOD
    && Number.isInteger(settings.spawnEvery) && settings.spawnEvery >= 0 && settings.spawnEvery <= TRAINING_LIMIT
    && Object.hasOwn(TRAINING_DISTRIBUTIONS, settings.distribution);
}

function trainingSettings(scenario, overrides = {}) {
  if (!Object.hasOwn(TRAINING_SCENARIOS, scenario)) throw new RangeError('未知训练环境');
  const defaults = TRAINING_SCENARIOS[scenario];
  const settings = {
    initialFood: overrides.initialFood ?? defaults.initialFood,
    spawnEvery: overrides.spawnEvery ?? defaults.spawnEvery,
    distribution: overrides.distribution ?? 'clustered',
  };
  if (!Object.hasOwn(TRAINING_DISTRIBUTIONS, settings.distribution)) throw new RangeError('未知食物分布');
  if (!validateTrainingSettings(settings)) throw new RangeError('开局食物需为 0 到 24 份，补给间隔需为 0 到 120 步');
  return settings;
}

function sameTrainingSettings(left, right) {
  return left.initialFood === right.initialFood && left.spawnEvery === right.spawnEvery && left.distribution === right.distribution;
}

function trainingPoint(angle, distance) {
  return [Math.cos(angle) * Math.sin(distance), Math.sin(angle) * Math.sin(distance), Math.cos(distance)];
}

function trainingPatchPoint(center, angle, distance) {
  const north = tangent([0, 0, 1], center);
  const east = norm([-center[1], center[0], 0]);
  const spread = .03 + .22 * distance;
  return norm(center.map((value, axis) => value + spread * (Math.cos(angle) * north[axis] + Math.sin(angle) * east[axis])));
}

function trainingFoodSchedule(seed, settings, demo) {
  const initial = { rng: (seed ^ 0x6ac690c5) >>> 0 };
  const recurring = { rng: (seed ^ 0x8ea35cd1) >>> 0 };
  const first = random(initial) * TURN;
  const schedule = [];
  const patchAngle = random({ rng: (seed ^ 0x35aa39c1) >>> 0 }) * TURN;
  const patches = [.64, .82, .86].map((distance, index) => trainingPoint(patchAngle + index * TURN / 3, distance));
  const place = (index, angle, distance) => settings.distribution === 'dispersed'
    ? trainingPatchPoint(patches[index % patches.length], angle, distance)
    : trainingPoint(angle, distance);

  if (settings.initialFood) {
    // The demo keeps a known first meal. Formal episodes vary first-meal distance.
    const distance = demo ? .083 : .073 + .184 * random(initial);
    schedule.push({ atStep: 0, at: trainingPoint(first, distance) });
    for (let index = 1; index < settings.initialFood; index++) {
      schedule.push({ atStep: 0, at: place(index - 1, first + random(initial) * TURN, .15 + .57 * random(initial)) });
    }
  }
  const { spawnEvery } = settings;
  if (spawnEvery > 0) {
    for (let index = 0, atStep = spawnEvery; atStep < TRAINING_LIMIT; index++, atStep += spawnEvery) {
      schedule.push({ atStep, at: place(index, random(recurring) * TURN, .13 + .52 * random(recurring)) });
    }
  }
  return schedule;
}

function releaseScheduledFood(episode) {
  while (episode.schedule[episode.scheduleIndex]?.atStep === episode.stepCount) {
    const entry = episode.schedule[episode.scheduleIndex++];
    episode.world.food.push({ at: entry.at.slice(), size: 1.2 });
  }
}

function createTrainingEpisode(seed = START_SEED, scenario = 'normal', options = {}) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('种子需要是 0 到 4294967295 之间的整数');
  const settings = trainingSettings(scenario, options);
  const demo = options.demo === true;
  const world = newWorld(seed);
  const creature = world.creatures[0];
  const schedule = trainingFoodSchedule(seed, settings, demo);
  const at = [0, 0, 1];
  const facing = random({ rng: (seed ^ 0xb5674cf1) >>> 0 }) * TURN;
  const heading = demo && settings.initialFood ? tangent(schedule[0].at, at) : [Math.cos(facing), Math.sin(facing), 0];
  Object.assign(creature, {
    at, heading, age: 0, life: 50, hunger: 68, energy: 56, resilience: 65,
  });
  Object.assign(world, { creatures: [creature], fertility: 0, danger: 0, hazards: [], food: [], events: [], trend: [] });
  const episode = {
    version: TRAINING_VERSION, seed, scenario, settings, demo, world, subjectId: creature.id, stepCount: 0,
    done: false, totalReward: 0, schedule, scheduleIndex: 0,
  };
  releaseScheduledFood(episode);
  sample(world);
  return episode;
}

function observeTraining(episode) {
  const { world } = episode;
  const creature = world.creatures[0] ?? world.archived;
  const strategy = STRATEGIES[creature.strategy];
  const food = findFood(world, creature, strategy.vision);
  const nearestFood = food ? Math.sqrt(Math.max(0, 2 - 2 * dot(food, creature.at))) : null;
  const hungerBand = creature.hunger < FOOD_HUNGER_THRESHOLD ? 0 : creature.hunger < STARVATION_HUNGER_THRESHOLD ? 1 : 2;
  const energyBand = creature.energy < 36 ? 0 : creature.energy < 70 ? 1 : 2;
  // Each movement tick advances atan(speed * STEP) radians on the sphere.
  const reachableArc = Math.acos(FOOD_CONTACT_DOT) + TRAINING_TICKS * Math.atan(strategy.speed * STEP);
  const reachableChord = 2 * Math.sin(reachableArc / 2);
  const foodBand = nearestFood === null ? 0 : nearestFood < reachableChord ? 2 : 1;
  return {
    state: (hungerBand * 3 + energyBand) * 3 + foodBand,
    energy: creature.energy, hunger: creature.hunger, nearestFood, hungerBand, energyBand, foodBand,
    age: creature.age, meals: creature.meals,
    availableActions: (food ? TRAINING_ACTIONS : TRAINING_ACTIONS_WITHOUT_FOOD).slice(),
  };
}

function stepTraining(episode, action) {
  if (!TRAINING_ACTIONS.includes(action)) throw new RangeError('未知训练动作');
  if (episode.done) throw new Error('本回合已结束，请重开回合');
  const previous = observeTraining(episode);
  if (!previous.availableActions.includes(action)) throw new RangeError('感知范围内没有食物，暂时无法觅食');
  const control = { creatureId: episode.subjectId, action: TRAINING_LABELS[action], movementEnergy: 0, executedAction: null };
  for (let tick = 0; tick < TRAINING_TICKS && episode.world.creatures.length; tick++) {
    stepWorld(episode.world, episode.subjectId, control);
    control.action = null;
  }
  episode.stepCount++;
  const terminated = episode.world.creatures.length === 0;
  const truncated = !terminated && episode.stepCount >= TRAINING_LIMIT;
  episode.done = terminated || truncated;
  if (!episode.done) releaseScheduledFood(episode);
  const observation = observeTraining(episode);
  const meals = observation.meals - previous.meals;
  const reason = terminated ? episode.world.archived.cause : truncated ? '训练时限' : null;
  const rewardParts = {
    food: meals,
    movement: control.movementEnergy ? -control.movementEnergy * .025 : 0,
    death: terminated && reason !== '寿命耗尽' ? -1 : 0,
  };
  const reward = rewardParts.food + rewardParts.movement + rewardParts.death;
  episode.totalReward += reward;
  return {
    action, previous, observation, reward, terminated, truncated,
    info: { meals, movementEnergy: control.movementEnergy, rewardParts, reason, executedAction: control.executedAction },
  };
}

function trainingRuleAction(episode) {
  const { world } = episode;
  const creature = world.creatures[0];
  const strategy = STRATEGIES[creature.strategy];
  const food = findFood(world, creature, strategy.vision);
  const action = worldRuleAction(creature, strategy, food, 2, 0, 0);
  return TRAINING_ACTIONS.find(key => TRAINING_LABELS[key] === action);
}

function trainingGreedyAction(table, observation) {
  const row = table[observation.state];
  const available = observation.availableActions;
  let best = available[0];
  for (const action of available.slice(1)) {
    if (row[TRAINING_ACTIONS.indexOf(action)] > row[TRAINING_ACTIONS.indexOf(best)]) best = action;
  }
  return best;
}

function createTrainingSession(seed = START_SEED, scenario = 'normal', settings = {}) {
  const episode = createTrainingEpisode(seed, scenario, trainingSettings(scenario, settings));
  return {
    version: TRAINING_VERSION, seed, scenario, settings: { ...episode.settings }, episode, episodes: 0, steps: 0, rng: (seed ^ 0x4c91ae32) >>> 0,
    q: { table: Array.from({ length: TRAINING_STATES }, () => [0, 0, 0]), alpha: .18, gamma: .96, epsilon: .22 },
    history: [], last: null,
  };
}

function validateTrainingTable(table) {
  return Array.isArray(table) && table.length === TRAINING_STATES
    && table.every(row => Array.isArray(row) && row.length === TRAINING_ACTIONS.length && row.every(Number.isFinite));
}

function validateTrainingSession(session) {
  if (session?.version !== TRAINING_VERSION || !Object.hasOwn(TRAINING_SCENARIOS, session.scenario)) return false;
  const { episode, q } = session;
  const world = episode?.world;
  if (!world || episode.version !== TRAINING_VERSION || episode.scenario !== session.scenario || !validateTrainingTable(q?.table)) return false;
  if (!validateTrainingSettings(session.settings) || !validateTrainingSettings(episode.settings) || !sameTrainingSettings(session.settings, episode.settings) || episode.demo !== false) return false;
  const validCounter = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
  const validRate = value => Number.isFinite(value) && value >= 0 && value <= 1;
  const validPoint = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
  if (![session.seed, session.rng, session.steps, session.episodes, episode.seed, episode.stepCount, episode.scheduleIndex].every(validCounter)) return false;
  if (![q.alpha, q.gamma, q.epsilon].every(validRate) || typeof episode.done !== 'boolean' || !Number.isFinite(episode.totalReward)) return false;
  if (!Array.isArray(episode.schedule) || episode.scheduleIndex > episode.schedule.length || episode.stepCount > TRAINING_LIMIT) return false;
  if (!episode.schedule.every(entry => entry && validCounter(entry.atStep) && validPoint(entry.at))) return false;
  if (!Array.isArray(session.history) || !session.history.every(entry => entry && [entry.reward, entry.meals, entry.days].every(Number.isFinite))) return false;
  if (!Array.isArray(world.creatures) || world.creatures.length > 1 || !Array.isArray(world.food) || !world.food.every(item => item && validPoint(item.at))) return false;
  if (![world.events, world.trend, world.hazards, world.groves].every(Array.isArray) || !world.hazards.every(validPoint)) return false;
  if (!world.events.every(entry => entry && [entry.day, entry.count].every(validCounter) && typeof entry.kind === 'string' && typeof entry.detail === 'string')) return false;
  if (!world.trend.every(entry => entry && [entry.day, entry.population, entry.food].every(validCounter))) return false;
  if (![world.time, world.rng, world.fertility, world.danger, world.foodCredit, world.deaths].every(Number.isFinite)) return false;
  const creature = world.creatures[0] ?? world.archived;
  if (!creature || creature.id !== episode.subjectId || !STRATEGIES[creature.strategy]) return false;
  if (!validPoint(creature.at) || !validPoint(creature.heading) || ![creature.energy, creature.hunger, creature.decision, creature.age, creature.life, creature.meals, creature.resilience].every(Number.isFinite)) return false;
  if (creature.target !== null && !validPoint(creature.target)) return false;
  const last = session.last;
  if (last === null) return true;
  const rewards = last?.info?.rewardParts;
  return Boolean(rewards) && TRAINING_ACTIONS.includes(last.action)
    && [last.reward, last.qBefore, last.qAfter, rewards.food, rewards.movement, rewards.death].every(Number.isFinite);
}

function trainingRoundSeed(session) {
  return (session.seed + Math.imul(session.episodes, 104729)) >>> 0;
}

function switchTrainingScenario(session, scenario, options = {}) {
  const settings = trainingSettings(scenario, options);
  if (session.scenario === scenario && sameTrainingSettings(session.settings, settings)) return session;
  const episode = createTrainingEpisode(trainingRoundSeed(session), scenario, settings);
  Object.assign(session, { scenario, settings, episode, last: null });
  return session;
}

function stepTrainingSession(session) {
  if (session.episode.done) {
    session.episode = createTrainingEpisode(trainingRoundSeed(session), session.scenario, session.settings);
  }
  const previous = observeTraining(session.episode);
  const { table, alpha, gamma, epsilon } = session.q;
  const row = table[previous.state];
  const exploratory = random(session) < epsilon;
  const available = previous.availableActions;
  const action = exploratory ? available[Math.floor(random(session) * available.length)] : trainingGreedyAction(table, previous);
  const index = TRAINING_ACTIONS.indexOf(action);
  const qBefore = row[index];
  const result = stepTraining(session.episode, action);
  const next = result.observation;
  const nextValue = result.terminated ? 0 : table[next.state][TRAINING_ACTIONS.indexOf(trainingGreedyAction(table, next))];
  const qAfter = qBefore + alpha * (result.reward + gamma * nextValue - qBefore);
  row[index] = qAfter;
  session.steps++;
  if (session.episode.done) {
    session.episodes++;
    session.history.push({ seed: session.episode.seed, scenario: session.scenario, settings: { ...session.settings }, reward: session.episode.totalReward, meals: result.observation.meals, days: result.observation.age, reason: result.info.reason });
    if (session.history.length > 120) session.history.shift();
  }
  session.last = { ...result, qBefore, qAfter, exploratory };
  return session.last;
}

function measureTrainingPolicy(scenario, settings, evaluationSeed, count, choose) {
  let reward = 0;
  let meals = 0;
  let days = 0;
  let survived = 0;
  for (let index = 0; index < count; index++) {
    const seed = (evaluationSeed + Math.imul(index, 104729)) >>> 0;
    const episode = createTrainingEpisode(seed, scenario, settings);
    let last;
    while (!episode.done) last = stepTraining(episode, choose(episode));
    reward += episode.totalReward;
    meals += last.observation.meals;
    days += last.observation.age;
    survived += Number(last.truncated);
  }
  return { count, averageReward: reward / count, averageMeals: meals / count, averageDays: days / count, survived };
}

function evaluateTraining(session, count = 8, overrides = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 40) throw new RangeError('评估回合数需在 1 到 40 之间');
  const settings = trainingSettings(session.scenario, { ...session.settings, ...overrides });
  const policies = [
    ['learned', episode => trainingGreedyAction(session.q.table, observeTraining(episode))],
    ['rule', trainingRuleAction],
    ['rest', () => 'rest'],
  ];
  const evaluationSeed = (session.seed ^ 0x80000000) >>> 0;
  return policies.map(([policy, choose]) => ({
    policy, ...measureTrainingPolicy(session.scenario, settings, evaluationSeed, count, choose),
  }));
}
