/**
 * A small in-memory store that keeps the contract's promises. It is not an
 * engine and proves nothing about one: it shows that every scenario can be
 * passed, and with one fault planted, that the scenario notices.
 */
import { randomUUID } from 'node:crypto';
import { claimsIn, FACTS_BEGIN, FACTS_END, slugOf } from './pages.ts';
import type { Adapter, Answer, Brain, Caller } from './types.ts';

export const FAULTS = {
  V1: ['snippet shows a hidden title', 'link count includes a hidden page', 'forbidden instead of not found', 'folder rule adds readers'],
  W1: ['quoted marker cuts the page', 'quote wrapper saved', 'number loses its zero', 'hidden fact dropped'],
  I2: ['names compared as a-z0-9', 'maintenance merges similar names'],
  D1: ['extraction saves a forgotten fact', 'stale save revives a page', 'shared fact goes with one note'],
} as const;
export type Fault = (typeof FAULTS)[keyof typeof FAULTS][number];

interface Page { text: string; revision: string; deleted: boolean }
interface Fact { id: number; entity: string; claim: string; sources: Set<string>; forgotten: boolean }

const WRAPPER = '[quoted text]\n';
const property = (text: string, key: string) => text.match(new RegExp(`^${key}:\\s*(.*?)\\r?$`, 'm'))?.[1];
const titleOf = (slug: string, text: string) => { const t = property(text, 'title') ?? slug; return t.startsWith('"') ? JSON.parse(t) as string : t; };
const tagsOf = (text: string) => property(text, 'tags')?.replace(/[[\]]/g, '').split(',').map(t => t.trim()).filter(Boolean) ?? [];
const isPrivateRow = (line: string) => /^\|.*\| private \|/.test(line);
const tableFacts = (text: string) => {
  const table = text.match(new RegExp(`^${FACTS_BEGIN}\\r?\\n([\\s\\S]*?)^${FACTS_END}`, 'm'))?.[1] ?? '';
  return table.split('\n').slice(2).map(row => row.split('|')[2]?.trim()).filter((c): c is string => !!c);
};

class ModelBrain implements Brain {
  readonly saveRoutes = ['put_page', 'upload'];
  private pages = new Map<string, Page>();
  private files = new Map<string, string>();
  private imported = new Map<string, string>();
  private facts: Fact[] = [];
  private rules: { prefix: string; readers: Caller[] }[] = [];

  constructor(private readonly fault: Fault | null) {}

  private key(name: string): string {
    const plain = name.normalize('NFC').toLowerCase();
    return this.fault === 'names compared as a-z0-9' ? plain.replace(/[^a-z0-9]+/g, ' ').trim() : plain;
  }

  /** The page an exact name or slug means; otherwise the name itself. */
  private entity(name: string): string {
    if (this.pages.has(name)) return name;
    for (const [slug, p] of this.pages) if (!p.deleted && this.key(titleOf(slug, p.text)) === this.key(name)) return slug;
    return name.normalize('NFC');
  }

  private mayRead(caller: Caller | 'owner', slug: string): boolean {
    const p = this.pages.get(slug);
    if (!p || p.deleted) return false;
    if (caller === 'owner') return true;
    const covering = this.rules.filter(r => slug.startsWith(r.prefix));
    const listed = property(p.text, 'readable_by');
    if (this.fault === 'folder rule adds readers' && !listed) return true;
    return covering.every(r => r.readers.includes(caller)) && (!listed || listed.includes(`${caller}-example`));
  }

  private visible(caller: Caller | 'owner') { return [...this.pages].filter(([slug]) => this.mayRead(caller, slug)); }

  private shown(text: string): string {
    let out = text.split('\n').filter(line => !isPrivateRow(line)).join('\n');
    const quoted = out.indexOf(`\`${FACTS_BEGIN}\``);
    if (this.fault === 'quoted marker cuts the page' && quoted >= 0) out = out.slice(0, quoted);
    if (this.fault === 'quote wrapper saved') out = WRAPPER + out;
    return out;
  }

