Feature: Cart

  Scenario Outline: Adding products
    Given I open the shop
    When I add <n> products
    Then the badge shows "<n>"

    Examples:
      | n |
      | 1 |
      | 3 |
