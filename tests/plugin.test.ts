import test, { after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

import { assistantContext, PLATFORM, COMMANDS, AGENTS, SKILLS, AI_COMMANDS, PROMPTS } from '../src/index';

// Compiled, these tests run from dist/tests, so the package root is one folder further up.
const PKG = fs.existsSync(path.join(__dirname, '..', 'package.json')) ? path.join(__dirname, '..') : path.join(__dirname, '..', '..');
const read = (f: string) => fs.readFileSync(path.join(PKG, f), 'utf8');
const pkg = JSON.parse(read('package.json'));
const manifest = pkg.workspacePlugin;
const FUN = read('scripts/functions/fun-bugzilla.sh');
const FUN_PATH = path.join(PKG, 'scripts', 'functions', 'fun-bugzilla.sh');
const made: string[] = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

/** A bash run with the plugin's functions sourced, in a folder of its own, its stand-ins defined after them. */
function bash(script: string, env: Record<string, string> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bugzilla-fun-'));
  made.push(dir);
  const r = spawnSync('bash', ['-c', `set -u ; cd "${dir}" ; source "${FUN_PATH}" ; ${script}`], { encoding: 'utf8', env: { PATH: process.env.PATH || '/usr/bin:/bin', HOME: dir, ...env } });
  return { dir, status: r.status, out: `${r.stdout}${r.stderr}` };
}

test('the manifest names the platform, and every file it names ships', () => {
  assert.strictEqual(manifest.name, PLATFORM);
  const named = [...manifest.commands.files, ...manifest.scripts.functions, ...manifest.scripts.args, ...manifest.scripts.machine,
    ...manifest.ai.agents, ...manifest.ai.skills, ...manifest.ai.commands, ...manifest.ai.prompts, ...manifest.features, manifest.settingsTemplate, manifest.labels];
  for (const f of named) assert.ok(fs.existsSync(path.join(PKG, f)), `${f} is in the package`);
  for (const f of named) assert.ok(pkg.files.includes(f.split('/')[0]), `${f} is published with the package`);
  assert.deepStrictEqual(manifest.commands.files.map((f: string) => path.basename(f)), COMMANDS);
  assert.deepStrictEqual(manifest.ai.agents.map((f: string) => path.basename(f, '.md')), AGENTS);
  assert.deepStrictEqual(manifest.ai.skills.map((f: string) => path.basename(f)), SKILLS);
  assert.deepStrictEqual(manifest.ai.commands.map((f: string) => path.basename(f, '.md')), AI_COMMANDS);
  assert.deepStrictEqual(manifest.ai.prompts.map((f: string) => path.basename(f, '.md')), PROMPTS);
  assert.deepStrictEqual(manifest.commands.types, ['sites'], 'the commands go to sites folders only');
  assert.deepStrictEqual(manifest.typeActions, { bugzilla: ['sites', 'code'] });
  const names = manifest.scripts.machine.map((f: string) => path.basename(f));
  assert.strictEqual(new Set(names).size, names.length, 'the machine files have names of their own');
  for (const f of ['scripts/bugzilla-site.pl', 'scripts/bugzilla-serve.sh', 'scripts/bugzilla-httpd.conf', 'scripts/bugzilla-sizelimit.pl', 'scripts/docker-compose.bugzilla.yaml']) {
    assert.ok(manifest.scripts.machine.includes(f), `${f} is placed with the plugin`);
  }
  assert.strictEqual(manifest.featuresSite, 'cmd-bugzilla-project.sh ci-bugzilla --install --add-users --sample-content --runtime docker');
  assert.deepStrictEqual(pkg.dependencies, { '@webship.co/workspace-tracker': '^1.0.2' });
});

test('every command finds the workspace by itself, names its folder, and sources its args from where the installer puts them', () => {
  for (const f of manifest.commands.files) {
    const src = read(f);
    assert.match(src, /^#!\/usr\/bin\/env bash/);
    assert.match(src, /WORKSPACE_SCRIPTS="\$\{WORKSPACE_SCRIPTS:-\$\(cd "\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/\.\.\/core\/scripts" && pwd\)\}"/);
    assert.match(src, /workspace\.__WORKSPACE__\.settings\.yml/);
    assert.match(src, /source \$\{WORKSPACE_SCRIPTS\}\/plugins\/bugzilla\/args\/arg-[a-z-]+\.sh \|\| exit 1 ;/);
    const last = src.trim().split('\n').pop() as string;
    assert.match(FUN, new RegExp(`^function ${last.replace(/ ;$/, '')}\\(\\)`, 'm'), `${f} ends by calling a function the plugin defines`);
  }
  assert.match(read('commands/cmd-bugzilla-project.sh'), /^# workspace-name: Bugzilla \(bug tracker\)$/m);
  assert.doesNotMatch(read('commands/cmd-tools-bugzilla-cli.sh'), /^# workspace-name:/m, 'a tool is not a builder');
});

test('every shell script parses, and the site script answers its verbs through Bugzilla\'s own objects', () => {
  for (const f of [...manifest.commands.files, ...manifest.scripts.functions, ...manifest.scripts.args, 'scripts/bugzilla-serve.sh']) {
    const r = spawnSync('bash', ['-n', path.join(PKG, f)], { encoding: 'utf8' });
    assert.strictEqual(r.status, 0, `${f}: ${r.stderr}`);
  }
  const pl = read('scripts/bugzilla-site.pl');
  for (const verb of ['admin', 'accounts', 'product', 'params', 'token', 'sample', 'cancel', 'counts', 'list', 'tidy']) assert.match(pl, new RegExp(`${verb} => \\\\&`), `the site script answers ${verb}`);
  assert.match(pl, /\$editbugs->set_user_regexp\(''\);/, 'editbugs comes with a role only: the installer\'s pattern .* is cleared');
  assert.match(pl, /set_password\(\$in->\{password\}\) unless length \$stored && bz_crypt\(\$in->\{password\}, \$stored\) eq \$stored;/, 'a password is set only when it differs, so a second run keeps the sessions');
  assert.match(pl, /\$user->set_groups\(\{set => \\@groups\}\);/, 'an account is in the groups of its role and no other');
  assert.match(pl, /Bugzilla::User::APIKey->create/, 'the API key made with Bugzilla\'s own code');
  assert.doesNotMatch(pl, /ARGV\[[1-9]\]/, 'nothing but the verb on the command line');
});

test('the runtimes: DDEV, Docker Compose, Podman and Kubernetes; another is refused before anything is changed', () => {
  assert.match(read('scripts/args/arg-bugzilla.sh'), /choices=\['ddev', 'docker', 'podman', 'kubernetes'\]/);
  const build = FUN.slice(FUN.indexOf('function bugzilla_build()'));
  const guard = build.indexOf('case "${runtime}" in');
  assert.ok(guard > 0 && guard < build.indexOf('drop_database') && guard < build.indexOf('ddev config'), 'the runtime is asked first');
  assert.ok(build.includes('Bugzilla builds on DDEV, Docker Compose, Podman and Kubernetes for now'));
  const write = FUN.slice(FUN.indexOf('function bugzilla_write_config()'), FUN.indexOf('function bugzilla_put_setting()'));
  assert.match(write, /rt_claim bugzilla/);
  assert.match(write, /rt_stack image "\$\{BUGZILLA_IMAGE\}"/, 'Bugzilla\'s own image, pinned by its commit, is the web container\'s');
  assert.match(write, /rt_serve "\$\{BUGZILLA_PORT\}" "bash \$\{BUGZILLA_FILES\}\/bugzilla-serve\.sh"/);
  assert.match(write, /umask 077/, 'the site\'s own values are readable by their owner only');
  assert.match(FUN, /readonly BUGZILLA_IMAGE="webship-bugzilla:\$\{BUGZILLA_RELEASE\}-\$\{BUGZILLA_COMMIT:0:12\}";/);
  // The image before the project starts; the setup before the parameters, the parameters before the wait.
  assert.ok(build.indexOf('bugzilla_image "${runtime}"') < build.indexOf('ddev_up start'));
  assert.ok(build.indexOf('bugzilla_checksetup') > build.indexOf('ddev_up start') && build.indexOf('bugzilla_checksetup') < build.indexOf('bugzilla_site params'));
});

test('the web server: Apache with mod_perl as the project\'s user on its own port, after the setup and the database', () => {
  const conf = read('scripts/bugzilla-httpd.conf');
  assert.match(conf, /^Listen 8080$/m);
  assert.match(conf, /^PidFile \/tmp\//m, 'nothing written outside /tmp and the project');
  assert.match(conf, /^LoadModule mpm_prefork_module /m, 'mod_perl wants the prefork MPM');
  assert.match(conf, /^PerlConfigRequire \/var\/www\/html\/bugzilla\/mod_perl\.pl$/m, 'Bugzilla\'s own mod_perl setup');
  assert.match(conf, /^DocumentRoot \/var\/www\/html\/bugzilla$/m);
  assert.doesNotMatch(conf, /^User |^Group /m, 'it runs as the user its container runs as');
  const serve = read('scripts/bugzilla-serve.sh');
  assert.match(serve, /setup\.done.*localconfig.*data\/params\.json.*\/dev\/tcp\/db\/3306/s, 'it waits for the end of the setup and the database');
  assert.match(FUN, /date -u \+%FT%TZ > "\$\{project_path\}\/\$\{BUGZILLA_FILES\}\/setup\.done" ;/, 'the builder marks the setup done once checksetup.pl ended well');
  assert.match(conf, /^PerlPostConfigRequire \/var\/www\/html\/workspace-bugzilla\/bugzilla-sizelimit\.pl$/m, 'after Bugzilla\'s own setup, its size limit');
  assert.match(read('scripts/bugzilla-sizelimit.pl'), /set_max_unshared_size\(180_000\)/, 'a limit its processes do not pass at once');
  assert.match(conf, /^KeepAlive Off$/m, 'no kept-alive connection to a process Apache2::SizeLimit ends after its request');
  assert.match(conf, /^ErrorLog "\|\/bin\/cat"$/m, 'the logs through a pipe: /dev/stderr is not the project user\'s to open on every runtime');
  assert.match(serve, /exec apache2 -f "\$\{here\}\/bugzilla-httpd\.conf" -DFOREGROUND/);
});

test('Bugzilla\'s service on DDEV: its image takes the project\'s address, as the project\'s user, capped at 1 GB; the web container keeps the mail catcher', () => {
  const compose = read('scripts/docker-compose.bugzilla.yaml');
  assert.match(compose, /image: "\$\{BUGZILLA_IMAGE\}"/);
  assert.match(compose, /VIRTUAL_HOST: \$\{DDEV_HOSTNAME\}/);
  assert.match(compose, /HTTP_EXPOSE: "80:8080"/);
  assert.match(compose, /HTTPS_EXPOSE=8457:80,8026:8025/, 'the web container moves, its mail catcher stays at :8026');
  assert.match(compose, /\n    user: "\$\{DDEV_UID\}:\$\{DDEV_GID\}"\n/);
  assert.match(compose, /\n    mem_limit: 1g\n/);
  assert.match(compose, /- \$\{DDEV_APPROOT\}:\/var\/www\/html\n/, 'the project folder where the image keeps its code');
  assert.match(compose, /condition: service_healthy/);
  assert.doesNotMatch(compose, /PASSWORD|api_key/i, 'no secret in the compose file');
  const params = FUN.slice(FUN.indexOf('function bugzilla_json_params()'), FUN.indexOf('function bugzilla_json_admin()'));
  assert.match(params, /local mail='web:1025' ; \[ "\$\(bugzilla_runtime\)" = 'ddev' \] \|\| mail='mail:1025' ;/, 'mail to DDEV\'s catcher, else the stack\'s');
  assert.match(params, /"createemailregexp": ""/, 'sign-up off');
});

test('the image is built only when its tag is missing, says so up front, and Podman copies Docker\'s first', () => {
  const stub = (engine: string, has: string) => `function ${engine}() { case "$1" in image) [ "${has}" = yes ] ; return ;; build) echo "${engine} $*" >&2 ; return 0 ;; save) echo saved ; return 0 ;; load) cat > /dev/null ; echo loaded >&2 ; return 0 ;; esac ; } ;`;
  let r = bash(`${stub('docker', 'yes')} bugzilla_image ddev code`);
  assert.strictEqual(r.status, 0);
  assert.match(r.out, /is in docker already: no build/);
  assert.doesNotMatch(r.out, /docker build/);
  r = bash(`mkdir code ; : > code/Dockerfile ; ${stub('docker', 'no')} bugzilla_image docker code`);
  assert.strictEqual(r.status, 0);
  assert.ok(r.out.indexOf('about 20 minutes') >= 0 && r.out.indexOf('about 20 minutes') < r.out.indexOf('docker build'), 'the time is said before the build');
  assert.match(r.out, /docker build -q -t webship-bugzilla:5\.2-35b7162b64c2 -f code\/Dockerfile code/);
  r = bash(`${stub('docker', 'yes')} ${stub('podman', 'no')} bugzilla_image podman code`);
  assert.strictEqual(r.status, 0);
  assert.match(r.out, /docker save \| podman load/);
  assert.doesNotMatch(r.out, /podman build/);
  r = bash(`${stub('docker', 'no')} bugzilla_image kubernetes code`);
  assert.notStrictEqual(r.status, 0, 'no Dockerfile, no build');
});

test('a checksetup.pl that ends well but leaves no params (it asks for a second run) is a failure', () => {
  const r = bash(`mkdir -p site/workspace-bugzilla ; echo 'BUGZILLA_ADMIN_PASSWORD=x' > site/workspace-bugzilla/env ; function bugzilla_exec() { echo 'Please edit the file ./localconfig and then re-run checksetup.pl' ; return 0 ; } ; bugzilla_checksetup "$PWD/site" https://mysite.ddev.site ; echo "status $?"`);
  assert.match(r.out, /^status 1$/m);
  assert.match(r.out, /re-run checksetup\.pl/, 'and says what checksetup said');
});

test('checksetup\'s answers go in a 0600 file that is removed after, and never reach the screen, its log or a command line', () => {
  const secret = "S3cr'et\\pw-of-the-site";
  const setup = `mkdir -p site/workspace-bugzilla ; printf 'BUGZILLA_ADMIN_PASSWORD=%s\\n' "$SECRET" > site/workspace-bugzilla/env ;`;
  // The stand-in of the container: it says what it was asked, the answers file's mode, and what checksetup would say.
  const exec = `function bugzilla_exec() { echo "exec line: $1" ; stat -c 'answers mode %a' workspace-bugzilla/answers ; grep -c ADMIN_PASSWORD workspace-bugzilla/answers | sed 's/^/answers lines with the password: /' ; echo 'Creating administrator account...' ; [ "\${FAIL:-}" = 1 ] && { echo "a line that holds $SECRET" ; return 1 ; } ; mkdir -p bugzilla/data ; : > bugzilla/data/params.json ; return 0 ; } ;`;
  let r = bash(`${setup} ${exec} bugzilla_checksetup "$PWD/site" https://mysite.ddev.site ; echo "status $?" ; ls site/workspace-bugzilla`, { SECRET: secret });
  assert.match(r.out, /^status 0$/m);
  assert.doesNotMatch(r.out, /exec line|Creating administrator/, 'nothing of checksetup on the screen when it works');
  assert.ok(!r.out.includes(secret), 'the password is not on the screen');
  assert.doesNotMatch(r.out, /^answers$/m, 'the answers file is removed');
  const log = fs.readFileSync(path.join(r.dir, 'site', 'workspace-bugzilla', 'checksetup.log'), 'utf8');
  assert.match(log, /answers mode 600/, 'the answers file is its owner\'s only');
  assert.match(log, /answers lines with the password: 1/);
  assert.match(log, /exec line: perl checksetup\.pl \/var\/www\/html\/workspace-bugzilla\/answers$/m, 'the command line names the file, not a value');
  assert.ok(!log.includes(secret), 'checksetup\'s log holds no answer');
  assert.strictEqual(fs.statSync(path.join(r.dir, 'site', 'workspace-bugzilla', 'checksetup.log')).mode & 0o777, 0o600);
  r = bash(`${setup} ${exec} bugzilla_checksetup "$PWD/site" https://mysite.ddev.site ; echo "status $?" ; ls site/workspace-bugzilla`, { SECRET: secret, FAIL: '1' });
  assert.match(r.out, /^status 1$/m);
  assert.match(r.out, /did not end well/);
  assert.match(r.out, /Creating administrator account/, 'a failure shows the end of what checksetup said');
  assert.ok(!r.out.includes(secret), 'but never a line with the password');
  assert.doesNotMatch(r.out, /^answers$/m, 'the answers file is removed after a failure too');
});

test('the answers are Perl that reads back the very values, whatever their quotes', () => {
  const secret = "it's a \\ pass'word";
  const r = bash('bugzilla_answers "$SECRET" "https://mysite.ddev.site/" > answers ; perl -e \'our %answer ; do "./answers" or die "$@" ; print "$answer{ADMIN_PASSWORD}\\n$answer{urlbase}\\n$answer{db_driver}\\n$answer{webservergroup}|\\n"\'', { SECRET: secret });
  assert.strictEqual(r.status, 0, r.out);
  assert.strictEqual(r.out, `${secret}\nhttps://mysite.ddev.site/\nmariadb\n|\n`);
});

test('the functions carry the names the core\'s tools look for, and run Bugzilla\'s tools in its container as the project\'s user', () => {
  for (const fn of ['set_bugzilla_users', 'add_bugzilla_users', 'cancel_bugzilla_users', 'testing_configure_bugzilla', 'bugzilla_build', 'bugzilla_cli_tool', 'bugzilla_connect', 'bugzilla_upgrade']) {
    assert.match(FUN, new RegExp(`^function ${fn}\\(\\) \\{`, 'm'), `${fn} is defined`);
  }
  assert.match(FUN, /ddev exec -s bugzilla "cd \/var\/www\/html\/\$\{BUGZILLA_CODE\} && \$\{1\}" ;/);
  assert.match(FUN, /users=\(owner developer reporter viewer\);/);
  assert.match(FUN, /timeout 300 git -c http\.lowSpeedLimit=1000 -c http\.lowSpeedTime=60 fetch -q --depth 1 origin "\$\{BUGZILLA_COMMIT\}" && break ;/, 'a stalled fetch is given up, and tried again');
  assert.doesNotMatch(FUN, /ddev stop -y/, 'ddev stop takes no -y');
  const connect = FUN.slice(FUN.indexOf('function bugzilla_connect()'), FUN.indexOf('function bugzilla_upgrade()'));
  assert.match(connect, /BUGZILLA_NEW_TOKEN="\$\{token\}" python3/, 'the key reaches the settings writer in its environment only');
  assert.match(connect, /0o600/);
  assert.doesNotMatch(connect, /echo[^\n]*\$\{token\}/, 'the key is never printed');
  const upgrade = FUN.slice(FUN.indexOf('function bugzilla_upgrade()'), FUN.indexOf('function bugzilla_cli_tool()'));
  assert.ok(upgrade.indexOf('bugzilla_fetch') < upgrade.indexOf('bugzilla_checksetup') && upgrade.indexOf('bugzilla_checksetup') < upgrade.indexOf('ddev restart'), 'an upgrade: the code, checksetup.pl, then the server again');
});

test('the settings template and its labels are YAML, and every key has a label', () => {
  const yaml = (f: string) => spawnSync('python3', ['-c', 'import json, sys, yaml; print(json.dumps(yaml.safe_load(open(sys.argv[1]))))', path.join(PKG, f)], { encoding: 'utf8' });
  const settings = yaml(manifest.settingsTemplate);
  const labels = yaml(manifest.labels);
  assert.strictEqual(settings.status, 0, settings.stderr);
  assert.strictEqual(labels.status, 0, labels.stderr);
  const keys = Object.keys(JSON.parse(settings.stdout));
  const labelled = JSON.parse(labels.stdout);
  for (const k of keys) assert.ok(labelled[k] && labelled[k].label, `${k} has a label`);
});

test('the assistant is told how to build, test and connect a site', () => {
  const told = assistantContext();
  for (const c of COMMANDS) assert.ok(told.includes(c), `the assistant is told about ${c}`);
  for (const a of AGENTS) assert.ok(told.includes(a), `the assistant is told about ${a}`);
  assert.match(told, /about 20 minutes the first time/);
  assert.match(told, /--connect <login>/);
});

test('the docs say container-based, name only what ships, and carry no personal value', () => {
  const docs = ['README.md', ...manifest.ai.agents, 'scripts/functions/fun-bugzilla.sh', 'config/plugin.bugzilla.settings.yml'];
  for (const f of docs) {
    const src = read(f);
    assert.doesNotMatch(src, /DDEV-only/i, `${f}: the workspace is container-based, DDEV by default`);
    assert.doesNotMatch(src, /\/home\/(?!YOUR_USER)[a-z]/, `${f} carries no personal path`);
    const mails = src.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[a-z]{2,}/g) || [];
    for (const m of mails) assert.match(m, /@example\.(com|org)$/, `${f}: ${m} is not an example address`);
  }
  for (const c of COMMANDS) assert.ok(read('README.md').includes(c), `the README lists ${c}`);
  const keys = [...read('config/plugin.bugzilla.settings.yml').matchAll(/^([a-z_]+):/gm)].map((m) => m[1]);
  assert.ok(keys.length >= 12);
  for (const k of keys) assert.ok(read('README.md').includes(`\`${k}\``), `the README describes the setting ${k}`);
});
