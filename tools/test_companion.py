"""Check the public APK download from sign-in and Resources."""
import os
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright
import smoke_test as site


def check(browser, apk, width, role):
    page = browser.new_page(viewport={"width": width, "height": 900})
    page.set_default_timeout(6000)
    page.route("**/*", site.route)
    if role == "guest":
        page.add_init_script("window.__MOCK_NO_SESSION = true;")
    elif role == "member":
        mock = site.MOCK.replace("is_admin:true, r4_editor:false", "is_admin:false, r4_editor:false")
        page.route("**/supabase-js@*/**", lambda route: route.fulfill(
            body=mock, content_type="application/javascript"
        ))
    page.goto((site.ROOT / "index.html").as_uri())
    if role == "guest":
        link = page.locator("#guest-companion")
        assert page.locator("#si-email").is_visible()
    else:
        page.locator("#category-nav").wait_for()
        page.locator("#news").evaluate_all("nodes => nodes.forEach(node => node.remove())")
        page.click('[data-category="resources"]')
        page.locator('[data-page="companion"]').click()
        link = page.locator("#get-companion")
        assert page.get_by_text("Android 8+ · 0.21 Alpha · 48.9 MB").is_visible()
        assert page.locator("#companion-download").evaluate(
            "e => e.getBoundingClientRect().right <= innerWidth"
        )
        page.locator("#companion-download").screenshot(path=site.OUT / f"companion-{width}.png")
        assert page.locator("#tab-private-profile").is_hidden()
    with page.expect_download() as download:
        link.click()
    assert download.value.suggested_filename == apk.name
    assert download.value.path().read_bytes() == apk.read_bytes()
    page.close()
    print(width, role, "passed")


if __name__ == "__main__":
    with sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.environ.get("FOX_TEST_BROWSER"))
        for width in (400, 1150):
            for role in ("guest", "member", "admin"):
                check(browser, Path(sys.argv[1]), width, role)
        browser.close()
