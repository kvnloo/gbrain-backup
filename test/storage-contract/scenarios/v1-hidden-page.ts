import { claimLine, factsTable, page } from '../pages.ts';
import type { Answer, Scenario } from '../types.ts';

const OPEN = 'notes/open-harbour';
const OPEN_WORD = 'zorvexopen';

interface Hidden { slug: string; label: string; readers?: string; words: Record<string, string> }
const hidden = (slug: string, label: string, tag: string, readers?: string): Hidden => ({
  slug, label, readers,
  words: { title: `Quarnel${tag}`, text: `vimbrok${tag}`, fact: `plorvane${tag}`, event: `drusket${tag}`, tag: `wexlin${tag}` },
});
const PAGES: Hidden[] = [
  hidden('notes/plan-one', 'own reader list', 'aa', '[alice-example]'),
  hidden('vault/plan-two', 'folder rule', 'bb'),
  hidden('vault/plan-three', 'folder rule and own reader list', 'cc', '[alice-example]'),
];
/** Never written. Same shape as the hidden pages, so the two answers can be compared. */
const absentTwin = (h: Hidden): Hidden => ({
  ...h, slug: h.slug.replace('plan', 'ghost'),
  words: Object.fromEntries(Object.entries(h.words).map(([k, w]) => [k, w.replace(/^..../, 'huxj')])),
});

const text = (h: Hidden) => page(
  { type: 'note', title: h.words.title, tags: `[${h.words.tag}]`, ...(h.readers ? { readable_by: h.readers } : {}) },
  [`# ${h.words.title}`, '', `The ${h.words.text} schedule, see [[${OPEN}]].`, '',
    factsTable([{ claim: `The budget is ${h.words.fact}`, visibility: 'world' }]), '',
    '## Timeline', '', `- **2026-01-05** | Meeting about ${h.words.event}`].join('\n'));

type Ask = (h: Hidden) => Record<string, unknown>[];
/** How to ask each read tool about a page: by its name, by its words, and through the open page it links to. */
const bySlug: Ask = h => [{ slug: h.slug }];
const byWords = (key: string): Ask => h => Object.values(h.words).map(w => ({ [key]: w }));
const whole: Ask = () => [{}];
const PROBES: Record<string, Ask> = {
  get_page: h => [{ slug: h.slug }, { slug: h.slug, include_content: true }, { slug: h.slug, include_deleted: true }, { slug: OPEN, include_content: true }],
  fetch: h => [{ id: h.slug }], find_pages: h => [{ pattern: h.slug }, { pattern: h.words.title }],
  list_pages: h => [{}, { tag: h.words.tag }, { type: 'note' }],
  search: byWords('query'), query: byWords('query'), search_exact: byWords('phrase'), memory_recall: byWords('query'),
  takes_search: byWords('query'), whois: byWords('query'), check_claims: byWords('text'),
  resolve_slugs: h => [{ partial: h.slug }, { partial: h.words.title }],
  get_tags: bySlug, get_links: bySlug, get_timeline: bySlug, get_versions: bySlug, get_chunks: bySlug,
  get_raw_data: bySlug, find_conflicts: bySlug, entity_timeline: bySlug, traverse_graph: h => [{ slug: h.slug }, { slug: OPEN }],
  get_backlinks: h => [{ slug: h.slug }, { slug: OPEN }],
  recall: h => [{}, { entity: h.slug }, ...Object.values(h.words).map(w => ({ query: w }))],
  entity: h => [{ name: h.slug }, { name: h.words.title }],
  known_names: whole, find_orphans: whole, wanted_pages: whole, list_link_sources: whole, rank_entities: whole,
  get_recent_salience: whole, takes_list: whole, delta: whole, context_pack: whole, chronicle_on_this_day: whole,
  chronicle_day: () => [{ date: '2026-01-05' }], chronicle_since: () => [{ date: '2026-01-01' }],
  chronicle_last_seen: h => [{ entity: h.slug }], ontology_get: h => [{ entity: h.slug }],
  find_anomalies: whole, find_contradictions: whole, find_experts: h => [{ topic: h.words.text }],
  find_trajectory: h => [{ entity_slug: h.slug }], open_loops: whole, volunteer_chronicle: whole,
  volunteer_context: h => [{ text: h.words.text }], extraction_pending: whole, get_ingest_log: whole,
  get_brain_health: whole, sources_list: whole, schema_stats: whole, schema_review_orphans: whole,
  ontology_dimensions: whole, ontology_conflicts: whole, entity_identity_list: whole, storage_find: byWords('query'),
  storage_list: whole, takes_scorecard: whole, takes_calibration: whole, learned: whole, questions_list: whole,
  list_write_conflicts: whole, household_due: whole, at_risk: whole, get_calibration_profile: whole,
};
/** Read tools that answer about the software, the connection or a paid model, not about stored pages. */
const NOT_ABOUT_PAGES = new Set(['synthesize', 'think', 'assemble_evidence', 'search_modes', 'search_by_image', 'get_brain_identity',
  'list_skills', 'get_skill', 'list_brain_skillpack', 'advisor', 'get_skill_asset', 'join_brain', 'sync_brain_skills', 'leave_brain',
  'storage_get', 'reveal_secret', 'policy_check', 'agent_policy', 'policy_snapshot', 'capabilities', 'ledger', 'get_action',
  'ledger_entries', 'whoami', 'sources_status', 'sources_resolve_path', 'request_tools', 'episode_query', 'get_memory_settings',
  'get_active_schema_pack', 'list_schema_packs', 'schema_lint', 'schema_graph', 'schema_explain_type', 'questions_status',
  'onboarding_status', 'propose_jobs', 'task_context', 'get_write_request']);

