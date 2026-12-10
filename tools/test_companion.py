"""Check the public Backpack and R4-only Map Scanner in Resources."""
import os
from pathlib import Path
import sys

from playwright.sync_api import expect, sync_playwright
import smoke_test as site


def check(browser, apk, width, role):
    page = browser.new_page(viewport={"width": width, "height": 900})
    page.set_default_timeout(6000)
    page.route("**/*", site.route)
    if role == "guest":
        page.add_init_script("window.__MOCK_NO_SESSION = true;")
    else:
        mock = site.MOCK.replace(
            "is_admin:true,  r4_editor:false",
            f"is_admin:{str(role == 'admin').lower()}, r4_editor:{str(role == 'r4').lower()}",
        ).replace("auth:{", """storage:{from(bucket){return {download(file){
           window.__apkRequest = [bucket, file];
           return Promise.resolve({data:new Blob(['private APK response'])});
        }};}}, auth:{""")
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
        expect(page.get_by_text("Android 8+ · 0.29 Alpha · 3.4 MB")).to_be_visible()
        assert page.locator("#companion-download").evaluate(
            "e => e.getBoundingClientRect().right <= innerWidth"
        )
        page.locator("#companion-download").screenshot(path=site.OUT / f"companion-{width}.png")
        assert page.locator("#tab-private-profile").is_hidden()
    with page.expect_download() as download:
        link.click()
    assert download.value.suggested_filename == apk.name
    assert download.value.path().read_bytes() == apk.read_bytes()

    scanner = page.locator("#get-map-scanner")
    if role in ("admin", "r4"):
        expect(scanner).to_be_visible()
        with page.expect_download() as private_download:
            scanner.click()
        assert private_download.value.suggested_filename == "FOX-Map-Scanner-0.29.apk"
        assert private_download.value.path().read_bytes() == b"private APK response"
        assert page.evaluate("window.__apkRequest") == [
            "fox-companion-private", "FOX-Map-Scanner-0.29.apk"
        ]
    else:
        expect(scanner).to_have_count(0)
        expect(page.get_by_text("FOX Map Scanner", exact=True)).to_have_count(0)
        assert page.evaluate("window.__apkRequest === undefined")
    page.close()
    print(width, role, "passed")


if __name__ == "__main__":
    with sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.environ.get("FOX_TEST_BROWSER"))
        for width in (400, 1150):
            for role in ("guest", "member", "r4", "admin"):
                check(browser, Path(sys.argv[1]), width, role)
        browser.close()
