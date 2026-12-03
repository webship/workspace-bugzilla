#!/usr/bin/env bash

# Bugzilla for the Webship Workspace: build a site of Bugzilla (the open-source bug tracker) from its code at the commit
# this plugin pins, served by Bugzilla's own image (Apache with mod_perl and its Perl modules, built from its own
# Dockerfile at that commit), set it up with its own checksetup.pl, put in its administrators, its default accounts in
# their roles, its sample product with its bugs, and wire its step pack into the testing setup.
#
# Placed by `plugins.sh --install bugzilla` in core/scripts/plugins/bugzilla/functions/, where bootstrap sources it after
# the core's own functions. Everything runs in containers, never on the host:
#   - DDEV (the default): Bugzilla's image is a service of a generic project, as the project's user, on the project's
#     own MariaDB (the db service), at https://<name>.ddev.site; the project's web container keeps the mail catcher,
#     which Bugzilla's mail goes to.
#   - Docker Compose, Podman and Kubernetes (--runtime docker, podman or kubernetes): Bugzilla's image is the web
#     container's (rt_stack image), on the project's MariaDB, its web server started by the stack (rt_serve), at the
#     address the runtime gives it (http://127.0.0.1:<port>, or a Kubernetes node's).
# Lando and Docksal are not proven yet: asked for one, the builder says so and changes nothing.
#
# The image: Bugzilla publishes none of its own, so the builder builds it from Bugzilla's Dockerfile at the pinned
# commit, as webship-bugzilla:<release>-<commit>, once per container engine and only when that tag is missing: about
# 20 minutes the first time (mostly Ubuntu's packages), seconds after. DDEV and kind take Docker's; Podman takes a copy
# of Docker's when Docker has it (docker save | podman load), else builds its own. The site's code is the project's
# bugzilla/ folder at the same commit, mounted where the image keeps its own, with its data/ and localconfig beside it.
#
# Bugzilla keeps everything in one database (its attachments too), so the core's own Backup and Import serve it. The
# site's accounts and content go through Bugzilla's own objects in its container (bugzilla-site.pl): what it reads
# (accounts, passwords) comes on its input, never on a command line. Bugzilla's core only: no extension is added.
#
# Four names are the ones the core's tools look for:
#   set_bugzilla_users          the default accounts                     (cmd-tools-add-users.sh <project> bugzilla)
#   add_bugzilla_users          make them, in their roles                (the same tool, and --add-users of the builder)
#   cancel_bugzilla_users       keep them from logging in                (cmd-tools-cancel-users.sh <project> bugzilla)
#   testing_configure_bugzilla  the step pack in the testing stack       (cmd-tools-testing.sh <project>)

# The step pack a site is tested with, and the release line it is required at.
readonly BUGZILLA_STEPS_PACKAGE='@webship-js/bugzilla-steps';
readonly BUGZILLA_STEPS_VERSION='^2.0.0';

# The code: Bugzilla 5.2 at this commit of its 5.2 branch (the commit id is the digest), and the image built from it.
readonly BUGZILLA_RELEASE='5.2';
readonly BUGZILLA_COMMIT='35b7162b64c29171a6f8a9ae0955a6d8d96373fe';
readonly BUGZILLA_REPOSITORY='https://github.com/bugzilla/bugzilla.git';
readonly BUGZILLA_IMAGE="webship-bugzilla:${BUGZILLA_RELEASE}-${BUGZILLA_COMMIT:0:12}";

# The sample product the default accounts work in, and its two groups: its reporters (only they file and change its
# bugs) and its insiders (a bug may be kept to them).
readonly BUGZILLA_PRODUCT='Webship site';
readonly BUGZILLA_REPORTERS='Webship reporters';
readonly BUGZILLA_INSIDERS='Webship insiders';

# The folder of a site with the plugin's scripts and the site's own values, and Bugzilla's own folder.
readonly BUGZILLA_FILES='workspace-bugzilla';
readonly BUGZILLA_CODE='bugzilla';

# The port Bugzilla's web server listens on in its container, and the free memory a build asks for, in MB: Apache with
# mod_perl (its container capped at 1 GB) beside MariaDB.
readonly BUGZILLA_PORT=8080;
readonly BUGZILLA_MEMORY_MB=1280;
readonly BUGZILLA_DATABASE='mariadb:11.4';

# The default accounts, the ones a scenario logs in as; Bugzilla logs in with the email address. An owner manages the
# product's components and works its bugs, a developer works them, a reporter files and changes its bugs, a viewer reads
# the bugs everyone sees and changes none. Accounts are configuration, made once on the site; a test suite never
# creates or deletes one. The workspace account the builder makes with --install is not in this list.
function set_bugzilla_users() {
  users=(owner developer reporter viewer);
  local user ;
  for user in "${users[@]}" ; do
    printf -v "user_${user}_name" '%s' "${user}@example.com" ;
    printf -v "user_${user}_mail" '%s' "${user}@example.com" ;
    printf -v "user_${user}_password" '%s' 'dD.123123ddd' ;
    printf -v "user_${user}_fullname" '%s' "${user^} Test" ;
    printf -v "user_${user}_role" '%s' "${user}" ;
  done
}

# The runtime of the project in this folder, or of a new build (--runtime, else the workspace's setting, else DDEV).
function bugzilla_runtime() {
  if declare -f runtime_of > /dev/null ; then runtime_of "$@" ; else echo 'ddev' ; fi
}

# The address of the site in this folder (or of a new build named PROJECT_NAME, on DDEV).
function bugzilla_url() {
  if [ "$(bugzilla_runtime)" != 'ddev' ] && declare -f rt_url > /dev/null ; then rt_url ; return ; fi
  echo "https://${1:-${PROJECT_NAME}}.ddev.site" ;
}

# Is this folder a Bugzilla site of this plugin? On DDEV the builder leaves .ddev/config.bugzilla.yaml in it; on another
# runtime the project carries the plugin's claim.
function bugzilla_is_project() {
  local project_path="${1:-$PWD}" ;
  [ -f "${project_path}/.ddev/config.bugzilla.yaml" ] && return 0 ;
  if declare -f rt_is_platform > /dev/null ; then rt_is_platform "${project_path}" bugzilla ; return $? ; fi
  return 1 ;
}

