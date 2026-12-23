import type {SnapTransApi} from './contract';
const page = location.pathname.split('/').pop()?.replace('.html', '') ?? 'result';
async function start():Promise<void>{
  const {initializeTauriBridge}=await import('./tauriBridge');
  window.snaptrans=await initializeTauriBridge();
  if(page==='capture') await import('../pages/capture/capture');
  else if(page==='settings') await import('../pages/settings/settings');
  else await import('../pages/result/result');
  const {markWindowReady}=await import('./tauriBridge');
  await markWindowReady();
}
void start().catch((error:unknown)=>{const app=document.querySelector('#app');if(app)app.textContent=error instanceof Error?error.message:'页面初始化失败';});
export type {SnapTransApi};
