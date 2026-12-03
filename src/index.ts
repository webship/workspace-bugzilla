/**
 * Bugzilla for Webship Workspace: a platform plugin and a provider of the tracker family.
 *
 * What the package carries is placed by the installer from the manifest: the builder and the tool in the sites
 * folders, their functions and argparse under core/scripts/plugins/bugzilla/ (with the Perl script the builder runs
 * with Bugzilla's own objects in its container, its web server's start and configuration, its DDEV service, and the
 * first feature of a site), and its AI items (ai/ in this package) in the folder of their kind.
 *
 * What register() adds: the bugs of a Bugzilla as work items (@webship.co/workspace-tracker): the BUGZILLA menu on the
 * project rows of sites and code folders that work against a Bugzilla product, the list, one bug, analyze, do the work
 * with the workspace's AI CLI on a branch, and, with writes on, a comment, a status, keywords, an assignee and a new
 * bug, each a person's click after a preview. And what the assistant is told.
 *
 * Everything the dashboard is asked for goes through `api`; this package requires nothing from the dashboard's own
 * files, so it can be installed from npm and removed without a trace.
 */

import type { PluginApi } from '@webship.co/workspace-plugin-api';
import { registerTracker } from '@webship.co/workspace-tracker';

import { bugzillaTracker } from './lib/tracker';

export { bugzillaTracker };

/** The plugin's name: a site is a generic project in containers that the plugin claims, and the core's tools call its functions under it. */
export const PLATFORM = 'bugzilla';

/** The commands the installer places in every sites folder. */
export const COMMANDS = ['cmd-bugzilla-project.sh', 'cmd-tools-bugzilla-cli.sh'];

/** The agents the installer places in the AI Agents folder. */
export const AGENTS = ['bugzilla-site-builder', 'bugzilla-tester', 'bugzilla-issue-worker'];

/** The skill the installer places in the AI Skills folder (a folder each, with its SKILL.md). */
export const SKILLS = ['bugzilla-scenarios'];

/** The slash command the installer places in the AI Commands folder. */
export const AI_COMMANDS = ['bugzilla-test'];

/** The prompts the installer places in the AI Prompts folder: each a whole launch command for a new session. */
export const PROMPTS = ['bugzilla-build-and-test', 'bugzilla-issue-to-branch'];

/** What the assistant is told about Bugzilla sites in this workspace (the bugs are told by the tracker). */
export function assistantContext(): string {
  return [
    'Bugzilla (a plugin, @webship.co/workspace-bugzilla), the open-source bug tracker: a site is built with',
    '`bash cmd-bugzilla-project.sh <name> --install --add-users --sample-content` from a sites folder (dev, test, sandboxes, demos):',
    'Bugzilla 5.2 at the commit the plugin pins (fetched from github.com/bugzilla/bugzilla and checked), served by Bugzilla\'s own image (Apache with mod_perl, built from its Dockerfile at that commit once per container engine: about 20 minutes the first time, seconds after) on the project\'s MariaDB 11.4,',
    'on DDEV at https://<name>.ddev.site (a service of a generic project), or with `--runtime docker`, `podman` or `kubernetes` at the address the runtime gives it. Its container runs as the project\'s user, capped at 1 GB; its code, data/ and localconfig are in the project folder, and its one database holds its attachments, so the row\'s Backup and Import serve it.',
    'Its own checksetup.pl sets it up (the answers in a file only you can read, removed after, never shown); its first administrator admin@example.com has a password of the site only, in workspace-bugzilla/env.',
    '`--install` makes the workspace account an administrator (sign-up off); `--add-users` adds the default accounts, logging in with their email address: owner@example.com (editcomponents, editbugs, canconfirm), developer@example.com (editbugs, canconfirm), both reporters and insiders of the product Webship site; reporter@example.com (files and changes its bugs); viewer@example.com (reads only);',
    'editbugs comes with a role only (the pattern .* that Bugzilla\'s installer gives it is cleared). `--sample-content` adds six bugs of Webship site at points of the workflow, one kept to its insiders, with an assignee, CC, keywords, a dependency, an attachment and comments.',
    '`bash cmd-tools-bugzilla-cli.sh <name>` says what the site is, its counts and its accounts; `--upgrade` brings its code to the plugin\'s commit and runs checksetup.pl again;',
    '`--sample-content` adds the sample bugs later, `--tidy` removes the bugs a stopped test run left ("Webship test …"; Bugzilla\'s API cannot remove a bug), `--add-users` gives the default accounts back their values and `--cancel-users` disables them,',
    'and `--connect <login>` points the dashboard\'s Bugzilla at the site as that account (a new API key in the plugin\'s settings, never shown, in the place of its earlier one; the dashboard POSTs it in the body of JSON-RPC calls, never in a URL).',
    '`bash cmd-tools-testing.sh <name>` sets up webship-js with the Bugzilla step pack; `--run` runs the suite.',
    `For Bugzilla sites hand over to the agent \`${AGENTS[0]}\`, for testing one to \`${AGENTS[1]}\`, for working a bug to \`${AGENTS[2]}\`.`,
    `The plugin also places the skill ${SKILLS.map((a) => `\`${a}\``).join(', ')} (the step pack's phrases, by area) in ai-skills/,`,
    `the command ${AI_COMMANDS.map((a) => `\`/${a} <site>\``).join(', ')} in ai-commands/ and the prompts ${PROMPTS.map((a) => `\`${a}\``).join(' and ')} in ai-prompts/.`,
    'Never run Bugzilla\'s tools on the host for a project; removing the project removes its database and its files too.',
  ].join(' ');
}

export function register(api: PluginApi): void {
  registerTracker(api, bugzillaTracker(api));
  if (typeof api.addAssistantContext === 'function') api.addAssistantContext(assistantContext);
}