# Go to the project a tool was asked about, or say why not.
function bugzilla_enter_project() {
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}";
  if [ ! -d "${project_path}" ] ; then
    echo "No project ${PROJECT_NAME} in ${WORKSPACE_ROOT}/${doc_name}." ;
    return 1 ;
  fi
  if ! bugzilla_is_project "${project_path}" ; then
    echo "${doc_name}/${PROJECT_NAME} is not a Bugzilla site of this plugin." ;
    return 1 ;
  fi
  bugzilla_refresh_files "${project_path}" || return 1 ;
  cd "${project_path}" || return 1 ;
}

# The plugin's scripts a site keeps a copy of (workspace-bugzilla/).
readonly BUGZILLA_SCRIPTS='bugzilla-site.pl bugzilla-serve.sh bugzilla-httpd.conf bugzilla-sizelimit.pl';

# The site's copies of the plugin's scripts, brought up to the installed plugin's, so a plugin updated with --install
# reaches the sites built before it. The site's own values (workspace-bugzilla/env) stay.
function bugzilla_refresh_files() {
  local project_path="$1" from="${WORKSPACE_SCRIPTS}/plugins/bugzilla" f ;
  [ -d "${project_path}/${BUGZILLA_FILES}" ] || return 0 ;
  # A site set up before the setup was marked done has its params: its web server need not wait for a mark.
  if [ ! -f "${project_path}/${BUGZILLA_FILES}/setup.done" ] && [ -f "${project_path}/${BUGZILLA_CODE}/data/params.json" ] ; then
    date -u +%FT%TZ > "${project_path}/${BUGZILLA_FILES}/setup.done" || return 1 ;
  fi
  for f in ${BUGZILLA_SCRIPTS} ; do
    if [ -f "${from}/${f}" ] && ! cmp -s "${from}/${f}" "${project_path}/${BUGZILLA_FILES}/${f}" ; then
      # A new file in the place of the old one: a running server (bash reads its script as it goes) keeps its own.
      cp "${from}/${f}" "${project_path}/${BUGZILLA_FILES}/${f}.new" && mv -f "${project_path}/${BUGZILLA_FILES}/${f}.new" "${project_path}/${BUGZILLA_FILES}/${f}" || return 1 ;
    fi
  done
}

# A value of the site's own values (workspace-bugzilla/env), never printed by the tools.
function bugzilla_setting() {
  sed -n "s/^$1=\\(.*\\)\$/\\1/p" "${2:-.}/${BUGZILLA_FILES}/env" 2>/dev/null | head -n 1 ;
}

# A value made for this site only: letters and digits.
function bugzilla_secret() {
  head -c 96 /dev/urandom | base64 -w0 | tr -dc 'A-Za-z0-9' | head -c "${1:-32}" ;
}

# The free memory of this machine, in MB (what the kernel says is available).
function bugzilla_free_memory() {
  awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo 2>/dev/null ;
}

# The container engine a runtime builds its images with: Podman's own for Podman, Docker's for the others (DDEV's
# services and kind's node take Docker's images).
function bugzilla_engine() {
  if [ "$1" = 'podman' ] ; then echo 'podman' ; else echo 'docker' ; fi
}

# Bugzilla's image in the runtime's engine, built from Bugzilla's own Dockerfile in the project's bugzilla/ (its code
# at the pinned commit) only when the tag is missing; Podman first takes a copy of Docker's when Docker has it.
function bugzilla_image() {
  local runtime="$1" code="$2" engine ; engine="$(bugzilla_engine "${runtime}")" ;
  if "${engine}" image inspect "${BUGZILLA_IMAGE}" > /dev/null 2>&1 ; then
    echo "Bugzilla's image ${BUGZILLA_IMAGE} is in ${engine} already: no build." ;
    return 0 ;
  fi
  if [ "${engine}" = 'podman' ] && command -v docker > /dev/null && docker image inspect "${BUGZILLA_IMAGE}" > /dev/null 2>&1 ; then
    echo "Copying Bugzilla's image ${BUGZILLA_IMAGE} from Docker to Podman (docker save | podman load)." ;
    if docker save "${BUGZILLA_IMAGE}" | podman load > /dev/null ; then return 0 ; fi
    echo "The copy did not work: Podman builds its own." ;
  fi
  if [ ! -f "${code}/Dockerfile" ] ; then
    echo "Bugzilla's Dockerfile is not in ${code}: its image cannot be built." ;
    return 1 ;
  fi
  echo "Building Bugzilla's image ${BUGZILLA_IMAGE} with ${engine} from Bugzilla's own Dockerfile: this takes about 20 minutes the first time (mostly Ubuntu's packages), and is done once per container engine; later builds of any Bugzilla site reuse it." ;
  local start ; start=$(date +%s) ;
  if ! "${engine}" build -q -t "${BUGZILLA_IMAGE}" -f "${code}/Dockerfile" "${code}" > /dev/null ; then
    echo "Bugzilla's image could not be built with ${engine} (the lines above say why): nothing else was started." ;
    return 1 ;
  fi
  echo "Bugzilla's image is built, in $(( ($(date +%s) - start) / 60 )) minutes." ;
}

# Bugzilla's code at the pinned commit in the project's bugzilla/: a shallow fetch of the commit, tried five times, then
# the commit checked out and checked. Into a folder that has it already (an upgrade), only the code changes: data/ and
# localconfig, which Bugzilla's repository leaves out, stay.
function bugzilla_fetch() {
  local code="$1" i ;
  mkdir -p "${code}" || return 1 ;
  (
    cd "${code}" || exit 1 ;
    if [ ! -d .git ] ; then git init -q && git remote add origin "${BUGZILLA_REPOSITORY}" || exit 1 ; fi
    for i in 1 2 3 4 5 ; do
      # A connection that stalls is given up after a minute below 1 KB/s, and a try after five minutes: then the next.
      timeout 300 git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 fetch -q --depth 1 origin "${BUGZILLA_COMMIT}" && break ;
      [ "${i}" = 5 ] && { echo "Bugzilla could not be fetched from ${BUGZILLA_REPOSITORY}." ; exit 1 ; } ;
      sleep 5 ;
    done
    git checkout -q FETCH_HEAD || exit 1 ;
    if [ "$(git rev-parse HEAD)" != "${BUGZILLA_COMMIT}" ] ; then
      echo "Bugzilla is not at the commit this plugin pins (${BUGZILLA_COMMIT}): nothing is built from it." ;
      exit 1 ;
    fi
  ) ;
}

