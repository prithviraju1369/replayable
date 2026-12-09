Feature: Cart

  Scenario: Adding a product
    Given I open the shop
    When I add a product
    Then the badge shows "1"

  Scenario: Adding two products
    Given I open the shop
    When I add a product
    And I add a product
    Then the badge shows "2"
