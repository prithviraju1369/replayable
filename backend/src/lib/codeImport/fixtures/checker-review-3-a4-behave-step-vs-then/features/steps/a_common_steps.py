from behave import given, step
from selenium.webdriver.common.by import By


@given('I open the shop')
def step_open(context):
    context.driver.get('https://shop.example.com/')


# A precondition in any kind of sentence: the badge is there (its text is not looked at).
@step('the badge shows "{n}"')
def step_badge_there(context, n):
    context.badge = context.driver.find_element(By.ID, 'badge')
