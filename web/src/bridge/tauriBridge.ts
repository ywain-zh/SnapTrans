import {invoke} from '@tauri-apps/api/core';
import {listen,type UnlistenFn} from '@tauri-apps/api/event';
import type {SnapTransApi} from './contract';
import type {AppConfig,CaptureRect,CaptureResetPayload,ResultWindowState} from '../shared/types';
type Bootstrap={instanceId:string;state:ResultWindowState;reset?:CaptureResetPayload};
let bootstrap:Bootstrap;
const listeners=new Map<string,Set<(value:unknown)=>void>>();
const cache=new Map<string,unknown>();
const unlisten:UnlistenFn[]=[];
let revision=-1;
function stateForUi(state:ResultWindowState):ResultWindowState {
  const reset=cache.get('capture:reset') as CaptureResetPayload|undefined;
  if(!reset?.physicalBounds||!state.rect)return state;
  const sx=reset.displayBounds.width/reset.physicalBounds.width,sy=reset.displayBounds.height/reset.physicalBounds.height;
  return {...state,rect:{x:reset.displayBounds.x+(state.rect.x-reset.physicalBounds.x)*sx,y:reset.displayBounds.y+(state.rect.y-reset.physicalBounds.y)*sy,width:state.rect.width*sx,height:state.rect.height*sy}};
}
function subscribe<T>(event:string,callback:(value:T)=>void):()=>void {const set=listeners.get(event)??new Set();listeners.set(event,set);const wrapped=(value:unknown)=>callback(value as T);set.add(wrapped);if(cache.has(event))queueMicrotask(()=>{if(set.has(wrapped))wrapped(cache.get(event));});return()=>set.delete(wrapped);}
function broadcast(event:string,payload:unknown):void {cache.set(event,payload);listeners.get(event)?.forEach(fn=>fn(payload));}
const fire=(command:string,args:Record<string,unknown>={})=>{void invoke(command,args).catch((error:unknown)=>{const message=typeof error==='object'&&error!==null&&'message' in error?String(error.message):'桌面操作失败，请重试';const previous=cache.get('result:state') as ResultWindowState|undefined;if(previous){const failed={...previous,status:'ocr-error' as const,message};broadcast('capture:state',failed);broadcast('result:state',failed);}});};
export async function initializeTauriBridge():Promise<SnapTransApi>{
  for(const event of ['capture:reset','desktop:state','translation:services-changed','ocr:usage-changed','settings:doubao-state','settings:check-update']) {unlisten.push(await listen(event,e=>{if(event==='desktop:state'){const s=e.payload as ResultWindowState;if((s.revision??0)<=revision)return;revision=s.revision??0;const ui=stateForUi(s);broadcast('capture:state',ui);broadcast('result:state',ui);}else if(event==='settings:check-update'){listeners.get(event)?.forEach(fn=>fn(undefined));}else broadcast(event,e.payload);}));}
  bootstrap=await invoke<Bootstrap>('window_bootstrap');
  if(bootstrap.reset)broadcast('capture:reset',bootstrap.reset);
  if((bootstrap.state.revision??0)>revision){revision=bootstrap.state.revision??0;broadcast('result:state',stateForUi(bootstrap.state));if(bootstrap.state.status!=='idle')broadcast('capture:state',stateForUi(bootstrap.state));}
  window.addEventListener('pagehide',()=>{unlisten.splice(0).forEach(fn=>fn());listeners.clear();},{once:true});
  const copy=(text:string)=>invoke<Awaited<ReturnType<SnapTransApi['result']['copy']>>>('copy_text',{text});
  const getOcrOptions:SnapTransApi['result']['getOcrOptions']=()=>invoke('ocr_options');
  const saveOcrOptions:SnapTransApi['result']['saveOcrOptions']=options=>invoke('save_ocr_options',{options});
  const retryTranslate=(engine:string)=>fire('retry_translate',{engine});
  const test=(config:AppConfig,provider:string|null)=>invoke<Awaited<ReturnType<SnapTransApi['settings']['testOcr']>>>('test_ocr',{config,provider});
  const testService=(config:AppConfig,id:string)=>invoke<Awaited<ReturnType<SnapTransApi['settings']['testService']>>>('test_service',{config,id});
  const models=(config:AppConfig,id:string)=>invoke<Awaited<ReturnType<SnapTransApi['settings']['getServiceModels']>>>('service_models',{config,id});
  return {capture:{cancel:()=>fire('capture_cancel'),confirm:(rect:CaptureRect)=>{const reset=cache.get('capture:reset') as CaptureResetPayload;fire('capture_confirm',{rect:{...rect,x:rect.x-reset.displayBounds.x,y:rect.y-reset.displayBounds.y},viewportWidth:innerWidth,viewportHeight:innerHeight,sessionId:reset.captureSessionId,displayId:reset.displayId});},copy,getOcrOptions,saveOcrOptions,retryTranslate,openResult:()=>fire('open_result'),onState:cb=>subscribe('capture:state',cb),onReset:cb=>subscribe('capture:reset',cb)},
    result:{getServices:()=>invoke('service_catalog'),onServicesChanged:cb=>subscribe('translation:services-changed',cb),ready:()=>invoke<ResultWindowState>('result_state').then(stateForUi),onState:cb=>subscribe('result:state',cb),copy,getOcrOptions,saveOcrOptions,translateText:(text,engine,sourceLanguage='auto',targetLanguage='')=>invoke('translate_text',{text,engine,sourceLanguage,targetLanguage}),retryOcr:()=>fire('retry_ocr'),retryTranslate,close:()=>fire('close_result')},
    settings:{getOcrUsage:()=>invoke('ocr_usage'),onOcrUsageChanged:cb=>subscribe('ocr:usage-changed',cb),onDoubaoLoginChanged:cb=>subscribe('settings:doubao-state',cb),onCheckUpdateRequested:cb=>subscribe('settings:check-update',cb),testService,getServiceModels:models,loginDoubao:()=>invoke('doubao_login'),checkDoubaoLogin:()=>invoke('doubao_check'),logoutDoubao:()=>invoke('doubao_logout'),getConfig:()=>invoke('get_config'),saveConfig:(config,validateGoogle=false)=>invoke('save_config',{config,validateGoogle}),getConfigPath:()=>invoke('config_path'),testOcr:c=>test(c,null),testBaiduOcr:c=>test(c,'baidu'),testTencentOcr:c=>test(c,'tencent'),testWindowsOcr:c=>test(c,'windows'),getWindowsOcrInfo:()=>invoke('windows_ocr_info'),testDeepLX:c=>testService(c,'deeplx'),testAI:c=>testService(c,'ai'),testGoogle:c=>testService(c,'google'),getAIModels:c=>models(c,'ai')}};
}
export async function markWindowReady():Promise<void>{await invoke('window_ready',{instanceId:bootstrap.instanceId});}

