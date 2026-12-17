import { writeFile } from "node:fs/promises";
import { expect,test,type TestInfo } from "@playwright/test";

async function attachSyntheticCameraDiagnostics(
 info: TestInfo,
 name: "camera-state" | "preview-readiness",
 payload: object,
) {
 const path=info.outputPath(`${name}.json`);
 await writeFile(path,JSON.stringify(payload,null,2),"utf8");
 await info.attach(name,{path,contentType:"application/json"});
}

test.use({launchOptions:{args:["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream","--disable-gpu"]},permissions:["camera"],trace:"off"});
test("worker initializes with GPU disabled, transfers frames, and releases camera",async({page,baseURL})=>{
 test.skip(process.env.E2E_REAL_DATABASE!=="true"||!!process.env.PLAYWRIGHT_USE_BUILD,"Requires isolated database and local auth");
 test.setTimeout(180000);
 const origin=new URL(baseURL||"http://127.0.0.1:3100").origin;
 const signup=await page.request.post("/api/auth/sign-up/email",{headers:{origin},data:{email:`camera-${crypto.randomUUID()}@example.test`,password:"Test-only-fitness-123!",name:"Camera Test"}});expect(signup.ok()).toBeTruthy();
 page.on("pageerror",error=>console.log("camera browser error:",error.message.slice(0,300)));
 page.on("console",message=>{if(message.type()==="error" && /worker|mediapipe|wasm/i.test(message.text()))console.log("camera console error:",message.text().slice(0,300));});
 try {
  await page.addInitScript(()=>{
   const timeline: Array<{ name:string; ms:number }>=[];
   const seen=new Set<string>();
   const mark=(name:string)=>{
    if(seen.has(name)||timeline.length>=22)return;
    seen.add(name);
    timeline.push({name,ms:Math.round(performance.now())});
   };
   const state={initialized:false,frames:0,error:"",inFlight:0,maxInFlight:0,tracks:[] as MediaStreamTrack[],timeline};
   (window as any).__cameraCheck=state;
   const allowlistedToasts=[
    ["Pose model timed out.", "app-model-timeout"],
    ["Pose worker failed.", "app-worker-failed"],
    ["Unable to send camera frame", "app-frame-send-failed"],
    ["Pose analysis unavailable.", "app-analysis-unavailable"],
   ];
   new MutationObserver(records=>{
    for(const mutation of records)for(const node of mutation.addedNodes){
     if(!(node instanceof Element))continue;
     const toasts=node.matches("[data-sonner-toast]")?[node]:node.querySelectorAll("[data-sonner-toast]");
     for(const toast of toasts)for(const [text,code] of allowlistedToasts){
      if(toast.textContent?.includes(text))mark(code);
     }
    }
   }).observe(document,{childList:true,subtree:true});
   const NativeWorker=window.Worker;
   window.Worker=class extends NativeWorker {
    private readonly isPoseWorker:boolean;
    constructor(url:string|URL,options?:WorkerOptions){
     super(url,options);
     const isPoseWorker=this.isPoseWorker=String(url).includes("/mediapipe/pose-worker.js");
     if(isPoseWorker)mark("worker-created");
     this.addEventListener("error",event=>{
      if(isPoseWorker)mark("worker-error-event");
      state.error=`${event.message} at ${event.filename}:${event.lineno}`;
     });
     this.addEventListener("message",event=>{
      state.inFlight--;
      if(event.data.error){if(isPoseWorker)mark("worker-error-reply");state.error=event.data.error;}
      else if(event.data.landmarks){if(isPoseWorker)mark("first-frame-reply");state.frames++;}
      else{if(isPoseWorker)mark("worker-init-ack");state.initialized=true;}
     });
    }
    postMessage(message:any,transfer?:any){
     if(this.isPoseWorker&&message.type==="init")mark("worker-init-post");
     if(this.isPoseWorker&&message.type==="frame")mark("first-frame-post");
     state.inFlight++;
     state.maxInFlight=Math.max(state.maxInFlight,state.inFlight);
     super.postMessage(message,transfer);
    }
    terminate(){if(this.isPoseWorker)mark("worker-terminate");super.terminate();}
   };
   const getUserMedia=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getUserMedia=async constraints=>{
    mark("capture-request");
    try {
     const stream=await getUserMedia(constraints);
     mark("capture-acquired");
     const tracks=stream.getTracks();
     state.tracks.push(...tracks);
     for(const track of tracks){
      track.addEventListener("ended",()=>mark("track-ended-event"));
      const stop=track.stop.bind(track);
      track.stop=()=>{mark("app-track-stop-called");stop();};
     }
     return stream;
    } catch(error) {mark("capture-rejected");throw error;}
   };
  });
  await page.goto("/coach/workout",{waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"Enable camera",exact:true}).click();
  await page.waitForFunction(()=>{const s=(window as any).__cameraCheck;return s.frames>1 || !!s.error;},{},{timeout:60000});
  const state=await page.evaluate(()=>{const s=(window as any).__cameraCheck;return {initialized:s.initialized,error:s.error,maxInFlight:s.maxInFlight,frames:s.frames};});
  expect(state.error).toBe("");expect(state.initialized).toBe(true);expect(state.maxInFlight).toBe(1);expect(state.frames).toBeGreaterThan(1);
  await page.locator('a[href="/dashboard"]').first().click();
  await expect(page).toHaveURL(/\/dashboard$/,{timeout:30000});
  expect(await page.evaluate(()=>(window as any).__cameraCheck.tracks.length)).toBeGreaterThan(0);
  await expect.poll(()=>page.evaluate(()=>(window as any).__cameraCheck.tracks.every((t:MediaStreamTrack)=>t.readyState==="ended"))).toBe(true);
 } finally {
  const diagnostics=await page.evaluate(()=>{
   const s=(window as any).__cameraCheck;const video=document.querySelector("video");return {initialized:s?.initialized,frames:s?.frames,error:s?.error,inFlight:s?.inFlight,maxInFlight:s?.maxInFlight,timeline:s?.timeline,tracks:s?.tracks.map((t:MediaStreamTrack)=>t.readyState),hidden:document.hidden,video:video?{paused:video.paused,time:video.currentTime,width:video.videoWidth}:null};
  });
  await attachSyntheticCameraDiagnostics(test.info(),"camera-state",diagnostics);
  const cleanup=page.request;await page.close();
  await cleanup.delete("/api/account",{headers:{origin},data:{confirmation:"DELETE"}});
 }
});

