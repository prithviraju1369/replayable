Feature: Cart

  Scenario Outline: Adding products shows the count
    Given I open the shop
    When I add <count> products
    Then the badge shows "<count>"

    Examples:
      | count |
      | 1     |
      | 2     |
      | 30    |
