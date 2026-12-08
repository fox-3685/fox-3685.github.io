"""Check the private Resources tab with a local APK and mock accounts."""
import base64
import os
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright
import smoke_test as site


def check(browser, apk, width, role):
    owner = role == "owner"
    mock = site.MOCK
    if role == "r4":
        mock = mock.replace("is_admin:true, r4_editor:false", "is_admin:false, r4_editor:true")
    if owner:
        mock = mock.replace("var log = window.__log", """
            DB.private_feature_previews=[{id:'account-optimizer',owner_id:'u1',version:1}];
            var log = window.__log""")
    mock = mock.replace("from:function(t)", """
        storage:{from:function(bucket){
          if(bucket!=='fox-companion-private')throw Error(bucket);
          return {download:async function(file){
            if(file!=='FOX-Companion-0.15-private.apk')throw Error(file);
            return {data:new Blob([Uint8Array.from(atob(window.testFile||''),c=>c.charCodeAt(0))])};
          }};
        }},
        from:function(t)""")
    page = browser.new_page(viewport={"width": width, "height": 900})
    page.set_default_timeout(6000)
    page.route("**/*", site.route)
    page.route("**/supabase-js@*/**", lambda route: route.fulfill(body=mock, content_type="application/javascript"))
    page.goto((site.ROOT / "index.html").as_uri())
    page.locator('#category-nav').wait_for()
    page.locator("#news").evaluate_all("nodes=>nodes.forEach(n=>n.remove())")
    page.click('[data-category="resources"]')
    tab = page.locator('[data-page="companion"]')
    if owner:
        tab.click()
        button = page.locator("#get-companion")
        button.click()
        page.get_by_text("Download unavailable.", exact=False).wait_for()
        page.evaluate("s=>{window.testFile=s}", base64.b64encode(apk.read_bytes()).decode())
        with page.expect_download() as download:
            button.click()
        assert download.value.suggested_filename == apk.name
        assert download.value.path().read_bytes() == apk.read_bytes()
        assert page.locator("#companion-download").evaluate("e=>e.getBoundingClientRect().right<=innerWidth")
        page.locator("#companion-download").screenshot(path=site.OUT / f"companion-{width}.png")
    else:
        assert tab.count() == 0
        assert page.locator("#companion-download").is_hidden()
    page.close()
    print(width, role, "passed")


if __name__ == "__main__":
    with sync_playwright() as driver:
        browser = driver.chromium.launch(executable_path=os.environ.get("FOX_TEST_BROWSER"))
        for width in (400, 1150):
            for role in ("owner", "r4", "other-admin"):
                check(browser, Path(sys.argv[1]), width, role)
        browser.close()
