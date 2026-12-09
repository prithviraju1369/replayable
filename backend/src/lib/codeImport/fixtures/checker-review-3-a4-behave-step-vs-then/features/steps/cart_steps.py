from behave import when, then
from selenium.webdriver.common.by import By


@when('I add a product')
def step_add(context):
    context.driver.find_element(By.ID, 'add').click()


@then('the badge shows "{n}"')
def step_badge(context, n):
    assert context.driver.find_element(By.ID, 'badge').text == n


@then('the title is "{title}"')
def step_title(context, title):
    assert context.driver.title == title
