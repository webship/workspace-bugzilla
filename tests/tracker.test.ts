import test, { after } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { register } from '../src/index';
import { bugzillaTracker, itemOf, KEY_RE, lastCommentAuthorOf, standingOfGroups, stateClassOf, transitionsOf } from '../src/lib/tracker';

// Recorded over JSON-RPC from a Bugzilla 5.2 site at the plugin's commit with the plugin's sample (its site script), as
// the account owner@example.com (editcomponents, editbugs, canconfirm, a reporter and insider of Webship site), with
// two test bugs (7 and 8) and a test comment on 1. developer@example.com is the default assignee of both components.
const PKG = fs.existsSync(path.join(__dirname, '..', 'package.json')) ? path.join(__dirname, '..') : path.join(__dirname, '..', '..');
const FIX = path.join(PKG, 'tests', 'fixtures', 'tracker');
const fixture = (f: string) => JSON.parse(fs.readFileSync(path.join(FIX, f), 'utf8'));
const made: string[] = [];
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }); });

// A made-up key of the right shape (never a real one).
const KEY = 'Ab' + '0123456789'.repeat(3) + 'cdefghij';
const SETTINGS = { url: 'https://bugzilla.test', login: 'owner@example.com', api_key: KEY, default_scope: 'Webship site' };
const SCOPE = { id: 'Webship site', name: 'Webship site', web: 'https://bugzilla.test/buglist.cgi?product=Webship%20site&resolution=---' };

/** What a curl call asked: the URL, the body file's JSON-RPC request (read while it exists) and whether the key is on the line. */
function readCurl(args: string[]) {
  const bodyFile = args.find((a) => a.startsWith('@') && a.endsWith('/body.json'));
  const body = bodyFile ? JSON.parse(fs.readFileSync(bodyFile.slice(1), 'utf8')) : undefined;
  return { url: args[args.length - 1], method: args[args.indexOf('-X') + 1], body, rpc: body && body.method, params: body && body.params && body.params[0], mode: bodyFile ? fs.statSync(bodyFile.slice(1)).mode & 0o777 : 0, keyOnLine: args.some((a) => a.includes(KEY)) };
}

/** The api, with a `run` that answers curl from the recorded fixtures (and `answers` first), remembering each call. */
function fakeApi(settings: Record<string, unknown> = SETTINGS, answers: (c: ReturnType<typeof readCurl>) => any = () => undefined) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bugzilla-tracker-'));
  made.push(root);
  const calls: any = { rowMenus: {}, actions: {}, ran: [] as any[], context: [] as any[] };
  const ok = (result: unknown) => ({ ok: true, code: 0, stdout: `${JSON.stringify({ result, error: null, id: 1 })}\n200`, stderr: '' });
  const err = (code: number, message: string) => ({ ok: true, code: 0, stdout: `${JSON.stringify({ result: null, error: { code, message }, id: 1 })}\n200`, stderr: '' });
  const api: any = {
    name: 'bugzilla', config: {}, settings: { file: 'plugin.bugzilla.settings.yml', read: () => settings, set() {}, setList() {} },
    lib: {
      esc: (s: unknown) => String(s), ROOT: root, workspaceDir: (ws: string) => path.join(root, ws), listProjects: () => [], isValidWorkspace: () => true,
      screenAction: () => {}, iconHtml: () => '', NAME_RE: /^[a-zA-Z0-9_-]+$/, screensCached: () => [], listScreens: async () => [],
      cliError: (t: string) => String(t).trim(),
      run: async (cmd: string, args: string[]) => {
        if (cmd !== 'curl') return { ok: true, code: 0, stdout: '', stderr: '' };
        const c = readCurl(args);
        calls.ran.push(c);
        const a = answers(c);
        if (a !== undefined) return a;
        const p = c.params || {};
        switch (c.rpc) {
          case 'Bug.search': return ok(fixture(p.assigned_to ? 'search-mine.json' : 'search-open.json'));
          case 'Bug.get': return ok(fixture(`bug-${p.ids[0]}.json`));
          case 'Bug.comments': return ok(fixture(`comments-${p.ids[0]}.json`));
          case 'Bug.fields': return ok(fixture('fields.json'));
          case 'User.get': return p.names && p.names[0] === 'owner@example.com' ? ok(fixture('user-owner.json')) : ok({ users: [{ name: p.names ? p.names[0] : 'x', groups: [] }] });
          case 'Product.get': return p.ids ? ok({ products: [{ name: 'Webship site' }] }) : ok(fixture('product.json'));
          case 'Product.get_enterable_products': return ok(fixture('enterable.json'));
          case 'Bug.add_comment': return ok({ id: 99 });
          case 'Bug.update': return ok({ bugs: [{ id: p.ids[0], changes: {} }] });
          case 'Bug.create': return ok({ id: 9 });
          default: return err(100302, `No such a method : '${c.rpc}'.`);
        }
      },
    },
    addRowMenu: (slot: string, spec: any, fn: any) => { calls.rowMenus[slot] = { spec, fn }; },
    addProjectChip() {}, addAction: (name: string, fn: any) => { calls.actions[name] = fn; }, addFolderSetup() {}, addCss() {},
    addFragment() {}, addProjectBadge() {}, addAssistantContext: (fn: any) => calls.context.push(fn), addSettingsOptions() {},
  };
  return { api, calls };
}

