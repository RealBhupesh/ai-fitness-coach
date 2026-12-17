import { writeFile } from "node:fs/promises";
import { chromium,expect,test } from "@playwright/test";
test("deployed classic worker loads its model and returns a frame result",async({page})=>{
 await page.goto("/login",{waitUntil:"domcontentloaded"});
 const result=await page.evaluate(async()=>{
  const worker=new Worker("/mediapipe/pose-worker.js");let id=0;
  const request=(message:Record<string,unknown>,transfer:Transferable[]=[])=>new Promise<any>((resolve,reject)=>{
   const requestId=++id;const timer=setTimeout(()=>reject(new Error("Worker deadline exceeded")),45000);
   worker.onerror=event=>{clearTimeout(timer);reject(new Error(event.message));};
   worker.onmessage=event=>{if(event.data.id!==requestId)return;clearTimeout(timer);if(event.data.error)reject(new Error(event.data.error));else resolve(event.data);};
   worker.postMessage({...message,id:requestId},transfer);
  });
  try {
   await request({type:"init",quality:"full",origin:location.origin});
   const canvas=document.createElement("canvas");canvas.width=128;canvas.height=128;
   const context=canvas.getContext("2d")!;context.fillStyle="#999";context.fillRect(0,0,128,128);
   const bitmap=await createImageBitmap(canvas);
   const reply=await request({type:"frame",bitmap,timestampMs:performance.now()},[bitmap]);
   return {landmarks:Array.isArray(reply.landmarks),worldLandmarks:Array.isArray(reply.worldLandmarks),brightness:reply.brightness,latencyMs:reply.latencyMs};
  } finally {worker.terminate();}
 });
 expect(result.landmarks).toBe(true);expect(result.worldLandmarks).toBe(true);expect(result.brightness).toBeGreaterThan(100);expect(result.latencyMs).toBeGreaterThanOrEqual(0);
});

type TimingOutcome = "reply" | "no-reply" | "worker-error" | "worker-message-error" | "worker-reply-error" | "post-error";
type TimingSample = {
 outcome: TimingOutcome;
 wallMs: number;
 receivedMs: number | null;
 workerMs: number | null;
 resultArrays: boolean | null;
 withinAppBudget: boolean | null;
};

