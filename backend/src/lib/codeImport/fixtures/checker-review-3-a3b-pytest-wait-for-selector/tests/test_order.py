from playwright.sync_api import Page, expect, TimeoutError

URL = 'https://shop.example.com/'


def test_order(page: Page):
    page.goto(URL)
    page.click('#buy')
    try:
        page.wait_for_selector('text=Your order has been placed', timeout=5000)
    except TimeoutError:
        assert False, 'the order was not placed'
    page.click('#orders')
    expect(page.locator('#orders tr')).to_have_count(1)