test('groups read as a standing: an administrator is an owner, editbugs a member, canconfirm a contributor, the rest outside', () => {
  assert.strictEqual(standingOfGroups(['admin', 'editbugs']), 'owner');
  assert.strictEqual(standingOfGroups(['editbugs', 'canconfirm']), 'member');
  assert.strictEqual(standingOfGroups(['canconfirm']), 'contributor');
  assert.strictEqual(standingOfGroups(['Webship reporters']), 'outside');
  assert.strictEqual(standingOfGroups([]), 'outside');
});

test('a status reads as a state: a resolution is done, new or confirmed open, the rest work going on', () => {
  assert.deepStrictEqual(['UNCONFIRMED', 'CONFIRMED', 'IN_PROGRESS'].map((status) => stateClassOf({ status, resolution: '' })), ['open', 'open', 'doing']);
  assert.strictEqual(stateClassOf({ status: 'RESOLVED', resolution: 'FIXED' }), 'done');
  assert.strictEqual(stateClassOf({ status: 'VERIFIED', resolution: 'FIXED', is_open: false }), 'done');
  assert.strictEqual(stateClassOf(undefined), undefined);
});

test('a bug of the API is an item: its status and resolution, its component as its type, its keywords as labels', () => {
  const bug = fixture('bug-3.json').bugs[0];
  const item = itemOf(bug, 'https://bugzilla.test');
  assert.strictEqual(item.id, '3');
  assert.strictEqual(item.url, 'https://bugzilla.test/show_bug.cgi?id=3');
  assert.strictEqual(item.state, 'RESOLVED FIXED');
  assert.strictEqual(item.stateClass, 'done');
  assert.strictEqual(item.type, 'Back end');
  assert.deepStrictEqual(item.assignees, ['Developer Test']);
});

test('the transitions are the workflow\'s from the bug\'s status, each closed one with each resolution but DUPLICATE', () => {
  const fields = fixture('fields.json').fields;
  const values = fields.find((f: any) => f.name === 'bug_status').values;
  const t = transitionsOf(values, ['FIXED', 'INVALID'], 'IN_PROGRESS');
  assert.deepStrictEqual(t.map((x) => x.id), ['CONFIRMED', 'RESOLVED/FIXED', 'RESOLVED/INVALID']);
  assert.deepStrictEqual(transitionsOf(values, ['FIXED'], 'RESOLVED').map((x) => x.id), ['UNCONFIRMED', 'CONFIRMED', 'VERIFIED']);
});

test('the last editor is the newest commenter who is not the reporter', () => {
  const bug = fixture('bug-3.json').bugs[0];
  const comments = fixture('comments-3.json').bugs['3'].comments;
  assert.strictEqual(lastCommentAuthorOf(bug, comments), 'developer@example.com');
});

