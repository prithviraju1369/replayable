Feature: Cart

  Scenario: Adding products
    Given I open the shop
    When I add a product
    Then the badge shows "1"
    When I add a product
    Then the badge shows "2"
