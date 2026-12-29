// The pictures of an exercise, shared by the browser, the server and the operator's script: shape,
// limits and the check that they really are WebP. Pure functions: no storage, network or logging.
import {exact} from './wellness';
import {text} from './workouts';
export const PICTURE_LIMITS={frames:2,frameBytes:60*1024,bytes:110*1024,exercises:120,side:1600,alt:120} as const;
// `data` is the WebP file in base64, as a data: address takes it. The rest but `alt` is what the file itself says.
export type Picture=Readonly<{data:string;width:number;height:number;animated:boolean;alt:string}>;
// In the order shown: start and end position, or one still or moving picture.
export type Pictures=Readonly<{frames:readonly Picture[]}>;
export type ReadPictures=Pictures&Readonly<{profileId:string;exerciseId:string;revision:number}>;
export type WebpInfo=Pick<Picture,'width'|'height'|'animated'>;
// A still or moving WebP file and nothing beside it. EXIF and XMP can hold a place, a name or a source,
// and so can a colour profile (ICCP), so pictures are saved without one.
const PLAIN=/^VP8[ L]$/,STILL=/^VP8X(?:ALPH)?VP8[ L]$/,MOVING=/^VP8XANIM(?:ANMF)+$/,FRAME=/^(?:ALPH)?VP8[ L]$/;
type Part=Readonly<{kind:string;data:number;size:number}>;
type Sides=readonly [width:number,height:number];
// The file is text with one byte in each character.
function number(file:string,at:number,bytes:number):number{let sum=0;for(let i=bytes-1;i>=0;i--)sum=sum*256+file.charCodeAt(at+i);return sum;}
// The parts that follow each other from `at` and fill the file exactly up to `end`.
function partsOf(file:string,at:number,end:number):readonly Part[]|null{
 const parts:Part[]=[];
 while(at<end){
  const kind=file.slice(at,at+4),size=number(file,at+4,4),data=at+8;at=data+size+size%2;
  if(!(at<=end))return null;
  parts.push({kind,data,size});
 }
 return parts;
}
const kindsOf=(parts:readonly Part[])=>parts.map(({kind})=>kind).join('');
const lessOne=(file:string,at:number):Sides=>[number(file,at,3)+1,number(file,at+3,3)+1];
function imageSides(file:string,{kind,data,size}:Part):Sides|null{
 if(kind==='VP8 '&&size>=10&&number(file,data,1)%2===0&&number(file,data+3,3)===0x2a019d)return [number(file,data+6,2)&0x3fff,number(file,data+8,2)&0x3fff];
 if(kind==='VP8L'&&size>=5&&number(file,data,1)===0x2f){const sizes=number(file,data+1,4);return [(sizes&0x3fff)+1,(sizes>>>14&0x3fff)+1];}
 return null;
}
// A frame: 16 bytes with its place on the canvas, its size and its time, then one image of just that size.
function frameFits(file:string,{data,size}:Part,canvas:Sides):boolean{
 const parts=partsOf(file,data+16,data+size),image=parts&&FRAME.test(kindsOf(parts))?imageSides(file,parts.at(-1)!):null,sides=lessOne(file,data+6);
 return image!==null&&[0,1].every(i=>image[i]===sides[i]&&number(file,data+3*i,3)*2+sides[i]!<=canvas[i]!);
}
// Reads the container and the sizes in it. Null for anything else. It does not decode the image: a
// browser that cannot do that shows the text of the picture.
export function webpInfo(file:string):WebpInfo|null{
 if(!file.startsWith('RIFF')||file.slice(8,12)!=='WEBP'||number(file,4,4)+8!==file.length)return null;
 const parts=partsOf(file,12,file.length);if(!parts)return null;
 const kinds=kindsOf(parts),animated=MOVING.test(kinds);if(!animated&&!PLAIN.test(kinds)&&!STILL.test(kinds))return null;
 const first=parts[0]!,image=animated?null:imageSides(file,parts.at(-1)!),sides=first.kind!=='VP8X'?image:first.size===10?lessOne(file,first.data+4):null;
 if(!sides||!sides.every(side=>side>=1&&side<=PICTURE_LIMITS.side))return null;
 // The settings of an animation have 6 bytes, so that nothing else hides there.
 const fits=animated?parts[1]!.size===6&&parts.slice(2).every(part=>frameFits(file,part,sides)):image!==null&&image[0]===sides[0]&&image[1]===sides[1];
 return fits?{width:sides[0],height:sides[1],animated}:null;
}
const bytesOf=(data:string)=>data.length/4*3-(data.endsWith('==')?2:data.endsWith('=')?1:0);
function decodePicture(v:unknown):Picture|null{
 if(!exact(v,['data','width','height','animated','alt'])||typeof v.data!=='string'||v.data.length>PICTURE_LIMITS.frameBytes*4/3||!text(v.alt,1,PICTURE_LIMITS.alt))return null;
 const {data,width,height,animated,alt}=v;let file:string;
 try{file=atob(data);}catch{return null;}
 // Only the full form: atob would also pass over spaces and missing padding.
 if(data.length%4||file.length!==bytesOf(data))return null;
 const info=webpInfo(file);
 return info&&info.width===width&&info.height===height&&info.animated===animated?Object.freeze({data,...info,alt}):null;
}
export function decodePictures(v:unknown):Pictures|null{
 if(!exact(v,['frames'])||!Array.isArray(v.frames)||v.frames.length<1||v.frames.length>PICTURE_LIMITS.frames)return null;
 const frames:Picture[]=[];let bytes=0;
 for(const raw of v.frames){const frame=decodePicture(raw);if(!frame)return null;bytes+=bytesOf(frame.data);frames.push(frame);}
 return bytes<=PICTURE_LIMITS.bytes?Object.freeze({frames:Object.freeze(frames)}):null;
}
