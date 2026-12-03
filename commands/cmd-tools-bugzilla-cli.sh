#!/usr/bin/env bash

# Installed by the Bugzilla plugin (plugins.sh --install bugzilla); __WORKSPACE__ is the workspace it was
# installed into.
#
# A Bugzilla site of this folder: what it is, its counts and its accounts; --upgrade its code to the plugin's commit and
# checksetup.pl again; --add-users and --cancel-users the default accounts; --sample-content the sample bugs; --tidy
# what a stopped test run left; --connect the dashboard's Bugzilla to this site.

# Bootstrap.
# Find the workspace tooling from this script, so a fresh clone needs no setup.
WORKSPACE_SCRIPTS="${WORKSPACE_SCRIPTS:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../core/scripts" && pwd)}";
source ${WORKSPACE_SCRIPTS}/bootstrap.sh || exit 1 ;

# Load workspace settings.
eval $(parse_yaml ${WORKSPACE_CONFIG}/workspace.__WORKSPACE__.settings.yml);

ARGPARSE_DESCRIPTION="A Bugzilla site of __WORKSPACE__: what it is, its accounts, its upgrade"
# The args file comes with the plugin: core/scripts/plugins/bugzilla/ is where plugins.sh --install puts it.
source ${WORKSPACE_SCRIPTS}/plugins/bugzilla/args/arg-bugzilla-cli.sh || exit 1 ;

shift $#;

bugzilla_cli_tool ;
