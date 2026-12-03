@bugs
Feature: Bugs
  A reporter files a bug, which starts unconfirmed; a developer takes a bug through the workflow, comments on it,
  assigns it, adds to its CC, sets its keywords and a dependency, and attaches a file. What a scenario makes is closed
  after it.

  Scenario: A reporter files a bug, which starts unconfirmed
    Given there is no bug "Webship test filed"
    And I am a logged in user with the "reporter" user
    When I file a bug "Webship test filed" in the component "Interface" with the description "The page title shows the old name."
    Then the status of the bug should be "UNCONFIRMED"
    And the bug should show the comment "The page title shows the old name." by "Reporter Test"

  Scenario: A developer works a bug through the workflow
    Given there is a bug "Webship test workflow"
    And I am a logged in user with the "developer" user
    When I open the bug "Webship test workflow"
    And I set the status of the bug to "IN_PROGRESS"
    Then the status of the bug should be "IN_PROGRESS"
    When I add the comment "Checked on the test site" to the bug
    Then the bug should show the comment "Checked on the test site" by "Developer Test"
    When I set the status of the bug to "RESOLVED" with the resolution "FIXED"
    Then the status of the bug should be "RESOLVED FIXED"

