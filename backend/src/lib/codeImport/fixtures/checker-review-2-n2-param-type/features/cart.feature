Feature: Cart

  Scenario: Adding a product
    Given I open the shop
    When I add 1 product
    Then the cart badge shows 1

  Scenario: Adding two products
    Given I open the shop
    When I add 2 products
    Then the cart badge shows 2
