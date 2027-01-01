// What the banner's moving scenery is made of: the colours of each time of day and the strength of
// each layer in each weather. Numbers only, so the drawing in sky-scene.ts stays readable.
import type {BannerWeather} from '../../../../../packages/shared-core/weather';
import type {SkyPhase} from './sky-model';
export const PHASES=['dawn','day','dusk','night'] as const satisfies readonly SkyPhase[];
// `veil` and `shade` sit behind the greeting, `grey...` replacing them under a grey sky. `storm` colours
// belong to rain and `fog` colours to mist, so the two part at a glance: one dark, one pale.
const TONES={
 dawn:{skyTop:'#40618d',skyMid:'#5575a0',skyLow:'#e8c5be',veil:'#15284a',shade:'#4b5c80',greyVeil:'#262c3b',greyShade:'#565d6e',plateTop:'#747a8b',plateLow:'#c0aeac',deck:'#4a5063',cloud:'#f8cdbd',cloudBase:'#77799a',haze:'#a9a3ad',mist:'#c3b8bc',patch:'#f0ddd0',
  stormTop:'#474d5f',stormLow:'#8f8a96',stormHaze:'#827f8d',fogTop:'#a19fac',fogLow:'#dccdca',fogHaze:'#d6c8c7'},
 day:{skyTop:'#1d5fae',skyMid:'#4c8fd0',skyLow:'#a9cbe6',veil:'#0b2a52',shade:'#35699f',greyVeil:'#27313c',greyShade:'#5b6670',plateTop:'#87929c',plateLow:'#bcc5cc',deck:'#4c5864',cloud:'#ffffff',cloudBase:'#8595ae',haze:'#a7b2bb',mist:'#ccd4da',patch:'#f4f3ec',
  stormTop:'#4b5763',stormLow:'#8a97a1',stormHaze:'#7d8a95',fogTop:'#a8b2b9',fogLow:'#d3d9dc',fogHaze:'#cdd4d8'},
 dusk:{skyTop:'#1f3a66',skyMid:'#7d809d',skyLow:'#e6b48a',veil:'#101a33',shade:'#4a4f70',greyVeil:'#1d2231',greyShade:'#494e5f',plateTop:'#535a6c',plateLow:'#a8948e',deck:'#333949',cloud:'#f2ab8c',cloudBase:'#54526f',haze:'#7f7a86',mist:'#958d96',patch:'#dcb79c',
  stormTop:'#30364a',stormLow:'#6c6672',stormHaze:'#605c69',fogTop:'#77768a',fogLow:'#bfaaa3',fogHaze:'#b3a1a0'},
 night:{skyTop:'#0a1224',skyMid:'#14223c',skyLow:'#2a3e5a',veil:'#050a14',shade:'#141d2e',greyVeil:'#0b1119',greyShade:'#1a222d',plateTop:'#242e3a',plateLow:'#435160',deck:'#141b25',cloud:'#3d4858',cloudBase:'#141b28',haze:'#364350',mist:'#566675',patch:'#7c8996',
  stormTop:'#151d27',stormLow:'#33414f',stormHaze:'#303e4b',fogTop:'#2b3540',fogLow:'#526271',fogHaze:'#4c5c6a'}
} as const satisfies Record<SkyPhase,Record<string,string>>;
export type ToneName=keyof typeof TONES['day'];
export type Colour=readonly [number,number,number];
const channel=(hex:string,at:number)=>parseInt(hex.slice(at,at+2),16);
const colours=(tones:Readonly<Record<ToneName,string>>)=>Object.fromEntries(Object.entries(tones).map(([name,hex])=>[name,[channel(hex,1),channel(hex,3),channel(hex,5)]])) as unknown as Readonly<Record<ToneName,Colour>>;
export const TONE:Readonly<Record<SkyPhase,Readonly<Record<ToneName,Colour>>>>={dawn:colours(TONES.dawn),day:colours(TONES.day),dusk:colours(TONES.dusk),night:colours(TONES.night)};
export const TONE_NAMES=Object.keys(TONES.day) as ToneName[];
// Strengths run from 0 to 1. `saturation`, `contrast` and `brightness` grade the land, `lift` brightens it
// by night, and `drift` is the speed of cloud and mist in px a second. `patch` is the light
// around the sun in a grey sky. The sun and moon themselves are there in every weather.
const CLEAR={plate:0,deck:0,clouds:0,patch:0,saturation:1,contrast:1,brightness:1,storm:0,fog:0,lift:0,hazeFar:0,hazeMid:0,hazeNear:0,mistFar:0,mistNear:0,shafts:0,rain:0,drift:5};
export type Look=typeof CLEAR;
export const LOOK_NAMES=Object.keys(CLEAR) as (keyof Look)[];
export const WEATHER:Readonly<Record<BannerWeather,Readonly<Look>>>={
 clear:CLEAR,
 partly:{...CLEAR,clouds:1,drift:6},
 overcast:{...CLEAR,plate:.97,deck:.8,patch:.5,saturation:.5,contrast:.8,brightness:.86,lift:.5,hazeFar:.34,hazeMid:.1},
 mist:{...CLEAR,plate:.97,deck:.1,fog:1,patch:.5,saturation:.3,contrast:.62,lift:.45,hazeFar:.95,hazeMid:.8,hazeNear:.5,mistFar:1,mistNear:.9,drift:7},
 light:{...CLEAR,plate:.98,deck:.9,storm:.6,patch:.15,saturation:.4,contrast:.8,brightness:.74,lift:.4,hazeFar:.6,hazeMid:.22,mistFar:.3,shafts:.45,rain:.36,drift:9},
 heavy:{...CLEAR,plate:1,deck:1,storm:1,patch:.1,saturation:.28,contrast:.82,brightness:.56,lift:.4,hazeFar:.84,hazeMid:.46,mistFar:.3,shafts:1,rain:1,drift:16},
 wind:{...CLEAR,clouds:.9,drift:34}
};
// The strength of the sun drawn again above cloud and haze. What is missing from 1 is how much of them shows on it.
export const sunThrough=(look:Look)=>Math.max(look.plate*.85,look.clouds*.55);
