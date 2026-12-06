import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parent.parent
URL = (ROOT / 'outputs' / 'AI生命星球.html').as_uri() + '#training'

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel='chrome', headless=True)
    context = browser.new_context(viewport={'width': 1440, 'height': 1000})
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(URL)
    page.get_by_role('button', name='单步训练').click()
    before = page.evaluate('''() => {
        const {seed, scenario, settings} = JSON.parse(localStorage.getItem('ai-life-planet.training.v3.active'));
        return localStorage.getItem(`ai-life-planet.training.v3.${seed}.${scenario}.${settings.initialFood}.${settings.spawnEvery}.${settings.distribution}`);
    }''')
    lab = page.get_by_role('region', name='续训对照', exact=True)
    expect(lab).to_be_visible(timeout=2500)
    expect(lab.get_by_label('分支 A 学习率')).to_have_value('0.18')
    expect(lab.get_by_label('分支 B 学习率')).to_have_value('0.06')
    lab.get_by_label('更新步数').fill('3001')
    lab.get_by_role('combobox', name='续训食物分布').select_option('dispersed')
    lab.get_by_role('button', name='创建对照').click()
    expect(lab.get_by_text('主策略第 1 步')).to_be_visible()
    expect(lab.get_by_role('combobox', name='评估检查点').locator('option')).to_have_count(1)

    lab.get_by_role('button', name='开始续训').click()
    page.wait_for_function("Number(document.querySelector('#experimentProgress').value) > 0")
    lab.get_by_role('button', name='暂停续训').click()
    paused = int(lab.locator('#experimentProgress').get_attribute('value'))
    assert 0 < paused < 3001
    page.reload()
    expect(lab.locator('#experimentProgress')).to_have_attribute('value', str(paused))
    expect(lab.get_by_role('combobox', name='续训食物分布')).to_have_value('dispersed')
    inactive = context.new_page()
    inactive.goto(URL)
    stale_lab = inactive.get_by_role('region', name='续训对照', exact=True)
    expect(stale_lab.locator('#experimentProgress')).to_have_attribute('value', str(paused))
    page.bring_to_front()
    lab.get_by_role('button', name='继续续训').click()
    expect(lab.locator('#experimentProgress')).to_have_attribute('value', '3001', timeout=12000)
    expect(stale_lab.get_by_role('status')).to_contain_text('另一个标签页')
    expect(stale_lab.get_by_role('button', name='创建对照')).to_be_disabled()
    inactive.close()
    expect(lab.get_by_role('combobox', name='评估检查点').locator('option')).to_have_count(7)
    expect(lab.get_by_role('rowheader', name='冻结策略')).to_be_visible()
    expect(lab.get_by_role('rowheader', name='分支 A')).to_be_visible()
    expect(lab.get_by_role('rowheader', name='分支 B')).to_be_visible()

    checkpoints = lab.get_by_role('combobox', name='评估检查点')
    checkpoints.select_option('600')
    with page.expect_download() as policy_download:
        lab.get_by_role('button', name='导出 A 策略').click()
    policy = json.loads(policy_download.value.path().read_text(encoding='utf-8'))
    assert policy['kind'] == 'planet-q-table' and policy['version'] == 3
    assert len(policy['table']) == 27

    with page.expect_download() as experiment_download:
        lab.get_by_role('button', name='导出对照').click()
    experiment = json.loads(experiment_download.value.path().read_text(encoding='utf-8'))
    assert experiment['config']['rates'] == [.18, .06]
    assert experiment['progress'] == 3001
    assert experiment['checkpoints'][-1]['steps'] == 3001
    assert experiment['source']['steps'] == 1
    assert [branch['steps'] for branch in experiment['branches']] == [3002, 3002]
    assert policy['table'] == next(row for row in experiment['checkpoints'] if row['steps'] == 600)['tables'][0]
    assert page.evaluate('''() => {
        const {seed, scenario, settings} = JSON.parse(localStorage.getItem('ai-life-planet.training.v3.active'));
        return localStorage.getItem(`ai-life-planet.training.v3.${seed}.${scenario}.${settings.initialFood}.${settings.spawnEvery}.${settings.distribution}`);
    }''') == before
    assert not errors, errors
    page.screenshot(path=ROOT / 'work' / 'training-experiment-desktop.png', full_page=True)

    mobile = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    mobile.goto(URL)
    expect(mobile.get_by_role('region', name='续训对照', exact=True)).to_be_visible()
    assert mobile.evaluate('document.documentElement.scrollWidth === window.innerWidth')
    mobile.screenshot(path=ROOT / 'work' / 'training-experiment-mobile.png', full_page=True)
    browser.close()

print('PASS: experiment setup, source isolation, paired checkpoints, pause and reload, result inspection, exports, and mobile layout.')
