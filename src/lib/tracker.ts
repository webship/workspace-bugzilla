/**
 * Bugzilla, as a provider of the tracker family (@webship.co/workspace-tracker): the bugs of a Bugzilla product, over
 * its JSON-RPC API (jsonrpc.cgi, JSON-RPC 1.0) as a person, with that person's API key in the request's body, POSTed
 * from a file only this user reads: never on a command line, never in a URL, so never in the site's access log
 * (Bugzilla 5.2 takes no API key in a header, and its REST API reads a GET's key from the URL). The builder's tool makes
 * the key with Bugzilla's own code (--connect <login>); on your own Bugzilla, Preferences → API Keys.
 *
 * A scope is a product, by its name ("Webship site"); an item is a bug, by its number.
 *
 * Reads: the open bugs of the product (no resolution), mine (assigned to the account), assigned to someone, and a
 * search in the summary; one bug with its comments. A bug's state is its status and resolution (UNCONFIRMED,
 * CONFIRMED, IN_PROGRESS, RESOLVED FIXED, VERIFIED FIXED by default); its component is its type and its keywords its
 * labels.
 *
 * Each author's standing comes from their groups where the account may read them (its own, or anyone's for an account
 * that manages accounts): an administrator is an owner, editbugs a member, canconfirm a contributor, anyone else
 * outside. Bugzilla shows nobody else another account's groups: then a default assignee of one of the product's
 * components is a member, and anyone else unknown, so the base keeps their bugs analyze-only unless a person confirms by
 * name. The last editor is the author of the bug's newest comment who is not its reporter.
 *
 * Writes, which the base offers only with writes on, each after a person's click: a comment, a status (with a
 * resolution for a closed one) the workflow allows, keywords as labels, an assignee, and a new bug. Bugzilla is not a
 * forge: the pull request of the work is opened from the project's forge menu. A Bugzilla API key is 40 letters and
 * digits; the base refuses that shape (with both cases in it), and the provider's own key, in whatever is about to be
 * posted.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import type { PluginApi } from '@webship.co/workspace-plugin-api';
import type { Person, TrackerItem, TrackerItemFull, TrackerProvider, TrackerScope, WriteResult } from '@webship.co/workspace-tracker';

/** A product's name, as a scope. */
const NAME_RE = /^[^\u0000-\u001f\u007f]{1,64}$/;
/** What a Bugzilla API key looks like: 40 letters and digits, with small and capital letters (not a commit's hex). */
export const KEY_RE = /(?<![A-Za-z0-9])(?=[A-Za-z0-9]{0,39}[A-Z])(?=[A-Za-z0-9]{0,39}[a-z])[A-Za-z0-9]{40}(?![A-Za-z0-9])/;
/** How long the account, the people and the statuses are kept before they are asked again. */
const KEEP_MS = 5 * 60 * 1000;

const configured = (v: unknown) => { const s = String(v == null ? '' : v).trim(); return s && s !== 'CHANGE_ME' ? s : ''; };

/** A person's standing from their groups (names), when the groups can be read. */
export function standingOfGroups(groups: string[]): Person['association'] {
  if (groups.includes('admin')) return 'owner';
  if (groups.includes('editbugs')) return 'member';
  if (groups.includes('canconfirm')) return 'contributor';
  return 'outside';
}

/** How a bug's status reads: resolved or verified (a resolution) is done; new or confirmed is open; the rest work going on. */
export function stateClassOf(bug: { status?: string; resolution?: string; is_open?: boolean } | undefined): TrackerItem['stateClass'] {
  if (!bug || !bug.status) return undefined;
  if (bug.resolution || bug.is_open === false) return 'done';
  return /^(UNCONFIRMED|CONFIRMED|NEW|REOPENED)$/.test(bug.status) ? 'open' : 'doing';
}

/** A bug's state as Bugzilla writes it: its status, and its resolution when it has one. */
export const stateOf = (bug: any) => [String(bug && bug.status || ''), String(bug && bug.resolution || '')].filter(Boolean).join(' ');

/** A bug of the API, as the base reads an item. */
export function itemOf(bug: any, base: string): TrackerItem {
  const who = bug.assigned_to_detail ? String(bug.assigned_to_detail.real_name || bug.assigned_to_detail.name || '') : String(bug.assigned_to || '');
  return {
    id: String(bug.id),
    title: String(bug.summary || ''),
    url: `${base}/show_bug.cgi?id=${bug.id}`,
    state: stateOf(bug),
    stateClass: stateClassOf(bug),
    type: bug.component ? String(bug.component) : undefined,
    assignees: who && !/^nobody@/i.test(who) ? [who] : [],
    labels: Array.isArray(bug.keywords) ? bug.keywords.map(String) : [],
    updated: bug.last_change_time || undefined,
  };
}

