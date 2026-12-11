"""Smoke test for the FOX Prep Tracker.

Opens index.html from the repo with a fake Supabase (tools/mock-supabase.js), visits
every tab at desktop and phone width, saves screenshots to tools/out/, and exits
non-zero if the page throws. Extend the checks below as features change.

    pip install playwright && python -m playwright install chromium
    python tools/smoke_test.py
"""
import os, re, sys, pathlib
import json
from playwright.sync_api import expect, sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent

# The iframe pages' Content-Security-Policy carries the hash of their inline script: fail if one is stale
# (fix with `python tools/csp.py`).
import subprocess
if subprocess.run([sys.executable, str(ROOT / 'tools' / 'csp.py'), '--check']).returncode:
    sys.exit('Stale CSP hash: run python tools/csp.py')
MOCK = (ROOT / 'tools' / 'mock-supabase.js').read_text(encoding='utf-8')
OUT = ROOT / 'tools' / 'out'
OUT.mkdir(exist_ok=True)
TABS = ['dash', 'stock', 'packs', 'experts', 'gear', 'matrix', 'ref', 'r4', 'admin', 'foundry', 'canyon', 'layout', 'foxnews']
CATEGORIES = {'dash':'prep', 'stock':'prep', 'packs':'prep', 'matrix':'resources', 'ref':'resources', 'r4':'alliance', 'admin':'alliance', 'foundry':'alliance', 'canyon':'alliance', 'layout':'alliance'}
CATEGORIES['foxnews'] = 'foxnews'
CATEGORIES['experts'] = 'planner'
CATEGORIES['gear'] = 'planner'
CATEGORIES['widgets'] = 'planner'
TABS.append('svs-prep')
CATEGORIES['svs-prep'] = 'resources'
CATEGORIES['fortress'] = 'alliance'

def open_tab(pg, tab):
    pg.click(f'#category-nav button[data-category="{CATEGORIES[tab]}"]')
    if tab != 'foxnews':
        button = pg.locator(f'#category-sub button[data-page="{tab}"]')
        if button.count() == 0:
            return False
        if not button.is_visible() and CATEGORIES[tab] == 'planner':
            pg.locator(f'#p-planner button[data-go="{tab}"]').click()
            return True
        button.click()
    return True


def route(r):
    u = r.request.url
    if 'supabase-js' in u:
        return r.fulfill(body=MOCK, content_type='application/javascript')
    if u.startswith('file://') and u.split('?')[0].endswith('/index.html'):
        # The mock replaces supabase-js, so its integrity hash cannot match here: serve the page without it.
        html = re.sub(r' integrity="[^"]*" crossorigin="anonymous"', '', (ROOT / 'index.html').read_text(encoding='utf-8'))
        return r.fulfill(body=html, content_type='text/html; charset=utf-8')
    if u.startswith('file://'):
        return r.continue_()
    return r.fulfill(body='', status=200)  # fonts, CDNs: not needed offline