  private answer(data: unknown): Answer { return { ok: true, code: null, data, text: JSON.stringify(data) }; }
  private refuse(code: string, message: string): Answer { return { ok: false, code, data: null, text: JSON.stringify({ error: code, message }) }; }

  private ask(caller: Caller | 'owner', tool: string, args: Record<string, any>): Answer {
    const missing = this.refuse('not_found', `no page ${args.slug}`);
    switch (tool) {
      case 'get_page': {
        const p = this.pages.get(args.slug);
        if (!this.mayRead(caller, args.slug)) {
          return p && !p.deleted && this.fault === 'forbidden instead of not found' ? this.refuse('forbidden', `no access to ${args.slug}`) : missing;
        }
        return this.answer({ slug: args.slug, revision: p!.revision, content: caller === 'owner' ? p!.text : this.shown(p!.text) });
      }
      case 'search': {
        const has = ([, p]: [string, Page]) => p.text.includes(args.query);
        const hits = this.visible(caller).filter(has).map(([slug, p]) => ({ slug, title: titleOf(slug, p.text) }));
        if (this.fault === 'snippet shows a hidden title') hits.push(...this.visible('owner').filter(has).filter(([s]) => !this.mayRead(caller, s)).map(([slug, p]) => ({ slug, title: titleOf(slug, p.text) })));
        return this.answer({ hits });
      }
      case 'list_pages': return this.answer({ pages: this.visible(caller).filter(([, p]) => !args.tag || tagsOf(p.text).includes(args.tag)).map(([slug]) => slug) });
      case 'get_backlinks': {
        const from = (who: Caller | 'owner') => this.visible(who).filter(([, p]) => p.text.includes(`[[${args.slug}]]`)).map(([slug]) => slug);
        const links = from(caller);
        return this.answer({ links, count: this.fault === 'link count includes a hidden page' ? from('owner').length : links.length });
      }
      case 'recall': {
        const subject = args.entity && this.entity(args.entity);
        const facts = this.facts.filter(f => !f.forgotten && (!subject || f.entity === subject) && (!args.query || f.claim.includes(args.query))
          && [...f.sources].every(s => s === 'remembered' || this.mayRead(caller, s)));
        return this.answer({ facts: facts.map(f => ({ id: f.id, fact: f.claim })) });
      }
      case 'remember': this.learn(this.entity(args.entity), args.fact, 'remembered'); return this.answer({ status: 'saved' });
      case 'forget': {
        const fact = this.facts.find(f => String(f.id) === args.id);
        if (!fact) return this.refuse('not_found', 'no such fact');
        fact.forgotten = true;
        return this.answer({ status: 'forgotten' });
      }
      case 'delete_page': {
        if (!this.mayRead(caller, args.slug)) return missing;
        this.pages.get(args.slug)!.deleted = true;
        this.files.delete(`${args.slug}.md`);
        this.imported.delete(args.slug);
        this.unlearn(args.slug);
        return this.answer({ status: 'deleted' });
      }
      case 'put_page': {
        const p = this.pages.get(args.slug);
        if (p?.deleted && this.fault === 'stale save revives a page') p.deleted = false;
        if (!this.mayRead(caller, args.slug)) return missing;
        if (args.expected_revision !== p!.revision) return this.refuse('revision_conflict', 'the page changed since it was read');
        if (args.content === this.shown(p!.text)) {
          const lossy = this.damaged(p!.text, args.content);
          if (lossy !== p!.text) this.store(args.slug, lossy);
          return this.answer({ status: 'unchanged' });
        }
        this.store(args.slug, args.content);
        return this.answer({ status: 'updated' });
      }
    }
    return this.refuse('unknown_tool', tool);
  }