// Synthetic timing evidence only. The separate live-camera test and its real 5 s deadline remain unchanged.
test("measure the packaged worker's first synthetic frame with hardware GPU disabled",async({baseURL},info)=>{
 test.setTimeout(260_000);
 const origin=new URL(baseURL??"http://127.0.0.1:3100").origin;
 expect(["127.0.0.1","localhost","[::1]"]).toContain(new URL(origin).hostname);
 const browser=await chromium.launch({args:["--disable-gpu"]});
 try {
  const context=await browser.newContext({baseURL:origin,serviceWorkers:"block"});
  await context.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage();
  await page.goto("/login",{waitUntil:"domcontentloaded"});
  const matrix=await page.evaluate(async()=>{
   const appFrameBudgetMs=5_000;
   const firstFrameObservationMs=15_000;
   const initObservationMs=30_000;
   const packaged=new URL("/mediapipe/pose-worker.js",location.origin).href;
   // Import the emitted worker as-is. This test-only receipt is not a model response.
   const wrapper=[
    "importScripts("+JSON.stringify(packaged)+");",
    "const handle = self.onmessage;",
    "self.onmessage = function(event) {",
    "  self.postMessage({ id: event.data.id, timingReceipt: true });",
    "  return handle.call(self, event);",
    "};",
   ].join("\n");
   const url=URL.createObjectURL(new Blob([wrapper],{type:"text/javascript"}));
   const round=(n:number)=>Math.round(n*10)/10;
   try {
    const cases=[];
    for(const [width,height] of [[128,128],[1280,720]] as const){
     for(const quality of ["full","lite"] as const){
      const worker=new Worker(url);
      let id=0,lastTs=0;
      const request=(message:{type:"init"; quality:"full"|"lite"; origin:string}|{type:"frame"; bitmap:ImageBitmap; timestampMs:number},observeMs:number,budgetMs:number|null)=>new Promise<TimingSample>(resolve=>{
       const requestId=++id;
       const started=performance.now();
       let receivedMs:number|null=null;
       const finish=(outcome:TimingOutcome,data?:{landmarks?:unknown;worldLandmarks?:unknown;latencyMs?:unknown})=>{
        const wall=performance.now()-started;
        clearTimeout(timer);
        worker.onmessage=null;worker.onerror=null;worker.onmessageerror=null;
        resolve({
         outcome,wallMs:round(wall),receivedMs,
         workerMs:typeof data?.latencyMs==="number"&&Number.isFinite(data.latencyMs)?round(data.latencyMs):null,
         resultArrays:outcome==="reply"&&message.type==="frame"?Array.isArray(data?.landmarks)&&Array.isArray(data?.worldLandmarks):null,
         withinAppBudget:budgetMs===null?null:outcome==="reply"&&wall<=budgetMs,
        });
       };
       const timer=setTimeout(()=>finish("no-reply"),observeMs);
       worker.onerror=()=>finish("worker-error");
       worker.onmessageerror=()=>finish("worker-message-error");
       worker.onmessage=({data})=>{
        if(data.id!==requestId)return;
        if(data.timingReceipt){receivedMs=round(performance.now()-started);return;}
        finish(data.error?"worker-reply-error":"reply",data);
       };
       try{worker.postMessage({...message,id:requestId},message.type==="frame"?[message.bitmap]:[]);}
       catch{if(message.type==="frame")message.bitmap.close();finish("post-error");}
      });
      try {
       const init=await request({type:"init",quality,origin:location.origin},initObservationMs,null);
       const frame=async (observeMs:number)=>{
        const canvas=document.createElement("canvas");
        canvas.width=width;canvas.height=height;
        const pixels=canvas.getContext("2d")!;
        pixels.fillStyle="#999";pixels.fillRect(0,0,width,height);
        const bitmap=await createImageBitmap(canvas);
        lastTs=Math.max(performance.now(),lastTs+1);
        return request({type:"frame",bitmap,timestampMs:lastTs},observeMs,appFrameBudgetMs);
       };
       const first=init.outcome==="reply"?await frame(firstFrameObservationMs):null;
       // A subsequent sample measures warm cost, not a retry of an unsuccessful case.
       const next=first?.outcome==="reply"?await frame(appFrameBudgetMs):null;
       cases.push({width,height,quality,init,first,next});
      }finally{worker.terminate();}
     }
    }
    return{appFrameBudgetMs,firstFrameObservationMs,input:"generated gray canvas",cases};
   }finally{URL.revokeObjectURL(url);}
  });
  const record={browser:browser.version(),hardwareGpuDisabledRequested:true,...matrix};
  const path=info.outputPath("pose-worker-timings.json");
  await writeFile(path,JSON.stringify(record,null,2),"utf8");
  await info.attach("pose-worker-timings",{path,contentType:"application/json"});
  // Keep the measurements visible even on successful runs, when CI does not upload test-results.
  console.log("Pose worker timing matrix:",JSON.stringify(record));

  expect(matrix.cases.map(({width,height,quality})=>[width,height,quality])).toEqual([
   [128,128,"full"],[128,128,"lite"],[1280,720,"full"],[1280,720,"lite"],
  ]);
  for(const entry of matrix.cases){
   expect(entry.init.wallMs).toBeGreaterThanOrEqual(0);
   for(const sample of [entry.first,entry.next]){
    if(sample?.outcome!=="reply")continue;
    expect(sample.resultArrays).toBe(true);
    expect(sample.receivedMs).not.toBeNull();
    expect(sample.workerMs).toBeGreaterThanOrEqual(0);
   }
  }
 }finally{await browser.close();}
});
