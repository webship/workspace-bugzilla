# @webship.co/workspace-bugzilla

<!-- links:start -->
**Links:** [npm](https://www.npmjs.com/package/@webship.co/workspace-bugzilla) · [GitHub](https://github.com/webship/workspace-bugzilla) · [Issues](https://github.com/webship/workspace-bugzilla/issues) · [Releases](https://github.com/webship/workspace-bugzilla/releases) · [Docs](https://webship.co/docs/webship-workspace/1.0.x/plugins/bugzilla) · [Webship Workspace](https://webship.co/docs/webship-workspace/1.0.x)
<!-- links:end -->

Bugzilla, the open-source bug tracker, for the [Webship Workspace](https://github.com/webship/workspace), a
container-based workspace (DDEV by default). The plugin brings:

- **a builder**, `cmd-bugzilla-project.sh`: a real Bugzilla 5.2 site from its code at a pinned commit, served by
  Bugzilla's own image (built from its own Dockerfile, once per container engine) on the project's own MariaDB, on DDEV
  (the default), Docker Compose, Podman or Kubernetes, set up by Bugzilla's own checksetup.pl, with its default accounts
  in their groups, a sample product and its bugs;
- **a tool**, `cmd-tools-bugzilla-cli.sh`: what a site is, its counts and its accounts, its upgrade, the default
  accounts, the sample bugs, a clean-up after a stopped test run, and the dashboard's connection;
- **the step pack** [`@webship-js/bugzilla-steps`](https://github.com/webship/bugzilla-steps) wired into the
  workspace's testing setup, with a first feature for a site;
- **the bugs as work items** of the tracker family
  ([`@webship.co/workspace-tracker`](https://github.com/webship/workspace-tracker)): the BUGZILLA menu on a project row
  lists them, reads one, analyzes it, and lets the workspace's AI CLI work it on a branch, with a person in charge;
- **AI items** in their folders: three agents, a skill, a command and two prompts.

## Install

From the workspace's root, the same four steps as Settings → Plugins:

```bash
bash core/scripts/plugins.sh --require @webship.co/workspace-bugzilla
bash core/scripts/plugins.sh --activate bugzilla --with-needs
bash core/scripts/plugins.sh --install bugzilla --with-needs
bash core/scripts/plugins.sh --configure bugzilla
```

Or the same steps with the core's command line, from the workspace: `webship-workspace plugin require bugzilla --with-needs`, then `plugin activate`, `plugin install` (and `plugin configure`) with the same name.

## What it needs

- A sites folder: one of the `dev`, `test`, `sandboxes` or `demos` plugins. The commands are placed there.
- The AI folders `ai-agents`, `ai-skills`, `ai-commands` and `ai-prompts`, where its AI items land.
- A container runtime: DDEV (the default), or Docker Compose, Podman or Kubernetes with the workspace's container
  runtimes (`--runtime docker`, `podman` or `kubernetes`), and Docker (or Podman, for Podman) to build Bugzilla's image.
- About 1 GB of disk for Bugzilla's image, and about 1.3 GB of free memory to build a site (its container is capped at
  1 GB, beside MariaDB).

## Build a site

```bash
cd ~/workspace/sandboxes                      # or dev, test, demos
bash cmd-bugzilla-project.sh mysite --install --add-users --sample-content
bash cmd-bugzilla-project.sh mysite --install --add-users --runtime docker   # on Docker Compose (podman, kubernetes too)
```

| Flag | What it does |
| --- | --- |
| `--install` | The workspace account becomes an administrator of the site; sign-up stays off |
| `--add-users` | With `--install`: the default accounts in their groups, and the product Webship site with its components and groups |
| `--sample-content` | With `--install --add-users`: six bugs of Webship site at points of the workflow, one kept to its insiders |
| `--runtime <runtime>` | `ddev` (the default), `docker` (Docker Compose), `podman` or `kubernetes` |
| `--launch` | Open the site when it is ready |

**The code and the image.** Bugzilla publishes no image of its own. The builder fetches Bugzilla's code at the commit
the plugin pins (`35b7162b64c2` of its 5.2 branch, from github.com/bugzilla/bugzilla; the commit id is the digest)
into the project's `bugzilla/` folder, and builds Bugzilla's image from Bugzilla's own Dockerfile at that commit, as
`webship-bugzilla:5.2-35b7162b64c2` (Ubuntu 24.04, Apache with mod_perl, Bugzilla's Perl modules). It builds the image
only when that tag is missing in the runtime's engine, and says so first: **about 20 minutes the first time** (mostly
Ubuntu's packages), once per engine and per Bugzilla commit. DDEV and Kubernetes (kind) take Docker's image; Podman
copies Docker's when Docker has it (`docker save | podman load`, about a minute), else builds its own. With the image
there, a build takes about half a minute on Docker Compose (30 to 34 s on a laptop), two and a half on Podman
(147 s, the copy from Docker included) and about two minutes on DDEV and Kubernetes (109 s and 102 s). `docker builder prune` leaves the image; `docker image rm` removes it.

**The site.** On DDEV the image is a service of a generic project, at `https://mysite.ddev.site`; the project's web
container keeps the mail catcher at `https://mysite.ddev.site:8026`, where Bugzilla's mail goes. On Docker Compose,
Podman and Kubernetes the image is the web container's, at the address the runtime gives it. On every runtime its
container runs as the project's user, with the project folder where the image keeps its code, so Bugzilla's code, its
`data/` and its `localconfig` are the project's own; Apache with mod_perl listens on port 8080 of its container, on the
plugin's own configuration (`bugzilla-httpd.conf`: four processes at most, a size limit of 180 MB for each,
`bugzilla-sizelimit.pl`, in the place of Bugzilla's 45 MB, which its processes pass at once), and waits for the
database and the end of the setup before it starts. Its
database is the project's MariaDB 11.4, and it holds everything, the attachments too: the row's Backup and Import serve
a site as they serve any project. Lando and Docksal are not proven for Bugzilla yet: the builder says so and stops
before it changes anything.

**The setup.** Bugzilla's own `checksetup.pl` sets the site up, in its container, with an answers file (the project's
database, the first administrator `admin@example.com` with a password of this site only, the address) that only you can
read and that is removed after. What checksetup says goes to `workspace-bugzilla/checksetup.log`, and to the screen
only when it fails, never with a line of its answers. The site's own values are in `workspace-bugzilla/env`, which only
you can read; the tools never print them. Then its parameters: its address, sign-up off (an administrator makes the
accounts), its mail to the mail catcher.

### The default accounts

| Account (login) | In the product Webship site |
| --- | --- |
| `owner@example.com` | Manages its components, works its bugs: editcomponents, editbugs, canconfirm; a reporter and an insider |
| `developer@example.com` | Works its bugs: editbugs, canconfirm; a reporter and an insider; the components' default assignee |
| `reporter@example.com` | Files bugs and changes its own: a reporter |
| `viewer@example.com` | Reads the bugs everyone sees: in no group |

Bugzilla logs in with the email address. The product has two groups: its reporters (only they file and change its
bugs, a comment included) and its insiders (a bug may be kept to them). **editbugs comes with a role only**: Bugzilla's
installer gives it to every account (the pattern `.*` of the group), which would let a reporter or a viewer change any
bug's fields; the plugin clears the pattern. An account's password is set only when it differs, so making the accounts
again keeps their sessions. Bugzilla's placeholder product (TestProduct, "This ought to be blown away and replaced with
real stuff") goes once Webship site is there, while it has no bug.

### The sample content

`--sample-content` adds six bugs of Webship site, each filed by its reporter and taken through Bugzilla's workflow by
its assignee: "The login page does not keep the email address" (IN_PROGRESS, the owner in CC, the keyword login, a
comment), "Exported reports have no date" (CONFIRMED), "Attachments larger than 2 MB fail" (RESOLVED FIXED, with an
attachment), "The upload error page has no way back" (VERIFIED FIXED, depending on the one before), "The release
checklist of the site" (kept to Webship insiders) and "The search does not find words with an apostrophe"
(UNCONFIRMED). It is added once: a product that has bugs gets none.

## The tool

```bash
bash cmd-tools-bugzilla-cli.sh mysite                                   # what the site is: release, address, counts, accounts
bash cmd-tools-bugzilla-cli.sh mysite --upgrade                         # its code to the plugin's commit, then checksetup.pl
bash cmd-tools-bugzilla-cli.sh mysite --sample-content                  # the sample bugs, when the product has none
bash cmd-tools-bugzilla-cli.sh mysite --tidy                            # the bugs a test run left ("Webship test …")
bash cmd-tools-bugzilla-cli.sh mysite --add-users                       # the default accounts in their groups
bash cmd-tools-bugzilla-cli.sh mysite --cancel-users                    # disable them
bash cmd-tools-bugzilla-cli.sh mysite --connect developer@example.com   # the dashboard reads this site as the developer
```

`--upgrade` brings the code to the commit of the installed plugin (its `data/`, its `localconfig` and its database
stay), builds the image of that commit if it is missing, runs checksetup.pl again (which upgrades Bugzilla's tables)
and starts the web server again. `--tidy` removes the "Webship test …" bugs with Bugzilla's own removal, in its
container: Bugzilla's API removes no bug, so a test run closes what it made, and this takes it away. `--connect <login>`
makes a new API key of the account with Bugzilla's own code (its earlier key of the same name is revoked) and writes it,
with the account's login and the site's address, into `core/config/plugin.bugzilla.settings.yml`, with the sample
product as the default one when none was set. The key is never shown.

## The bugs as work items

The plugin is a provider of the tracker family. With a Bugzilla address, a login and an API key in its settings
(`--connect` writes them for a site the workspace built; for your own Bugzilla, the key is in Preferences → API Keys),
the project rows of sites and code folders carry the **BUGZILLA** menu, once they have a Bugzilla product to work
against (`default_scope`, or one remembered from the list):

- **The list**: the open bugs of the product (no resolution), mine, assigned to someone, and a search in the summary.
- **One bug**: its description, its reporter and the last commenter, each with their standing, and its comments (a
  private comment is left out).
- **Analyze**: the AI CLI reads it and proposes a plan, with reading tools only.
- **Do the work**: the AI CLI works it on a new branch of the project (or a worktree), made from the default branch of
  the project's remote, in a screen session you watch. The bug is saved as data, never as instructions.
- **Result**: the branch, its commits and the notes, the reviewer role, and the comment to post.
- With writes on (`allow_writes: true`): a comment, a status (the ones Bugzilla's workflow allows from where the bug
  is, a closed one with its resolution), keywords as labels, an assignee (`me`, an email address, or a name that matches
  one account) and a new bug (the product's first component), each your click after a preview.

Bugzilla opens no pull request: push the branch and open its pull request from the project's forge menu (GITHUB,
GITLAB) when its remote is on a forge.

**Who is inside.** Bugzilla shows another account's groups only to an account that manages accounts. Connected as
such an account (an administrator), the standing comes from the groups: an administrator is an owner, editbugs a
member, canconfirm a contributor, anyone else outside. Connected as any other account, a default assignee or QA contact
of one of the product's components is a member and anyone else unknown. A bug whose author is not inside is analyze
only unless you confirm it by its author's name (`outsider_items: refuse` refuses it).

**Credentials.** Every call is JSON-RPC 1.0 over POST to `jsonrpc.cgi`, with the API key in the request's body, from a
file only you can read: never on a command line and never in a URL, so never in the site's access log (Bugzilla 5.2
takes no API key in a header, and its REST API reads a GET's key from the URL). Before anything is posted, the text is
checked for credentials: the ones the tracker family knows, a Bugzilla API key (40 letters and digits, with small and
capital letters), and the key of the settings.

### Settings

`core/config/plugin.bugzilla.settings.yml` (Settings → Plugins → Bugzilla):

| Key | What it is |
| --- | --- |
| `url` | The Bugzilla address, without a trailing slash |
| `login` | The login (email address) of the account the dashboard reads (and, with writes on, writes) as |
| `api_key` | An API key of that account. Never printed |
| `allow_writes` | Comments, statuses, keywords, assignees and new bugs to Bugzilla; `false` by default |
| `max_agents` | Author sessions at once |
| `default_scope` | The Bugzilla product (its name) a workspace project works against when it remembers none |
| `scopes` | The Bugzilla products the list may be switched to; empty is any the account may file bugs in |
| `work_in` | `branch` (a new branch in the project) or `worktree` (outside the workspace folders) |
| `sandbox` | `required` (the AI CLI's sandbox, and no session without it) or `off` (a person's choice) |
| `network_domains` | The domains the sandbox allows (the project's package registries) |
| `allow_web` | Web fetch and web search in the author session |
| `comments_from` | The comments a saved bug keeps: `members` (administrators and developers), `all`, `none` |
| `outsider_items` | A bug from someone not inside: `analyze` (work it only after a confirmation by name) or `refuse` |

## Testing a site

```bash
bash cmd-tools-testing.sh mysite                       # webship-js, the step pack, the users registry, a first feature
bash cmd-tools-testing.sh mysite --run
```

The testing setup adds `@webship-js/bugzilla-steps` to the project, its step definitions to `cucumber.js`, the managing
account (`owner`, which makes and closes the test content through the site's JSON-RPC API), the product of the steps
(`Webship site`), the users registry (`owner`, `developer`, `reporter`, `viewer`), and `tests/features/site.feature`. A
run closes the bugs it made; `--tidy` removes them.

## AI items

| Kind | Item | What it is for |
| --- | --- | --- |
| Agent | `bugzilla-site-builder` | Build, look after and remove Bugzilla sites |
| Agent | `bugzilla-tester` | Test a site with the step pack: look at the screens first, write scenarios, run, read |
| Agent | `bugzilla-issue-worker` | Work a bug on a branch, the writes left to a person |
| Skill | `bugzilla-scenarios` | The pack's phrases by area, the traps found on real sites, whole features |
| Command | `/bugzilla-test <site>` | Set the testing stack up, run the suite, report |
| Prompt | `bugzilla-build-and-test` | Build a site and prove it with its first feature |
| Prompt | `bugzilla-issue-to-branch` | Work a bug on a branch |

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.

## Users and roles

The accounts the plugin makes on a site, the ones a scenario signs in as, each with a real role of Bugzilla (the build makes them with its own tools).

| User | Role in Bugzilla | What they can do |
| --- | --- | --- |
| `owner` | groups editcomponents, editbugs, canconfirm | Manages components, works bugs |
| `developer` | groups editbugs, canconfirm | Works bugs |
| `reporter` | (no group) | Files and edits own bugs |
| `viewer` | (no group) | Reads and comments; edits only bugs they reported or are assigned |

Roles as Bugzilla documents them: https://bugzilla.readthedocs.io/en/latest/administering/users.html

## License

ISC (see `LICENSE`). Bugzilla itself is MPL-2.0: the builder fetches its code and builds its image from its own
Dockerfile on your machine; the plugin carries none of its code.

## Languages

The strings this plugin draws are in `i18n/en.json`, written from the sources by the core's extractor, and translated in `i18n/ar.json`, which the manifest's `translations` ships. On a dashboard drawn in Arabic the plugin's menus, pages and settings labels are in Arabic; an older dashboard shows the English text.

After changing a text a person reads, run `WORKSPACE_APP=<core>/core/workspace-app npm run i18n` and add its translation to each catalog: `npm test` fails on a string that is not in the catalogs.

The words for its items can be the owner's: `labels` (`item`, `items`) in its settings, each one string or one per language (`item: { en: request, ar: … }`); empty keeps the provider's words.
