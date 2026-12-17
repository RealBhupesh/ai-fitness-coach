import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCameraController } from "./controller";
describe("camera lifecycle",()=>{
 const track={stop:vi.fn(),addEventListener:vi.fn(),getSettings:()=>({}),applyConstraints:vi.fn()};
 const stream={getTracks:()=>[track],getVideoTracks:()=>[track]} as unknown as MediaStream;
 let video:HTMLVideoElement;
 let animationCallback: (now: number) => Promise<void>;
 let callback:(now:number,metadata:unknown)=>Promise<void>;
 beforeEach(()=>{
  vi.clearAllMocks();
  vi.stubGlobal("document",{hidden:false,addEventListener:vi.fn(),removeEventListener:vi.fn()});
  vi.stubGlobal("window",{addEventListener:vi.fn(),removeEventListener:vi.fn(),cancelAnimationFrame:vi.fn(),requestAnimationFrame:vi.fn(fn=>{animationCallback=fn;return 2;})});
  vi.stubGlobal("navigator",{mediaDevices:{getUserMedia:vi.fn().mockResolvedValue(stream)}});
  video={srcObject:null,play:vi.fn().mockResolvedValue(undefined),requestVideoFrameCallback:vi.fn(fn=>{callback=fn;return 1;}),cancelVideoFrameCallback:vi.fn(),currentTime:0,videoWidth:640,videoHeight:360} as unknown as HTMLVideoElement;
 });
 afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
 it("releases permission results arriving after stop",async()=>{
  let release!:(stream:MediaStream)=>void;
  vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValue(new Promise(resolve=>{release=resolve;}));
  const controller=createCameraController({video,onFrame:vi.fn()});
  const starting=controller.start();controller.stop();release(stream);
  await expect(starting).rejects.toThrow("cancelled");
  expect(track.stop).toHaveBeenCalledOnce();expect(controller.isRunning()).toBe(false);expect(video.srcObject).toBeNull();
 });
 it("waits for analysis before scheduling another frame",async()=>{
  let finish!:()=>void;const analyze=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;}));
  const controller=createCameraController({video,onFrame:analyze});await controller.start();
  const frame=callback(0,{});expect(analyze).toHaveBeenCalledOnce();expect(video.requestVideoFrameCallback).toHaveBeenCalledTimes(1);
  finish();await frame;expect(video.requestVideoFrameCallback).toHaveBeenCalledTimes(2);controller.stop();
 });
 it("resets once when the visible camera stalls and waits for a real decoded frame",async()=>{
  vi.useFakeTimers();
  const analyze=vi.fn();const reset=vi.fn();
  const controller=createCameraController({video,onFrame:analyze,onReset:reset});
  await controller.start();
  video.currentTime=0.1;await callback(100,{});
  await vi.advanceTimersByTimeAsync(999);
  expect(reset).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(reset).toHaveBeenCalledOnce();
  expect(analyze).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(4000);
  expect(reset).toHaveBeenCalledOnce();
  expect(video.requestVideoFrameCallback).toHaveBeenCalledTimes(2);
  video.currentTime=0.2;await callback(5100,{});
  expect(analyze).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1000);
  expect(reset).toHaveBeenCalledTimes(2);
  controller.stop();
 });
 it("does not treat slow analysis as a decoded-frame stall",async()=>{
  vi.useFakeTimers();
  let finish!:()=>void;
  const analyze=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;}));const reset=vi.fn();
  const controller=createCameraController({video,onFrame:analyze,onReset:reset});
  await controller.start();
  const processing=callback(100,{});
  await vi.advanceTimersByTimeAsync(1500);
  expect(reset).not.toHaveBeenCalled();
  expect(video.requestVideoFrameCallback).toHaveBeenCalledOnce();
  finish();await processing;
  await vi.advanceTimersByTimeAsync(1000);
  expect(reset).toHaveBeenCalledOnce();
  controller.stop();
 });
 it("cancels the watchdog on minimize and stop, and ignores a stale callback",async()=>{
  vi.useFakeTimers();
  const analyze=vi.fn();const reset=vi.fn();
  const controller=createCameraController({video,onFrame:analyze,onReset:reset});
  await controller.start();
  const stale=callback;
  await vi.advanceTimersByTimeAsync(700);
  controller.setPreviewVisible(false);
  await vi.advanceTimersByTimeAsync(1500);
  expect(reset).not.toHaveBeenCalled();
  controller.setPreviewVisible(true);
  await stale(100,{});
  expect(analyze).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1000);
  expect(reset).toHaveBeenCalledOnce();
  video.currentTime=0.2;await callback(2500,{});
  controller.stop();
  await vi.advanceTimersByTimeAsync(1500);
  expect(reset).toHaveBeenCalledOnce();
 });
 it("does not fire stale watchdogs while the tab is hidden",async()=>{
  vi.useFakeTimers();
  const reset=vi.fn();const controller=createCameraController({video,onFrame:vi.fn(),onReset:reset});
  await controller.start();
  const calls=vi.mocked(document.addEventListener).mock.calls;
  const visibilityChanged=calls.find(([event])=>event==="visibilitychange")?.[1] as EventListener;
  Object.assign(document,{hidden:true});visibilityChanged(new Event("visibilitychange"));
  expect(reset).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(2000);
  expect(reset).toHaveBeenCalledOnce();
  Object.assign(document,{hidden:false});visibilityChanged(new Event("visibilitychange"));
  expect(reset).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1000);
  expect(reset).toHaveBeenCalledTimes(3);
  controller.stop();
 });
 it("does not score a queued callback after stop",async()=>{
  const analyze=vi.fn();const controller=createCameraController({video,onFrame:analyze});await controller.start();
  const queued=callback;controller.stop();await queued(0,{});expect(analyze).not.toHaveBeenCalled();
 });
 it("keeps a minimized stream alive and scores only new decoded frames",async()=>{
  const analyze=vi.fn();const reset=vi.fn();const controller=createCameraController({video,onFrame:analyze,onReset:reset});
  await controller.start();controller.setPreviewVisible(false);
  expect(video.cancelVideoFrameCallback).toHaveBeenCalled();
  await animationCallback(100);expect(analyze).not.toHaveBeenCalled();
  video.currentTime=0.1;await animationCallback(200);expect(analyze).toHaveBeenCalledOnce();
  await animationCallback(300);expect(analyze).toHaveBeenCalledOnce();
  await animationCallback(1300);expect(reset).toHaveBeenCalledOnce();
  await animationCallback(1400);expect(reset).toHaveBeenCalledOnce();
  video.currentTime=0.2;await animationCallback(1500);expect(analyze).toHaveBeenCalledTimes(2);
  controller.setPreviewVisible(true);expect(video.requestVideoFrameCallback).toHaveBeenCalledTimes(2);
  expect(track.stop).not.toHaveBeenCalled();controller.stop();expect(track.stop).toHaveBeenCalledOnce();
 });
 it("does not overlap analysis when preview mode changes during inference",async()=>{
  let finish!:()=>void;const analyze=vi.fn(()=>new Promise<void>(resolve=>{finish=resolve;}));
  const controller=createCameraController({video,onFrame:analyze});await controller.start();
  const original=callback(0,{});controller.setPreviewVisible(false);video.currentTime=0.1;
  await animationCallback(200);expect(analyze).toHaveBeenCalledOnce();
  finish();await original;controller.stop();
 });

});
