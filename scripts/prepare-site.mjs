import { copyFile } from 'node:fs/promises';
await copyFile(new URL('../contracts/credit_split.py', import.meta.url), new URL('../docs/credit_split.py', import.meta.url));
console.log('Published source copy prepared from contracts/credit_split.py.');
