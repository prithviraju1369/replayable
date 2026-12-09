Feature: Cart

  Scenario Outline: Adding products
    Given I open the shop
    When I add <n> products
    Then the badge shows <n>
    And the menu links are shown

    Examples:
      | n |
      | 1 |
      | 2 |
      | 3 |
