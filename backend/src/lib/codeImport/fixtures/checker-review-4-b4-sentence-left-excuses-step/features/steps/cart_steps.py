from behave import given, when, then


@given('I open the shop')
def open_shop(context):
    context.page.goto('https://shop.example.com/')


@when('I add a product')
def add_product(context):
    context.page.click('#add')


@then('the badge shows "{n}"')
def badge_shows(context, n):
    assert context.page.inner_text('#badge') == n