type OverlayStage = "calibration" | "workout" | "paused" | "lost" | "recovered";
type OverlaySample = { stage: OverlayStage; paints: number; joints: number; repliedAt: number; controllerAt: number | null };
type PreviewFixture = {
 frames: number;
 initialized: number;
 calibrationCadence: { lastAt: number | null; intervals: number; below15: number; streak: number; longest: number };
 tracks: MediaStreamTrack[];
 stage: OverlayStage;
 active: OverlaySample | undefined;
 samples: OverlaySample[];
};
type PreviewWindow = Window & typeof globalThis & { __previewCheck: PreviewFixture };

// Synthetic geometry isolates preview lifecycle; it is not form-accuracy evidence.
test("preview layout, PiP and minimization preserve capture and save on navigation",async({page,baseURL})=>{
 test.skip(process.env.E2E_REAL_DATABASE!=="true"||!!process.env.PLAYWRIGHT_USE_BUILD,"Requires isolated database and local auth");
 test.setTimeout(180000);
 const origin=new URL(baseURL||"http://127.0.0.1:3100").origin;
 const signup=await page.request.post("/api/auth/sign-up/email",{headers:{origin},data:{email:`preview-${crypto.randomUUID()}@example.test`,password:"Test-only-fitness-123!",name:"Preview Test"}});expect(signup.ok()).toBeTruthy();
 try {
  await page.addInitScript(()=>{
   const state:PreviewFixture={frames:0,initialized:0,calibrationCadence:{lastAt:null,intervals:0,below15:0,streak:0,longest:0},tracks:[],stage:"calibration",active:undefined,samples:[]};
   (window as PreviewWindow).__previewCheck=state;
   const clearRect=CanvasRenderingContext2D.prototype.clearRect;
   CanvasRenderingContext2D.prototype.clearRect=function(x,y,width,height){
    if(this.canvas.dataset.testid==="pose-overlay" && state.active)state.active.paints++;
    return clearRect.call(this,x,y,width,height);
   };
   const arc=CanvasRenderingContext2D.prototype.arc;
   CanvasRenderingContext2D.prototype.arc=function(x,y,radius,start,end,counterclockwise){
    if(this.canvas.dataset.testid==="pose-overlay" && state.active)state.active.joints++;
    return arc.call(this,x,y,radius,start,end,counterclockwise);
   };
   const NativeWorker=window.Worker;
   window.Worker=class {
    onmessage:((event:any)=>void)|null=null;onerror=null;
    constructor(url:string|URL,options?:WorkerOptions){if(!String(url).includes("/mediapipe/pose-worker.js"))return new NativeWorker(url,options) as any;}
    postMessage(message:any){
     message.bitmap?.close();
     if(message.type==="init"){
      queueMicrotask(()=>{state.initialized++;this.onmessage?.({data:{id:message.id}});});
      return;
     }
     const landmarks=Array.from({length:33},()=>({x:0.5,y:0.15,z:0,visibility:0.99}));
     for(const [index,x,y] of [[11,.40,.30],[12,.60,.30],[13,.40,.44],[14,.60,.44],[15,.40,.61],[16,.60,.61],[23,.42,.52],[24,.58,.52],[25,.42,.72],[26,.58,.72],[27,.42,.90],[28,.58,.90],[29,.42,.92],[30,.58,.92],[31,.42,.94],[32,.58,.94]]){landmarks[index]={x,y,z:0,visibility:.99};}
     queueMicrotask(()=>{
      const controllerAt=typeof message.timestampMs==="number"&&Number.isFinite(message.timestampMs)?message.timestampMs:null;
      if(state.stage==="calibration"&&controllerAt!==null){
       const cadence=state.calibrationCadence;
       const gap=cadence.lastAt===null?null:controllerAt-cadence.lastAt;
       if(gap!==null&&gap>0){
        cadence.intervals++;
        if(Math.round(1000/Math.max(1,gap))<15){cadence.below15++;cadence.streak=0;}
        else{cadence.streak++;cadence.longest=Math.max(cadence.longest,cadence.streak);}
       }
       cadence.lastAt=controllerAt;
      }
      const sample:OverlaySample={stage:state.stage,paints:0,joints:0,repliedAt:performance.now(),controllerAt};
      state.frames++;state.active=sample;state.samples.push(sample);
      if(state.samples.length>120)state.samples.shift();
      this.onmessage?.({data:{id:message.id,landmarks:sample.stage==="lost"?[]:landmarks,worldLandmarks:[],brightness:sample.stage==="paused"?0:120,latencyMs:2}});
     });
    }
    terminate(){}
   } as any;
   const getUserMedia=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
   navigator.mediaDevices.getUserMedia=async constraints=>{const stream=await getUserMedia(constraints);state.tracks.push(...stream.getTracks());return stream;};
  });
  await page.goto("/coach/workout",{waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"Enable camera",exact:true}).click();
  const start=page.getByRole("button",{name:"Start session",exact:true});await expect(start).toBeEnabled({timeout:30000});
  async function assertOverlay(stage:OverlayStage, expectJoints:boolean) {
   const finished=()=>page.evaluate(stage=>(window as PreviewWindow).__previewCheck.samples
    .filter(sample=>sample.stage===stage).slice(-4,-1),stage);
   // Ignore the latest reply, which may not yet have reached the renderer.
   await expect.poll(async()=>(await finished()).length).toBe(3);
   for(const sample of await finished()){
    expect(sample.paints).toBe(1);
    expect(sample.joints>0).toBe(expectJoints);
   }
  }
  async function setStage(stage:OverlayStage) {
   await page.evaluate(stage=>{(window as PreviewWindow).__previewCheck.stage=stage;},stage);
  }
  await assertOverlay("calibration",true);
  await start.click();await setStage("workout");
  await assertOverlay("workout",true);
  const preview=page.getByTestId("camera-preview");
  await page.evaluate(()=>{(window as any).__previewVideo=document.querySelector("video");});
  await preview.getByRole("button",{name:"Layout",exact:true}).click();
  await expect(preview.locator("video")).toHaveCSS("object-fit","contain");
  await expect(page.getByTestId("pose-overlay")).toHaveCSS("object-fit","contain");
  await preview.getByRole("button",{name:"PiP",exact:true}).click();
  await page.getByRole("button",{name:"Minimize camera preview",exact:true}).click();
  const before=await page.evaluate(()=>(window as any).__previewCheck.frames);
  await expect.poll(()=>page.evaluate(()=>(window as any).__previewCheck.frames)).toBeGreaterThan(before+3);
  await page.getByRole("button",{name:"Restore camera",exact:true}).click();
  expect(await page.evaluate(()=>document.querySelector("video")===(window as any).__previewVideo)).toBe(true);
  expect(await page.evaluate(()=>(window as PreviewWindow).__previewCheck.tracks.every(track=>track.readyState==="live"))).toBe(true);
  await setStage("paused");await assertOverlay("paused",true);
  await setStage("lost");await assertOverlay("lost",false);
  await setStage("recovered");await assertOverlay("recovered",true);
  const saving=page.waitForResponse(response=>response.url().endsWith("/api/workouts")&&response.request().method()==="POST",{timeout:30000});
  await page.locator('a[href="/dashboard"]').first().click();
  const saved=await saving;expect(saved.ok(),await saved.text()).toBe(true);
  await expect(page).toHaveURL(/\/dashboard$/,{timeout:30000});
  await expect.poll(async()=>{const response=await page.request.get("/api/workouts");return (await response.json()).workouts?.length||0;},{timeout:30000}).toBe(1);
  await expect.poll(()=>page.evaluate(()=>(window as any).__previewCheck.tracks.every((track:MediaStreamTrack)=>track.readyState==="ended"))).toBe(true);
 } catch (error) {
  // Capture only synthetic timing and the setup status before account cleanup closes the page.
  try {
   const diagnostics=await page.evaluate(()=>{
    const state=(window as PreviewWindow).__previewCheck;
    const startControl=Array.from(document.querySelectorAll("button"))
     .find(button=>/^(Finish calibration|Start session)$/.test(button.textContent?.trim() ?? ""));
    const card=startControl?.closest('[data-slot="card"]');
    const quality=Array.from(card?.querySelectorAll("p") ?? [])
     .find(p=>p.textContent?.trim().startsWith("Camera:"));
    const recent=state?.samples.slice(-24) ?? [];
    const last=recent.at(-1);
    const video=document.querySelector<HTMLVideoElement>('[data-testid="camera-preview"] video');
    return {
     heading:card?.querySelector('[data-slot="card-title"]')?.textContent?.trim(),
     action:startControl?.textContent?.trim(),
     disabled:startControl?.disabled,
     readiness:quality?.textContent?.trim(),
     cue:quality?.previousElementSibling?.textContent?.trim(),
     displayFps:video?.parentElement?.parentElement?.textContent?.match(/\b\d+ FPS\b/)?.[0],
     fixture:state ? {
      stage:state.stage, initializations:state.initialized, replies:state.frames,
      lastProgressMs:last ? Math.round(performance.now()-last.repliedAt) : null,
      recentReplyGapsMs:recent.slice(1).map((sample,index)=>Math.round(sample.repliedAt-recent[index].repliedAt)),
      recentControllerGapsMs:recent.slice(1).map((sample,index)=>{
       const previous=recent[index].controllerAt;
       return sample.controllerAt===null||previous===null?null:Math.round(sample.controllerAt-previous);
      }),
      calibrationCadence:state.calibrationCadence,
      recentPaints:recent.map(sample=>sample.paints),
      recentJoints:recent.map(sample=>sample.joints),
      tracks:state.tracks.map(track=>track.readyState),
     } : null,
     video:video ? {
      readyState:video.readyState, currentTime:video.currentTime, paused:video.paused,
      width:video.videoWidth, height:video.videoHeight, presented:video.getVideoPlaybackQuality()?.totalVideoFrames,
     } : null,
     hidden:document.hidden,
    };
   });
   await attachSyntheticCameraDiagnostics(test.info(),"preview-readiness",diagnostics);
  } catch (diagnosticError) {
   console.warn("Unable to capture synthetic preview diagnostics:",diagnosticError);
  }
  throw error;
 } finally {test.setTimeout(test.info().timeout+30000);const cleanup=page.request;await page.close();await cleanup.delete("/api/account",{headers:{origin},data:{confirmation:"DELETE"}});}
});
