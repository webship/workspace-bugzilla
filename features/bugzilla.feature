Feature: The Bugzilla plugin on the dashboard
  Once the plugin is activated and installed, the sites folders offer the Bugzilla builder, each AI folder lists the
  items of its kind the plugin ships, the Plugins page lists the plugin with its settings, and the project rows of
  sites and code folders carry the BUGZILLA menu of bugs once a Bugzilla is connected.

  # Settings lists every plugin that was added; the package and what the plugin ships are on its own page.
  Scenario: Settings lists the plugin, and its own page names its package, what it ships and its settings
    Given I am on "/settings"
     Then I should see "Bugzilla"
     When I go to "/settings/plugin/bugzilla"
     Then I should see "@webship.co/workspace-bugzilla"
      And I should see "cmd-bugzilla-project.sh"
      And I should see "bugzilla-site-builder"
      And I should see "Writes to Bugzilla (bugs as work items)"

  Scenario: A sites folder offers the Bugzilla builder
    Given I am on "/dev"
     Then "option[value='cmd-bugzilla-project.sh']" should be attached

  # The AI folders are searched by name: with every plugin on, a folder lists more than one page of items.
  Scenario: The AI Agents folder lists the agents the plugin ships
    Given I am on "/ai-agents?q=bugzilla-"
     Then I should see "bugzilla-site-builder"
      And I should see "bugzilla-tester"
      And I should see "bugzilla-issue-worker"

  Scenario: The AI Skills folder lists the skill the plugin ships
    Given I am on "/ai-skills?q=bugzilla-scenarios"
     Then I should see "bugzilla-scenarios"

  Scenario: The AI Commands folder lists the command the plugin ships
    Given I am on "/ai-commands?q=bugzilla-test"
     Then I should see "bugzilla-test"

  Scenario: The AI Prompts folder lists the prompts the plugin ships
    Given I am on "/ai-prompts?q=bugzilla-"
     Then I should see "bugzilla-build-and-test"
      And I should see "bugzilla-issue-to-branch"

  # The bugs as work items (@webship.co/workspace-tracker). The list asks Bugzilla again when its View or its filter
  # changes, and Enter submits it. It needs a Bugzilla with an API key, a default product and a project in the dev
  # folder: CI has none, so it skips this, saying why.
  @needs-setting-bugzilla-api_key @needs-setting-bugzilla-default_scope @needs-project-dev
  Scenario: The bug list follows its View and its filter
    Given I am on "/dev"
     When I click on the element ".act-menu-bugzilla > button"
      And I click on the element ".act-menu-bugzilla a[hx-get*='/tracker/list/']"
     Then eventually I should see "All open bugs ·" within 30 seconds
     When I select "My bugs" from "view"
     Then eventually I should see "My bugs ·" within 30 seconds
     When I fill in "q" with "#1"
      And I press the key "Enter" on the element "input[name=q]"
     Then eventually I should see "Bugzilla bug #1 ·" within 30 seconds
