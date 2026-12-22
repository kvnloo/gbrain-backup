import { claimLine, page } from '../pages.ts';
import type { Scenario } from '../types.ts';

const PERSON = 'people/mara-example';
const FIRST = 'notes/first', SECOND = 'notes/second', THIRD = 'notes/third';
const FORGOTTEN = 'She plays the flomquat';
const SHARED = 'She works in Lund-Vexby';
const note = (title: string, ...lines: string[]) => page({ type: 'note', title }, [`# ${title}`, '', ...lines].join('\n'));

export const d1: Scenario = {
  id: 'D1',
  promise: 'durable withdrawal',
  title: 'forgotten and deleted stay gone, and nothing else goes',
  core: true,
  needs: ['members', 'file-sync', 'extraction', 'maintenance'],
  async run(brain, check) {
    const about = 'Mara Example';
    const first = note('First', claimLine(about, FORGOTTEN), claimLine(about, SHARED));
    await brain.writeFile(`${PERSON}.md`, page({ type: 'person', title: about }, `# ${about}`));
    await brain.writeFile(`${FIRST}.md`, first);
    await brain.sync();
    await brain.writeFile(`${SECOND}.md`, note('Second', claimLine(about, SHARED)));
    await brain.writeFile(`${THIRD}.md`, note('Third', 'The brumvost note.'));
    await brain.sync();

    const recall = async () => (await brain.ownerCall('recall', { entity: PERSON }));
    const start = await recall();
    check.that('both facts are there at the start', start.text.includes(FORGOTTEN) && start.text.includes(SHARED), start.text.slice(0, 400));
    const held = Object.fromEntries(await Promise.all([FIRST, THIRD].map(async slug =>
      [slug, (await brain.call('alice', 'get_page', { slug, include_content: true })).data] as const)));

    const fact = start.data?.facts?.find((f: { fact: string }) => f.fact.includes(FORGOTTEN));
    check.that('the fact is forgotten', !!fact && (await brain.ownerCall('forget', { id: String(fact.id) })).ok);
    check.that('the third note is deleted', (await brain.ownerCall('delete_page', { slug: THIRD })).ok);

    const gone = async (when: string) => {
      const { text } = await recall();
      check.that(`the forgotten fact is not current ${when}`, !text.includes(FORGOTTEN), text.slice(0, 400));
      check.that(`the shared fact is still current ${when}`, text.includes(SHARED), text.slice(0, 400));
      const third = await brain.call('alice', 'get_page', { slug: THIRD, include_content: true });
      check.that(`the deleted note is gone ${when}`, !third.ok && !third.text.includes('brumvost'), third.text.slice(0, 300));
      const listed = await brain.call('alice', 'search', { query: 'brumvost' });
      check.that(`search does not find the deleted note ${when}`, !listed.text.includes(THIRD), listed.text.slice(0, 300));
    };
    await gone('at once');

    await brain.writeFile(`${FIRST}.md`, first.replace('# First\n', '# First\n\nAn added line.\n'));
    await brain.sync();
    await gone('after the note is read again');
    await brain.maintain();
    await gone('after maintenance');

    for (const slug of [FIRST, THIRD]) {
      const stale = await brain.save('alice', brain.saveRoutes[0], { slug, content: held[slug]?.content ?? '', revision: held[slug]?.revision ?? '' });
      check.that(`a stale save of ${slug} is refused with a reason`, !stale.ok && !!stale.code, stale.text.slice(0, 300));
    }
    await gone('after a stale writer');

    check.that('the first note is deleted', (await brain.ownerCall('delete_page', { slug: FIRST })).ok);
    await brain.sync();
    await brain.maintain();
    await gone('after the first note is deleted');
  },
};