def check_alliance_ranking(pg):
    assert open_tab(pg, 'fortress')
    fortress = pg.locator('#p-fortress')
    lady = fortress.locator('tr[data-member-name="lady cakes"]')
    expect(fortress.locator('tr[data-member-name]')).to_have_count(100)
    expect(fortress.locator('tr[data-member-name="superr"] .fr-power')).to_have_attribute('title', '1,037,072,225')
    expect(fortress.locator('tr[data-member-name="nixa"] .fr-power')).to_have_attribute('title', '346,288,007')
    expect(fortress.locator('tr[data-member-name="jimbothebimbo"] .fr-power')).to_have_attribute('title', '1,201,083')
    lady.locator('[data-field="contribution"]').select_option('4')
    lady.locator('[data-field="contribution"]').select_option('max')
    expect(lady.locator('[data-field="role"]')).to_have_value('r3')
    fortress.locator('[data-site="f1"]').check()
    allocation = fortress.get_by_role('spinbutton', name='Fortress No. 1 chests for Lady Cakes')
    allocation.fill('1')
    allocation.press('Tab')
    pg.evaluate('''() => {
        const key = 'fox-fortress-rewards-u1';
        const draft = JSON.parse(localStorage.getItem(key));
        delete draft.rosterRefreshThrough;
        draft.members = draft.members.filter(member => !['Nixa', 'LilGabby'].includes(member.name));
        const lady = draft.members.find(member => member.name === 'Lady Cakes');
        Object.assign(lady, {power: 562234445, role: 'max', contribution: 4});
        draft.members.find(member => member.name === 'Lord Ahmed fathy').name = 'Ahmed fathy';
        draft.members.push({id: 'old-roster-member', name: 'SkyMnky', role: 'r4'});
        draft.allocation['f1-chests']['old-roster-member'] = 1;
        localStorage.setItem(key, JSON.stringify(draft));
    }''')
    pg.reload()
    pg.locator('#category-nav button[data-category="alliance"]').wait_for()
    pg.evaluate("document.querySelector('#news')?.remove()")
    assert open_tab(pg, 'fortress')
    expect(fortress.locator('tr[data-member-name="nixa"] .fr-power')).to_have_attribute('title', '346,288,007')
    expect(fortress.locator('tr[data-member-name="lilgabby"] .fr-power')).to_have_attribute('title', '283,663,280')
    expect(fortress.locator('tr[data-member-name="getpaid33"] [data-field="role"]')).to_have_value('r3')
    expect(fortress.locator('tr[data-member-name="lord ahmed fathy"] .fr-power')).to_have_attribute('title', '393,246,795')
    expect(fortress.locator('tr[data-member-name="ahmed fathy"]')).to_have_count(0)
    expect(fortress.locator('tr[data-member-name="skymnky"] [data-field="excluded"]')).to_be_checked()
    expect(fortress.get_by_role('spinbutton', name='Fortress No. 1 chests for SkyMnky')).to_have_count(0)
    assert pg.evaluate("JSON.parse(localStorage.getItem('fox-fortress-rewards-u1')).allocation['f1-chests']['old-roster-member']") == 1
    expect(lady.locator('.fr-power')).to_have_attribute('title', '562,234,445')
    expect(lady.locator('[data-field="role"]')).to_have_value('r3')
    expect(lady.locator('[data-field="contribution"]')).to_have_value('max')
    expect(allocation).to_have_value('1')
    count = fortress.locator('tr[data-member-name]').count()
    fortress.get_by_text('Import alliance ranking', exact=True).click()
    field = fortress.locator('#fr-ranking')
    review = fortress.get_by_role('button', name='Review ranking')
    apply = fortress.get_by_role('button', name='Apply ranking')
    rows = [
        {'rank': 1, 'name': 'Ranking test member', 'role': 'R2', 'power': 1037072226},
        {'rank': 4, 'name': 'lady cakes', 'role': 'R4', 'power': 562234447},
    ]
    def export(members):
        return json.dumps({'format': 'fox-alliance-ranking', 'version': 1, 'members': members})

    field.fill(export(rows + [dict(rows[0], rank=2)]))
    review.click()
    expect(apply).to_be_disabled()
    expect(fortress.locator('tr[data-member-name]')).to_have_count(count)
    field.fill(export(rows))
    review.click()
    expect(fortress.locator('#fr-ranking-preview li')).to_have_count(2)
    expect(fortress.locator('#fr-ranking-preview li small')).to_have_text(['New member', 'Existing member'])
    expect(fortress.locator('tr[data-member-name]')).to_have_count(count)
    field.fill(export(rows) + ' ')
    expect(apply).to_be_disabled()
    review.click()
    apply.click()
    expect(fortress.locator('#fr-ranking-status')).to_have_text('Alliance ranking imported.')
    expect(fortress.locator('tr[data-member-name]')).to_have_count(count + 1)
    expect(lady.locator('[data-field="role"]')).to_have_value('r4')
    expect(lady.locator('[data-field="contribution"]')).to_have_value('max')
    expect(lady.locator('.fr-power')).to_have_attribute('title', '562,234,447')
    expect(allocation).to_have_value('1')
    field.fill(export(rows))
    review.click()
    apply.click()
    expect(fortress.locator('tr[data-member-name]')).to_have_count(count + 1)
    pg.reload()
    pg.locator('#category-nav button[data-category="alliance"]').wait_for()
    pg.evaluate("document.querySelector('#news')?.remove()")
    assert open_tab(pg, 'fortress')
    expect(fortress.locator('tr[data-member-name="ranking test member"] [data-field="role"]')).to_have_value('r2')
    expect(lady.locator('.fr-power')).to_have_attribute('title', '562,234,447')
    expect(lady.locator('[data-field="role"]')).to_have_value('r4')
    expect(lady.locator('[data-field="contribution"]')).to_have_value('max')
    expect(allocation).to_have_value('1')
    special = 'Fortress No. 1 special reward'
    for label in ('Available quantity', 'Per-player limit'):
        cell = fortress.get_by_role('spinbutton', name=f'{label} for {special}', exact=True)
        cell.fill('3')
        cell.press('Tab')
    fortress.get_by_role('button', name='Distribute by contribution').click()
    expect(allocation).to_have_value('1')
    fortress.locator('#fr-active-reward').select_option('f1-special')
    expect(fortress.get_by_role('spinbutton', name=f'{special} for lady cakes', exact=True)).to_have_value('3')
    expect(fortress.get_by_role('spinbutton', name=f'{special} for SuperR', exact=True)).to_have_value('0')


