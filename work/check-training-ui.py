import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parent.parent
PLANET = (ROOT / 'outputs' / 'AI生命星球.html').as_uri()

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel='chrome', headless=True)
    context = browser.new_context(viewport={'width': 1440, 'height': 1000})
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(PLANET)
    old_checkpoint = {'version': 1, 'seed': 374321, 'scenario': 'normal', 'steps': 9}
    recent_checkpoint = {'version': 2, 'seed': 374321, 'scenario': 'normal', 'settings': {'initialFood': 10, 'spawnEvery': 5}, 'steps': 15}
    page.evaluate('''checkpoint => {
        localStorage.setItem('ai-life-planet.training.v1.active', JSON.stringify({seed: checkpoint.seed, scenario: checkpoint.scenario}));
        localStorage.setItem('ai-life-planet.training.v1.374321.normal', JSON.stringify(checkpoint));
    }''', old_checkpoint)
    page.evaluate('''checkpoint => {
        const {seed, scenario, settings} = checkpoint;
        localStorage.setItem('ai-life-planet.training.v2.active', JSON.stringify({seed, scenario, settings}));
        localStorage.setItem('ai-life-planet.training.v2.374321.normal.10.5', JSON.stringify(checkpoint));
    }''', recent_checkpoint)
    page.reload()
    page.get_by_role('link', name='训练场', exact=True).click(timeout=3500)
    expect(page.locator('#trainingPage')).to_be_visible()
    expect(page.locator('#worldPage')).to_be_hidden()
    expect(page.locator('#trainingSteps')).to_have_text('0')
    expect(page.get_by_label('初始食物')).to_have_value('10', timeout=2500)
    expect(page.get_by_label('刷新间隔')).to_have_value('5')
    distribution = page.get_by_role('combobox', name='食物分布', exact=True)
    expect(distribution).to_have_value('clustered', timeout=2500)
    expect(page.locator('#trainingHungerStatus')).to_have_text('可以进食')

    idle = page.context.new_page()
    idle.goto(PLANET)
    page.bring_to_front()
    page.get_by_role('button', name='单步训练').click()
    expect(page.locator('#trainingSteps')).to_have_text('1')
    expect(page.locator('#trainingLastAction')).not_to_have_text('—')
    page.goto('about:blank')
    idle.goto('about:blank')
    idle.close()
    page.goto(f'{PLANET}#training')
    expect(page.locator('#trainingPage')).to_be_visible()
    expect(page.locator('#trainingSteps')).to_have_text('1')

    page.get_by_role('button', name='训练 25 回合').click()
    expect(page.locator('#trainingEpisodes')).to_have_text('25', timeout=15000)
    page.get_by_role('button', name='运行对照').click()
    comparison = page.locator('#trainingComparison')
    expect(comparison).to_contain_text('冻结策略')
    expect(comparison).to_contain_text('现有规则')
    expect(comparison).to_contain_text('一直休息')
    expect(page.locator('#trainingEpisodes')).to_have_text('25')
    page.get_by_role('button', name='分布对照').click()
    expect(comparison.get_by_role('columnheader', name='食物分布')).to_be_visible(timeout=2000)
    expect(comparison.get_by_role('rowheader', name='集中')).to_be_visible()
    expect(comparison.get_by_role('rowheader', name='分散')).to_be_visible()
    expect(comparison.locator('tbody tr')).to_have_count(2)
    expect(page.locator('#trainingComparisonNote')).to_contain_text('同一冻结策略')
    expect(page.locator('#trainingEpisodes')).to_have_text('25')

    page.get_by_role('button', name='手动试验', exact=True).click()
    page.get_by_role('button', name='休息', exact=True).click()
    expect(page.locator('#trainingLastAction')).to_have_text('休息')
    expect(page.locator('#trainingRewardFood')).to_have_text('0.00')
    page.get_by_role('button', name='重开试验').click()
    page.get_by_role('button', name='觅食', exact=True).click()
    expect(page.locator('#trainingLastAction')).to_have_text('觅食')
    expect(page.locator('#trainingRewardFood')).to_have_text('+1.00')
    page.get_by_role('button', name='休息', exact=True).click()
    expect(page.locator('#trainingHungerValue')).to_have_text('20%')
    expect(page.locator('#trainingHungerStatus')).to_have_text('未达进食门槛')
    expect(page.locator('#trainingEpisodes')).to_have_text('25')

    page.get_by_role('button', name='训练', exact=True).click()
    page.screenshot(path=ROOT / 'work' / 'training-desktop.png', full_page=True)

    with page.expect_download() as download:
        page.get_by_role('button', name='导出检查点').click()
    checkpoint = json.loads(download.value.path().read_text(encoding='utf-8'))
    assert checkpoint['episodes'] == 25
    assert checkpoint['scenario'] == 'normal'
    assert checkpoint['settings'] == {'initialFood': 10, 'spawnEvery': 5, 'distribution': 'clustered'}
    with page.expect_download() as legacy_download:
        page.get_by_role('button', name='导出旧版进度').click()
    assert json.loads(legacy_download.value.path().read_text(encoding='utf-8')) == recent_checkpoint
    distribution.select_option('dispersed')
    page.get_by_label('食物供给').select_option('sparse')
    expect(page.get_by_label('初始食物')).to_have_value('4')
    expect(page.get_by_label('刷新间隔')).to_have_value('13')
    expect(distribution).to_have_value('dispersed')
    page.get_by_label('初始食物').fill('3')
    expect(page.get_by_label('刷新间隔')).to_have_value('13')
    page.get_by_label('刷新间隔').fill('17')
    expect(page.get_by_label('初始食物')).to_have_value('3')
    page.get_by_role('button', name='带策略切换').click()
    expect(page.locator('#trainingEpisodes')).to_have_text('25')
    expect(page.locator('#trainingEpisodeSteps')).to_have_text('0 步')
    page.reload()
    expect(page.get_by_label('食物供给')).to_have_value('sparse')
    expect(page.get_by_label('初始食物')).to_have_value('3')
    expect(page.get_by_label('刷新间隔')).to_have_value('17')
    expect(distribution).to_have_value('dispersed')
    expect(page.locator('#trainingEpisodes')).to_have_text('25')
    page.get_by_label('刷新间隔').fill('0')
    page.get_by_label('初始食物').fill('0')
    page.get_by_role('button', name='带策略切换').click()
    expect(comparison).to_be_hidden()
    expect(page.get_by_label('初始食物')).to_have_value('0')
    expect(page.get_by_label('刷新间隔')).to_have_value('0')
    expect(page.locator('#trainingEpisodeSteps')).to_have_text('0 步')
    expect(page.locator('#trainingValueForage')).to_have_text('不可用')
    page.get_by_role('button', name='手动试验', exact=True).click()
    expect(page.get_by_role('button', name='觅食', exact=True)).to_be_disabled()
    expect(page.get_by_role('button', name='探索', exact=True)).to_be_enabled()
    expect(page.get_by_role('button', name='休息', exact=True)).to_be_enabled()
    page.get_by_role('button', name='训练', exact=True).click()
    page.get_by_role('button', name='运行对照').click()
    expect(page.locator('#trainingComparisonNote')).to_contain_text('停止刷新')
    page.get_by_label('初始食物').fill('3')
    page.get_by_label('刷新间隔').fill('17')
    page.get_by_role('button', name='载入场景').click()
    expect(page.locator('#trainingEpisodes')).to_have_text('25')
    expect(page.get_by_label('刷新间隔')).to_have_value('17')

    page.get_by_label('随机种子').fill('123')
    page.get_by_role('button', name='载入场景').click()
    expect(page.locator('#trainingSteps')).to_have_text('0')
    q_table = {'version': 3, 'kind': 'planet-q-table', 'table': [[1.25, 2.0, -0.5]] * 27}
    with page.expect_file_chooser() as chooser:
        page.get_by_role('button', name='导入策略').click()
    chooser.value.set_files({'name': 'policy.json', 'mimeType': 'application/json', 'buffer': json.dumps(q_table).encode()})
    expect(page.locator('#trainingValueForage')).to_have_text('2.000')
    assert page.evaluate("JSON.parse(localStorage.getItem('ai-life-planet.training.v1.374321.normal'))") == old_checkpoint
    assert page.evaluate("JSON.parse(localStorage.getItem('ai-life-planet.training.v2.374321.normal.10.5'))") == recent_checkpoint
    expect(page.locator('#trainingSteps')).to_have_text('0')
    for version in (1, 2):
        old_table = {**q_table, 'version': version}
        with page.expect_file_chooser() as chooser:
            page.get_by_role('button', name='导入策略').click()
        chooser.value.set_files({'name': 'old-policy.json', 'mimeType': 'application/json', 'buffer': json.dumps(old_table).encode()})
        expect(page.locator('#trainingSaveState')).to_contain_text('旧版训练数据')
        expect(page.locator('#trainingValueForage')).to_have_text('2.000')

    page.get_by_role('link', name='星球', exact=True).click()
    expect(page.locator('#worldPage')).to_be_visible()
    assert not errors, errors

    mobile = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    mobile.goto(f'{PLANET}#training')
    expect(mobile.locator('#trainingPage')).to_be_visible()
    assert mobile.evaluate('document.documentElement.scrollWidth === window.innerWidth')
    mobile.screenshot(path=ROOT / 'work' / 'training-mobile.png', full_page=True)
    browser.close()

print('PASS: training navigation, step, checkpoint recovery, batch, fixed-policy comparisons, manual availability, independent scene settings, scenario transfer, versioned import/export, and mobile layout.')
