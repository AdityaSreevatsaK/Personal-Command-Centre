import React from 'react';
import {FESTIVAL_CREDITS} from '../intelligence/festival-images';
import {READER_SOURCE_LABELS} from '../intelligence/public-intelligence-model';
// Third-party work and data used by Taiyou Home. Credits a licence asks for beside
// the work itself, such as the weather ones, also stay where the work is shown.
const commons='https://commons.wikimedia.org/wiki/File:',cc0='https://creativecommons.org/publicdomain/zero/1.0/';
const link=(href:string,text:string)=><a href={href} target="_blank" rel="noopener noreferrer">{text}</a>;
const PHOTOS=[
 ['Dawn banner','Mountain sunrise','Mountain_sunrise_(Unsplash).jpg','Alice Donovan Rouse'],
 ['Day and dusk banners','Dolomites, Italy','Dolomites,_Italy_(Unsplash_5dld7m0ra8M).jpg','OLDSKOOL'],
 ['Night banner','Purple Milky Way Silverthorne','Purple_Milky_Way_Silverthorne_(Unsplash).jpg','Nathan Anderson']
] as const;
export function CreditsPage(){
 return <section className="ws-credits-page" aria-label="Credits">
  <h2>Credits</h2>
  <h3>Banner photos and moon</h3>
  <ul>{PHOTOS.map(([use,title,file,creator])=><li key={file}>{use}: {link(commons+file,title)} by {creator}, {link(cc0,'CC0 1.0')}, edited.</li>)}
   <li>Moon: {link('https://svs.gsfc.nasa.gov/4720/','CGI Moon Kit')}, NASA’s Scientific Visualization Studio, cropped to the disc.</li></ul>
  <h3>Weather, air quality and UV</h3>
  <ul><li>{link('https://open-meteo.com/','Weather data by Open-Meteo.com')}, {link('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')}, rounded.</li>
   <li>{link('https://open-meteo.com/en/docs/air-quality-api','Air quality and UV by Open-Meteo.com')}, using Copernicus (CAMS) air data, {link('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')}.</li></ul>
  <h3>News</h3>
  <p>Headlines and pictures belong to their publishers, and each one links to the publisher’s own page.</p>
  <ul>{Object.values(READER_SOURCE_LABELS).map(label=><li key={label}>{label}</li>)}</ul>
  <h3>Festival dates</h3>
  <p>The sources for each date are listed on the <a href="/festivals">Festivals page</a>.</p>
  <h3>Festival pictures</h3>
  <p>Pictures are cropped and resized. A cropped CC BY-SA picture is shared under the same licence.</p>
  <ul>{FESTIVAL_CREDITS.map(c=><li key={c.src}>{link(c.sourceUrl,c.title)}, {c.creator}, {c.licenceUrl?link(c.licenceUrl,c.licence):c.licence}</li>)}</ul>
 </section>;
}
