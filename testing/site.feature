@site
Feature: The bugs of the site
  A first feature of a Bugzilla site of the Webship Workspace, placed by the testing setup: a developer reads the sample
  product's bugs and works a bug of its own, which is closed after the scenario, and a reporter is refused the bug kept
  to the insiders. It passes on a site built with --install --add-users --sample-content; add your own features beside
  it.

  Scenario: A developer reads the sample product
    Given I am a logged in user with the "developer" user
    When I open the bugs of the product "Webship site"
    Then the bug list should show "The login page does not keep the email address"
    And the bug list should not show "Attachments larger than 2 MB fail"
    When I open the bug "The login page does not keep the email address"
    Then the status of the bug should be "IN_PROGRESS"
    And the bug should be assigned to "Developer Test"

  Scenario: A developer works a bug of its own
    Given there is a bug "Webship test site"
    And I am a logged in user with the "developer" user
    When I open the bug "Webship test site"
    And I set the status of the bug to "IN_PROGRESS"
    And I add the comment "Checked on the test site" to the bug
    Then the bug should show the comment "Checked on the test site" by "Developer Test"
    And the status of the bug should be "IN_PROGRESS"

  Scenario: A reporter is refused the bug kept to the insiders
    Given I am a logged in user with the "reporter" user
    Then I should be refused the bug "The release checklist of the site"
