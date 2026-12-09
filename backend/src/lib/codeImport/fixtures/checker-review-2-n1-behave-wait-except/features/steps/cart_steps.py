from behave import given, when, then
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.common.exceptions import TimeoutException


@given('I open the shop')
def step_open(context):
    context.driver.get('https://shop.example.com/')


@when('I add a product')
def step_add(context):
    context.driver.find_element(By.ID, 'add').click()


@then('the badge shows "{n}"')
def step_badge(context, n):
    try:
        WebDriverWait(context.driver, 10).until(lambda d: d.find_element(By.ID, 'badge').text == n)
    except TimeoutException:
        assert False, f'the badge does not show {n}'


@then('the title is "{title}"')
def step_title(context, title):
    assert context.driver.title == title
