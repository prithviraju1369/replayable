Feature: Cart

  Scenario: Adding two products
    Given I open the shop
    When I add 2 products
    And I visit /cart/summary
    Then the cart badge shows 2