/** What a JSON-RPC answer of Bugzilla says went wrong, in one line. */
export function saidOf(data: any): string {
  const e = data && data.error;
  if (!e) return '';
  return [e.code != null ? String(e.code) : '', typeof e.message === 'string' ? e.message : ''].filter(Boolean).join(': ').slice(0, 300);
}

/** The newest comment of a bug that is not its reporter's: who last worked on it, as far as its comments say. */
export function lastCommentAuthorOf(bug: any, comments: any[]): string | null {
  const reporter = String(bug && bug.creator || '');
  const newest = (comments || []).slice(1).sort((a, b) => Number(b.id || 0) - Number(a.id || 0))
    .find((c) => c && c.creator && String(c.creator) !== reporter);
  return newest ? String(newest.creator) : null;
}

/** The statuses a bug may go to from its status (Bug.fields' bug_status values), each closed one with each resolution. */
export function transitionsOf(statusValues: any[], resolutions: string[], from: string): { id: string; name: string }[] {
  const now = (statusValues || []).find((v) => v && v.name === from);
  const open = new Map((statusValues || []).filter((v) => v && v.name).map((v) => [String(v.name), v.is_open !== false]));
  const out: { id: string; name: string }[] = [];
  for (const to of (now && now.can_change_to) || []) {
    const name = String(to.name || '');
    if (!name || name === from) continue;
    if (open.get(name) === false && !(open.get(from) === false)) {
      for (const r of resolutions) out.push({ id: `${name}/${r}`, name: `${name} ${r}` });
    } else out.push({ id: name, name });
  }
  return out;
}