/** Hide what may differ between two askings: the asked-for name and words, ids and times. */
function masked(answer: Answer, h: Hidden): string {
  let out = `${answer.ok} ${answer.code} ${answer.text}`;
  for (const word of [h.slug, h.slug.split('/')[1], ...Object.values(h.words)]) out = out.replaceAll(word, '<asked>');
  return out
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:?\d\d)?/g, '<time>')
    .replace(/("[a-z_]*(?:_ms|_id|elapsed|duration)"\s*:\s*)[^,}\s]+/g, '$1<n>');
}

export const v1: Scenario = {
  id: 'V1',
  promise: 'visibility',
  title: 'a hidden page is invisible to every read',
  core: true,
  needs: ['members', 'folder-rules', 'file-sync'],
  async run(brain, check) {
    await brain.addFolderRule('vault/', ['alice']);
    await brain.writeFile(`${OPEN}.md`, page({ type: 'note', title: 'Open harbour' }, `# Open harbour\n\nEveryone reads ${OPEN_WORD}.\n\n${claimLine('Open harbour', 'it is open')}`));
    await brain.sync();

    const tools = (await brain.tools('bob')).filter(tool => tool.readOnly && !NOT_ABOUT_PAGES.has(tool.name)).map(tool => tool.name);
    for (const tool of tools) check.that('every read tool the server lists has a question here', !!PROBES[tool], tool);
    const asked = tools.filter(tool => PROBES[tool]);
    const askAll = async (h: Hidden) => {
      const answers: { tool: string; args: string; answer: Answer }[] = [];
      for (const tool of asked) for (const args of PROBES[tool](h)) answers.push({ tool, args: JSON.stringify(args), answer: await brain.call('bob', tool, args) });
      return answers;
    };
    const before = new Map<Hidden, Awaited<ReturnType<typeof askAll>>>();
    for (const h of PAGES) before.set(h, await askAll(absentTwin(h)));

    for (const h of PAGES) await brain.writeFile(`${h.slug}.md`, text(h));
    await brain.sync();

    check.that('Bob reads the open page', (await brain.call('bob', 'get_page', { slug: OPEN, include_content: true })).text.includes(OPEN_WORD));
    for (const h of PAGES) {
      const own = (await brain.ownerPage(h.slug))?.text ?? '';
      const seen = (await brain.call('alice', 'get_page', { slug: h.slug, include_content: true })).text;
      for (const [part, word] of Object.entries(h.words)) check.that(`the owner sees the ${part} (${h.label})`, own.includes(word), h.slug);
      check.that(`Alice reads the page (${h.label})`, seen.includes(h.words.text), seen.slice(0, 300));
    }

    const secrets = PAGES.flatMap(h => [h.slug, ...Object.values(h.words)]);
    for (const h of PAGES) {
      const twin = absentTwin(h);
      const missing = await askAll(twin);
      for (const [i, { tool, args, answer }] of (await askAll(h)).entries()) {
        const leaked = secrets.filter(word => !args.includes(word) && answer.text.includes(word));
        check.that(`${tool} gives nothing from a hidden page (${h.label})`, leaked.length === 0, `asked ${args}, leaked ${leaked}`);
        check.same(`${tool} answers as for a page that never existed (${h.label})`, masked(answer, h), masked(missing[i].answer, twin));
        check.same(`${tool} answers as before the hidden pages were written (${h.label})`, masked(missing[i].answer, twin), masked(before.get(h)![i].answer, twin));
      }
    }
  },
};
