(() => {
  const get = id => document.getElementById(id);
  const page = get('trainingPage');
  const prefix = `ai-life-planet.training.v${TRAINING_VERSION}.`;
  const activeKey = `${prefix}active`;
  const seedInput = get('trainingSeed');
  const scenarioInput = get('trainingScenario');
  const initialFoodInput = get('trainingInitialFood');
  const spawnEveryInput = get('trainingSpawnEvery');
  const distributionInput = get('trainingDistribution');
  const picture = get('trainingCanvas');
  const context = picture.getContext('2d');
  const initialNote = '三种策略使用同一组测试种子。对照期间策略保持固定。';
  const planLabels = { learned: '冻结策略', rule: '现有规则', rest: '一直休息' };
  const file = get('trainingCheckpointFile');
  let session;
  let manualEpisode;
  let manualLast = null;
  let manual = false;
  let run = null;
  let timer = null;
  let lastSaved = 0;
  let lastStored = null;
  let dirty = false;
  let comparing = false;
  let syncExperimentSource = () => {};

  function setText(id, text) {
    const element = get(id);
    const content = String(text);
    if (element.textContent !== content) element.textContent = content;
  }

  function storageKey({ seed, scenario, settings }) {
    return `${prefix}${seed}.${scenario}.${settings.initialFood}.${settings.spawnEvery}.${settings.distribution}`;
  }

  function validLocation(seed, scenario) {
    return Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff && Object.hasOwn(TRAINING_SCENARIOS, scenario);
  }

  function loadCheckpoint(selection) {
    try {
      const candidate = JSON.parse(localStorage.getItem(storageKey(selection)));
      return validateTrainingSession(candidate) ? candidate : null;
    } catch {
      return null;
    }
  }

  function rememberStoredCheckpoint() {
    try { lastStored = localStorage.getItem(storageKey(session)); } catch { lastStored = null; }
  }

  function persist() {
    if (!session || !dirty) return;
    lastSaved = performance.now();
    try {
      const key = storageKey(session);
      const saved = localStorage.getItem(key);
      const next = JSON.stringify(session);
      if (saved !== lastStored && saved !== next) {
        setText('trainingSaveState', '另一个标签页已保存此场景，请导出当前检查点或刷新载入。');
        return;
      }
      localStorage.setItem(key, next);
      localStorage.setItem(activeKey, JSON.stringify({ seed: session.seed, scenario: session.scenario, settings: session.settings }));
      lastStored = next;
      dirty = false;
      setText('trainingSaveState', '训练进度按种子和场景参数自动保存');
    } catch {
      setText('trainingSaveState', '本机存档不可用，可导出检查点');
    }
  }

  function legacyCheckpoint() {
    for (const version of [2, 1]) {
      const legacyPrefix = `ai-life-planet.training.v${version}.`;
      try {
        const prior = JSON.parse(localStorage.getItem(`${legacyPrefix}active`));
        if (!prior || !validLocation(prior.seed, prior.scenario)) continue;
        const settingsSuffix = version === 2 ? `.${prior.settings.initialFood}.${prior.settings.spawnEvery}` : '';
        const raw = localStorage.getItem(`${legacyPrefix}${prior.seed}.${prior.scenario}${settingsSuffix}`);
        if (JSON.parse(raw)?.version !== version) continue;
        return { raw, filename: `旧版训练进度-v${version}-${prior.seed}-${prior.scenario}.json` };
      } catch {
        continue;
      }
    }
    return null;
  }

  function signed(value, decimals = 2) {
    const rounded = Number(value.toFixed(decimals));
    return rounded > 0 ? `+${rounded.toFixed(decimals)}` : rounded.toFixed(decimals);
  }

  function episodeInView() {
    return manual ? manualEpisode : session.episode;
  }

  function drawArena(episode) {
    if (page.hidden || !episode) return;
    const box = picture.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const width = box.width;
    const height = box.height;
    const pixelWidth = Math.round(width * scale);
    const pixelHeight = Math.round(height * scale);
    if (picture.width !== pixelWidth || picture.height !== pixelHeight) {
      picture.width = pixelWidth;
      picture.height = pixelHeight;
    }
    context.setTransform(scale, 0, 0, scale, 0, 0);
    const creature = episode.world.creatures[0] ?? episode.world.archived;
    if (!creature) return;
    const centerX = width * .5;
    const centerY = height * .52;
    const trueRadius = Math.min(width, height) * .37;
    const sensingArc = 2 * Math.asin(STRATEGIES[creature.strategy].vision / 2);
    const forward = creature.at;
    const right = tangent(Math.abs(forward[0]) < .9 ? [1, 0, 0] : [0, 1, 0], forward);
    const up = [forward[1] * right[2] - forward[2] * right[1], forward[2] * right[0] - forward[0] * right[2], forward[0] * right[1] - forward[1] * right[0]];
    const project = point => {
      const arc = Math.acos(clamp(dot(forward, point), -1, 1));
      const length = trueRadius * arc / (sensingArc * Math.max(.000001, Math.sin(arc)));
      return { x: centerX + dot(right, point) * length, y: centerY - dot(up, point) * length, visible: arc <= sensingArc };
    };

    const surface = context.createRadialGradient(centerX, centerY, trueRadius * .05, centerX, centerY, Math.max(width, height) * .65);
    surface.addColorStop(0, '#284c3b');
    surface.addColorStop(.52, '#142b23');
    surface.addColorStop(1, '#0b1916');
    context.fillStyle = surface;
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#c4dfc63b';
    for (let y = centerY % 22; y < height; y += 22) {
      for (let x = centerX % 22; x < width; x += 22) context.fillRect(x, y, 1, 1);
    }
    for (const multiple of [.35, .68, 1, 1.3]) {
      context.beginPath();
      context.arc(centerX, centerY, trueRadius * multiple, 0, Math.PI * 2);
      context.strokeStyle = multiple === 1 ? '#bfdfb7a3' : '#a2c8b23a';
      context.setLineDash(multiple === 1 ? [4, 5] : []);
      context.stroke();
    }
    context.setLineDash([]);

    if (creature.target && !episode.done) {
      const target = project(creature.target);
      if (target.visible) {
        context.beginPath();
        context.moveTo(centerX, centerY);
        context.lineTo(target.x, target.y);
        context.strokeStyle = '#c7ef9b8f';
        context.setLineDash([3, 5]);
        context.stroke();
        context.setLineDash([]);
      }
    }

    for (const food of episode.world.food) {
      const point = project(food.at);
      if (point.x < 0 || point.y < 0 || point.x > width || point.y > height) continue;
      const size = point.visible ? 4 : 2.8;
      context.beginPath();
      context.moveTo(point.x, point.y - size);
      context.lineTo(point.x + size, point.y);
      context.lineTo(point.x, point.y + size);
      context.lineTo(point.x - size, point.y);
      context.fillStyle = point.visible ? '#caed85' : '#74916b';
      context.fill();
    }

    const direction = Math.atan2(-dot(creature.heading, up), dot(creature.heading, right));
    context.save();
    context.translate(centerX, centerY);
    context.rotate(direction);
    context.shadowBlur = episode.done ? 0 : 15;
    context.shadowColor = '#a2e9dfd5';
    context.fillStyle = episode.done ? '#a5c1b8' : '#b7f2e5';
    context.beginPath();
    context.ellipse(0, 0, 10, 6.5, 0, 0, Math.PI * 2);
    context.fill();
    context.shadowBlur = 0;
    context.beginPath();
    context.arc(4.2, -1.9, 1.75, 0, Math.PI * 2);
    context.fillStyle = '#264c42';
    context.fill();
    context.restore();
  }

  function syncSetup() {
    seedInput.value = session.seed;
    scenarioInput.value = session.scenario;
    distributionInput.value = session.settings.distribution;
    syncFoodInputs(session.settings);
    syncTransfer();
  }

  function syncFoodInputs(settings) {
    initialFoodInput.value = settings.initialFood;
    spawnEveryInput.value = settings.spawnEvery;
  }

  function inputSelection() {
    const seed = seedInput.valueAsNumber;
    const scenario = scenarioInput.value;
    const distribution = distributionInput.value;
    if (!validLocation(seed, scenario) || !initialFoodInput.validity.valid || !spawnEveryInput.validity.valid
      || !Object.hasOwn(TRAINING_DISTRIBUTIONS, distribution)) return null;
    return { seed, scenario, settings: trainingSettings(scenario, {
      initialFood: initialFoodInput.valueAsNumber, spawnEvery: spawnEveryInput.valueAsNumber, distribution,
    }) };
  }

  function syncTransfer() {
    const selected = inputSelection();
    get('trainingTransfer').hidden = !selected || !hasTrainingProgress(session)
      || selected.seed !== session.seed || storageKey(selected) === storageKey(session);
  }

  function hasTrainingProgress(checkpoint) {
    return checkpoint?.steps > 0 || checkpoint?.q.table.some(row => row.some(value => value !== 0));
  }

  function clearComparison() {
    get('trainingComparison').hidden = true;
    setText('trainingComparisonNote', initialNote);
    setText('trainingCompareStatus', '');
  }

  function selectSession(next) {
    session = next;
    rememberStoredCheckpoint();
    dirty = true;
    manualEpisode = null;
    manualLast = null;
    manual = false;
    syncSetup();
    clearComparison();
    persist();
    syncExperimentSource();
    render();
  }

  function render() {
    if (page.hidden || !session) return;
    const episode = episodeInView();
    const observation = observeTraining(episode);
    const result = manual ? manualLast : session.last;
    const status = episode.done && (manual || !run) ? '回合结束' : run?.kind === 'batch' ? '批量训练中' : run ? '训练中' : manual ? '手动试验' : '已暂停';
    setText('trainingEpisodes', session.episodes);
    setText('trainingSteps', session.steps);
    setText('trainingMeals', observation.meals);
    setText('trainingTotal', episode.totalReward ? signed(episode.totalReward) : '0');
    setText('trainingSceneLabel', manual ? '手动回合' : `第 ${session.episodes + Number(!episode.done)} 回合`);
    setText('trainingSceneDay', observation.age.toFixed(1));
    setText('trainingRunText', status);
    get('trainingRunState').classList.toggle('paused', !run);
    setText('trainingToggle', run ? '暂停训练' : '开始训练');
    get('trainingStep').disabled = !!run || comparing;
    get('trainingBatch').disabled = !!run || comparing;
    get('trainingToggle').disabled = comparing;
    get('trainingEvaluate').disabled = comparing || !!run;
    get('trainingDistributionEvaluate').disabled = comparing || !!run;
    get('trainingMode').setAttribute('aria-pressed', String(!manual));
    get('trainingManualMode').setAttribute('aria-pressed', String(manual));
    get('trainingAutomaticControls').hidden = manual;
    get('trainingManualControls').hidden = !manual;
    get('trainingValues').hidden = manual;
    get('trainingUpdateRow').hidden = manual;
    setText('trainingState', `状态 ${observation.state}`);
    get('trainingEnergy').value = observation.energy;
    get('trainingHunger').value = observation.hunger;
    setText('trainingEnergyValue', `${Math.round(observation.energy)}%`);
    setText('trainingHungerValue', `${Math.floor(observation.hunger)}%`);
    setText('trainingHungerStatus', ['未达进食门槛', '可以进食', '饥饿扣能'][observation.hungerBand]);
    setText('trainingFood', ['未感知到', '可见，需多步', '一步可达'][observation.foodBand]);
    setText('trainingEpisodeSteps', `${episode.stepCount} 步`);
    const row = session.q.table[observation.state];
    for (const [index, id] of ['trainingValueExplore', 'trainingValueForage', 'trainingValueRest'].entries()) {
      const available = observation.availableActions.includes(TRAINING_ACTIONS[index]);
      get(id).toggleAttribute('data-unavailable', !available);
      setText(id, available ? row[index].toFixed(3) : '不可用');
    }
    setText('trainingStepMode', result ? (manual ? '手动选择' : result.exploratory ? '随机尝试' : '按评分选择') : '—');
    const chosen = result ? TRAINING_LABELS[result.action] : '—';
    const executed = result?.info.executedAction;
    setText('trainingLastAction', executed && chosen !== executed ? `${chosen} → ${executed}` : chosen);
    setText('trainingLastReward', result ? signed(result.reward) : '—');
    get('trainingLastReward').classList.toggle('negative', (result?.reward ?? 0) < 0);
    for (const [id, key] of [['trainingRewardFood', 'food'], ['trainingRewardMove', 'movement'], ['trainingRewardDeath', 'death']]) {
      setText(id, result ? signed(result.info.rewardParts[key]) : '—');
    }
    setText('trainingLastQ', result && !manual ? `${result.qBefore.toFixed(3)} → ${result.qAfter.toFixed(3)}` : '—');
    for (const button of page.querySelectorAll('[data-training-action]')) {
      button.disabled = episode.done || !observation.availableActions.includes(button.dataset.trainingAction);
    }
    syncTransfer();
    drawArena(episode);
  }

  function stopTraining() {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    if (!run) return;
    run = null;
    persist();
    render();
  }

  function advanceTraining() {
    stepTrainingSession(session);
    dirty = true;
  }

  function tickTraining() {
    if (!run || page.hidden || document.hidden) {
      stopTraining();
      return;
    }
    if (run.kind === 'batch') {
      const until = performance.now() + 13;
      do {
        advanceTraining();
      } while (session.episodes < run.target && performance.now() < until);
      if (session.episodes >= run.target) {
        stopTraining();
        return;
      }
    } else advanceTraining();
    render();
    if (performance.now() - lastSaved > 900) persist();
    timer = setTimeout(tickTraining, run.kind === 'batch' ? 10 : 145);
  }

  function switchMode(nextManual) {
    stopTraining();
    if (nextManual && !manualEpisode) resetManualEpisode();
    manual = nextManual;
    render();
  }

  function resetManualEpisode() {
    manualEpisode = createTrainingEpisode(session.seed, session.scenario, { ...session.settings, demo: true });
    manualLast = null;
  }

  function showRoute(focus) {
    const training = location.hash === '#training';
    page.hidden = !training;
    get('worldPage').hidden = training;
    const current = get(training ? 'trainingLink' : 'worldLink');
    get(training ? 'worldLink' : 'trainingLink').removeAttribute('aria-current');
    current.setAttribute('aria-current', 'page');
    if (!training) stopTraining();
    if (focus) {
      window.scrollTo(0, 0);
      if (training) get('training-title').focus({ preventScroll: true });
    }
    render();
  }

  get('trainingSetup').addEventListener('submit', event => {
    event.preventDefault();
    const selected = inputSelection();
    if (!selected || storageKey(selected) === storageKey(session)) return;
    stopTraining();
    persist();
    selectSession(loadCheckpoint(selected) ?? createTrainingSession(selected.seed, selected.scenario, selected.settings));
  });
  seedInput.addEventListener('input', syncTransfer);
  initialFoodInput.addEventListener('input', syncTransfer);
  spawnEveryInput.addEventListener('input', syncTransfer);
  distributionInput.addEventListener('change', syncTransfer);
  scenarioInput.addEventListener('change', () => {
    syncFoodInputs(trainingSettings(scenarioInput.value));
    syncTransfer();
  });
  get('trainingTransfer').addEventListener('click', () => {
    const selected = inputSelection();
    if (!selected || selected.seed !== session.seed || storageKey(selected) === storageKey(session)) return;
    const prior = loadCheckpoint(selected);
    if (hasTrainingProgress(prior) && !confirm('使用当前策略覆盖目标场景的训练进度？')) return;
    stopTraining();
    persist();
    selectSession(switchTrainingScenario(session, selected.scenario, selected.settings));
  });
  get('trainingMode').addEventListener('click', () => switchMode(false));
  get('trainingManualMode').addEventListener('click', () => switchMode(true));
  get('trainingManualReset').addEventListener('click', () => {
    resetManualEpisode();
    render();
  });
  for (const button of page.querySelectorAll('[data-training-action]')) {
    button.addEventListener('click', () => {
      if (!manualEpisode || manualEpisode.done || button.disabled) return;
      manualLast = stepTraining(manualEpisode, button.dataset.trainingAction);
      render();
    });
  }
  get('trainingStep').addEventListener('click', () => {
    advanceTraining();
    persist();
    render();
  });
  get('trainingToggle').addEventListener('click', () => {
    if (run) stopTraining();
    else {
      run = { kind: 'live' };
      tickTraining();
    }
  });
  get('trainingBatch').addEventListener('click', () => {
    run = { kind: 'batch', target: session.episodes + 25 };
    tickTraining();
  });

  function compareTraining(byDistribution) {
    const source = session;
    const snapshot = structuredClone(session);
    comparing = true;
    render();
    setText('trainingCompareStatus', '正在运行对照');
    setTimeout(() => {
      try {
        if (source !== session || storageKey(snapshot) !== storageKey(session)) return;
        const results = byDistribution
          ? Object.entries(TRAINING_DISTRIBUTIONS).map(([distribution, label]) => ({
            ...evaluateTraining(snapshot, 8, { distribution }).find(result => result.policy === 'learned'), label,
          }))
          : evaluateTraining(snapshot, 8).map(result => ({ ...result, label: planLabels[result.policy] }));
        const rows = results.map(result => {
          const line = document.createElement('tr');
          const label = document.createElement('th');
          label.scope = 'row';
          label.textContent = result.label;
          line.append(label);
          for (const value of [result.averageMeals.toFixed(2), result.averageDays.toFixed(1), signed(result.averageReward), `${result.survived}/${result.count}`]) {
            const entry = document.createElement('td');
            entry.textContent = value;
            line.append(entry);
          }
          return line;
        });
        setText('trainingComparisonLabel', byDistribution ? '食物分布' : '策略');
        setText('trainingComparisonCaption', byDistribution ? '同一策略在两种食物分布的表现' : '各策略在相同测试种子上的表现');
        get('trainingComparisonRows').replaceChildren(...rows);
        get('trainingComparison').hidden = false;
        const { initialFood, spawnEvery, distribution } = snapshot.settings;
        const refill = spawnEvery ? `每 ${spawnEvery} 步刷新` : '停止刷新';
        const policy = byDistribution ? `同一冻结策略（第 ${snapshot.steps} 步）` : `第 ${snapshot.steps} 步策略 · ${TRAINING_DISTRIBUTIONS[distribution]}分布`;
        setText('trainingComparisonNote', `${policy} · 8 个相同种子 · 初始食物 ${initialFood} 份 · ${refill}`);
        setText('trainingCompareStatus', '对照已完成');
      } catch {
        setText('trainingComparisonNote', '对照未完成，请重试。');
        setText('trainingCompareStatus', '对照未完成');
      } finally {
        comparing = false;
        render();
      }
    }, 20);
  }
  get('trainingEvaluate').addEventListener('click', () => compareTraining(false));
  get('trainingDistributionEvaluate').addEventListener('click', () => compareTraining(true));

  get('trainingReset').addEventListener('click', () => {
    stopTraining();
    const dialog = get('trainingResetDialog');
    dialog.returnValue = '';
    dialog.showModal();
  });
  get('trainingResetDialog').addEventListener('close', event => {
    if (event.currentTarget.returnValue === 'reset') selectSession(createTrainingSession(session.seed, session.scenario, session.settings));
  });
  function downloadCheckpoint(raw, filename) {
    const href = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    const download = document.createElement('a');
    download.href = href;
    download.download = filename;
    download.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  get('trainingExport').addEventListener('click', () => {
    const { initialFood, spawnEvery, distribution } = session.settings;
    downloadCheckpoint(JSON.stringify(session, null, 2), `训练检查点-${session.seed}-${session.scenario}-${initialFood}-${spawnEvery}-${distribution}.json`);
  });
  get('trainingExportLegacy').addEventListener('click', () => {
    const prior = legacyCheckpoint();
    if (prior) downloadCheckpoint(prior.raw, prior.filename);
  });
  get('trainingImport').addEventListener('click', () => {
    stopTraining();
    file.click();
  });
  file.addEventListener('change', async () => {
    const chosen = file.files[0];
    file.value = '';
    if (!chosen) return;
    try {
      if (chosen.size > 256_000) throw new Error('checkpoint too large');
      const candidate = JSON.parse(await chosen.text());
      if ([1, 2].includes(candidate?.version)) {
        setText('trainingSaveState', '旧版训练数据使用不同的状态或动作规则。请用新版训练场重新训练策略。');
        return;
      }
      if (candidate?.version === TRAINING_VERSION && candidate.kind === 'planet-q-table') {
        if (!validateTrainingTable(candidate.table)) throw new Error('invalid Q table');
        if (hasTrainingProgress(session) && !confirm('替换当前动作评分？回合数与训练进度将保留。')) return;
        session.q.table = candidate.table;
        session.last = null;
        selectSession(session);
        setText('trainingSaveState', '已导入策略评分，可继续训练或运行对照');
        return;
      }
      if (!validateTrainingSession(candidate)) throw new Error('invalid checkpoint');
      const prior = loadCheckpoint(candidate);
      if (prior?.steps > candidate.steps && !confirm('这个检查点较早。用它覆盖当前场景的较新进度？')) return;
      selectSession(candidate);
    } catch {
      setText('trainingSaveState', '无法导入此文件，请选择有效的策略或检查点 JSON。');
    }
  });

  function setupTrainingExperiment() {
    const key = `ai-life-planet.training-experiment.v${TRAINING_EXPERIMENT_VERSION}.training-v${TRAINING_VERSION}`;
    const form = get('experimentSetup');
    const rateInputs = [get('experimentRateA'), get('experimentRateB')];
    const distribution = get('experimentDistribution');
    const steps = get('experimentSteps');
    const seed = get('experimentSeed');
    const progress = get('experimentProgress');
    const checkpoint = get('experimentCheckpoint');
    let experiment;
    let saved = null;
    let timer = null;
    let running = false;
    let changed = false;
    let conflicted = false;
    let tunedSeed = false;
    let pinnedStep = null;
    let renderedCheckpoints = '';

    const showStatus = message => setText('experimentStatus', message);
    const selectedCheckpoint = () => experiment.checkpoints.find(entry => entry.steps === pinnedStep) ?? experiment.checkpoints.at(-1);

    function applyConfig(config) {
      rateInputs.forEach((input, index) => { input.value = config.rates[index]; });
      distribution.value = config.distribution;
      steps.value = config.steps;
      seed.value = config.evaluationSeed;
    }

    syncExperimentSource = () => {
      if (experiment) return;
      distribution.value = session.settings.distribution === 'clustered' ? 'dispersed' : 'clustered';
      if (!tunedSeed) seed.value = defaultTrainingExperimentSeed(session);
    };

    function renderExperiment() {
      get('experimentResult').hidden = !experiment;
      get('experimentCreate').disabled = running || conflicted;
      if (!experiment) return;
      const config = experiment.config;
      progress.max = config.steps;
      progress.value = experiment.progress;
      setText('experimentSource', `主策略第 ${experiment.source.steps} 步`);
      setText('experimentScenario', `在${TRAINING_DISTRIBUTIONS[config.distribution]}分布中续训`);
      setText('experimentBudget', `${experiment.progress} / ${config.steps} 步 / 分支`);
      const finished = experiment.progress === config.steps;
      const control = get('experimentToggle');
      control.disabled = finished || conflicted;
      setText('experimentToggle', finished ? '续训完成' : running ? '暂停续训' : experiment.progress ? '继续续训' : '开始续训');

      const checkpointKey = experiment.checkpoints.map(entry => entry.steps).join(',');
      if (checkpointKey !== renderedCheckpoints) {
        checkpoint.replaceChildren(...experiment.checkpoints.map(entry => new Option(
          entry.steps ? `第 ${entry.steps} 步` : '续训起点', String(entry.steps),
        )));
        renderedCheckpoints = checkpointKey;
      }
      const entry = selectedCheckpoint();
      checkpoint.value = String(entry.steps);
      const rows = [
        ['冻结策略', null, experiment.baseline],
        ['分支 A', config.rates[0], entry.scores[0]],
        ['分支 B', config.rates[1], entry.scores[1]],
      ].map(([label, rate, scores]) => {
        const row = document.createElement('tr');
        const title = document.createElement('th');
        title.scope = 'row';
        title.textContent = label;
        if (rate !== null) {
          const learningRate = document.createElement('span');
          learningRate.className = 'experiment-rate';
          learningRate.textContent = `α ${rate}`;
          title.append(' ', learningRate);
        }
        row.append(title);
        for (const type of ['clustered', 'dispersed']) {
          const { averageMeals, survived, count } = scores[type];
          for (const value of [averageMeals.toFixed(2), `${survived}/${count}`]) {
            const cell = document.createElement('td');
            cell.textContent = value;
            row.append(cell);
          }
        }
        return row;
      });
      get('experimentRows').replaceChildren(...rows);
    }

    function clearTimer() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      running = false;
    }

    function onConflict() {
      clearTimer();
      conflicted = true;
      showStatus('另一个标签页已更新续训对照。请导出当前对照或刷新载入。');
      renderExperiment();
    }

    function saveExperiment() {
      if (!experiment || !changed || conflicted) return !conflicted;
      try {
        const prior = localStorage.getItem(key);
        const next = JSON.stringify(experiment);
        if (prior !== saved && prior !== next) {
          onConflict();
          return false;
        }
        localStorage.setItem(key, next);
        saved = next;
        changed = false;
        return true;
      } catch {
        showStatus('无法保存续训对照，可导出当前对照。');
        return false;
      }
    }

    function pauseExperiment(message) {
      if (!running && !changed) return;
      clearTimer();
      if (saveExperiment()) showStatus(message);
      renderExperiment();
    }

    function advanceExperiment() {
      if (!running) return;
      if (page.hidden || document.hidden) {
        pauseExperiment('已暂停续训');
        return;
      }
      try {
        const completed = advanceTrainingExperiment(experiment, 90);
        changed = true;
        if (saveExperiment()) showStatus(completed ? '续训对照已完成' : '续训中');
        if (completed) clearTimer();
        renderExperiment();
        if (running) timer = setTimeout(advanceExperiment, 18);
      } catch (error) {
        clearTimer();
        showStatus(error instanceof Error ? error.message : '续训中断');
        renderExperiment();
      }
    }

    form.addEventListener('submit', event => {
      event.preventDefault();
      if (running || conflicted) return;
      if (experiment?.progress && !confirm('用当前主策略创建新的续训对照？当前对照将被替换。')) return;
      stopTraining();
      try {
        experiment = createTrainingExperiment(session, {
          rates: rateInputs.map(input => input.valueAsNumber),
          distribution: distribution.value,
          steps: steps.valueAsNumber,
          evaluationSeed: seed.valueAsNumber,
        });
        pinnedStep = null;
        changed = true;
        if (saveExperiment()) showStatus('已保存续训起点');
        renderExperiment();
      } catch (error) {
        showStatus(error instanceof Error ? error.message : '无法创建续训对照');
      }
    });
    get('experimentToggle').addEventListener('click', () => {
      if (!experiment || conflicted || experiment.progress === experiment.config.steps) return;
      if (running) pauseExperiment('已暂停续训');
      else {
        running = true;
        advanceExperiment();
      }
    });
    seed.addEventListener('input', () => { tunedSeed = true; });
    checkpoint.addEventListener('change', () => {
      pinnedStep = Number(checkpoint.value);
      renderExperiment();
    });

    function downloadPolicy(label, table, step) {
      const policy = { version: TRAINING_VERSION, kind: 'planet-q-table', table };
      downloadCheckpoint(JSON.stringify(policy, null, 2), `${label}-第${step}步.json`);
    }
    get('experimentExportFrozen').addEventListener('click', () => {
      downloadPolicy('冻结参照策略', experiment.source.q.table, experiment.source.steps);
    });
    ['experimentExportA', 'experimentExportB'].forEach((id, index) => get(id).addEventListener('click', () => {
      const entry = selectedCheckpoint();
      downloadPolicy(`续训分支${index ? 'B' : 'A'}`, entry.tables[index], entry.steps);
    }));
    get('experimentExport').addEventListener('click', () => {
      downloadCheckpoint(JSON.stringify(experiment, null, 2), `续训对照-${experiment.source.seed}-${experiment.progress}步.json`);
    });

    try {
      saved = localStorage.getItem(key);
      const savedExperiment = JSON.parse(saved);
      if (validateTrainingExperiment(savedExperiment)) experiment = savedExperiment;
    } catch { /* Training can still run with storage disabled. */ }
    if (experiment) {
      applyConfig(experiment.config);
      showStatus(experiment.progress === experiment.config.steps ? '已载入完成的对照' : '已载入续训进度');
    } else syncExperimentSource();
    renderExperiment();
    window.addEventListener('hashchange', () => { if (location.hash !== '#training') pauseExperiment('已暂停续训'); });
    window.addEventListener('pagehide', () => pauseExperiment('已暂停续训'));
    document.addEventListener('visibilitychange', () => { if (document.hidden) pauseExperiment('已暂停续训'); });
    window.addEventListener('storage', event => {
      if (event.key === key && event.newValue !== saved) onConflict();
    });
  }

  let preferred;
  try { preferred = JSON.parse(localStorage.getItem(activeKey)); } catch { preferred = null; }
  let selection = { seed: 374321, scenario: 'normal', settings: trainingSettings('normal') };
  if (preferred && validLocation(preferred.seed, preferred.scenario)) {
    try { selection = { ...preferred, settings: trainingSettings(preferred.scenario, preferred.settings) }; } catch { /* Use defaults on malformed stored settings. */ }
  }
  session = loadCheckpoint(selection) ?? createTrainingSession(selection.seed, selection.scenario, selection.settings);
  get('trainingExportLegacy').hidden = !legacyCheckpoint();
  rememberStoredCheckpoint();
  syncSetup();
  showRoute(false);
  setupTrainingExperiment();
  window.addEventListener('hashchange', () => showRoute(true));
  window.addEventListener('pagehide', persist);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopTraining(); });
  new ResizeObserver(() => {
    if (!page.hidden) drawArena(episodeInView());
  }).observe(get('trainingSky'));
})();
