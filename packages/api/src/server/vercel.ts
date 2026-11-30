import { handlerFromEnv } from './index.ts';
import { toNodeHandler } from './node.ts';

/** The app's build, put in by `scripts/build-vercel.ts`. */
declare const __APP_VERSION__: string;

/** Entry of the Vercel function; bundled into `.vercel/output` by `scripts/build-vercel.ts`. */
const { handler } = handlerFromEnv({ ...process.env, APP_VERSION: __APP_VERSION__ });

export default toNodeHandler(handler);
