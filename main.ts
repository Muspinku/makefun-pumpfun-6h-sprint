// main.ts — entrypoint tipis: serahkan strategi ke shim vendor.
// Shim yang memiliki stdin/stdout dan menjaga state; file ini hanya
// merangkai keduanya lalu menunggu run selesai.
import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
