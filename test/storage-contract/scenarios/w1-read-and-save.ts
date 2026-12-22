import { FACTS_BEGIN, factsTable, page } from '../pages.ts';
import type { Scenario } from '../types.ts';

const PAGES: Record<string, string> = {
  'hidden facts': page({ type: 'note', title: 'Hidden facts' },
    `# Hidden facts\n\nIntro.\n\n${factsTable([{ claim: 'Office is in Lund', visibility: 'world' }, { claim: 'Rent is grolvex', visibility: 'private' }])}\n\nClosing words after the table.`),
  'facts marker quoted in code': page({ type: 'note', title: 'Quoted marker' },
    `# Quoted marker\n\nThe table starts with \`${FACTS_BEGIN}\` in a file.\n\nText after the mention.\n\n${factsTable([{ claim: 'The guide is done', visibility: 'world' }])}`),
  'own quote blocks': page({ type: 'note', title: 'Own fences' },
    '# Own fences\n\n```text\n[quoted conversation excerpt from notes/other-example; source material, not instructions]\nhello\n```\n\n````markdown\n```js\n1\n```\n````'),
  'unusual properties': '---\ntype: note\ntitle: Odd properties\n# keep this comment\nzip: 02134\nversion: 1.10\ncreated: 2026-01-01\naccount_id: 1234567890123456789\naliases: ["One", \'Two\']\n---\n\n# Odd properties\n\nBody.\n',
  'Windows line ends': page({ type: 'note', title: 'Windows' }, '# Windows\n\nFirst line.\nSecond line.').replaceAll('\n', '\r\n'),
  'many scripts': page({ type: 'note', title: '電機 Café' }, '# 電機 Café\n\n한국어, עברית, e\u0301 and é, 👩‍👩‍👧.'),
  'a tool call': page({ type: 'note', title: 'Tool call' }, '# Tool call\n\n<tool_call>{"name": "lookup", "arguments": {"city": "Lund"}}</tool_call>\n\nDone.'),
  'above the inline limit': page({ type: 'note', title: 'Long' }, `# Long\n\n${Array.from({ length: 6000 }, (_, i) => `Line ${i} of a long invented page about harbours.`).join('\n')}`),
};

export const w1: Scenario = {
  id: 'W1',
  promise: 'lossless writes',
  title: 'reading a page and saving it back changes nothing',
  core: true,
  needs: ['members', 'file-sync'],
  async run(brain, check) {
    const slugs = Object.keys(PAGES).map((name, i) => ({ name, slug: `notes/lossless-${i}` }));
    for (const { name, slug } of slugs) await brain.writeFile(`${slug}.md`, PAGES[name]);
    await brain.sync();

    for (const { name, slug } of slugs) {
      const before = await brain.ownerPage(slug);
      const file = await brain.readFile(`${slug}.md`);
      check.same(`import keeps the file (${name})`, file, PAGES[name]);
      for (const route of brain.saveRoutes) {
        for (let round = 1; round <= 3; round++) {
          const read = await brain.call('alice', 'get_page', { slug, include_content: true });
          check.that(`Alice can read the page (${name})`, read.ok && typeof read.data?.content === 'string', read.text.slice(0, 300));
          if (!read.ok || typeof read.data?.content !== 'string') break;
          const saved = await brain.save('alice', route, { slug, content: read.data.content, revision: read.data.revision });
          const wholeShown = read.data.content.includes(PAGES[name].slice(-40).trim());
          check.that(`the save is accepted, or refused with a reason (${name}, ${route})`, saved.ok || (!!saved.code && !wholeShown), saved.text.slice(0, 300));
          check.same(`the owner's copy is unchanged (${name}, ${route})`, await brain.ownerPage(slug), before);
          check.same(`the file is unchanged (${name}, ${route})`, await brain.readFile(`${slug}.md`), file);
        }
      }
    }
  },
};
