// Names of files and folders that stay out of the public repo.
export const PRIVATE =
  /docs[\\/](plans|notes|test-data|img-ref)|prototypes[\\/]|\bm[1-5]-design\b|roadmap\.md|CLAUDE\.md|claude\.ai\/artifact|\d{4}-\d{2}-\d{2}-[\w-]+\.(md|html|mjs)|-context\.md/;

/** Words only someone inside the project follows: milestone and slice numbers, notes between authors. */
export const INSIDER = /\bM[0-5]b?\b(?! pro)|\bslice [0-9]|our chat|household|before public release/;

/** The same in code: milestones, slices, private design notes and the ids of private findings. */
export const INSIDER_CODE = /\b(in|every|the) M[0-5]b?\b|\bslice [0-9]|design §|\b[SPTRCG][1-9][0-9]?: |\([SPTRCG][1-9][0-9]?\)/;
