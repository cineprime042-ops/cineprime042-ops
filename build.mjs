import {access} from 'node:fs/promises';
await access('netlify/edge-functions/app.js');
await access('public/index.html');
console.log('DRAMAVERSE PLAY: arquivos verificados.');
