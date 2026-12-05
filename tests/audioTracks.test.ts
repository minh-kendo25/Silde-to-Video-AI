import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { spawnSync, execFileSync } from 'node:child_process';
import { Resvg } from '@resvg/resvg-js';
import { buildProjectTimeline, freezeAudioPlacements, getAudioEdit, DEFAULT_VIDEO_SETTINGS, DEFAULT_VOICE_CONFIG, type ProjectData, type SlideItem } from '../src/types/project.ts';
import { layoutAudioClips } from '../src/components/AudioTrack.tsx';
import { cutNarration, cutVideo } from '../src/utils/timelineCuts.ts';
import { getFfmpegBin } from '../server/ffmpegBin.ts';
import { saveProject, getSlidesDir, getAudioDir, getProjectDir, getExportsDir } from '../server/storage.ts';
import { startFullVideoExport, getExportJob } from '../server/videoService.ts';
const settings = { ...DEFAULT_VIDEO_SETTINGS, preDelay: 0.4, postDelay: 0.6 };
const slides = [1,2].map(index=>({ index, id:`slide_${index}`, audioFile:`voice${index}.wav`, audioDuration:5 } as SlideItem));

test('freezing voice positions makes later slide resizing and demo insertion independent',()=>{
 const project={slides:structuredClone(slides),videoSettings:settings} as ProjectData;
 const before=buildProjectTimeline(project.slides,settings);freezeAudioPlacements(project);
 project.slides[0].durationOverride=1;project.slides[0].videoClip={duration:2} as any;
 const after=buildProjectTimeline(project.slides,settings);
 assert.equal(after.segments[0].audioEnd,before.segments[0].audioEnd);
 assert.equal(after.segments[1].audioStart,before.segments[1].audioStart);
 assert.notEqual(after.segments[1].startTime,before.segments[1].startTime);
});
test('audio edits are bounded by the original source and total timeline includes long voice tails',()=>{
 const edited={...slides[0],durationOverride:1,audioEdit:{timelineStart:7,trimStart:1,trimEnd:3}};
 const result=buildProjectTimeline([edited],settings);
 assert.equal(result.visualDuration,1);assert.equal(result.totalDuration,9);
 assert.equal(result.segments[0].audioSourceStart,1);assert.equal(result.segments[0].audioSourceEnd,3);
 for(const trimEnd of [6,Infinity,-1])assert.equal(getAudioEdit({...edited,audioEdit:{...edited.audioEdit,trimEnd}},0.4)!.trimEnd,5);
});
test('overlapping voices occupy separate visible rows',()=>{
 const segments=buildProjectTimeline(slides.map(s=>({...s,durationOverride:1})),settings).segments;
 const layout=layoutAudioClips(segments);assert.notEqual(layout.lanes.get('slide_1:0'),layout.lanes.get('slide_2:0'));assert.ok(layout.height>64);
});
test('playhead cuts map to the source after a trim and keep both retained bounds', () => {
 const audio = cutNarration([{ timelineStart: 10, trimStart: 2, trimEnd: 7 }], 0, 12, 'split');
 assert.deepEqual(audio, [{ timelineStart: 10, trimStart: 2, trimEnd: 4 }, { timelineStart: 12, trimStart: 4, trimEnd: 7 }]);
 assert.deepEqual(cutVideo([{ start: 7, end: 12 }], 0, 2, 'trimStart'), [{ start: 9, end: 12 }]);
 assert.equal(cutNarration(audio!, 1, 12, 'split'), null);
 const silent = buildProjectTimeline([{ ...slides[0], audioParts: [] }], settings);
 assert.equal(silent.segments[0].audioClips.length, 0);
});
test('full MP4 mixes moved and trimmed voices across visual transitions and holds the final frame', {timeout:90000}, async()=>{
 const id=`test_audio_${Date.now()}`;const bin=getFfmpegBin();
 const ff=(args:string[])=>execFileSync(bin,['-hide_banner','-y',...args],{stdio:['ignore','pipe','pipe'],windowsHide:true});
 try{
 const project:ProjectData={id,name:'Independent voice export',originalFileName:'test.pptx',createdAt:Date.now(),updatedAt:Date.now(),slideWidth:320,slideHeight:180,renderEngine:'pdf',globalVoice:DEFAULT_VOICE_CONFIG,videoSettings:{...settings,motionPreset:'none',transition:'fade',transitionDuration:0.2,resolution:'720p'},slides:slides.map((slide,i)=>({...slide,title:'Visual',imageFile:`slide${i}.png`,imageUpdatedAt:Date.now(),notes:'',originalNotes:'',useCustomVoice:false,audioStatus:'ready',durationOverride:1,audioEdit:{timelineStart:i?3.5:0.5,trimStart:i?0.5:1,trimEnd:i?1.5:2}}))};
 const firstSplit = cutNarration([{ timelineStart: 0.5, trimStart: 1, trimEnd: 3.9 }], 0, 1.2, 'split')!;
 const secondSplit = cutNarration(firstSplit, 1, 2.7, 'split')!;
 project.slides[0].audioParts = cutNarration(secondSplit, 1, 2, 'remove')!;
 saveProject(project);
 for(let i=0;i<2;i++)fs.writeFileSync(path.join(getSlidesDir(id),`slide${i}.png`),new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="${i?'blue':'red'}"/></svg>`).render().asPng());
 ff(['-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=4','-af','adelay=1000|1000','-c:a','pcm_s16le',path.join(getAudioDir(id),'voice1.wav')]);
 ff(['-f','lavfi','-i','sine=frequency=880:sample_rate=48000:duration=5','-c:a','pcm_s16le',path.join(getAudioDir(id),'voice2.wav')]);
 const job=startFullVideoExport(project);const deadline=Date.now()+60000;
 while(getExportJob(job.id)!.status!=='completed'){const status=getExportJob(job.id)!;assert.notEqual(status.status,'error',status.error);assert.ok(Date.now()<deadline);await new Promise(r=>setTimeout(r,100));}
 const output=path.join(getExportsDir(id),getExportJob(job.id)!.outputFile!);
 function volume(time:number){const r=spawnSync(bin,['-hide_banner','-ss',String(time),'-t','0.3','-i',output,'-vn','-af','volumedetect','-f','null','-'],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0);const value=/mean_volume: ([\w.+-]+) dB/.exec(r.stderr)![1];return value==='-inf'?-Infinity:Number(value);}
 assert.ok(volume(0.7)>-40,'uses the trimmed source start, skipping initial source silence');
 assert.ok(volume(2.2)<-80,'omits the narration removed in the middle');
 assert.ok(volume(2.8)>-40,'uses the second kept part of the same WAV');
 assert.ok(volume(3.7)>-40,'plays the second voice beyond the visuals');
 const frame=ff(['-ss','4','-i',output,'-frames:v','1','-vf','scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-']);assert.ok(frame[2]>180,'last blue frame held while voice continues');
 }finally{const dir=getProjectDir(id);assert.ok(dir.includes(`${path.sep}projects${path.sep}test_audio_`));fs.rmSync(dir,{recursive:true,force:true});}
});
