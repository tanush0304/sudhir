// Lets ESLint run from the repo root (e.g. `npx --prefix frontend eslint frontend/src`).
// The real config, and the ESLint packages, live in frontend/.
import frontend from './frontend/eslint.config.js'

export default frontend.map((config) => ({ ...config, basePath: 'frontend' }))