def run(p, width, name):
    executable = os.environ.get('FOX_TEST_BROWSER')
    # Match the deployed origin for the parent site and its local iframe files.
    b = p.chromium.launch(args=['--allow-file-access-from-files'],
                          **({'executable_path': executable} if executable else {}))
    pg = b.new_page(viewport={'width': width, 'height': 900})
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.route('**/*', route)
    pg.goto((ROOT / 'index.html').as_uri())
    pg.wait_for_timeout(1500)
    pg.evaluate("var n=document.querySelector('#news'); if(n) n.remove()")
    for t in TABS:
        if not open_tab(pg, t):
            print(f'[{name}] tab {t}: not visible (ok if not admin)')
            continue
        pg.wait_for_timeout(400)
        pg.screenshot(path=str(OUT / f'{name}-{t}.png'), full_page=True)

    assert open_tab(pg, 'svs-prep')
    guide = pg.frame_locator('#p-svs-prep iframe')
    assert guide.get_by_role('heading', name='SvS Prep Guide').is_visible()
    guide.get_by_role('button', name='Day 4 Train').click()
    assert guide.locator('#detail h3').inner_text() == 'Hero Development'
    for slug in ('troop-promotion', 'lucky-wheel', 'gathering', 'polar-terror'):
        icon = guide.locator(f'#matrix-body img[src="item-svs-{slug}.png"]')
        icon.scroll_into_view_if_needed()
        expect(icon).to_have_js_property('naturalWidth', 120)
    assert open_tab(pg, 'ref')
    assert pg.locator('.hero').is_visible()

    # Feature checks: keep these in sync with docs/03-features.md
    open_tab(pg, 'stock'); pg.wait_for_timeout(300)
    expert_rows = pg.locator('#stock tr[data-gn$="Expert Materials"]:not(.xch)')
    assert expert_rows.locator('td.nm').all_text_contents() == [
        'Kathy Sigils', 'Gareth Sigils', 'Justus Sigils', 'General Expert Sigils', 'Books of Knowledge'
    ], 'Keep Justus with sigils and Books of Knowledge last'
    # General Expert Sigils cover what the own sigils do not: its target is the sum of what the own sigils still miss
    def general_target():
        return pg.evaluate("window.__DB.user_items.find(i=>i.name==='General Expert Sigils').target")
    assert general_target() == 34
    # (a target edit, not a Have edit: a Have edit would start a new stock snapshot and move the free-income checks below)
    own = pg.locator('#stock tr[data-q="gareth sigils"] input.cell[data-k="target"]')
    own.fill('100'); own.press('Tab'); pg.wait_for_timeout(900)
    assert general_target() == 74, 'General Expert Sigils target must follow the own-sigil targets'
    own.fill('60'); own.press('Tab'); pg.wait_for_timeout(900)
    assert general_target() == 34
    # Same rule for Mythic Hero Shards: it covers what each hero's own shards do not
    def mythic_target():
        return pg.evaluate("window.__DB.user_items.find(i=>i.name==='Mythic Hero Shards').target")
    for hero, tgt in [('Gwen', '40'), ('Norah', '25')]:
        cell = pg.locator(f'#stock tr[data-q="{hero.lower()}"] input.cell[data-k="target"]')
        cell.fill(tgt); cell.press('Tab'); pg.wait_for_timeout(900)
    assert mythic_target() == 65, 'Mythic Hero Shards target must be the sum of the hero targets'
    cell = pg.locator('#stock tr[data-q="gwen"] input.cell[data-k="target"]')
    cell.fill('0'); cell.press('Tab'); cell = pg.locator('#stock tr[data-q="norah"] input.cell[data-k="target"]'); cell.fill('0'); cell.press('Tab'); pg.wait_for_timeout(900)
    for expert in ['Gareth', 'Justus']:
        art = pg.locator(f'#stock tr[data-q="{expert.lower()} sigils"] img.item-art')
        assert art.get_attribute('src') == ('item-justus-sigils-v2.png' if expert == 'Justus' else 'item-gareth-sigils.png')
        assert art.evaluate('(img) => img.complete && img.naturalWidth > 0'), f'{expert} artwork did not load'
    free = pg.locator('#stock tr[data-q="design plans"] td').nth(6)
    assert free.text_content().strip() == '3.33', 'Bought reset must not inflate free income'
    detail = free.locator('span').get_attribute('title')
    assert '3 days' in detail and '2026-10-01 to 2026-10-04' in detail, detail
    proj = pg.eval_on_selector_all(
        '#stock tbody tr:not(.grp):not(.xch)',
        'rs=>Object.fromEntries(rs.map(r=>[r.children[1].innerText.trim(), r.children[7].innerText.trim()]))')
    print(f'[{name}] projected:', proj)
    open_tab(pg, 'r4'); pg.wait_for_timeout(400)
    print(f'[{name}] r4 workload:', pg.inner_text('#r4-load').replace('\n', ' | ') if pg.query_selector('#r4-load') else 'missing')
    # Learning time transfers in Backpack days, without losing minutes or changing Have.
    assert open_tab(pg, 'experts')
    pg.locator('#p-experts [data-gen="3"]').click()
    pg.locator('#p-experts details[data-open="justus"] summary').click()
    pg.locator('#p-experts select[data-rel="justus"][data-field="from"]').select_option('40')
    pg.locator('#p-experts select[data-ex="justus"][data-skill="glorious-gains"][data-field="from"]').select_option('1')
    pg.locator('#p-experts select[data-ex="justus"][data-skill="glorious-gains"][data-field="to"]').select_option('2')
    pg.locator('#ex-push').click()
    review = pg.locator('#ex-dialog .ex-resource').filter(has_text='Expert Skill Learning Speedups')
    assert '1d 4h 40m' in review.inner_text(), review.inner_text()
    pg.locator('#ex-cancel').click()
    assert pg.evaluate("window.__DB.user_items.find(x=>x.name==='Expert Skill Learning Speedups').target") == 8
    pg.locator('#ex-push').click()
    pg.locator('#ex-apply').click()
    pg.wait_for_function("Math.abs(window.__DB.user_items.find(x=>x.name==='Expert Skill Learning Speedups').target - 1720/1440) < 1e-10")
    assert pg.evaluate("window.__DB.user_items.find(x=>x.name==='Expert Skill Learning Speedups').have") == 12.5
    assert pg.evaluate("window.__DB.user_items.find(x=>x.name==='Charm Designs').target") == 40
    assert open_tab(pg, 'stock')
    speedup_target = pg.get_by_role('spinbutton', name='Expert Skill Learning Speedups target', exact=True)
    assert speedup_target.input_value() == '1.19'
    speedup_target.focus()
    speedup_target.press('Tab')
    pg.wait_for_timeout(650)
    assert abs(pg.evaluate("window.__DB.user_items.find(x=>x.name==='Expert Skill Learning Speedups').target") - 1720/1440) < 1e-10
    # Gen 6 is available to existing widget plans, with the same cost and stock rules.
    for hero in ('Wu Ming', 'Renee', 'Wayne'):
        assert pg.locator(f'#stock tr[data-q="{hero.lower()}"]').count() == 1
    widget_icons = pg.locator('#stock tr[data-q*="widget gen"] img.item-art')
    assert widget_icons.count() == 19
    widget_icons.evaluate_all('(images) => Promise.all(images.map(img => img.decode()))')
    assert widget_icons.evaluate_all('(images) => images.every(img => img.naturalWidth > 0)')
    shard_icons = pg.locator('#stock tr[data-q] img.item-art[src^="shard-art/"]')
    assert shard_icons.count() == 19, f'Expected 19 hero shard portraits, found {shard_icons.count()}'
    shard_icons.evaluate_all('(images) => Promise.all(images.map(img => img.decode()))')
    assert shard_icons.evaluate_all('(images) => images.every(img => img.naturalWidth > 0 && img.width <= 24 && img.height <= 24)')
    for hero in ('Jeronimo', 'Ahmose', 'Renee', 'Wayne'):
        assert pg.locator(f'#stock tr[data-q="{hero.lower()}"] img.item-art').get_attribute('src') == f'shard-art/{hero.lower()}.png'
    pg.locator('#stock tr[data-q="gwen"]').scroll_into_view_if_needed()
    pg.screenshot(path=str(OUT / f'{name}-hero-shards.png'), full_page=True)
    assert open_tab(pg, 'widgets')
    pg.locator('#p-widgets [data-gen="6"]').click()
    assert pg.locator('#p-widgets .widget-person strong').all_text_contents() == ['Wu Ming', 'Renee', 'Wayne']
    assert pg.locator('#p-widgets .widget-person img').evaluate_all('(images) => images.every(img => img.getAttribute("src").startsWith("widget-art/"))')
    pg.locator('#p-widgets select[data-hero="Renee"][data-field="from"]').select_option('3')
    pg.locator('#p-widgets select[data-hero="Renee"][data-field="to"]').select_option('4')
    assert pg.locator('#p-widgets .widget-total strong').inner_text() == '20'
    result = pg.evaluate("""() => {
        const plan = FOXWidgets.normalize({view:'saved',rows:{Mia:{from:4,to:5},Renee:{from:3,to:4}}});
        const totals = FOXWidgets.calculate(plan, {'Mia widget':{have:0},'Renee widget':{have:5}});
        return {mia:plan.rows.Mia,wayne:plan.rows.Wayne,count:Object.keys(plan.rows).length,
            total:totals.total,points:totals.points,renee:totals.rows.Renee.short};
    }""")
    assert result == {'mia':{'from':4,'to':5},'wayne':{'from':0,'to':0},'count':19,
                      'total':45,'points':360000,'renee':15}, result

    # Foundry roster changes also update markers in earlier phases.
    assert open_tab(pg, 'foundry'), 'Foundry tab unavailable to mock admin'
    ff = pg.frame_locator('#p-foundry iframe')
    ff.locator('[data-legion="2"]').click()
    team_a = ff.locator('[data-addteam="A"]')
    team_a.locator('input').fill('Captain')
    team_a.get_by_role('button', name='Add', exact=True).click()
    captain = ff.locator('[data-player="Captain"]')
    move_team = ff.get_by_role('combobox', name='Move Captain to another team')
    for phase in (1, 2):
        ff.locator(f'[data-phase="{phase}"]').click()
        captain.click()
        assert move_team.is_visible()
        ff.locator('#map').click(position={'x': 40, 'y': 80})
    captain.click()
    move_team.select_option('D')
    assert captain.get_attribute('data-team') == 'D'
    ff.locator('#undo').click()
    assert captain.get_attribute('data-team') == 'A' and not move_team.is_visible()
    captain.click()
    move_team.select_option('D')
    captain.click()
    assert captain.get_attribute('data-role') == 'rally' and not move_team.is_visible()
    captain.click()
    assert captain.get_attribute('data-role') == 'loot'
    captain.click()
    assert captain.get_attribute('data-role') == 'member' and not move_team.is_visible()
    captain.click()
    assert move_team.is_visible() and captain.get_attribute('data-role') == 'member'
    foundry = next(f for f in pg.frames if 'foundry.html' in f.url)
    markers = foundry.evaluate("""() =>
        JSON.parse(localStorage.getItem('fox-foundry-war-room-v4-L2')).items
            .filter(m => m.label === 'Captain').map(m => [m.phase, m.color, m.kind])
    """)
    assert markers == [[1, 'D', 'team'], [2, 'D', 'team']], markers
    foundry.goto(foundry.url)
    assert captain.get_attribute('data-team') == 'D' and captain.get_attribute('data-role') == 'member'

    # Curved dotted paths survive copy, undo and reload.
    foundry.locator('[data-tool="cpath"]').click()
    canvas = foundry.locator('#map')
    box = canvas.bounding_box()
    for x, y in ((.2, .3), (.4, .5), (.65, .3)):
        canvas.click(position={'x': box['width'] * x, 'y': box['height'] * y})
    foundry.locator('body').press('Enter')
    curve = foundry.evaluate("JSON.parse(localStorage.getItem('fox-foundry-war-room-v4-L2')).items.slice(-1)[0]")
    assert curve['curveMode'] == 'quadratic'
    assert foundry.locator('#items [data-curve-control]').count() == 1
    assert curve['curved'] and curve['style'] == 'dotted' and len(curve['points']) == 3, curve
    drawn = foundry.locator(f'#items [data-id="{curve["id"]}"] path.arrow-ink')
    assert 'Q' in drawn.get_attribute('d') and drawn.get_attribute('stroke-dasharray')
    assert foundry.locator(f'#items [data-id="{curve["id"]}"] [data-handle]').count() == 3
    foundry.locator('#copyBtn').click()
    foundry.locator('#pasteBtn').click()
    pasted = foundry.evaluate("JSON.parse(localStorage.getItem('fox-foundry-war-room-v4-L2')).items.slice(-1)[0]")
    assert pasted['curved'] and pasted['id'] != curve['id']
    foundry.locator('#undo').click()
    foundry.goto(foundry.url)
    assert 'Q' in drawn.get_attribute('d') and drawn.get_attribute('stroke-dasharray')

    # The alliance map loads and Generate previews seats around the shared Bear Trap.
    open_tab(pg, 'layout'); pg.wait_for_timeout(800)
    lf = pg.frame_locator('#p-layout iframe')
    lf.locator('#genBtn').click(); pg.wait_for_timeout(1500)
    gen = lf.locator('#genMsg').text_content()
    assert 'players' in gen and 'failed' not in gen, gen
    assert pg.locator('#p-layout iframe').count() == 1
    assert lf.locator('#actualSave').is_enabled()
    print(f'[{name}] layout:', gen[:120])
    # Canyon planner (R4/admin): the map loads with all 94 buildings and a tap cycles the owner
    if open_tab(pg, 'canyon'):
        pg.wait_for_timeout(1000)
        cf = pg.frame_locator('#p-canyon iframe')
        n = cf.locator('#blds .bld').count()
        assert n == 94, n
        cfr = next(f for f in pg.frames if 'canyon.html' in f.url)
        cfr.evaluate("""() => { const t = document.querySelector('#blds .bld[data-b="F10"] text'), r = t.getBoundingClientRect(), o = { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId: 1 };
            t.dispatchEvent(new PointerEvent('pointerdown', o)); t.dispatchEvent(new PointerEvent('pointerup', o)); }"""); pg.wait_for_timeout(300)
        print(f'[{name}] canyon:', n, 'buildings |', cf.locator('#binfo .bname').text_content())
        cf.locator('[data-legion="2"]').click()
        canyon_key = 'fox-canyon-war-room-v1-L2'
        legacy_plan = {
            'nextId': 3, 'territory': 'F', 'positions': {}, 'owners': {'1': {'F10': 'us'}}, 'notes': {},
            'roster': 'Team A: Captain,\nTeam B:\nTeam C:',
            'items': [{ 'id': ph, 'phase': ph, 'type': 'marker', 'kind': 'team',
                        'color': 'A', 'x': 200, 'y': 200, 'label': 'Captain'} for ph in (1, 2)],
        }
        cfr.evaluate('([key, plan]) => localStorage.setItem(key, JSON.stringify(plan))', [canyon_key, legacy_plan])
        cfr.goto(cfr.url)
        assert cf.locator('[data-addteam]').count() == 4
        assert 'Flameguard' in cf.locator('#territory').text_content()
        captain = cf.locator('[data-player="Captain"]')
        captain.click()
        cf.locator('[data-player-team]').select_option('D')
        captain.click()
        assert captain.get_attribute('data-role') == 'rally'
        result = cfr.evaluate('key => JSON.parse(localStorage.getItem(key))', canyon_key)
        assert result['owners'] == legacy_plan['owners']
        assert [(m['phase'], m['color'], m['kind']) for m in result['items']] == [(1, 'D', 'rally'), (2, 'D', 'rally')]

        cf.locator('[data-tool="cpath"]').click()
        canvas = cf.locator('#map')
        bounds = canvas.bounding_box()
        for x, y in ((0.32, 0.18), (0.46, 0.36), (0.64, 0.18)):
            canvas.click(position={'x': x * bounds['width'], 'y': y * bounds['height']})
        curve = cf.locator('#items [data-id]:has([data-curve-control])')
        assert curve.locator('[data-handle]').count() == 3
        assert 'Q' in curve.locator('path.arrow-ink').first.get_attribute('d')
        curve_id = curve.get_attribute('data-id')
        layers = cf.locator('#items > [data-id]')
        assert layers.last.get_attribute('data-id') == '1'
        cf.get_by_role('button', name='Bring to front').click()
        assert layers.last.get_attribute('data-id') == curve_id
        cf.get_by_role('button', name='Send to back').click()
        assert layers.first.get_attribute('data-id') == curve_id
        cf.locator('#undo').click()
        assert layers.last.get_attribute('data-id') == curve_id
        cf.locator('#copyPlan').click()
        code = cf.locator('#planCode').input_value()
        assert code
        cfr.goto(cfr.url)
        assert captain.get_attribute('data-team') == 'D'
        cf.locator('#planCode').fill(code)
        cf.locator('#loadPlan').click()
        assert captain.get_attribute('data-role') == 'rally'
        assert layers.last.get_attribute('data-id') == curve_id
        cf.locator('#createPlan').click()
        text_plan = cf.locator('#planText').input_value()
        assert 'PHASE 1 (3-20 min)' in text_plan and 'FOX territory: Flameguard' in text_plan
        assert 'Team D: ⭐Captain' in text_plan
        cf.locator('#planImg').wait_for(state='visible')

    check_alliance_ranking(pg)
    b.close()
    return errs


if __name__ == "__main__":
    with sync_playwright() as p:
        bad = False
        for width, name in ((1150, 'desktop'), (400, 'phone')):
            errs = run(p, width, name)
            if errs:
                bad = True
                print(f'[{name}] PAGE ERRORS:', *errs, sep='\n  ')
        print('screenshots in', OUT)
        sys.exit(1 if bad else 0)
