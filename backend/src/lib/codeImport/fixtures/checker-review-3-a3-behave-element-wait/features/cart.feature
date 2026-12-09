Feature: Cart

  Scenario: Adding a product
    Given I open the shop
    When I add a product
    Then the message "Added to your cart" is shown
    And the title is "Shop"
