/** Colours a Mariner diagram's text in the code the docs show. */
export const mariner = {
  name: 'mariner',
  scopeName: 'source.mariner',
  repository: {},
  patterns: [
    { name: 'comment.line.percent.mariner', match: '%%.*$' },
    { name: 'string.quoted.double.mariner', match: '"[^"]*"?' },
    { name: 'keyword.operator.link.mariner', match: '<-->|-->|---' },
    // The first word of a line that goes on to an id, as `server web`.
    { name: 'entity.name.type.mariner', match: '^\\s*[a-z][\\w-]*(?=\\s+[A-Za-z_])' },
    {
      begin: '\\[',
      end: '\\]',
      patterns: [
        { name: 'variable.parameter.mariner', match: '[\\w.-]+(?=\\s*:\\s)' },
        { name: 'constant.numeric.mariner', match: '\\b\\d+\\b' },
      ],
    },
  ],
};