test('an API key has its own shape: 40 letters and digits with both cases, not a commit id', () => {
  assert.ok(KEY_RE.test(`key ${KEY} here`));
  assert.ok(!KEY_RE.test('0123456789abcdef0123456789abcdef01234567'));
  assert.ok(!KEY_RE.test(`${KEY}x`));
});

test('every call is a JSON-RPC 1.0 POST with the key in a 0600 body file, never on the command line', async () => {
  const { api, calls } = fakeApi();
  const t = bugzillaTracker(api);
  await t.list(SCOPE, { view: 'open', limit: 20 } as any);
  const c = calls.ran[0];
  assert.strictEqual(c.method, 'POST');
  assert.strictEqual(c.url, 'https://bugzilla.test/jsonrpc.cgi');
  assert.strictEqual(c.body.version, undefined);
  assert.strictEqual(c.params.api_key, KEY);
  assert.strictEqual(c.mode, 0o600);
  assert.strictEqual(c.keyOnLine, false);
});

test('the open list asks for the bugs with no resolution in the product, newest change first', async () => {
  const { api, calls } = fakeApi();
  const t = bugzillaTracker(api);
  const items = await t.list(SCOPE, { view: 'open', limit: 3 } as any);
  assert.strictEqual(calls.ran[0].params.product, 'Webship site');
  assert.strictEqual(calls.ran[0].params.resolution, '---');
  assert.strictEqual(items.length, 3);
  assert.ok(items.every((i) => i.stateClass !== 'done'));
  const times = items.map((i) => String(i.updated));
  assert.deepStrictEqual([...times].sort().reverse(), times);
});

test('mine is assigned to the account; assigned takes an email address, and a search the summary', async () => {
  const { api, calls } = fakeApi();
  const t = bugzillaTracker(api);
  await t.list(SCOPE, { view: 'mine', limit: 10 } as any);
  assert.strictEqual(calls.ran[0].params.assigned_to, 'owner@example.com');
  await t.list(SCOPE, { view: 'assigned', who: 'developer@example.com', limit: 10 } as any);
  assert.strictEqual(calls.ran[1].params.assigned_to, 'developer@example.com');
  await t.list(SCOPE, { view: 'query', text: 'upload', limit: 10 } as any);
  assert.strictEqual(calls.ran[2].params.summary, 'upload');
});

test('one bug: its description, comments after it, the account\'s own standing from its groups, others from the product', async () => {
  const { api } = fakeApi({ ...SETTINGS, login: 'owner@example.com' });
  const t = bugzillaTracker(api);
  const full = await t.get(SCOPE, '3');
  assert.match(full.body, /3 MB file/);
  assert.strictEqual(full.author.name, 'Reporter Test');
  // reporter@example.com: its groups are not shown to the owner, and it is no default assignee: unknown.
  assert.strictEqual(full.author.association, 'unknown');
  const dev = full.comments.find((c) => /larger upload limit/.test(c.body));
  assert.ok(dev);
  // developer@example.com is the components' default assignee: a member.
  assert.strictEqual(dev.author.association, 'member');
  assert.strictEqual(full.lastEditor && full.lastEditor.association, 'member');
  assert.ok(!full.comments.some((c) => /Created attachment/.test(c.body) && c.body === full.body));
});

test('an account that manages accounts reads everyone\'s groups', async () => {
  const { api } = fakeApi({ ...SETTINGS, login: 'webmaster@example.com' }, (c) => {
    if (c.rpc === 'User.get' && c.params.names[0] === 'webmaster@example.com') return { ok: true, code: 0, stdout: `${JSON.stringify({ result: { users: [{ name: 'webmaster@example.com', groups: [{ name: 'admin' }, { name: 'editusers' }] }] }, error: null })}\n200`, stderr: '' };
    if (c.rpc === 'User.get' && c.params.names[0] === 'reporter@example.com') return { ok: true, code: 0, stdout: `${JSON.stringify({ result: { users: [{ name: 'reporter@example.com', groups: [{ name: 'Webship reporters' }] }] }, error: null })}\n200`, stderr: '' };
    return undefined;
  });
  const full = await bugzillaTracker(api).get(SCOPE, '3');
  assert.strictEqual(full.author.association, 'outside');
});

