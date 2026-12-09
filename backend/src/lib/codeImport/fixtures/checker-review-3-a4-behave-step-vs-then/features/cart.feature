Feature: Cart

  Scenario: Adding a product
    Given I open the shop
    When I add a product
    Then the badge shows "1"
    And the title is "Shop"

  Scenario: Seeing the badge first
    Given I open the shop
    And the badge shows "0"
