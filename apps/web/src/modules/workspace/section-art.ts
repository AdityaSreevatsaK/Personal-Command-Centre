// Original artwork for the app's sections, on a 48x48 grid. It is plain data so it
// needs no markup injection, style attributes or requests under the content policy.
// A fill of '@tile', '@paper' or '@gold' names one of the icon's own gradients.
export type Shape=readonly [tag:'path'|'rect'|'circle',attributes:Readonly<Record<string,string|number>>];
export type SectionArt=Readonly<{tile:readonly [string,string];shapes:readonly Shape[]}>;
export type SectionIconName='overview'|'news'|'calendar'|'planner'|'notes'|'prompts'|'wellness'|'applications'|'finance'|'entertainment'|'notifications'|'weather'|'openitems'|'credits';
export const gradients=(tile:readonly [string,string])=>({tile,paper:['#ffffff','#e6ecfa'],gold:['#ffe680','#ffa726']}) as const;

const path=(d:string,fill:string,more:Shape[1]={}):Shape=>['path',{d,fill,...more}];
const line=(d:string,stroke:string,width:number,more:Shape[1]={}):Shape=>['path',{d,fill:'none',stroke,strokeWidth:width,strokeLinecap:'round',strokeLinejoin:'round',...more}];
const box=(x:number,y:number,width:number,height:number,rx:number,fill:string,more:Shape[1]={}):Shape=>['rect',{x,y,width,height,rx,fill,...more}];
const dot=(cx:number,cy:number,r:number,fill:string,more:Shape[1]={}):Shape=>['circle',{cx,cy,r,fill,...more}];
// The same soft shadow under every foreground object keeps the set consistent.
const shade={opacity:.2};