# Write the project's files: the plugin's scripts and the site's own values (workspace-bugzilla/env, which only you can
# read: its release, its address, its first administrator's password); on DDEV Bugzilla's service
# (.ddev/docker-compose.bugzilla.yaml), its image in .ddev/.env, what Bugzilla asks of MariaDB and the claim
# (.ddev/config.bugzilla.yaml); on another runtime the claim, Bugzilla's image as the web container's and its start
# (rt_claim, rt_stack, rt_serve).
function bugzilla_write_config() {
  local project_path="$1" runtime="$2" ;
  local from="${WORKSPACE_SCRIPTS}/plugins/bugzilla" f ;
  for f in docker-compose.bugzilla.yaml ${BUGZILLA_SCRIPTS} ; do
    [ -f "${from}/${f}" ] || { echo "${f} is not in ${from}: install the plugin (plugins.sh --install bugzilla)." ; return 1 ; } ;
  done
  mkdir -p "${project_path}/${BUGZILLA_FILES}" || return 1 ;
  for f in ${BUGZILLA_SCRIPTS} ; do cp "${from}/${f}" "${project_path}/${BUGZILLA_FILES}/${f}" || return 1 ; done
  ( umask 077 && cat > "${project_path}/${BUGZILLA_FILES}/env" <<ENVEOF
# The values of this Bugzilla site, made by the Bugzilla builder of the workspace; never printed.
# BUGZILLA_ADMIN_PASSWORD is the password of its first administrator (admin@example.com), of this site only.
BUGZILLA_RELEASE=${BUGZILLA_RELEASE}
BUGZILLA_COMMIT=${BUGZILLA_COMMIT}
BUGZILLA_IMAGE=${BUGZILLA_IMAGE}
BUGZILLA_ADMIN_PASSWORD=Aa1.$(bugzilla_secret 24)
ENVEOF
  ) || return 1 ;

  if [ "${runtime}" = 'ddev' ] ; then
    cp "${from}/docker-compose.bugzilla.yaml" "${project_path}/.ddev/docker-compose.bugzilla.yaml" || return 1 ;
    printf 'BUGZILLA_IMAGE=%s\n' "${BUGZILLA_IMAGE}" > "${project_path}/.ddev/.env" || return 1 ;
    mkdir -p "${project_path}/.ddev/mysql" || return 1 ;
    printf '%s\n' '# Written by the Bugzilla builder of the Webship Workspace: what Bugzilla asks of MariaDB (attachments in the' \
      '# database, words of two letters in its full-text search).' '[mysqld]' 'max_allowed_packet=64M' 'ft_min_word_len=2' \
      > "${project_path}/.ddev/mysql/bugzilla.cnf" || return 1 ;
    cat > "${project_path}/.ddev/config.bugzilla.yaml" <<YAMLEOF
# Bugzilla in this project: its service (docker-compose.bugzilla.yaml), its image in .env, its code in ../${BUGZILLA_CODE},
# the site's own values in ../${BUGZILLA_FILES}/env. Written by the Bugzilla builder of the workspace; build again
# rather than editing.
web_environment:
  - BUGZILLA_IMAGE=${BUGZILLA_IMAGE}
YAMLEOF
    return 0 ;
  fi

  # Another runtime: Bugzilla's image is the web container's, and the stack starts its web server as the host user.
  ( cd "${project_path}" \
    && rt_claim bugzilla \
    && rt_stack image "${BUGZILLA_IMAGE}" \
    && rt_serve "${BUGZILLA_PORT}" "bash ${BUGZILLA_FILES}/bugzilla-serve.sh" ) || return 1 ;
}

# Write a value into the site's own values (workspace-bugzilla/env), in the place of its earlier one.
function bugzilla_put_setting() {
  local file="${3:-.}/${BUGZILLA_FILES}/env" ;
  grep -v "^$1=" "${file}" > "${file}.new" ; printf '%s=%s\n' "$1" "$2" >> "${file}.new" ;
  chmod 600 "${file}.new" && mv -f "${file}.new" "${file}" ;
}

# Run a command line in Bugzilla's container, as the project's user, in Bugzilla's folder; what is piped in reaches it.
function bugzilla_exec() {
  if [ "$(bugzilla_runtime)" = 'ddev' ] ; then
    ddev exec -s bugzilla "cd /var/www/html/${BUGZILLA_CODE} && ${1}" ;
  else
    ddev exec "cd /var/www/html/${BUGZILLA_CODE} && ${1}" ;
  fi
}

# The answer of Bugzilla's front page (200 once its web server serves), asked inside the project's network: on DDEV
# from the web container, elsewhere inside its own container.
function bugzilla_probe() {
  if [ "$(bugzilla_runtime)" = 'ddev' ] ; then
    ddev exec "curl -s -o /dev/null -m 15 -w '%{http_code}' http://bugzilla:${BUGZILLA_PORT}/index.cgi" < /dev/null 2>/dev/null | tr -d '\r' | tail -1 ;
  else
    ddev exec "curl -s -o /dev/null -m 15 -w '%{http_code}' http://127.0.0.1:${BUGZILLA_PORT}/index.cgi" < /dev/null 2>/dev/null | tr -d '\r' | tail -1 ;
  fi
}

# Wait until the site answers, in the project's folder: up to five minutes.
function bugzilla_wait() {
  local attempt code="" ;
  for attempt in $(seq 1 100) ; do
    code="$(bugzilla_probe)" ;
    [ "${code}" = '200' ] && return 0 ;
    sleep 3 ;
  done
  echo "Bugzilla did not answer (its front page: ${code:-none}); the end of its log:" ;
  if [ "$(bugzilla_runtime)" = 'ddev' ] ; then ddev logs -s bugzilla --tail 40 < /dev/null 2>/dev/null ; else ddev logs < /dev/null 2>/dev/null | tail -n 40 ; fi
  return 1 ;
}

# The answers of checksetup.pl for this site, as Perl, on the output: the project's MariaDB, the first administrator
# (admin@example.com, the password of this site only, from the site's own values), the address. Built in Python from
# the environment, so no value reaches a command line.
function bugzilla_answers() {
  BZ_ADMIN_PASSWORD="$1" BZ_URLBASE="$2" python3 -c '
import os
def q(v):
    return "'"'"'" + str(v).replace("\\", "\\\\").replace("'"'"'", "\\'"'"'") + "'"'"'"
answers = [
    ("ADMIN_EMAIL", "admin@example.com"), ("ADMIN_OK", "Y"), ("ADMIN_PASSWORD", os.environ["BZ_ADMIN_PASSWORD"]),
    ("ADMIN_REALNAME", "Bugzilla Administrator"), ("NO_PAUSE", "1"), ("webservergroup", ""), ("use_suexec", "0"),
    ("db_driver", "mariadb"), ("db_host", "db"), ("db_port", "3306"), ("db_sock", ""), ("db_name", "db"),
    ("db_user", "db"), ("db_pass", "db"), ("db_check", "1"), ("db_mysql_ssl_ca_file", ""), ("db_mysql_ssl_ca_path", ""),
    ("db_mysql_ssl_client_cert", ""), ("db_mysql_ssl_client_key", ""), ("create_htaccess", "1"), ("index_html", "0"),
    ("diffpath", "/usr/bin"), ("interdiffbin", "/usr/bin/interdiff"), ("webdotbase", "/usr/bin/dot"),
    ("urlbase", os.environ["BZ_URLBASE"]), ("upgrade_notification", "disabled"),
]
for key, value in answers:
    print("$answer{%s} = %s;" % (q(key), q(value)))' ;
}

