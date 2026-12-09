import logging
from behave import given, when, then
from selenium.webdriver.common.by import By
from selenium.common.exceptions import NoSuchElementException


@given('I open the shop')
def step_open(context):
    context.driver.get('https://shop.example.com/')


@when('I add a product')
def step_add(context):
    context.driver.find_element(By.ID, 'add').click()


@then('the badge shows "{n}"')
def step_badge(context, n):
    try:
        logging.info('read at once: no WebDriverWait(d, 5).until(EC.visibility_of_element_located(BADGE)) needed')
        context.driver.find_element(By.XPATH, f"//span[@id='badge' and text()='{n}']")
    except NoSuchElementException:
        assert False, f'the badge does not show {n}'


@then('the title is "{title}"')
def step_title(context, title):
    assert context.driver.title == title
