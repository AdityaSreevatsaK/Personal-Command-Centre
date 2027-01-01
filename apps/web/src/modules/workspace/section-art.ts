// Original artwork for the app's sections, on a 48x48 grid. It is plain data so it
// needs no markup injection, style attributes or requests under the content policy.
// Each section is a flat muted tile with one solid white glyph, the same on every theme.
// '@tile' is that section's tile colour, used to cut detail out of the glyph.
export type Shape=readonly [tag:'path'|'rect'|'circle',attributes:Readonly<Record<string,string|number>>];
export type SectionArt=Readonly<{tile:string;shapes:readonly Shape[]}>;
export type SectionIconName='overview'|'news'|'festivals'|'calendar'|'planner'|'notes'|'prompts'|'wellness'|'workouts'|'applications'|'finance'|'expenses'|'outings'|'learning'|'entertainment'|'notifications'|'weather'|'openitems'|'credits';

const white='#fff',cutout='@tile';
const path=(d:string,fill=white,more:Shape[1]={}):Shape=>['path',{d,fill,...more}];
const line=(d:string,stroke:string,width:number):Shape=>['path',{d,fill:'none',stroke,strokeWidth:width,strokeLinecap:'round',strokeLinejoin:'round'}];
const cut=(d:string,width:number):Shape=>line(d,cutout,width);
const box=(x:number,y:number,width:number,height:number,rx:number,fill=white,more:Shape[1]={}):Shape=>['rect',{x,y,width,height,rx,fill,...more}];
const dot=(cx:number,cy:number,r:number,fill=white,more:Shape[1]={}):Shape=>['circle',{cx,cy,r,fill,...more}];
const tilt={transform:'rotate(-45 24 24)'};
// A tile-coloured edge separates two white shapes that overlap.
const edged={stroke:cutout,strokeWidth:2.4};