# Bugzilla's own setup (checksetup.pl, in its container): on a new site its localconfig, its database's tables and its
# first administrator; on a site that has them, its upgrade to the code in bugzilla/. The answers go to the container in
# a file only you can read, which is removed after; what checksetup.pl says goes to workspace-bugzilla/checksetup.log
# (only you can read it), and none of it on the screen unless it fails, then its end without any line of the answers.
function bugzilla_checksetup() {
  local project_path="$1" base_url="$2" answers log password status ;
  answers="${project_path}/${BUGZILLA_FILES}/answers" ; log="${project_path}/${BUGZILLA_FILES}/checksetup.log" ;
  password="$(bugzilla_setting BUGZILLA_ADMIN_PASSWORD "${project_path}")" ;
  ( umask 077 && bugzilla_answers "${password}" "${base_url%/}/" > "${answers}" && : > "${log}" ) || return 1 ;
  ( cd "${project_path}" && bugzilla_exec "perl checksetup.pl /var/www/html/${BUGZILLA_FILES}/answers" < /dev/null >> "${log}" 2>&1 ) ;
  status=$? ;
  rm -f "${answers}" ;
  # checksetup.pl ends well, and asks for a second run, when localconfig has a variable its answers did not give.
  [ "${status}" -eq 0 ] && [ ! -f "${project_path}/${BUGZILLA_CODE}/data/params.json" ] && status=1 ;
  if [ "${status}" -ne 0 ] ; then
    echo "Bugzilla's setup (checksetup.pl) did not end well; the end of what it said:" ;
    grep -v -F -e "${password}" "${log}" | tail -n 25 ;
    return 1 ;
  fi
  # The web server starts once the setup is done (bugzilla-serve.sh waits for this mark).
  date -u +%FT%TZ > "${project_path}/${BUGZILLA_FILES}/setup.done" ;
}

# Run verbs of bugzilla-site.pl (admin, accounts, product, params, token, sample, cancel, counts, list, tidy) with
# Bugzilla's own objects in its container. A payload (accounts, passwords) travels on the input, never on a command line.
function bugzilla_site() {
  bugzilla_exec "BUGZILLA_ROOT=/var/www/html/${BUGZILLA_CODE} perl /var/www/html/${BUGZILLA_FILES}/bugzilla-site.pl $*" ;
}

# The site's parameters the workspace keeps: its address, sign-up off (an administrator makes the accounts), its mail to
# the stack's mail catcher (DDEV's web container, else the stack's mail service), anyone may read the bugs nobody kept.
function bugzilla_json_params() {
  local mail='web:1025' ; [ "$(bugzilla_runtime)" = 'ddev' ] || mail='mail:1025' ;
  BZ_URLBASE="${1%/}/" BZ_SMTP="${mail}" python3 -c '
import json, os
print(json.dumps({"urlbase": os.environ["BZ_URLBASE"], "createemailregexp": "", "mail_delivery_method": "SMTP",
      "smtpserver": os.environ["BZ_SMTP"], "mailfrom": "bugzilla-daemon@example.com", "requirelogin": "0"}))' ;
}

# The JSON of the workspace account, for bugzilla-site.pl: built in Python from the environment, so a password never
# reaches a command line.
function bugzilla_json_admin() {
  BZ_LOGIN="$1" BZ_PASSWORD="$2" BZ_REALNAME="$3" python3 -c '
import json, os
print(json.dumps({"login": os.environ["BZ_LOGIN"], "password": os.environ["BZ_PASSWORD"], "realname": os.environ["BZ_REALNAME"]}))' ;
}

# The default accounts (set_bugzilla_users) as the JSON of the accounts verb: rows travel in BZ_ROWS.
function bugzilla_json_accounts() {
  local user user_mail user_password user_fullname user_role rows="" ;
  for user in "${users[@]}" ; do
    user_mail="user_${user}_mail"; user_password="user_${user}_password"; user_fullname="user_${user}_fullname"; user_role="user_${user}_role";
    rows="${rows}${!user_mail}"$'\x1f'"${!user_password}"$'\x1f'"${!user_fullname}"$'\x1f'"${!user_role}"$'\x1e' ;
  done
  BZ_ROWS="${rows}" BZ_PRODUCT="${BUGZILLA_PRODUCT}" BZ_REPORTERS="${BUGZILLA_REPORTERS}" BZ_INSIDERS="${BUGZILLA_INSIDERS}" python3 -c '
import json, os
accounts = []
for line in os.environ["BZ_ROWS"].split("\x1e"):
    if line:
        login, password, realname, role = line.split("\x1f")
        accounts.append({"login": login, "password": password, "realname": realname, "role": role})
print(json.dumps({"product": os.environ["BZ_PRODUCT"], "reporters": os.environ["BZ_REPORTERS"],
      "insiders": os.environ["BZ_INSIDERS"], "accounts": accounts}))' ;
}

# The sample product: its components, owned by the developer, and its two groups.
function bugzilla_json_product() {
  BZ_PRODUCT="${BUGZILLA_PRODUCT}" BZ_REPORTERS="${BUGZILLA_REPORTERS}" BZ_INSIDERS="${BUGZILLA_INSIDERS}" python3 -c '
import json, os
print(json.dumps({"product": os.environ["BZ_PRODUCT"], "description": "The product the scenarios work on.",
      "reporters": os.environ["BZ_REPORTERS"], "insiders": os.environ["BZ_INSIDERS"],
      "components": [{"name": "Interface", "description": "The pages people see.", "owner": "developer@example.com"},
                     {"name": "Back end", "description": "What runs behind the pages.", "owner": "developer@example.com"}]}))' ;
}