export const sectionArt:Readonly<Record<SectionIconName,SectionArt>>={
 overview:{tile:['#6fb1ff','#4b55d9'],shapes:[
  path('M9 24 24 11l15 13v14a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3Z','#10185a',{...shade,transform:'translate(1.5 2)'}),
  path('M11 22h26v15a3 3 0 0 1-3 3H14a3 3 0 0 1-3-3Z','@paper'),
  line('M8 24 24 10l16 14','@gold',5),
  box(20,28,8,12,2.5,'#4b55d9')]},
 news:{tile:['#4fc3f7','#2b5bd7'],shapes:[
  box(12,13,28,27,4,'#0b1f6b',shade),
  box(27,13,13,25,4,'#b9d4ff'),
  box(8,10,27,28,4,'@paper'),
  box(12,14,19,4.5,1.5,'#2b5bd7'),
  box(12,22,9,8,2,'#ff7a59'),
  path('m12 30 3.5-4 2.5 2.5 1.5-1.5 1.5 3Z','@gold'),
  line('M24 23h7M24 28h7M12 34h19','#8a9ac4',2)]},
 calendar:{tile:['#ffb347','#e0407b'],shapes:[
  box(9,13,32,29,6,'#5c0b3a',shade),
  box(8,11,32,29,6,'@paper'),
  path('M8 17a6 6 0 0 1 6-6h20a6 6 0 0 1 6 6v3H8Z','#b3246b'),
  line('M16 8v6M32 8v6','#ffffff',3.5),
  path('m24 22 2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.6-4.8 2.6.9-5.4-3.9-3.8 5.4-.8Z','@gold',{stroke:'#f07b1d',strokeWidth:1,strokeLinejoin:'round'}),
  dot(13,25,1.8,'#2bb673'),dot(35,25,1.8,'#4b7bec'),dot(13,35,1.8,'#8e5bd9'),dot(35,35,1.8,'#ff6b6b')]},
 planner:{tile:['#5fe0b0','#0f8f8a'],shapes:[
  box(12,11,27,32,5,'#043b3a',shade),
  box(10,9,28,32,5,'@paper'),
  box(17,6,14,7,3,'@gold'),
  line('m15 20 2.5 2.5 4.5-5M15 30l2.5 2.5 4.5-5','#12a46e',3),
  line('M26 21h7M26 31h7','#7f94ad',2.6)]},
 notes:{tile:['#ffd45c','#f2792b'],shapes:[
  path('M11 9h19l9 9v22a3 3 0 0 1-3 3H14a3 3 0 0 1-3-3Z','#6b2a00',shade),
  path('M9 10a3 3 0 0 1 3-3h17l9 9v22a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3Z','@paper'),
  path('M29 7v6a3 3 0 0 0 3 3h6Z','#ffc04d'),
  line('M15 18h9M15 24h13M15 30h7','#8f9cb8',2.2),
  path('m22 41 2-7 13-13 5 5-13 13Z','#5b54d6'),
  path('m22 41 2-7 5 5Z','#ffe0b8'),
  path('m34 24 3-3a2 2 0 0 1 2.800 0l2.2 2.2a2 2 0 0 1 0 2.8l-3 3Z','#ff6f91')]},
 prompts:{tile:['#b388ff','#5b37c9'],shapes:[
  path('M9 16a7 7 0 0 1 7-7h18a7 7 0 0 1 7 7v12a7 7 0 0 1-7 7H23l-10 7 2-7a7 7 0 0 1-6-7Z','#200a63',shade),
  path('M7 14a7 7 0 0 1 7-7h18a7 7 0 0 1 7 7v12a7 7 0 0 1-7 7H21l-10 8 2-8a7 7 0 0 1-6-7Z','@paper'),
  path('M22 11c1.400 6 3 7.600 9 9-6 1.400-7.600 3-9 9-1.400-6-3-7.600-9-9 6-1.400 7.600-3 9-9Z','#7c4dff'),
  path('M36 27c1 4 2 5 6 6-4 1-5 2-6 6-1-4-2-5-6-6 4-1 5-2 6-6Z','@gold')]},
 wellness:{tile:['#ff8fa3','#d6336c'],shapes:[
  path('M24 42C12 33 7 27 7 19.5A9.5 9.5 0 0 1 24 14a9.5 9.5 0 0 1 17 5.500C41 27 36 33 24 42Z','#5c0626',{...shade,transform:'translate(1 2)'}),
  path('M24 40C12 31 7 25 7 17.5A9.5 9.5 0 0 1 24 12a9.5 9.5 0 0 1 17 5.500C41 25 36 31 24 40Z','@paper'),
  line('M9 24h9l3-7 6 13 3.500-6H39','#e0305f',3.200)]},
 applications:{tile:['#7b8cff','#3a2f9e'],shapes:[
  box(10,11,13,13,4,'#0d0848',shade),box(27,11,13,13,4,'#0d0848',shade),box(10,28,13,13,4,'#0d0848',shade),box(27,28,13,13,4,'#0d0848',shade),
  box(9,9,13,13,4,'#ff7a70'),
  box(26,9,13,13,4,'@gold'),
  box(9,26,13,13,4,'#45d6a6'),
  dot(32.500,32.500,7,'@paper'),
  line('M32.500 29.500v6M29.500 32.500h6','#3a2f9e',2.400)]},
 finance:{tile:['#63d471','#11795a'],shapes:[
  box(9,15,33,26,6,'#033224',shade),
  path('M10 16 29 8a3 3 0 0 1 4 2l2 6Z','#c8f0d4'),
  box(7,14,33,25,6,'@paper'),
  path('M28 21h13v11H28a5.500 5.500 0 0 1 0-11Z','#1c9a6c'),
  dot(29.500,26.500,2.200,'#ffffff'),
  dot(16,30,9,'@gold',{stroke:'#d9820f',strokeWidth:1.500}),
  line('M12.500 26h7M12.500 29h7M14 26c5 0 5 6 0 6h-1l5.500 4.500','#8a4b00',1.800)]},
 entertainment:{tile:['#f06bd0','#6a2fbf'],shapes:[
  box(10,18,31,23,5,'#2c0752',shade),
  box(8,17,32,22,5,'@paper'),
  path('M8 17 7 12a3 3 0 0 1 2.300-3.500l25-5a3 3 0 0 1 3.500 2.300l1 5Z','#2f2a5a'),
  path('m12 8 6 7 6-1.200-6-7Zm13-2.600 6 7 6-1.200-6-7Z','@gold'),
  path('M20 22.500v11a1.500 1.500 0 0 0 2.300 1.300l9-5.500a1.500 1.500 0 0 0 0-2.600l-9-5.500a1.500 1.500 0 0 0-2.300 1.300Z','#d83a9e')]},
 notifications:{tile:['#ffa05c','#e0483d'],shapes:[
  path('M13 33c4-4 2-14 6-19a8 8 0 0 1 12 0c4 5 2 15 6 19Z','#5a0d05',{...shade,transform:'translate(1 2.500)'}),
  path('M11 32c5-4 2-14 7-19a9 9 0 0 1 12 0c5 5 2 15 7 19a1.800 1.800 0 0 1-1 3H12a1.800 1.800 0 0 1-1-3Z','@paper'),
  path('M19 37h10a5 5 0 0 1-10 0Z','@gold'),
  dot(34,13,6,'@gold',{stroke:'#ffffff',strokeWidth:2})]},
 weather:{tile:['#7fd0ff','#2f6fd6'],shapes:[
  line('M31 6v3M42 17h-3M39 9l-2.200 2.200M22 9l2.200 2.200','#ffe680',2.600),
  dot(31,18,8.500,'@gold'),
  path('M13 40a8 8 0 0 1-1-16 11 11 0 0 1 21-1 8.500 8.500 0 0 1 2 17Z','#0a2f6b',{...shade,transform:'translate(1 2)'}),
  path('M13 38a8 8 0 0 1-1-16 11 11 0 0 1 21-1 8.500 8.500 0 0 1 2 17Z','@paper')]},
 openitems:{tile:['#4dd6d0','#2560a8'],shapes:[
  box(10,11,31,32,6,'#05274d',shade),
  box(8,9,31,32,6,'@paper'),
  line('M16 18v14','#2560a8',3),
  line('M31 32v-9a5 5 0 0 0-5-5h-3m3.500-4-4 4 4 4','#7c4dff',3),
  dot(16,16,3.500,'#2560a8'),dot(16,33,3.500,'#2560a8'),dot(31,33,3.500,'#7c4dff'),
  dot(37,11,6.500,'@gold',{stroke:'#ffffff',strokeWidth:2})]},
 credits:{tile:['#c58cf2','#7a3b8f'],shapes:[
  path('m14 26-5 15 7-2 4 5 5-15Zm20 0 5 15-7-2-4 5-5-15Z','#ff6f91'),
  dot(25,23,14,'#2e0a3d',shade),
  dot(24,21,14,'@gold'),
  dot(24,21,10,'@paper'),
  path('M24 28c-5-3.500-7-6-7-8.800a3.800 3.800 0 0 1 7-2 3.800 3.800 0 0 1 7 2c0 2.800-2 5.300-7 8.800Z','#e0407b')]}
};
