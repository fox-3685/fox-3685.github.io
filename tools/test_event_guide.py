"""Exercise the standalone Event Guide at phone and desktop widths."""
import os
from pathlib import Path

from playwright.sync_api import sync_playwright
import smoke_test as site


URL = (Path(__file__).resolve().parents[1] / "events.html").as_uri()


def check_resources(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 900}, reduced_motion="reduce")
    page.set_default_timeout(8000)
    page.route("**/*", site.route)
    mock = site.MOCK.replace("is_admin:true, r4_editor:false", "is_admin:false, r4_editor:false")
    page.route("**/supabase-js@*/**", lambda route: route.fulfill(
        body=mock, content_type="application/javascript"
    ))
    page.goto((site.ROOT / "index.html").as_uri())
    page.locator("#category-nav").wait_for()
    page.locator("#news").evaluate_all("nodes => nodes.forEach(node => node.remove())")
    page.click('[data-category="resources"]')
    page.locator('[data-page="events"]').click()
    frame = page.frame_locator("#p-events iframe")
    frame.locator("#search").fill("transfer passes")
    frame.locator("#state-transfer summary").click()
    assert frame.locator("#state-transfer .guide-sources").is_visible()
    assert frame.locator("html").evaluate("root => root.scrollWidth <= root.clientWidth")
    page.close()


def check(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 840}, reduced_motion="reduce")
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.goto(URL)
    cards = page.locator("details.event")
    total = cards.count()
    assert total >= 44
    assert page.locator("#guide-total").inner_text() == f"{total} event guides"
    problems = page.evaluate("""() => {
        const errors = [];
        const ids = new Set();
        for (const card of document.querySelectorAll('details.event')) {
            card.open = true;
            const links = [...card.querySelectorAll('.guide-sources a')];
            if (!card.id || ids.has(card.id)) errors.push('Duplicate ' + card.id);
            ids.add(card.id);
            if (!links.length || links.some(a => a.protocol !== 'https:' || !a.rel.includes('noopener')))
                errors.push('Sources ' + card.id);
            if (new Set(links.map(a => a.href)).size !== links.length) errors.push('Repeated source ' + card.id);
            if (!card.textContent.includes('Key decisions') || !card.querySelector('.guide-section li'))
                errors.push('Missing advice ' + card.id);
            if (card.scrollWidth > card.clientWidth + 1) errors.push('Overflow ' + card.id);
            card.open = false;
        }
        for (const a of document.querySelectorAll('a[href^="#"]'))
            if (!document.getElementById(a.hash.slice(1))) errors.push(a.hash);
        if (document.documentElement.scrollWidth > innerWidth) errors.push('Page overflow');
        return errors;
    }""")
    assert not problems, problems
    search = page.locator("#search")
    search.fill("trap bear")
    assert page.locator("#bear-hunt").is_visible()
    search.fill("Ginas Revenge")
    assert page.locator("#ginas-revenge").is_visible()
    search.fill("transfer passes")
    assert page.locator("#state-transfer").is_visible()
    page.locator("#focus").select_option("alliance")
    assert page.locator("#state-transfer").is_hidden()
    search.fill("no-such-event-938")
    assert page.locator("#empty").is_visible()
    page.locator("#reset").click()
    assert page.locator("details.event:visible").count() == total
    for category in ("seasonal", "recurring", "special", "deals"):
        page.locator(f'[data-category="{category}"]').click()
        assert 0 < page.locator("details.event:visible").count() < total
    page.locator('.shortcuts a[href="#bear-hunt"]').click()
    page.locator("#bear-hunt[open]").wait_for()
    assert page.locator("#bear-hunt .guide-sources").is_visible()
    page.locator("#bear-hunt summary").press("Enter")
    assert page.locator("#bear-hunt .guide-sources").is_hidden()
    page.locator('.shortcuts a[href="#bear-hunt"]').click()
    page.locator("#bear-hunt[open]").wait_for()
    page.goto(URL + "#crazy-joe")
    page.locator("#crazy-joe[open]").wait_for()
    page.goto(URL + "#lucky-wheel")
    page.locator("#lucky-wheel[open]").wait_for()
    estimate = page.locator(".wheel output")
    assert "94,500 gems" in estimate.inner_text()
    page.locator("#wheel-target").select_option("120")
    assert "162,000 gems" in estimate.inner_text()
    page.locator("#wheel-current").fill("111")
    assert "13,500 gems" in estimate.inner_text()
    page.locator("#wheel-current").fill("120")
    assert "reached" in estimate.inner_text()
    page.locator("#wheel-current").fill("-1")
    assert "whole number" in estimate.inner_text()
    assert not errors, errors
    print(width, total, "guides passed")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.environ.get("FOX_TEST_BROWSER"))
        for width in (360, 768, 1150):
            check(browser, width)
        for width in (400, 1150):
            check_resources(browser, width)
        browser.close()
