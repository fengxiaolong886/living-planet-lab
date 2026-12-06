from pathlib import Path

from playwright.sync_api import expect, sync_playwright


root = Path(__file__).resolve().parent.parent
planet = root / 'outputs' / 'AI生命星球.html'
assert planet.is_file(), '需要一个可以直接打开的星球网页'

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page(viewport={'width': 1440, 'height': 1040})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(planet.as_uri())
    page.get_by_role('button', name='暂停', exact=True).click()
    expect(page.locator('#population')).to_have_text('48')
    previous_day = page.locator('#day').inner_text()
    page.wait_for_timeout(600)
    expect(page.locator('#day')).to_have_text(previous_day)
    stage = page.locator('#planet')
    initial_view = stage.evaluate('(canvas) => canvas.toDataURL()')
    bounds = stage.bounding_box()
    x, y = bounds['x'] + bounds['width'] * .5, bounds['y'] + bounds['height'] * .505
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 138, y + 42, steps=9)
    page.mouse.up()
    page.wait_for_function("initial => document.querySelector('#planet').toDataURL() !== initial", arg=initial_view, timeout=2500)
    page.get_by_role('button', name='回到初始视角').click()
    page.wait_for_function('view.front()[2] === 1 && !needsPaint', timeout=2500)
    radius = min(bounds['width'] * .406, bounds['height'] * .424)
    px, py, _ = page.evaluate('world.creatures.find(creature => creature.id === 2).at')
    stage.click(position={'x': bounds['width'] * .5 + px * radius, 'y': bounds['height'] * .505 - py * radius})
    expect(page.locator('#specimenTitle')).to_have_text('个体 #002')

    page.get_by_role('button', name='投放 8 个生物').click()
    expect(page.locator('#population')).to_have_text('56')
    starting_food = int(page.locator('#foodCount').inner_text())
    page.get_by_role('button', name='补充 15 份食物').click()
    expect(page.locator('#foodCount')).to_have_text(str(starting_food + 15))
    page.get_by_role('button', name='干旱', exact=True).click()
    expect(page.locator('#fertility')).to_have_value('16')
    page.locator('#specimen').select_option('3')
    expect(page.locator('#specimenTitle')).to_have_text('个体 #003')
    page.locator('#specimen').select_option('2')
    expect(page.locator('#specimenTitle')).to_have_text('个体 #002')
    page.reload()
    expect(page.locator('#population')).to_have_text('56')
    expect(page.locator('#fertility')).to_have_value('16')
    expect(page.locator('#specimenTitle')).to_have_text('个体 #002')

    page.get_by_role('button', name='8×', exact=True).click()
    page.get_by_role('button', name='继续', exact=True).click()
    expect(page.locator('#day')).not_to_have_text(previous_day, timeout=5000)
    page.get_by_role('button', name='暂停', exact=True).click()
    page.screenshot(path=root / 'work' / 'planet-desktop.png', full_page=True)

    page.get_by_role('button', name='重置世界').click()
    page.get_by_role('button', name='重新开始', exact=True).click()
    expect(page.locator('#population')).to_have_text('48')
    expect(page.locator('#day')).to_have_text('01')
    expect(page.locator('#fertility')).to_have_value('65')
    expect(page.locator('#birthCount')).to_have_text('0', timeout=2500)
    expect(page.locator('#worldGeneration')).to_have_text('0')
    expect(page.locator('#specimenGeneration')).to_have_text('第 0 代')
    page.get_by_role('button', name='8×', exact=True).click()
    page.get_by_role('button', name='继续', exact=True).click()
    page.wait_for_function("Number(document.querySelector('#birthCount').textContent) > 0", timeout=10000)
    page.get_by_role('button', name='暂停', exact=True).click()
    expect(page.locator('#events')).to_contain_text('幼体')
    expect(page.locator('#worldGeneration')).not_to_have_text('0')
    page.get_by_role('button', name='观察最新幼体').click()
    expect(page.locator('#specimenGeneration')).not_to_have_text('第 0 代')
    expect(page.locator('#specimenSpeed')).not_to_have_text('—')
    expect(page.locator('#specimenVision')).not_to_have_text('—')
    child = page.locator('#specimenTitle').inner_text()
    parent = page.locator('#specimenParent')
    expect(parent).to_be_visible()
    parent_id = int(parent.get_attribute('data-id'))
    parent_title = f'个体 #{parent_id:03d}'
    parent.click()
    expect(page.locator('#specimenTitle')).to_have_text(parent_title)
    expect(page.locator('#specimenOffspring')).not_to_have_text('0')
    page.locator('#specimen').select_option(child.split('#')[1].lstrip('0'))
    page.evaluate('''id => {
        const parent = world.creatures.find(creature => creature.id === id);
        parent.age = parent.life;
        stepWorld(world, selected);
        refresh();
    }''', parent_id)
    expect(parent).to_contain_text('已死亡')
    parent.click()
    expect(page.locator('#specimenTitle')).to_have_text(parent_title)
    expect(page.locator('#action')).to_contain_text('已死亡')
    expect(page.locator('#specimenVitals')).to_be_hidden()
    page.reload()
    expect(page.locator('#specimenTitle')).to_have_text(parent_title)
    expect(page.locator('#birthCount')).not_to_have_text('0')
    page.screenshot(path=root / 'work' / 'planet-reproduction-desktop.png', full_page=True)
    assert not errors, errors

    mobile = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    mobile.goto(planet.as_uri())
    mobile.get_by_role('button', name='暂停', exact=True).click()
    expect(mobile.locator('#population')).to_have_text('48')
    assert mobile.evaluate('document.documentElement.scrollWidth === window.innerWidth')
    mobile.screenshot(path=root / 'work' / 'planet-mobile.png', full_page=True)
    browser.close()

print('PASS: initial population, pause, rotation, re-center, population and food additions, presets, specimen, save, speed, reset, births, lineage, and mobile layout.')
