Feature: Cart

  Scenario: Adding a product
    Given I open the shop
    When I add a product
    Then the badge shows "1"

  Scenario: Adding a product by its size
    Given I open the shop
    When I pick 3 shirt
    Then the badge shows "1"
