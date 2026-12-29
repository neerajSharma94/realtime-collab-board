/** Fixed ids for the seeded demo workspace, so links to it stay valid across resets. */
export const DEMO_IDS = {
  workspace: '3f6c1a52-8d4e-4b7a-9e21-6a0d5c8b7f13',
  sandbox: '9b2e7d40-1c5f-4a86-b3d9-2e8f6a1c0d57',
  boards: {
    launch: 'e4a1c9d2-6b3f-4e8a-a5c7-1d2b3c4e5f60',
    roadmap: '7c5d2e1f-9a8b-4c3d-8e7f-0a1b2c3d4e5f',
    retro: 'b8f3a2c1-4d5e-4f60-9a7b-8c9d0e1f2a3b',
  },
} as const;

/**
 * App routes written out as copies of index.html in the demo build. GitHub
 * Pages serves `/b/<id>` from `b/<id>.html` with a 200; any other deep link
 * falls back to 404.html, which works but logs a 404 in the console.
 */
export const STATIC_ROUTES = [
  'login',
  'register',
  `w/${DEMO_IDS.workspace}`,
  `w/${DEMO_IDS.sandbox}`,
  ...Object.values(DEMO_IDS.boards).map((id) => `b/${id}`),
];
