import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory


def main():
    outputs = Path(__file__).resolve().parents[1] / 'outputs'
    notebook = outputs / 'AI生命星球训练.ipynb'
    assert notebook.is_file(), 'The companion Notebook is missing'
    specification = json.loads(notebook.read_text(encoding='utf-8'))
    assert specification['nbformat'] == 4
    os.chdir(outputs)
    scope = {}
    try:
        for index, cell in enumerate(specification['cells'], 1):
            if cell['cell_type'] == 'code':
                exec(compile(''.join(cell['source']), f'{notebook.name}:{index}', 'exec'), scope)

        learner = scope['learner']
        assert learner['episodes'] >= 10
        assert learner['steps'] > 0
        assert any(value != 0 for row in learner['q'] for value in row)
        scores = scope['scores']
        assert set(scores) == {'learned', 'rule', 'rest'}
        assert all(stats['episodes'] == 6 for stats in scores.values())
        distribution_scores = scope['distribution_scores']
        assert set(distribution_scores) == {'clustered', 'dispersed'}
        assert all(stats['episodes'] == 6 for stats in distribution_scores.values())

        env = scope['env']
        assert env.version == 3
        assert learner['settings'] == env.food_settings(learner['scenario'])
        episode_count = learner['episodes']
        with TemporaryDirectory(dir=outputs.parent / 'work') as directory:
            path = Path(directory) / 'experiment.json'
            scope['save_learner'](path, learner)
            restored = scope['load_learner'](path)
            assert restored == learner
            policy_path = scope['save_policy'](Path(directory) / 'policy.json', learner)
            assert json.loads(policy_path.read_text(encoding='utf-8')) == {
                'version': env.version, 'kind': 'planet-q-table', 'table': learner['q'],
            }
            for version in (1, 2):
                legacy = Path(directory) / f'v{version}.json'
                legacy.write_text(json.dumps({**learner, 'version': version}), encoding='utf-8')
                try:
                    scope['load_learner'](legacy)
                except ValueError as error:
                    assert f'v{version}' in str(error).lower()
                else:
                    raise AssertionError('A prior-version learner checkpoint was accepted')
            scope['train_episodes'](env, restored, count=1)
            assert restored['episodes'] == episode_count + 1

        first, _ = env.reset(seed=374321, demo=True)
        assert first['hungerBand'] == 1
        assert first['availableActions'] == ['explore', 'forage', 'rest']
        fed, reward, terminated, truncated, info = env.step('forage')
        assert reward > 0 and not terminated and not truncated
        assert info['meals'] == 1
        assert fed['hunger'] < 21 and fed['hungerBand'] == 0
        repeated, _ = env.reset(seed=374321, demo=True)
        _, reward, terminated, truncated, info = env.step('rest')
        assert first == repeated
        assert reward == 0 and not terminated and not truncated
        assert info['meals'] == 0

        stock_only = {'initial_food': 3, 'spawn_every': 0, 'distribution': 'dispersed'}
        assert env.food_settings(**stock_only) == {'initialFood': 3, 'spawnEvery': 0, 'distribution': 'dispersed'}
        first, initial_info = env.reset(seed=374321, **stock_only)
        assert initial_info['foodCount'] == 3
        transition = env.step('rest')
        repeated, _ = env.reset(seed=374321, **stock_only)
        assert first == repeated
        assert transition == env.step('rest')

        observation, initial_info = env.reset(seed=374321, initial_food=0, spawn_every=1)
        assert initial_info['foodCount'] == 0
        assert initial_info['settings'] == {'initialFood': 0, 'spawnEvery': 1, 'distribution': 'clustered'}
        assert observation['availableActions'] == ['explore', 'rest']
        try:
            env.step('forage')
        except ValueError:
            pass
        else:
            raise AssertionError('The core accepted a masked action')
        first_transition = env.step('rest')
        env.reset(seed=374321, initial_food=0, spawn_every=1)
        assert env.step('rest') == first_transition
        q = [[-1.0, 999.0, 1.0] for _ in range(27)]
        assert scope['greedy_action'](q, observation) == 2
        for _ in range(3):
            *_, info = env.step('rest')
        assert info['foodCount'] > 0

        env.reset(seed=374321, initial_food=0, spawn_every=0)
        for _ in range(40):
            starving, *_ = env.step('rest')
            if starving['hunger'] >= 99:
                break
        assert starving['hunger'] >= 99 and starving['hungerBand'] == 2
        check_training_update(scope)
        check_branch_experiment(scope)
        print('Notebook passed: v3 bridge, demo, masked actions and Q updates, deterministic food controls, checkpoint continuation, distribution comparison, and reproducible experiment branches.')
    finally:
        if 'env' in scope:
            scope['env'].close()


def check_training_update(scope):
    class OneStepEnv:
        def reset(self, **kwargs):
            return {'state': 0, 'availableActions': ['explore', 'rest']}, {}

        def step(self, action):
            assert action in (0, 2)
            next_observation = {'state': 1, 'age': 1.0, 'availableActions': ['explore', 'rest']}
            return next_observation, 0.0, False, True, {'meals': 0}

    learner = scope['new_learner']()
    learner['q'][0] = [0.0, 999.0, 0.0]
    learner['q'][1] = [1.0, 999.0, 2.0]
    scope['train_episodes'](OneStepEnv(), learner, count=1, alpha=1.0, gamma=0.5)
    assert learner['q'][0] in ([1.0, 999.0, 0.0], [0.0, 999.0, 1.0])


def check_branch_experiment(scope):
    env = scope['env']
    learner = scope['learner']
    experiment = scope['experiment']
    checkpoints = experiment['checkpoints']
    assert experiment['version'] == 1 and experiment['trainingVersion'] == env.version
    assert [row['steps'] for row in checkpoints] == [0, 600, 1200, 1800, 2400, 3000]
    assert checkpoints[0]['tables'] == [learner['q'], learner['q']]
    assert checkpoints[0]['scores'] == [experiment['baseline'], experiment['baseline']]
    assert all(set(scores) == {'clustered', 'dispersed'} for row in checkpoints for scores in row['scores'])

    learner_before = json.dumps(learner)
    env.reset(seed=374321, demo=True)
    expected = env.step('rest')
    env.reset(seed=374321, demo=True)
    repeated = env.run_experiment(learner, **experiment['config'])
    assert repeated['baseline'] == experiment['baseline']
    assert repeated['checkpoints'] == checkpoints
    assert env.step('rest') == expected
    assert json.dumps(learner) == learner_before

    browser_checkpoint = json.loads(json.dumps(experiment['branches'][0]))
    resumed = env.run_experiment(browser_checkpoint, steps=3, interval=2, evaluationCount=1)
    assert resumed['source'] == browser_checkpoint
    assert [row['steps'] for row in resumed['checkpoints']] == [0, 2, 3]
    assert all(branch['steps'] == browser_checkpoint['steps'] + 3 for branch in resumed['branches'])


if __name__ == '__main__':
    main()
