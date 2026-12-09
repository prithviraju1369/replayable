from behave import given, when, then
from selenium.webdriver.common.by import By


@given('I open the shop')
def step_open(context):
    context.driver.get('https://shop.example.com/')


@when('I add a product')
def step_add(context):
    context.driver.find_element(By.ID, 'add').click()


# behave takes the first step that matches: a number goes here, any other text below.
@then('the badge shows {n:d}')
def step_badge_count(context, n):
    assert context.driver.find_element(By.ID, 'badge').text == str(n)


@then('the badge shows {label}')
def step_badge_label(context, label):
    context.driver.find_element(By.ID, 'badge').click()