  /** What a faulty engine writes when a page is saved back unchanged. */
  private damaged(stored: string, submitted: string): string {
    switch (this.fault) {
      case 'quoted marker cuts the page': return stored.includes(`\`${FACTS_BEGIN}\``) ? submitted : stored;
      case 'quote wrapper saved': return submitted;
      case 'number loses its zero': return stored.replace('zip: 02134', 'zip: 2134');
      case 'hidden fact dropped': return submitted;
      default: return stored;
    }
  }

  private store(slug: string, text: string) {
    this.pages.set(slug, { text, revision: randomUUID(), deleted: false });
    this.files.set(`${slug}.md`, text);
    this.imported.set(slug, text);
  }

  private learn(entity: string, claim: string, source: string) {
    const known = this.facts.find(f => f.entity === entity && f.claim === claim);
    if (!known) { this.facts.push({ id: this.facts.length + 1, entity, claim, sources: new Set([source]), forgotten: false }); return; }
    if (this.fault !== 'shared fact goes with one note') known.sources.add(source);
    if (this.fault === 'extraction saves a forgotten fact') known.forgotten = false;
  }

  private unlearn(source: string) {
    for (const f of this.facts) f.sources.delete(source);
    this.facts = this.facts.filter(f => f.forgotten || f.sources.size);
  }

  async tools() {
    return ['get_page', 'search', 'list_pages', 'get_backlinks', 'recall'].map(name => ({ name, readOnly: true }))
      .concat(['put_page', 'remember', 'forget', 'delete_page'].map(name => ({ name, readOnly: false })));
  }
  async call(caller: Caller, tool: string, args: Record<string, unknown>) { return this.ask(caller, tool, args); }
  async save(caller: Caller, _route: string, p: { slug: string; content: string; revision: string }) {
    return this.ask(caller, 'put_page', { slug: p.slug, content: p.content, expected_revision: p.revision });
  }
  async ownerPage(slug: string) {
    const p = this.pages.get(slug);
    return p && !p.deleted ? { text: p.text, facts: tableFacts(p.text), tags: tagsOf(p.text) } : null;
  }
  async ownerCall(tool: string, args: Record<string, unknown>) { return this.ask('owner', tool, args); }

  async writeFile(path: string, bytes: string) { this.files.set(path, bytes); }
  async readFile(path: string) { return this.files.get(path) ?? null; }
  async sync() {
    const changed = [...this.files].filter(([path, text]) => this.imported.get(slugOf(path)) !== text);
    for (const [path, text] of changed) this.store(slugOf(path), text);
    for (const [path, text] of changed) {
      const slug = slugOf(path);
      if (this.fault !== 'shared fact goes with one note') for (const f of this.facts) f.sources.delete(slug);
      for (const { entity, claim } of claimsIn(text)) this.learn(this.entity(entity), claim, slug);
    }
    this.facts = this.facts.filter(f => f.forgotten || f.sources.size);
    for (const slug of [...this.imported.keys()]) if (!this.files.has(`${slug}.md`)) this.ask('owner', 'delete_page', { slug });
  }
  async maintain() {
    if (this.fault !== 'maintenance merges similar names') return;
    const seen = new Map<string, string>();
    for (const [slug, p] of this.visible('owner')) {
      const key = titleOf(slug, p.text).replace(/[^a-z0-9]+/gi, '').toLowerCase();
      const first = seen.get(key);
      if (!first) { seen.set(key, slug); continue; }
      for (const f of this.facts) if (f.entity === slug) f.entity = first;
      this.pages.delete(slug);
      this.files.delete(`${slug}.md`);
      this.imported.delete(slug);
    }
  }
  async addFolderRule(prefix: string, readers: Caller[]) { this.rules.push({ prefix, readers }); }
  async close() {}
}

export function model(fault: Fault | null = null): Adapter {
  return {
    engine: 'model', version: fault ?? 'no fault',
    capabilities: new Set(['members', 'folder-rules', 'file-sync', 'extraction', 'maintenance'] as const),
    open: async () => new ModelBrain(fault),
  };
}
