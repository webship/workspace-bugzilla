---
name: bugzilla-scenarios
description: Write webship-js scenarios for a Bugzilla site (the open-source bug tracker) of the Webship Workspace from phrases that exist — the Bugzilla step pack's steps by area (logging in and out and a refused login, filing a bug, one bug with its status, comments, assignee, CC, keywords, dependencies, groups and attachments, the bug list, the search and My Bugs, the site's refusals, test content), the traps found on real sites, and whole features. Use when asked to write, extend or fix scenarios for a Bugzilla site, or when a scenario of the site fails on a phrase.
---

# bugzilla-scenarios

Scenarios for a site built with the Bugzilla plugin (`bash cmd-bugzilla-project.sh <site> --install --add-users
--sample-content`) in a container-based workspace (DDEV by default), tested with webship-js and
`@webship-js/bugzilla-steps` once `bash cmd-tools-testing.sh <site>` set the project up. Every phrase below exists in the
pack or in webship-js; a scenario names no platform.

## Accounts

- `Given I am a logged in user with the "developer" user`: `owner` (manages the components of Webship site, works its
  bugs), `developer` (works its bugs, the components' default assignee), `reporter` (files bugs, changes its own),
  `viewer` (reads the bugs everyone sees). `Given I am not logged in` for a visitor.
- The site logs in with the email address (`developer@example.com`), and shows the real name ("Developer Test").
- The accounts are made by the build (`cmd-tools-bugzilla-cli.sh <site> --add-users`); a suite never creates or deletes
  one, and never writes a password: it logs in by the handle.

## Phrases by area

| Area | Steps |
| --- | --- |
| Session | `I am a logged in user with the "developer" user`, `I log in with the "developer" user`, `I log in as "developer@example.com" with the password "…"`, `the login should be refused with "is not valid"`, `I am not logged in`, `I log out`, `I should be logged in as "Developer Test"` (or the login), `I should not be logged in` |
| Refusals | `I should be refused with "Bug Access Denied"` (also "No Products", "Product Edit Access Denied", "Authorization Required", "Invalid Login Or Password"), `I should be refused the bug "…"`, `I should not be able to change the status of the bug` |
| Test content | `there is a bug "Webship test …"` (`in the component "Interface"`, `in the product "Webship site"`; it is closed after the scenario), `there is no bug "Webship test …"` |
| Filing | `I file a bug "Webship test …" in the component "Interface"` (`with the description "…"`; it is closed after the scenario) |
| One bug | `I open the bug "…"`, `I set the status of the bug to "IN_PROGRESS"` (`"RESOLVED" with the resolution "FIXED"`), `the status of the bug should be "RESOLVED FIXED"`, `I add the comment "…" to the bug`, `the bug should show the comment "…" by "Developer Test"`, `I assign the bug to "owner@example.com"`, `the bug should be assigned to "Owner Test"`, `I add "reporter@example.com" to the CC of the bug`, `the CC list of the bug should include "…"`, `I set the keywords of the bug to "export"`, `the keywords of the bug should include "export"`, `I make the bug depend on "…"`, `the bug should depend on "…"`, `I keep the bug to the group "Webship insiders"` (`I open the bug to everyone from the group "…"`), `the bug should be kept to the group "…"` (`should not be kept`), `I attach the file "notes.txt" with the description "…" to the bug`, `the bug should have the attachment "…"` |
| Lists | `I open the bugs of the product "Webship site"`, `I search for "…"`, `I open my bugs`, `the bug list should show "…"` (`should not show`), `the bug list should be empty` |

## The sample content

`--sample-content` adds, in Webship site: "The login page does not keep the email address" (by the reporter,
IN_PROGRESS, assigned to the developer, the owner in CC, the keyword login, with a comment), "Exported reports have no
date" (by the reporter, CONFIRMED, the keyword export), "Attachments larger than 2 MB fail" (RESOLVED FIXED, with an
attachment), "The upload error page has no way back" (by the owner, VERIFIED FIXED, depending on the one before), "The
release checklist of the site" (by the owner, kept to Webship insiders) and "The search does not find words with an
apostrophe" (by the reporter, UNCONFIRMED). A suite reads them and never changes them.

## Traps found on real sites

- A comment stays in the history: change only a bug the scenario made (`there is a bug "Webship test …"`), which is
  closed after it. Bugzilla's API removes no bug: `bash cmd-tools-bugzilla-cli.sh <site> --tidy` removes the
  "Webship test …" bugs, with Bugzilla's own removal.
- A refusal is a page of its own title, with status 200: assert it with `I should be refused with "…"`; no `@js-off`
  is needed.
- A viewer's page of a bug still shows the comment box: the save is what the site refuses ("Product Edit Access
  Denied").
- A reporter's new bug starts UNCONFIRMED; a developer's status list offers what the workflow allows from the bug's
  status, and a closed status takes a resolution.
- A save lands on "N processed" ("Changes submitted for bug N"); the steps open the bug again after it.
- The lists show open bugs only: a bug resolved leaves them. The quick search says "Zarro Boogs found." when it finds
  nothing.
- A bug kept to a group is refused ("Bug Access Denied") to a reporter outside it and to a visitor; its box shows only
  to the group's members.

## Whole features

`examples/` holds three features that pass on a site built with `--install --add-users --sample-content`: the session
(`session.feature`), a bug worked by a developer (`bug.feature`) and what each account may do (`permissions.feature`).

## The book

For any automated functional testing in this work (a Gherkin feature, a step definition, choosing a
step, a test run and its failures), read the book *Automated Functional Testing Recipes* first.

- **Where.** Use the first that exists: `.claude/automated-functional-testing-recipes/` in the project,
  `~/.claude/automated-functional-testing-recipes/` (installed by webship/webship-js-ai-agent,
  webship/webship-js-skills or webship/ai-agents), or
  https://github.com/webship/webship-js-ai-agent/tree/2.0.x/automated-functional-testing-recipes
- **How.** Its `README.md` first, then the chapter that matches the task (one file per chapter,
  named by its subject), not the single complete file.
- **Which wins.** The installed webship-js package and the step pack are the source of truth for
  step phrasing. When they differ from the book, follow them and say so.
- **For a site.** Start with `ch10-authentication-authorization.md` (logins, refusals and what each role may do),
  `ch07-waiting-dynamic-content.md` (waiting on the app's own signals) and `ch26-testing-cms-applications.md`
  (content made and removed, roles, a workflow across roles).
