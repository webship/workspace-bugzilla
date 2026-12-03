#!/usr/bin/env bash

# workspace-name: Bugzilla (bug tracker)

# Installed by the Bugzilla plugin (plugins.sh --install bugzilla); __WORKSPACE__ is the workspace it was
# installed into.
#
# Build a Bugzilla site in containers from its code at the commit the plugin pins, served by Bugzilla's own image (built
# from its Dockerfile once per container engine, about 20 minutes the first time) on the project's own MariaDB: on DDEV
# at https://<name>.ddev.site (the default), or on Docker Compose, Podman or Kubernetes with --runtime docker, podman or
# kubernetes, at the address the runtime gives it. With --install the workspace account is an administrator of the
# site; with --add-users the default accounts in their groups and the product Webship site; with --sample-content its
# bugs at points of the workflow.

# Bootstrap.
# Find the workspace tooling from this script, so a fresh clone needs no setup.
WORKSPACE_SCRIPTS="${WORKSPACE_SCRIPTS:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../core/scripts" && pwd)}";
source ${WORKSPACE_SCRIPTS}/bootstrap.sh || exit 1 ;

# Load workspace settings.
eval $(parse_yaml ${WORKSPACE_CONFIG}/workspace.__WORKSPACE__.settings.yml);

# Distribution.
distribution_name="bugzilla";
distribution_title="Bugzilla";

ARGPARSE_DESCRIPTION="Build an ${distribution_title} site in __WORKSPACE__"
# The args file comes with the plugin: core/scripts/plugins/bugzilla/ is where plugins.sh --install puts it.
source ${WORKSPACE_SCRIPTS}/plugins/bugzilla/args/arg-bugzilla.sh || exit 1 ;

shift $#;

bugzilla_build ;
