// A made-up handbook module, as https://mo.anantf.com/guide/js/content/<module>.js would serve it, for the unit and
// browser tests (env.fetchMoModule). Nothing in it is real.
export const MO_SRC = 'sample/first-topic';
export const MO_SOURCE = String.raw`// A made-up module
export default {
  id: 'sample',
  title: "Sample module",
  topics: [
    {
      id: 'first-topic', title: 'First made-up topic',
      blocks: [
        { t: 'key', items: ['First sample point', 'Second sample point'] },
        { t: 'h', text: 'Sample heading' },
        { t: 'p', text: 'Plain sample words with **bold** and a [link](https://example.com/known).' },
        { t: 'callout', kind: 'local', title: 'Sample desk', text: 'Ask at the made-up desk.' },
        { t: 'quiz', id: 'sample-quiz', items: [{ q: 'Sample question?', options: ['Yes', 'No'], answer: 0, explain: 'It\'s made up.' }] },
        { t: 'drug', id: 'sample-drug' },
        { t: 'check', id: 'sample-check', title: 'Sample checklist', items: ['One', 'Two'] },
        { t: 'p', text: 'Last sample line.' },
      ],
    },
    { id: 'second-topic', title: 'Second', blocks: [{ t: 'p', text: 'Another line.' }] },
  ],
};
`;
export const fetchMoModule = async (id) => (id === 'sample' ? MO_SOURCE : null);
