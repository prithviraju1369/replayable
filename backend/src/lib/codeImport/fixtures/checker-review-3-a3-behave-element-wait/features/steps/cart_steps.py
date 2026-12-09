from behave import given, when, then
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from selenium.common.exceptions import TimeoutException


@given('I open the shop')
def step_open(context):
    context.driver.get('https://shop.example.com/')


@when('I add a product')
def step_add(context):
    context.driver.find_element(By.ID, 'add').click()


@then('the message "{text}" is shown')
def step_message(context, text):
    try:
        WebDriverWait(context.driver, 10).until(
            EC.visibility_of_element_located((By.XPATH, f"//div[@class='toast' and contains(., '{text}')]")))
    except TimeoutException:
        assert False, f'the message "{text}" is not shown'


@then('the title is "{title}"')
def step_title(context, title):
    assert context.driver.title == title
