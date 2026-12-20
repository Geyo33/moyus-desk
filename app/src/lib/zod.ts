// Zod for the app: no JIT. Its fast path builds parsers with `new Function`, which the app's
// CSP (no 'unsafe-eval') blocks; even the probe for it logs a CSP violation.
import { z } from 'zod';

z.config({ jitless: true });

export { z };
