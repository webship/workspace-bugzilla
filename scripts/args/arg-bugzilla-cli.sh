#!/usr/bin/env bash

argparse "$@" <<ARGEOF || exit 1
parser.add_argument('PROJECT_NAME',
                    help='The name of the Bugzilla project in this folder.')
parser.add_argument('-u', '--upgrade',
                    action='store_true',
                    default=False,
                    help='Bring Bugzilla\'s code to the commit this plugin pins and run its checksetup.pl again (it upgrades the tables); data, settings and database stay.')
parser.add_argument('-a', '--add-users',
                    action='store_true',
                    default=False,
                    help='Make the default accounts (owner, developer, reporter, viewer) in their groups, with the product Webship site, or give them back their names, passwords and groups.')
parser.add_argument('-c', '--cancel-users',
                    action='store_true',
                    default=False,
                    help='Disable the default accounts: they cannot log in any more, and their work stays.')
parser.add_argument('-s', '--sample-content',
                    action='store_true',
                    default=False,
                    help='Add the sample bugs the step pack and the tracker are tested on, when the product has none.')
parser.add_argument('-t', '--tidy',
                    action='store_true',
                    default=False,
                    help='Remove what a test run that was stopped half way left: its bugs ("Webship test …"), with Bugzilla\'s own removal.')
parser.add_argument('--connect',
                    default="_none_",
                    help='Point the dashboard\'s Bugzilla at this site as this account: a new API key of it goes into core/config/plugin.bugzilla.settings.yml (never shown), with the site\'s address. Example: --connect developer@example.com')
ARGEOF