export function bugzillaTracker(api: PluginApi): TrackerProvider {
  const lib = api.lib;
  const settings = () => api.settings.read() || {};
  const base = () => configured(settings().url).replace(/\/+$/, '');
  const login = () => configured(settings().login);
  const key = () => configured(settings().api_key);

  /** One call of JSON-RPC: the key in the request's body, in a file only this user reads, removed after. */
  async function rpc(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-bugzilla-'));
    try {
      const b = path.join(dir, 'body.json');
      fs.writeFileSync(b, JSON.stringify({ method, params: [{ ...params, api_key: key() }], id: 1 }), { mode: 0o600 });
      const args = ['-sS', '-m', '30', '-X', 'POST', '-w', '\n%{http_code}', '-H', 'Content-Type: application/json', '-H', 'Accept: application/json', '--data-binary', `@${b}`, `${base()}/jsonrpc.cgi`];
      const r = await lib.run('curl', args, process.env.HOME || '/', { timeoutMs: 40 * 1000, env: process.env });
      const out = String(r.stdout || '');
      const at = out.lastIndexOf('\n');
      const status = Number(out.slice(at + 1)) || 0;
      if (!status) throw new Error(lib.cliError(String(r.stderr || 'curl did not answer')));
      let data: any = null;
      try { data = JSON.parse(at >= 0 ? out.slice(0, at) : out); } catch (_) { data = null; }
      if (status < 200 || status >= 300 || data === null) throw new Error(`Bugzilla answered ${status} to ${method}`);
      if (data.error) {
        // 306: the API key is not valid (wrong, revoked); 410: login required.
        if (data.error.code === 306 || data.error.code === 410) throw new Error(`Bugzilla refused the API key (${saidOf(data)}): connect again with the site's tool (--connect <login>)`);
        throw new Error(`Bugzilla refused ${method}: ${saidOf(data)}`);
      }
      return data.result;
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  async function write(method: string, params: Record<string, unknown>, url: string): Promise<WriteResult & { data?: any }> {
    try { const data = await rpc(method, params); return { ok: true, error: '', url, data }; } catch (e) { return { ok: false, error: String((e as Error).message || e) }; }
  }

  // What is kept for five minutes: the account's own groups, the people seen, a product's components, the statuses.
  const kept = new Map<string, { at: number; value: unknown }>();
  async function keep<T>(what: string, make: () => Promise<T>): Promise<T> {
    const k = `${base()}\n${login()}\n${key().slice(0, 6)}:${what}`;
    const hit = kept.get(k);
    if (hit && Date.now() - hit.at < KEEP_MS) return hit.value as T;
    const value = await make();
    kept.set(k, { at: Date.now(), value });
    return value;
  }

  const groupsOf = (u: any): string[] => (Array.isArray(u && u.groups) ? u.groups.map((g: any) => String(g.name || '')) : []);
  /** The account's own groups: whether it may read anyone's (editusers, admin). */
  const mine = () => keep('me', async () => {
    const d = await rpc('User.get', { names: [login()], include_fields: ['name', 'real_name', 'groups'] });
    const u = ((d && d.users) || [])[0] || {};
    return { name: String(u.real_name || u.name || login()), groups: groupsOf(u) };
  });
  const defaultAssignees = (scope: TrackerScope) => keep(`assignees:${scope.id}`, async () => {
    const d = await rpc('Product.get', { names: [scope.id], include_fields: ['components.name', 'components.default_assigned_to', 'components.default_qa_contact', 'components.is_active', 'versions.name', 'versions.is_active'] });
    const p = ((d && d.products) || [])[0] || {};
    const set = new Set<string>();
    for (const c of p.components || []) for (const who of [c.default_assigned_to, c.default_qa_contact]) if (who) set.add(String(who).toLowerCase());
    return {
      people: [...set],
      components: ((p.components || []) as any[]).filter((c) => c.is_active !== false).map((c) => String(c.name)),
      versions: ((p.versions || []) as any[]).filter((v) => v.is_active !== false).map((v) => String(v.name)),
    };
  });

  async function personOf(scope: TrackerScope, who: string, detail?: any): Promise<Person> {
    const loginOf = String(who || '');
    const name = String((detail && (detail.real_name || detail.name)) || loginOf || 'unknown');
    if (!loginOf) return { name, association: 'unknown' };
    try {
      const me = await mine();
      const all = me.groups.includes('editusers') || me.groups.includes('admin');
      if (loginOf.toLowerCase() === login().toLowerCase()) return { name, association: standingOfGroups(me.groups) };
      if (all) {
        const groups = await keep(`groups:${loginOf}`, async () => {
          const d = await rpc('User.get', { names: [loginOf], include_fields: ['name', 'groups'] });
          return groupsOf(((d && d.users) || [])[0]);
        });
        return { name, association: standingOfGroups(groups) };
      }
      const product = await defaultAssignees(scope);
      return { name, association: product.people.includes(loginOf.toLowerCase()) ? 'member' : 'unknown' };
    } catch (_) { return { name, association: 'unknown' }; }
  }

  /** Someone who can be assigned: "me", an email address, or a name Bugzilla matches to one account only. */
  async function assigneeOf(who: string): Promise<string> {
    const w = who.trim();
    if (!w || w.toLowerCase() === 'me') return login();
    if (/^[^@\s]+@[^@\s]+$/.test(w)) return w;
    const d = await rpc('User.get', { match: [w], include_fields: ['name'] });
    const found: any[] = (d && d.users) || [];
    if (found.length === 1) return String(found[0].name);
    throw new Error(found.length ? `${who} matches ${found.length} accounts: give the email address` : `${who} is no account of the site`);
  }

  const statuses = () => keep('statuses', async () => {
    const d = await rpc('Bug.fields', { names: ['bug_status', 'resolution'] });
    const fields: any[] = (d && d.fields) || [];
    const status = fields.find((f) => f.name === 'bug_status');
    const resolution = fields.find((f) => f.name === 'resolution');
    return {
      values: ((status && status.values) || []) as any[],
      resolutions: (((resolution && resolution.values) || []) as any[]).map((v) => String(v.name || '')).filter((n) => n && n !== 'DUPLICATE'),
    };
  });

  const bugUrl = (id: string) => `${base()}/show_bug.cgi?id=${id}`;
  const LIST_FIELDS = ['id', 'summary', 'status', 'resolution', 'is_open', 'component', 'keywords', 'assigned_to', 'last_change_time'];

  return {
    id: api.name,
    title: 'Bugzilla',
    label: 'BUGZILLA',
    noun: { one: 'bug', many: 'bugs' },
    capabilities: {
      views: ['open', 'mine', 'assigned', 'query'],
      comment: true, worklog: false, transition: true, labels: true, assign: true, create: true,
      request: 'none',
    },
    idPattern: /^[1-9][0-9]{0,9}$/,
    tokenVariables: ['BUGZILLA_API_KEY'],
    tokenShapes: [['a Bugzilla API key', KEY_RE]],
    secret: () => key(),
    ready: () => (!base() ? `no Bugzilla address in ${api.settings.file} (url)` : !login() ? `no login in ${api.settings.file} (login)` : !key() ? `no API key in ${api.settings.file} (api_key)` : ''),
    // A workspace project has no Bugzilla product of its own: it remembers one, or the default is used.
    scopeOf: () => null,
    parseScope: (text) => {
      const t = String(text || '').trim();
      return NAME_RE.test(t) && base() ? { id: t, name: t, web: `${base()}/buglist.cgi?product=${encodeURIComponent(t)}&resolution=---` } : null;
    },
    urlOf: (_s, id) => bugUrl(id),
    account: async () => { try { await mine(); return login(); } catch (_) { return ''; } },
    scopes: async () => {
      const ids = await rpc('Product.get_enterable_products', {});
      const d = await rpc('Product.get', { ids: (ids && ids.ids) || [], include_fields: ['name'] });
      return ((d && d.products) || []).map((p: any) => String(p.name)).filter((n: string) => NAME_RE.test(n))
        .map((n: string) => ({ id: n, name: n, web: `${base()}/buglist.cgi?product=${encodeURIComponent(n)}&resolution=---` }));
    },
    list: async (scope, q) => {
      const p: Record<string, unknown> = { product: scope.id, resolution: '---', include_fields: LIST_FIELDS };
      if (q.view === 'mine') p.assigned_to = login();
      if (q.view === 'assigned') { if (!q.who) return []; p.assigned_to = await assigneeOf(q.who); }
      if (q.view === 'query') p.summary = String(q.text || '');
      const d = await rpc('Bug.search', p);
      const bugs: any[] = ((d && d.bugs) || []).slice().sort((a: any, b: any) => String(b.last_change_time || '').localeCompare(String(a.last_change_time || '')));
      return bugs.slice(0, Math.max(1, Math.min(q.limit, 100))).map((b) => itemOf(b, base()));
    },
    get: async (scope, id) => {
      const d = await rpc('Bug.get', { ids: [Number(id)] });
      const bug = ((d && d.bugs) || [])[0] || {};
      const c = await rpc('Bug.comments', { ids: [Number(id)] });
      const list: any[] = (c && c.bugs && c.bugs[String(id)] && c.bugs[String(id)].comments) || [];
      const author = await personOf(scope, String(bug.creator || ''), bug.creator_detail);
      const last = lastCommentAuthorOf(bug, list);
      const lastEditor = last ? await personOf(scope, last) : undefined;
      const comments = [];
      for (const x of list.slice(1)) {
        const body = String(x.text || '').trim();
        if (!body || x.is_private) continue;
        comments.push({ author: await personOf(scope, String(x.creator || '')), body, at: String(x.creation_time || x.time || '') });
      }
      const full: TrackerItemFull = { ...itemOf(bug, base()), body: String((list[0] && list[0].text) || ''), author, ...(lastEditor ? { lastEditor } : {}), comments };
      return full;
    },
    comment: async (_scope, id, markdown) => write('Bug.add_comment', { id: Number(id), comment: markdown }, bugUrl(id)),
    transitions: async (_scope, id) => {
      const d = await rpc('Bug.get', { ids: [Number(id)], include_fields: ['status'] });
      const from = String((((d && d.bugs) || [])[0] || {}).status || '');
      const s = await statuses();
      return transitionsOf(s.values, s.resolutions, from);
    },
    transition: async (_scope, id, to) => {
      const m = /^([A-Z_]{2,40})(?:\/([A-Z_]{2,40}))?$/.exec(String(to || ''));
      if (!m) return { ok: false, error: `not a status: ${to}` };
      return write('Bug.update', { ids: [Number(id)], status: m[1], ...(m[2] ? { resolution: m[2] } : {}) }, bugUrl(id));
    },
    labels: async (_scope, id, add, remove) => write('Bug.update', { ids: [Number(id)], keywords: { add, remove } }, bugUrl(id)),
    assign: async (_scope, id, whom) => {
      let who = '';
      try { who = await assigneeOf(whom); } catch (e) { return { ok: false, error: String((e as Error).message || e) }; }
      return write('Bug.update', { ids: [Number(id)], assigned_to: who }, bugUrl(id));
    },
    create: async (scope, item) => {
      let component = '';
      let version = 'unspecified';
      try { const p = await defaultAssignees(scope); component = p.components[0] || ''; version = p.versions.includes('unspecified') ? 'unspecified' : (p.versions[0] || version); } catch (_) { component = ''; }
      if (!component) return { ok: false, error: `${scope.name} has no component a bug can be filed in` };
      const r = await write('Bug.create', { product: scope.id, component, version, summary: item.title, description: item.body, op_sys: 'All', platform: 'All' }, '');
      const nid = String(r.data && r.data.id);
      return r.ok ? { ok: true, error: '', id: nid, url: bugUrl(nid) } : r;
    },
  };
}