// White on every tile colour is at least 4:1.
export const sectionArt:Readonly<Record<SectionIconName,SectionArt>>={
 overview:{tile:'#7b6d64',shapes:[
  path('M22.4 9.3a2.5 2.5 0 0 1 3.2 0l13.5 11.4a2.5 2.5 0 0 1 .9 1.9V37a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V22.6a2.5 2.5 0 0 1 .9-1.9Z'),
  box(20,28,8,12,2,cutout)]},
 news:{tile:'#5d7391',shapes:[box(8,11,32,27,4),box(13,16,22,5,1.5,cutout),cut('M14.5 26.5h19M14.5 32h12',3)]},
 festivals:{tile:'#a87260',shapes:[
  path('M24 6c5 5.5 6.5 8.7 6.5 11.5a6.5 6.5 0 0 1-13 0C17.5 14.7 19 11.5 24 6Z'),
  path('M7 27h34c0 8-7 13-17 13S7 35 7 27Z'),
  cut('M15 32.5h18',2.8)]},
 calendar:{tile:'#5f69a6',shapes:[
  box(9,11,30,29,5),
  path('M15 8a2 2 0 0 1 2 2v3h-4v-3a2 2 0 0 1 2-2Zm18 0a2 2 0 0 1 2 2v3h-4v-3a2 2 0 0 1 2-2Z'),
  cut('M9 19h30',2.8),
  box(25,26,8,8,2,cutout)]},
 planner:{tile:'#567d76',shapes:[box(10,10,28,31,5),box(16,6,16,9,3,white,edged),cut('m17 28 5 5 10-11',4)]},
 notes:{tile:'#8f7750',shapes:[
  path('M31.5 8.5a3.5 3.5 0 0 1 5 0l3 3a3.5 3.5 0 0 1 0 5L18 38l-9.5 2.8a1 1 0 0 1-1.3-1.3L10 30Z'),
  cut('m28 12 8 8',2.8)]},
 prompts:{tile:'#776b90',shapes:[
  path('M14 9h20a7 7 0 0 1 7 7v12a7 7 0 0 1-7 7H22l-11 7 2-7.6A7 7 0 0 1 7 28V16a7 7 0 0 1 7-7Z'),
  cut('m15 17 6 5-6 5M25 27h8',3.4)]},
 wellness:{tile:'#a96875',shapes:[
  path('M24 40C12 31 7 25 7 17.5A9.5 9.5 0 0 1 24 12a9.5 9.5 0 0 1 17 5.5C41 25 36 31 24 40Z'),
  cut('M9 24h9l3-7 6 13 3.5-6H39',3.2)]},
 applications:{tile:'#636a89',shapes:[box(9,9,13.5,13.5,4),box(25.5,9,13.5,13.5,4),box(9,25.5,13.5,13.5,4),box(25.5,25.5,13.5,13.5,4)]},
 entertainment:{tile:'#87607c',shapes:[
  box(7,11,34,27,6),
  path('M20 18.4v12.2a1.2 1.2 0 0 0 1.8 1l10-6.1a1.2 1.2 0 0 0 0-2l-10-6.1a1.2 1.2 0 0 0-1.8 1Z',cutout)]},
 workouts:{tile:'#6c7340',shapes:[box(4.5,18,6,12,2.4,white,tilt),box(12,13.5,6.5,21,2.8,white,tilt),box(17,21.6,14,4.8,1,white,tilt),box(29.5,13.5,6.5,21,2.8,white,tilt),box(37.5,18,6,12,2.4,white,tilt)]},
 finance:{tile:'#5c7a56',shapes:[box(8,12,32,27,5),box(26,20,15,12,4,cutout),dot(32,26,2.6)]},
 expenses:{tile:'#a45f2e',shapes:[path('M12 7h24a2 2 0 0 1 2 2v32l-4.7-3.2-4.6 3.2-4.7-3.2-4.7 3.2-4.6-3.2L10 41V9a2 2 0 0 1 2-2Z'),cut('M17.5 14h13M17.5 19.5h13M17.5 14h4.5c7 0 7 9.5 0 9.5h-4.5l9.5 9',2.8)]},
 learning:{tile:'#4a6fa5',shapes:[path('M22.6 14.6C18.8 11.8 13.9 10.8 8.5 11.2A1.6 1.6 0 0 0 7 12.8V33a1.6 1.6 0 0 0 1.7 1.6c5.3-.3 9.8.7 13.9 3.6Z'),path('M25.4 14.6c3.8-2.8 8.7-3.8 14.1-3.4A1.6 1.6 0 0 1 41 12.8V33a1.6 1.6 0 0 1-1.7 1.6c-5.3-.3-9.8.7-13.9 3.6Z'),cut('M12 18.5c2.3 0 4.3.4 6.2 1.2M12 25c2.3 0 4.3.4 6.2 1.2M36 18.5c-2.3 0-4.3.4-6.2 1.2M36 25c-2.3 0-4.3.4-6.2 1.2',2.4)]},
 outings:{tile:'#66774a',shapes:[path('M24 7a13 13 0 0 1 13 13c0 9-8 15-13 21C19 35 11 29 11 20A13 13 0 0 1 24 7Z'),dot(24,20,5,cutout)]},
 notifications:{tile:'#99664f',shapes:[
  path('M24 8a11 11 0 0 1 11 11c0 7 2 9.5 3.5 11a2 2 0 0 1-1.4 3.4H10.9a2 2 0 0 1-1.4-3.4C11 28.5 13 26 13 19A11 11 0 0 1 24 8Z'),
  path('M19.5 36h9a4.5 4.5 0 0 1-9 0Z')]},
 weather:{tile:'#4a7f94',shapes:[
  line('M31 6v3M42 17h-3M39 9l-2.2 2.2M22 9l2.2 2.2',white,3),
  dot(31,18,7.5),
  path('M13 39a8 8 0 0 1-1-16 11 11 0 0 1 21-1 8.5 8.5 0 0 1 2 17Z',white,edged)]},
 openitems:{tile:'#5b6672',shapes:[
  line('M15 14v20M33 34V21a7 7 0 0 0-7-7h-2',white,3.6),
  path('M26 8 18 14l8 6Z'),
  dot(15,13,5),dot(15,35,5),dot(33,35,5)]},
 credits:{tile:'#706b59',shapes:[
  path('m15 27-5 14 7-2 4 5 4-13Zm18 0 5 14-7-2-4 5-4-13Z'),
  dot(24,20,13,white,edged),
  path('m24 12.5 2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7Z',cutout)]}
};