test('writes: a comment, a status with its resolution, keywords, an assignee and a new bug, each through its method', async () => {
  const { api, calls } = fakeApi();
  const t = bugzillaTracker(api);
  assert.ok((await t.comment!(SCOPE, '1', 'Looked at it.')).ok);
  assert.deepStrictEqual(calls.ran.at(-1).params, { id: 1, comment: 'Looked at it.', api_key: KEY });
  assert.ok((await t.transition!(SCOPE, '1', 'RESOLVED/FIXED')).ok);
  assert.strictEqual(calls.ran.at(-1).params.status, 'RESOLVED');
  assert.strictEqual(calls.ran.at(-1).params.resolution, 'FIXED');
  assert.ok(!(await t.transition!(SCOPE, '1', 'resolved; drop')).ok);
  assert.ok((await t.labels!(SCOPE, '1', ['export'], ['login'])).ok);
  assert.deepStrictEqual(calls.ran.at(-1).params.keywords, { add: ['export'], remove: ['login'] });
  assert.ok((await t.assign!(SCOPE, '1', 'me')).ok);
  assert.strictEqual(calls.ran.at(-1).params.assigned_to, 'owner@example.com');
  const made = await t.create!(SCOPE, { title: 'A new one', body: 'What happens.' });
  assert.ok(made.ok);
  assert.strictEqual((made as any).url, 'https://bugzilla.test/show_bug.cgi?id=9');
  const create = calls.ran.at(-1).params;
  assert.strictEqual(create.product, 'Webship site');
  assert.strictEqual(create.component, 'Back end');
  assert.strictEqual(create.version, 'unspecified');
});

test('a refused key says to connect again; Bugzilla\'s own refusal is passed on', async () => {
  const { api } = fakeApi(SETTINGS, (c) => (c.rpc === 'Bug.search' ? { ok: true, code: 0, stdout: `${JSON.stringify({ result: null, error: { code: 306, message: 'The API key you specified is invalid.' } })}\n200`, stderr: '' } : undefined));
  await assert.rejects(bugzillaTracker(api).list(SCOPE, { view: 'open', limit: 5 } as any), /refused the API key.*--connect/);
  const { api: api2 } = fakeApi(SETTINGS, (c) => (c.rpc === 'Bug.add_comment' ? { ok: true, code: 0, stdout: `${JSON.stringify({ result: null, error: { code: 115, message: 'You are not permitted to edit bugs in product Webship site.' } })}\n200`, stderr: '' } : undefined));
  const r = await bugzillaTracker(api2).comment!(SCOPE, '1', 'x');
  assert.ok(!r.ok);
  assert.match(r.error, /not permitted to edit bugs/);
});

test('ready says what is missing; the products are the ones the account may file bugs in', async () => {
  assert.match(bugzillaTracker(fakeApi({ url: 'https://bugzilla.test', login: 'owner@example.com', api_key: 'CHANGE_ME' }).api).ready(), /api_key/);
  assert.match(bugzillaTracker(fakeApi({ url: 'https://bugzilla.test', api_key: KEY }).api).ready(), /login/);
  const t = bugzillaTracker(fakeApi().api);
  assert.strictEqual(t.ready(), '');
  const scopes = await t.scopes!();
  assert.deepStrictEqual(scopes.map((s) => s.id), ['Webship site']);
  assert.strictEqual(t.parseScope('Webship site')!.id, 'Webship site');
  assert.strictEqual(t.parseScope(''), null);
});

test('register adds the tracker\'s menu and tells the assistant about Bugzilla sites', () => {
  const { api, calls } = fakeApi();
  register(api);
  assert.ok(Object.keys(calls.rowMenus).length > 0);
  const said = calls.context.map((f: any) => f()).join(' ');
  assert.match(said, /Bugzilla 5\.2/);
  assert.match(said, /never in a URL/);
});
