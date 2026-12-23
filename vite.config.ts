import {defineConfig} from 'vite';
import {resolve} from 'node:path';
export default defineConfig({root:'web',clearScreen:false,server:{port:1420,strictPort:true,host:'127.0.0.1'},build:{outDir:'../out/web',emptyOutDir:true,rollupOptions:{input:{capture:resolve('web/capture.html'),result:resolve('web/result.html'),settings:resolve('web/settings.html')}}}});
