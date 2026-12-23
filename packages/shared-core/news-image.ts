// A saved story's image is requested by an opaque key made from the story id,
// never by a URL. The server alone maps the key back to a saved publisher image.
export const NEWS_IMAGE_PATH='/api/v1/intelligence/image/';
const KEY=/^[a-z]{2,4}_[A-Za-z0-9-]{1,120}$/;
export const isNewsImageKey=(v:unknown):v is string=>typeof v==='string'&&KEY.test(v);
export function newsImageKey(storyId:string):string|null{const key=storyId.replace(':','_');return isNewsImageKey(key)?key:null;}