# The sample bugs: filed by the default accounts in the sample product, at points of Bugzilla's workflow (new,
# confirmed, in progress, resolved, verified), one kept to the insiders, with an assignee, CC, keywords, a dependency,
# an attachment and comments.
function bugzilla_json_sample() {
  BZ_PRODUCT="${BUGZILLA_PRODUCT}" python3 -c '
import json, os
bugs = [
    {"summary": "The login page does not keep the email address", "component": "Interface", "reporter": "reporter@example.com",
     "description": "After a wrong password the email address field is empty again.", "severity": "minor", "priority": "Normal",
     "status": "IN_PROGRESS", "assignee": "developer@example.com", "cc": ["owner@example.com"], "keywords": ["login"],
     "comments": [{"author": "developer@example.com", "text": "Reproduced: the redirect clears the field."}]},
    {"summary": "Exported reports have no date", "component": "Back end", "reporter": "reporter@example.com",
     "description": "The CSV export of the bug list has no column for the date it was filed.", "severity": "enhancement",
     "priority": "Low", "status": "CONFIRMED", "keywords": ["export"]},
    {"summary": "Attachments larger than 2 MB fail", "component": "Back end", "reporter": "reporter@example.com",
     "description": "An upload of a 3 MB file ends with an error page.", "severity": "major", "priority": "High",
     "status": "RESOLVED", "resolution": "FIXED", "assignee": "developer@example.com",
     "attachment": {"name": "upload-error.txt", "description": "The error the upload ends with", "content": "The upload stopped at 2 MB.\n", "type": "text/plain"},
     "comments": [{"author": "developer@example.com", "text": "Fixed with a larger upload limit."},
                  {"author": "reporter@example.com", "text": "Confirmed: a 3 MB file goes through now."}]},
    {"summary": "The upload error page has no way back", "component": "Interface", "reporter": "owner@example.com",
     "description": "The error page after a failed upload has no link back to the bug.", "severity": "minor",
     "priority": "Normal", "status": "VERIFIED", "resolution": "FIXED", "assignee": "developer@example.com", "depends_on": [3]},
    {"summary": "The release checklist of the site", "component": "Back end", "reporter": "owner@example.com",
     "description": "Only the insiders of the product see this bug.", "severity": "normal", "priority": "Normal",
     "status": "CONFIRMED", "kept": True},
    {"summary": "The search does not find words with an apostrophe", "component": "Interface", "reporter": "reporter@example.com",
     "description": "A search for a word with an apostrophe finds nothing, even when a bug has it in its summary.",
     "severity": "normal", "priority": "---"},
]
print(json.dumps({"product": os.environ["BZ_PRODUCT"], "bugs": bugs,
      "keywords": [{"name": "login", "description": "About logging in."}, {"name": "export", "description": "About exports."}]}))' ;
}

# The release the site runs, as the builder wrote it (workspace-bugzilla/env).
function bugzilla_version() {
  local p="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}" ;
  echo "$(bugzilla_setting BUGZILLA_RELEASE "${p}") ($(bugzilla_setting BUGZILLA_COMMIT "${p}" | cut -c1-12))" ;
}

