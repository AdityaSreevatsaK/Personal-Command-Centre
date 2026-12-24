import React from 'react';
import {SectionIcon} from './SectionIcon';
import type {SectionIconName} from './section-art';
// Controls stay as one-colour line glyphs; sections get their tiles.
type GlyphName='menu'|'bell'|'settings'|'arrow'|'close'|'sun'|'plus'|'edit'|'search'|'home'|'list';
export type HomeIconName=GlyphName|SectionIconName;
const paths:Record<GlyphName,string>={menu:'M4 6h16M4 12h16M4 18h16',bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',arrow:'M5 12h14m-6-6 6 6-6 6',plus:'M12 5v14M5 12h14',close:'M6 6l12 12M18 6 6 18',sun:'M12 3v2m0 14v2M3 12h2m14 0h2M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10',home:'M3 11 12 4l9 7M6 9v11h12V9',list:'M4 4h16v16H4zM8 9l2 2 5-5M8 16h8',search:'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14M20 20l-4-4',edit:'M4 20h4L19 9l-4-4L4 16v4M13.5 6.5l4 4'};
const isGlyph=(name:HomeIconName):name is GlyphName=>Object.hasOwn(paths,name);
export function HomeIcon({name}:{name:HomeIconName}){return isGlyph(name)?<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>:<SectionIcon name={name}/>;}