# Build a Bugzilla site from nothing: the project, Bugzilla's code and image, its setup; with --install the workspace
# account as an administrator; with --add-users the default accounts and the sample product with its groups; with
# --sample-content its bugs.
function bugzilla_build() {
  trim_project_name ;
  local project_path="${WORKSPACE_ROOT}/${doc_name}/${PROJECT_NAME}" ;
  local runtime ; runtime="$(cd "${WORKSPACE_ROOT}/${doc_name}" && bugzilla_runtime)" ;

  case "${runtime}" in
    ddev|docker|podman|kubernetes) ;;
    *) echo "Bugzilla builds on DDEV, Docker Compose, Podman and Kubernetes for now (--runtime ddev, docker, podman or kubernetes), not on ${runtime}: that runtime is not proven for it yet. Nothing was changed." ; exit 1 ;;
  esac
  if [ "${runtime}" != 'ddev' ] && { ! declare -f rt_stack > /dev/null || ! declare -f rt_serve > /dev/null || ! declare -f rt_claim > /dev/null ; } ; then
    echo "--runtime ${runtime} needs a Webship Workspace whose runtimes take an application's own image and server (rt_stack, rt_serve: webship/workspace#841): update the workspace, or build on DDEV. Nothing was changed." ;
    exit 1 ;
  fi
  if ! command -v "$(bugzilla_engine "${runtime}")" > /dev/null ; then
    echo "Bugzilla's image is built with $(bugzilla_engine "${runtime}"), which is not on this machine. Nothing was changed." ;
    exit 1 ;
  fi
  if [ "${ADD_USERS}" == 'yes' ] && [ "${INSTALL}" != 'yes' ] ; then
    echo "--add-users needs --install: the default accounts go into the site --install sets up." ;
    exit 1 ;
  fi
  if [ "${SAMPLE_CONTENT}" == 'yes' ] && [ "${ADD_USERS}" != 'yes' ] ; then
    echo "--sample-content needs --add-users: the sample bugs are filed by the default accounts." ;
    exit 1 ;
  fi
  if [ ${#PROJECT_NAME} -gt 40 ] || ! [[ "${PROJECT_NAME}" =~ ^[a-z0-9][a-z0-9-]*$ ]] ; then
    echo "The project name ${PROJECT_NAME} must be small letters, digits and dashes (its address and its containers take it). Nothing was changed." ;
    exit 1 ;
  fi
  if [ "${INSTALL}" == 'yes' ] && [ ${#account_pass} -lt 8 ] ; then
    echo "The workspace account's password (core/config/settings.yml) has fewer than eight characters, which Bugzilla asks of a password: --install makes it an account of the site. Nothing was changed." ;
    exit 1 ;
  fi
  local free ; free="$(bugzilla_free_memory)" ;
  if [ -n "${free}" ] && [ "${free}" -lt "${BUGZILLA_MEMORY_MB}" ] ; then
    echo "Bugzilla needs about ${BUGZILLA_MEMORY_MB} MB of free memory (Apache with mod_perl, capped at 1 GB, and MariaDB); this machine has ${free} MB available now. Stop a site you do not need, then build again. Nothing was changed." ;
    exit 1 ;
  fi

  cd ${WORKSPACE_ROOT}/${doc_name} || exit 1 ;

  # A project of the same name goes first, with its containers and its volumes (Bugzilla's database).
  drop_database ;
  rm -rf "${PROJECT_NAME:?}" ;
  mkdir -p "${PROJECT_NAME}" ;
  cd "${project_path}" || exit 1 ;

  echo "Fetching Bugzilla ${BUGZILLA_RELEASE} (${BUGZILLA_COMMIT:0:12}) from ${BUGZILLA_REPOSITORY}." ;
  bugzilla_fetch "${project_path}/${BUGZILLA_CODE}" || exit 1 ;
  bugzilla_image "${runtime}" "${project_path}/${BUGZILLA_CODE}" || exit 1 ;

  if [ "${runtime}" = 'ddev' ] ; then
    ddev config --project-type=generic --project-name=${PROJECT_NAME} --database=${BUGZILLA_DATABASE} \
      --nodejs-version=$(ddev_nodejs_version) < /dev/null || exit 1 ;
  else
    ddev config --project-type=generic --webserver-type=generic --project-name=${PROJECT_NAME} --database=${BUGZILLA_DATABASE} --auto < /dev/null || exit 1 ;
  fi
  bugzilla_write_config "${project_path}" "${runtime}" || exit 1 ;
  local base_url ; base_url="$(bugzilla_url)" ;
  bugzilla_put_setting BUGZILLA_URL "${base_url}" "${project_path}" || exit 1 ;

  echo "Starting the project: Bugzilla ${BUGZILLA_RELEASE} on $(echo "${BUGZILLA_DATABASE}" | sed 's/^mariadb:/MariaDB /')." ;
  ddev_up start -y < /dev/null || exit 1 ;
  echo "Setting Bugzilla up with its own checksetup.pl (its tables, its first administrator)." ;
  bugzilla_checksetup "${project_path}" "${base_url}" || exit 1 ;
  bugzilla_json_params "${base_url}" | bugzilla_site params > /dev/null || { echo "Bugzilla's parameters could not be set." ; exit 1 ; } ;
  bugzilla_wait || exit 1 ;

  if [ "${INSTALL}" == 'yes' ] ; then
    echo "Making the workspace account an administrator of the site; sign-up is off." ;
    bugzilla_json_admin "${account_mail:-${account_name}@example.com}" "${account_pass}" "${account_name^} Workspace" \
      | bugzilla_site admin || { echo "The workspace account could not be made." ; exit 1 ; } ;
    if [ "${ADD_USERS}" == 'yes' ] ; then
      set_bugzilla_users ;
      add_bugzilla_users || exit 1 ;
      cd "${project_path}" || exit 1 ;
      if [ "${SAMPLE_CONTENT}" == 'yes' ] ; then
        echo "Adding the sample content: the bugs of ${BUGZILLA_PRODUCT} at points of the workflow, with an assignee, CC, keywords, a dependency, an attachment and comments." ;
        bugzilla_json_sample | bugzilla_site sample || exit 1 ;
      fi
      users=() ;
    fi
    echo "${doc_name} ${PROJECT_NAME} has been installed: Bugzilla $(bugzilla_version).";
    echo "The site: ${base_url}" ;
    echo "The workspace account logs in as ${account_mail:-${account_name}@example.com}, an administrator of the site; the first administrator (admin@example.com) has a password of this site only, in ${doc_name}/${PROJECT_NAME}/${BUGZILLA_FILES}/env (BUGZILLA_ADMIN_PASSWORD)." ;
  else
    echo "${doc_name} ${PROJECT_NAME} is ready: Bugzilla $(bugzilla_version) at ${base_url}.";
    echo "Its first administrator (admin@example.com) has a password of this site only, in ${doc_name}/${PROJECT_NAME}/${BUGZILLA_FILES}/env (BUGZILLA_ADMIN_PASSWORD). Build it again with --install (and --add-users) for the workspace account and the default accounts.";
  fi

  if [ "${LAUNCH}" == 'yes' ] ; then
    ddev launch ;
  fi

  cd ${WORKSPACE_ROOT}/${doc_name};
}

# Make the default accounts, or give them back their names, passwords and groups: owner and developer work the sample
# product's bugs, reporter files them, viewer only reads. The sample product and its groups come with them. The list is
# loaded by the caller (set_bugzilla_users): the core's add_users, the builder, the tool.
function add_bugzilla_users() {
  bugzilla_enter_project || return 1 ;
  local user user_mail user_password user_role ;
  for user in "${users[@]}" ; do
    user_mail="user_${user}_mail"; user_password="user_${user}_password"; user_role="user_${user}_role";
    echo " ---------------------------------------------------------------- ";
    echo "     User login: ${!user_mail}";
    echo "  User password: ${!user_password}";
    echo "      User role: ${!user_role}";
    echo " ================================================================= ";
  done
  bugzilla_json_accounts | bugzilla_site accounts > /dev/null \
    && bugzilla_json_product | bugzilla_site product > /dev/null ;
  local status=$? ;
  cd ${WORKSPACE_ROOT}/${doc_name};
  return ${status} ;
}

# Keep the default accounts from logging in (their work stays), never an administrator.
function cancel_bugzilla_users() {
  bugzilla_enter_project || return 1 ;
  local user user_mail names=() ;
  for user in "${users[@]}" ; do
    user_mail="user_${user}_mail";
    echo " ---------------------------------------------------------------- ";
    echo "     User login: ${!user_mail}";
    echo " ================================================================= ";
    names+=("${!user_mail}") ;
  done
  python3 -c 'import json, sys; print(json.dumps({"accounts": sys.argv[1:]}))' "${names[@]}" | bugzilla_site cancel ;
  local status=$? ;
  cd ${WORKSPACE_ROOT}/${doc_name};
  return ${status} ;
}

# Point the dashboard's Bugzilla (core/config/plugin.bugzilla.settings.yml) at this site, as an account of it: a new
# API key of that account (made by Bugzilla's own code in its container, in the place of its earlier one of the same
# name) goes into the settings file, which only you can read, never on a screen or in a log; with it the account's login
# and the site's address, and the sample product as the default one when none was set.
function bugzilla_connect() {
  local login="$1" settings="${WORKSPACE_CONFIG}/plugin.bugzilla.settings.yml" out token url ;
  if ! [[ "${login}" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$ ]] ; then echo "--connect takes the login (email address) of an account of the site." ; return 1 ; fi
  if [ ! -f "${settings}" ] ; then echo "No ${settings}: install the plugin first (plugins.sh --install bugzilla)." ; return 1 ; fi
  out="$(python3 -c 'import json, sys; print(json.dumps({"login": sys.argv[1], "name": "Webship Workspace"}))' "${login}" | bugzilla_site token 2>/dev/null)" ;
  token="$(printf '%s\n' "${out}" | tr -d '\r' | grep -E '^[A-Za-z0-9]{40}$' | tail -n 1)" ;
  out='' ;
  if [ -z "${token}" ] ; then echo "No API key could be made for ${login} (is it an active account of the site?)." ; return 1 ; fi
  url="$(bugzilla_url)" ;
  BUGZILLA_NEW_TOKEN="${token}" python3 - "${settings}" "${url}" "${login}" "${BUGZILLA_PRODUCT}" <<'PYEOF' || return 1
import os, re, sys
path, url, login, product = sys.argv[1:5]
token = os.environ['BUGZILLA_NEW_TOKEN']
text = open(path).read()
def put(text, key, value):
    line = '%s: %s' % (key, value)
    if re.search(r'^%s:.*$' % key, text, re.M):
        return re.sub(r'^%s:.*$' % key, lambda m: line, text, count=1, flags=re.M)
    return text.rstrip('\n') + '\n' + line + '\n'
text = put(text, 'url', url)
text = put(text, 'login', login)
text = put(text, 'api_key', token)
if not re.search(r'^default_scope:[ \t]*[^ \t\n"]', text, re.M) and not re.search(r'^default_scope:[ \t]*"[^"]', text, re.M):
    text = put(text, 'default_scope', '"%s"' % product)
fd = os.open(path + '.new', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, 'w') as f:
    f.write(text)
os.replace(path + '.new', path)
PYEOF
  token='' ;
  echo "The dashboard reads the bugs of ${url} as ${login} now: a new API key of that account is in ${settings} (not shown here, its earlier one revoked), and ${BUGZILLA_PRODUCT} is the default product when none was set." ;
}

# Bugzilla's code brought to the commit this plugin pins and its setup run again (checksetup.pl upgrades its tables),
# then its web server started again: what a site built by an earlier release of the plugin needs. Its data/, its
# localconfig and its database stay.
function bugzilla_upgrade() {
  local project_path="${PWD}" runtime ; runtime="$(bugzilla_runtime)" ;
  echo "Bringing Bugzilla's code to ${BUGZILLA_RELEASE} (${BUGZILLA_COMMIT:0:12})." ;
  bugzilla_fetch "${project_path}/${BUGZILLA_CODE}" || return 1 ;
  bugzilla_image "${runtime}" "${project_path}/${BUGZILLA_CODE}" || return 1 ;
  bugzilla_put_setting BUGZILLA_COMMIT "${BUGZILLA_COMMIT}" "${project_path}" && bugzilla_put_setting BUGZILLA_RELEASE "${BUGZILLA_RELEASE}" "${project_path}" \
    && bugzilla_put_setting BUGZILLA_IMAGE "${BUGZILLA_IMAGE}" "${project_path}" || return 1 ;
  [ "${runtime}" = 'ddev' ] && { printf 'BUGZILLA_IMAGE=%s\n' "${BUGZILLA_IMAGE}" > "${project_path}/.ddev/.env" || return 1 ; } ;
  echo "Running Bugzilla's checksetup.pl." ;
  bugzilla_checksetup "${project_path}" "$(bugzilla_setting BUGZILLA_URL "${project_path}")" || return 1 ;
  ddev restart < /dev/null > /dev/null 2>&1 ;
  bugzilla_wait || return 1 ;
  echo "Bugzilla $(bugzilla_setting BUGZILLA_RELEASE "${project_path}") answers again." ;
}

# What cmd-tools-bugzilla-cli.sh does: the first of --upgrade, --add-users, --cancel-users, --sample-content, --tidy,
# --connect that was asked for; with none of them, what the site is, its counts and its accounts.
function bugzilla_cli_tool() {
  trim_project_name ;
  bugzilla_enter_project || exit 1 ;

  if [ "$(bugzilla_runtime)" = 'ddev' ] ; then
    ddev describe -j 2>/dev/null | grep -q '"status":"running"' || ddev start -y < /dev/null || exit 1 ;
  else
    ddev start < /dev/null > /dev/null 2>&1 || ddev start -y < /dev/null || exit 1 ;
  fi

  if [ "${UPGRADE}" == 'yes' ] ; then
    bugzilla_upgrade ; local status=$? ;
    cd ${WORKSPACE_ROOT}/${doc_name} ; exit ${status} ;
  fi
  bugzilla_wait > /dev/null || { echo "Bugzilla of ${PROJECT_NAME} does not answer; start it again (ddev restart in ${doc_name}/${PROJECT_NAME})." ; exit 1 ; } ;

  set_bugzilla_users ;
  if [ "${ADD_USERS}" == 'yes' ] ; then
    add_bugzilla_users ;
  elif [ "${CANCEL_USERS}" == 'yes' ] ; then
    cancel_bugzilla_users ;
  elif [ "${SAMPLE_CONTENT}" == 'yes' ] ; then
    bugzilla_json_sample | bugzilla_site sample ;
  elif [ "${TIDY}" == 'yes' ] ; then
    # What a test run that was stopped half way left: its bugs ("Webship test …"), which Bugzilla's API cannot remove.
    bugzilla_site tidy < /dev/null ;
  elif [ "${CONNECT}" != '_none_' ] ; then
    bugzilla_connect "${CONNECT}" ;
  else
    echo "${doc_name}/${PROJECT_NAME}: Bugzilla $(bugzilla_version)" ;
    echo "  the site:  $(bugzilla_setting BUGZILLA_URL)" ;
    echo "  its counts: $(bugzilla_site counts < /dev/null | tr -d '\r' | tail -n 1)" ;
    echo "" ;
    bugzilla_site list < /dev/null ;
  fi
  cd ${WORKSPACE_ROOT}/${doc_name};
}

# The step pack in the testing stack of a Bugzilla site. The core's testing_configure calls this in the project folder
# once webship-js is scaffolded and before the dependencies are installed; for a project that is not one of this
# plugin's it changes nothing.
#
# It adds the pack to package.json, lists its step definitions in cucumber.js after webship-js's own, gives cucumber.js
# the tags that keep the pack's assertions that must fail out of a normal run, the account that prepares and closes test
# content (manager), the product the steps work in when they name none, and the users registry of the default accounts
# (a handle a scenario reads, mapped to an account; never the workspace account), and writes a first feature when the
# project has none of its own. Every part is skipped when it is already there, so a second run adds what the first
# missed and never resets a suite.
function testing_configure_bugzilla() {
  local project_path="$1";
  bugzilla_is_project "${project_path}" || return 0 ;
  if [ ! -f "${project_path}/cucumber.js" ] || [ ! -f "${project_path}/package.json" ] ; then
    echo "  Bugzilla: cucumber.js is not here yet — run the testing setup again once webship-js is scaffolded." ;
    return 1 ;
  fi

  echo "Adding the Bugzilla step pack (${BUGZILLA_STEPS_PACKAGE} ${BUGZILLA_STEPS_VERSION}).";
  set_bugzilla_users ;
  local registry="" user user_mail user_password user_fullname ;
  for user in "${users[@]}" ; do
    user_mail="user_${user}_mail"; user_password="user_${user}_password"; user_fullname="user_${user}_fullname";
    registry="${registry}${user}|${!user_mail}|${!user_password}|${!user_fullname}"$'\n' ;
  done
  local address ; address="$(bugzilla_setting BUGZILLA_URL "${project_path}")" ;

  python3 - "${project_path}" "${BUGZILLA_STEPS_PACKAGE}" "${BUGZILLA_STEPS_VERSION}" 'BUGZILLA' "${registry}" "${address}" "${BUGZILLA_PRODUCT}" <<'PYEOF' || return 1
import json, re, sys

project, pack, version, prefix, registry, address, sample = sys.argv[1:8]

pkg_file = project + '/package.json'
pkg = json.load(open(pkg_file))
if pack not in pkg.get('dependencies', {}) and pack not in pkg.get('devDependencies', {}):
    pkg.setdefault('devDependencies', {})[pack] = version
    open(pkg_file, 'w').write(json.dumps(pkg, indent=4) + '\n')
    print('  package.json: %s %s' % (pack, version))

cucumber_file = project + '/cucumber.js'
src = open(cucumber_file).read()
before = src

if ('node_modules/%s/' % pack) not in src:
    line = "'node_modules/%s/tests/step-definitions/**/*.js'," % pack
    core = re.search(r"^([ \t]*)'node_modules/webship-js/tests/step-definitions/[^']*',.*$", src, re.M)
    opening = re.search(r"^([ \t]*)require:[ \t]*\[[ \t]*$", src, re.M)
    if core:
        src = src[:core.end()] + '\n' + core.group(1) + line + src[core.end():]
    elif opening:
        src = src[:opening.end()] + '\n' + opening.group(1) + '  ' + line + src[opening.end():]
    else:
        sys.exit("  cucumber.js has no require list this can add to. Add this line to it:\n    " + line)
    print('  cucumber.js: the step definitions of %s' % pack)

if not re.search(r"^[ \t]*tags:", src, re.M):
    default = re.search(r"^([ \t]*)default:[ \t]*\{[ \t]*$", src, re.M)
    if default:
        pad = default.group(1) + '  '
        block = [
            pad + "// The pack's assertions that must fail are no part of a normal run.",
            pad + "tags: process.env.CUCUMBER_TAGS || 'not @wip and not @must-fail',",
        ]
        src = src[:default.end()] + '\n' + '\n'.join(block) + src[default.end():]
        print('  cucumber.js: the tags that keep the assertions that must fail out of a normal run')

world = re.search(r"^([ \t]*)worldParameters:[ \t]*\{[ \t]*$", src, re.M)
if not world:
    sys.exit("  cucumber.js has no worldParameters block to add the users registry to.")
pad = world.group(1) + '  '
additions = []
if not re.search(r"^[ \t]*manager:", src, re.M):
    additions += [
        pad + "// The account that prepares and closes test content through the site's API: an owner of the product.",
        pad + "manager: process.env.MANAGER || 'owner',",
    ]
if not re.search(r"^[ \t]*product:", src, re.M):
    additions += [
        pad + "// The product the steps work in when they name none.",
        pad + "product: process.env.PRODUCT || '%s'," % sample,
    ]
if not re.search(r"^[ \t]*users:[ \t]*\{", src, re.M):
    rows = [r.split('|') for r in registry.splitlines() if r.strip()]
    additions += [
        pad + "// The users registry: a handle a scenario reads, mapped to an account of the site (the default accounts:",
        pad + "// cmd-tools-bugzilla-cli.sh --add-users). Override one with %s_<HANDLE>_USER and %s_<HANDLE>_PASSWORD." % (prefix, prefix),
        pad + "users: {",
    ]
    for handle, login, password, fullname in rows:
        env = '%s_%s' % (prefix, handle.upper())
        additions.append(pad + "  %s: { username: process.env.%s_USER || '%s', password: process.env.%s_PASSWORD || '%s', name: '%s' }," % (handle, env, login, env, password, fullname))
    additions.append(pad + "},")
    print('  cucumber.js: the users registry (%s)' % ', '.join(r[0] for r in rows))
if additions:
    src = src[:world.end()] + '\n' + '\n'.join(additions) + src[world.end():]
    print('  cucumber.js: the managing account and the product of the steps')

placeholder = "process.env.LAUNCH_URL || 'http://localhost:8080'"
if placeholder in src and address:
    src = src.replace(placeholder, "process.env.LAUNCH_URL || '%s'" % address)
    print('  cucumber.js: the address of the site (%s)' % address)

if src != before:
    open(cucumber_file, 'w').write(src)
PYEOF

  local feature="${WORKSPACE_SCRIPTS}/plugins/bugzilla/site.feature" ;
  if [ -f "${feature}" ] && [ ! -f "${project_path}/tests/features/site.feature" ] ; then
    mkdir -p "${project_path}/tests/features" && cp "${feature}" "${project_path}/tests/features/site.feature" \
      && echo "  tests/features/site.feature: a first feature for the bugs" ;
  fi

  # The scenarios log in as the default accounts and read the sample product: make sure the site has them, once it
  # answers again (installing the testing stack may restart the project).
  if ! ( cd "${project_path}" && bugzilla_wait > /dev/null 2>&1 ) ; then
    echo "  Bugzilla does not answer: is the site running (ddev start in ${project_path})? The default accounts and the sample content were not checked." ;
  elif ! ( cd "${project_path}" && add_bugzilla_users > /dev/null 2>&1 ) ; then
    echo "  The default accounts could not be written (bash cmd-tools-bugzilla-cli.sh <site> --add-users says why)." ;
  elif ! ( cd "${project_path}" && bugzilla_json_sample | bugzilla_site sample > /dev/null 2>&1 ) ; then
    echo "  The sample content could not be written (bash cmd-tools-bugzilla-cli.sh <site> --sample-content says why)." ;
  else
    echo "  the default accounts and the sample content are on the site (${users[*]})" ;
  fi
}
