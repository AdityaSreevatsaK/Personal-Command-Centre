// The sign-in page, its message pages and the /join pages: the homepage's sky and mountains, drawn.
// Everything here is fixed text except the greeting and one word for the time of day,
// both taken from the Worker's clock. Nothing from a request may be added to it.
// No script, style attribute or outside file: the policy allows one style block by hash.
import {greetingAt,skyPhase} from '../../../../packages/shared-core/day-phase';
export type SignInView='sign-in'|'not-configured'|'failed'|'unavailable';
// `.home` pages are a grid of sky, mountains and hill. --tall is the height of the drawing, whose highest peak
// stands at 81% of it; --flat lowers the mountains in wide, short windows. Each sun is placed inside its row,
// at dawn and dusk in a dip of the ridge. `.noted` pages keep their words on the left.
// --shade darkens the sky behind the words. Keep them at 4.5:1 or better in all four.
// `.noted` pages add a sentence, which reaches further down the sky: smaller windows
// get a darker sky behind it, and short ones no sun. `.link` is a /join page: larger
// words and button, for someone who rarely sees it, and no sun or stars on tablets,
// where they would sit behind the words.
const css=`*{box-sizing:border-box}
.dawn{--top:#35457c;--middle:#8b6d8d;--low:#f0a063;--far:#a9788a;--mid:#6d4f6b;--lit:#e39a72;--near:#3d2f4a;--front:#1d1830;--haze:#e7a27c;--sun:#ffe3ab;--glow:#ffb05c;--shade:#1b1c3a}
.day{--top:#165098;--middle:#3f86c9;--low:#b5d5ea;--far:#8fb0cb;--mid:#55748f;--lit:#c4d8e6;--near:#2e4a63;--front:#14273a;--haze:#b9d3e4;--sun:#fffbe9;--glow:#fff0b8;--shade:#0b2a52}
.dusk{--top:#1f2250;--middle:#8a4a6c;--low:#f39a5c;--far:#8b5470;--mid:#57395a;--lit:#d0785f;--near:#33233f;--front:#170f25;--haze:#c9715f;--sun:#ffd08a;--glow:#ff8a45;--shade:#1a1836}
.night{--top:#060a18;--middle:#111d38;--low:#2b3f63;--far:#22324f;--mid:#182640;--lit:#4d648a;--near:#0f1a2e;--front:#070d19;--haze:#2c4064;--sun:#f3f1ea;--glow:#a9bfe6;--shade:#050914}
html{background:var(--top);color:#fff;color-scheme:dark}
body{margin:0;min-width:300px;font-family:Inter,"Segoe UI",-apple-system,BlinkMacSystemFont,Arial,sans-serif}
main{position:relative;isolation:isolate;display:flex;align-items:center;min-height:100vh;min-height:100dvh;padding:48px 9vw 21vh;overflow:hidden;background:linear-gradient(var(--top),var(--middle) 44%,var(--low) 76%)}
main::before{content:"";position:absolute;inset:0;z-index:-1;background:radial-gradient(ellipse 62% 80% at 8% 34%,var(--shade),transparent);opacity:.62}
.sun{position:absolute;z-index:-2;left:70%;bottom:37%;width:128px;height:128px;margin:-64px;border-radius:50%;background:radial-gradient(closest-side,#fff 34%,var(--sun));box-shadow:0 0 10px 3px var(--sun),0 0 40px 10px var(--sun),0 0 170px 90px var(--glow);outline:2px solid var(--sun);outline-offset:-1px;animation:rise 1.4s cubic-bezier(.2,.7,.2,1)}
.day .sun{bottom:73%}
.dusk .sun{left:80%;bottom:31%}
.night .sun{left:73%;bottom:74%;width:92px;height:92px;margin:-46px;background:radial-gradient(ellipse at 34% 38%,#8f95a52e,transparent 30%),radial-gradient(ellipse at 56% 58%,#8f95a526,transparent 34%),radial-gradient(circle at 42% 40%,#fbfaf6 40%,#cfd3de);box-shadow:0 0 26px 2px #cfdcf59c,0 0 120px 44px #8fa8d64d}
@keyframes rise{from{transform:translateY(46px);opacity:0}}
svg{position:absolute;z-index:-2;left:0;bottom:0;width:100%;height:50%;overflow:visible}
.a{stop-color:var(--far)}.b{stop-color:var(--mid)}.c{stop-color:var(--near)}.h{stop-color:var(--haze)}.l{stop-color:var(--lit)}.f{fill:var(--front)}
.s{display:none;stroke:#fff;stroke-width:2.2;stroke-linecap:round;opacity:.75}
.night .s{display:block}
.entry{width:100%;max-width:372px}
p{margin:0 0 6px;font-size:1.125rem}
h1{margin:0;font:500 min(15vw,2rem + 6.2vw,14vh,9rem)/1.08 Georgia,"Times New Roman",serif;letter-spacing:-.02em}
p,h1{text-shadow:0 1px 16px var(--shade)}
.message h1{margin-bottom:14px;font-size:clamp(1.9rem,8.4vw,2.5rem)}
.note{margin:0 0 26px;line-height:1.5}
form{margin:0}
.action{display:block;width:100%;min-height:52px;padding:14px 22px;border:1px solid transparent;border-radius:12px;background:#fff4df;color:#1c1a2e;font-family:inherit;font-size:1rem;font-weight:600;line-height:1.35;text-align:center;text-decoration:none;cursor:pointer}
.action:hover{background:#fff}
.action:focus-visible{outline:3px solid #fff;outline-offset:3px;box-shadow:0 0 0 3px #0d1428}
@media(min-width:1251px){.link .entry{max-width:440px}}
.link .note{margin-bottom:14px;font-size:1.1875rem}
.link .action{min-height:60px;margin-top:28px;padding:16px 22px;font-size:1.1875rem}
@media(max-width:700px){main{align-items:flex-start;padding:13vh 24px min(340px,42vh)}
.entry{max-width:440px;margin:0 auto}
main::before{background:linear-gradient(var(--shade),transparent 62%)}
.sun,.dusk .sun{left:66%;bottom:min(290px,35vh);width:96px;height:96px;margin:-48px}
.dusk .sun{bottom:min(262px,31vh)}
.day .sun{left:30%;bottom:min(345px,38vh)}
.night .sun{left:28%;bottom:min(330px,38vh);width:72px;height:72px;margin:-36px}
svg{height:min(360px,43vh)}
.night .u{display:none}}
.home{--tall:max(31.25vw,43vh);--flat:1;--size:min(14vh,128px);display:grid;align-items:center;grid-template:1fr auto auto/100%;padding:0 0 clamp(20px,5.5vh,52px)}
.home::before{z-index:-3;grid-row:1/2;background:radial-gradient(ellipse 60% 60% at 50% 40%,var(--shade),transparent)}
.home h1{margin:3vh 0;white-space:nowrap}
.home h1,.home .entry{text-align:center}
.home svg{position:relative;grid-row:2;height:var(--tall);margin-top:calc(var(--tall)*(.81*var(--flat) - 1));transform:scaleY(var(--flat));transform-origin:bottom}
.home .sun{grid-row:2/3;left:calc(50% + var(--tall)*1.02);bottom:87%;width:var(--size);height:var(--size);margin:calc(var(--size)/-2);box-shadow:0 0 10px 3px var(--sun),0 0 calc(var(--size)*.3) calc(var(--size)*.08) var(--sun),0 0 var(--size) calc(var(--size)*.44) var(--glow)}
.day .home .sun,.night .home .sun{z-index:-1;grid-row:1/2;left:87%;bottom:56%}
.night .home{--size:min(10vh,92px)}
.home .n{display:none}
.home .entry{max-width:none;padding:0 24px}
.home p{margin:0 0 16px;font-size:clamp(1.125rem,1rem + .3vw,1.25rem);line-height:1.4}
.home p span{display:inline-block}
.home form{max-width:400px;margin:auto}
@media(min-aspect-ratio:2/1){.home{--flat:.75}}
@media(max-aspect-ratio:4/3){.home{--size:min(11vh,128px)}
.night .home{--size:min(8.5vh,92px)}
.home::before{background:linear-gradient(var(--shade) 20%,transparent)}
.home h1{margin-bottom:16vh}
.home .sun{left:calc(50% - var(--tall)*.11)}
.day .home .sun,.night .home .sun{left:50%;bottom:27%}
.home .u{display:none}}
@media(max-width:1200px){.noted::before{background:radial-gradient(ellipse 72% 66% at 8% 42%,var(--shade) 30%,transparent);opacity:.8}}
@media(max-width:700px){.noted::before{background:linear-gradient(var(--shade) 34%,transparent 60%)}}
@media(min-width:701px) and (max-width:1000px){.link .sun,.link .s{display:none}}
@media(max-height:700px){.noted::before{background:linear-gradient(var(--shade) 55%,transparent);opacity:.8}.noted .sun{display:none}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
@media(forced-colors:active){svg,.sun{display:none}}`;
// Our own drawing, not the homepage photograph. Path s u holds the highest stars, hidden on phones behind the words,
// and s n those behind the large name. The front hill reaches far below the drawing, to lie under the button.
const scene=`<div class="sun" aria-hidden="true"></div><svg viewBox="0 0 1600 500" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs>
<linearGradient id="a" x1="0" y1="110" x2="0" y2="330" gradientUnits="userSpaceOnUse"><stop class="a"/><stop offset="1" class="h"/></linearGradient>
<linearGradient id="b" x1="0" y1="90" x2="0" y2="560" gradientUnits="userSpaceOnUse"><stop class="b"/><stop offset="1" class="h"/></linearGradient>
<linearGradient id="c" x1="0" y1="320" x2="0" y2="520" gradientUnits="userSpaceOnUse"><stop class="c"/><stop offset="1" class="h"/></linearGradient>
<linearGradient id="l" x1="0" y1="110" x2="0" y2="470" gradientUnits="userSpaceOnUse"><stop class="l"/><stop offset="1" class="h" stop-opacity=".1"/></linearGradient>
<linearGradient id="m" x1="0" y1="310" x2="0" y2="430" gradientUnits="userSpaceOnUse"><stop class="l"/><stop offset="1" class="h" stop-opacity="0"/></linearGradient>
</defs>
<path class="s" d="M701 113h0M961 182h0M1167 197h0M1586 -10h0M1304 -52h0M815 127h0M709 195h0M1304 -250h0M1599 -46h0M1290 89h0M1286 106h0M1374 -69h0M1134 192h0M1580 1h0M1407 53h0M1099 111h0M1266 -230h0M1363 -15h0M1467 -126h0M1314 111h0M1562 -160h0M1560 -56h0M1352 74h0M1358 191h0M1402 -82h0M1327 -56h0M784 99h0M892 138h0"/>
<path class="s n" d="M847 -224h0M787 68h0M1003 -21h0M822 -64h0M755 -202h0M767 7h0M872 -14h0M700 -13h0M834 -50h0M698 67h0M688 -9h0M1190 -61h0M988 -194h0M706 -96h0M786 33h0M820 -183h0M1198 -37h0M958 -183h0M744 -13h0M881 -127h0"/>
<path class="s u" d="M681 -340h0M1253 -251h0M1161 -329h0M1336 -269h0M965 -339h0M1273 -415h0M1265 -344h0M964 -316h0M1105 -346h0M1574 -398h0M884 -413h0M1154 -333h0M1023 -402h0M1450 -409h0M710 -393h0M686 -331h0"/>
<path fill="url(#a)" d="M0 250L23 240L53 221L87 200L150 196L176 201L199 200L220 214L260 232L320 210L357 187L381 170L420 150L452 161L471 177L501 184L520 205L559 188L589 160L634 142L660 132L677 153L702 167L739 182L760 190L796 175L815 150L856 129L900 120L931 130L958 155L991 167L1010 170L1046 153L1089 120L1121 119L1180 110L1212 132L1230 153L1269 167L1300 180L1348 170L1379 162L1424 161L1450 140L1485 157L1524 161L1562 177L1600 205V500H0Z"/>
<path fill="url(#b)" d="M0 330L17 312L28 302L39 291L47 279L74 268L98 273L117 276L130 268L150 265L162 268L174 272L193 279L201 294L209 303L224 310L235 318L252 307L278 293L293 291L306 280L327 260L354 253L372 250L390 236L405 240L415 251L424 260L432 267L442 271L449 276L463 284L480 300L489 294L494 286L504 279L520 271L533 270L549 267L571 253L585 250L590 258L595 263L602 270L607 274L616 278L628 285L635 292L640 296L649 289L663 280L673 275L679 272L688 260L699 249L706 235L716 226L720 222L724 216L732 213L736 209L746 204L752 194L759 187L768 176L780 167L791 156L805 152L816 143L821 133L829 120L834 107L842 96L850 104L854 110L866 117L873 120L879 125L890 135L896 141L902 150L912 158L923 164L933 174L942 185L949 190L957 199L964 205L968 214L973 208L982 199L992 193L1004 181L1012 173L1021 166L1033 161L1040 158L1050 170L1061 184L1069 194L1081 198L1091 207L1099 221L1110 237L1120 252L1150 241L1175 245L1189 227L1211 217L1222 208L1240 192L1252 180L1262 176L1279 182L1295 190L1318 211L1339 218L1347 241L1359 261L1375 278L1385 290L1397 284L1408 285L1417 284L1427 277L1443 269L1457 255L1475 241L1490 232L1504 246L1520 250L1537 255L1551 258L1560 271L1569 284L1586 290L1600 300V500H0Z"/>
<path fill="url(#l)" opacity=".8" d="M130 268L150 265L162 268L174 272L193 279L201 294L209 303L224 310L235 318L174 356L155 324L132 306L138 296L147 286L138 275L130 268ZM390 236L405 240L415 251L424 260L432 267L442 271L449 276L463 284L480 300L428 348L409 311L392 284L397 271L404 259L395 250L390 236ZM585 250L590 258L595 263L602 270L607 274L616 278L628 285L635 292L640 296L608 331L600 308L586 285L590 277L594 267L590 258L585 250ZM842 96L850 104L854 110L866 117L873 120L879 125L890 135L896 141L902 150L912 158L923 164L933 174L942 185L949 190L957 199L964 205L968 214L895 303L867 237L845 185L855 158L862 138L853 113L842 96ZM1040 158L1050 170L1061 184L1069 194L1081 198L1091 207L1099 221L1110 237L1120 252L1074 323L1060 279L1042 229L1046 212L1053 192L1048 173L1040 158ZM1262 176L1279 182L1295 190L1318 211L1339 218L1347 241L1359 261L1375 278L1385 290L1314 376L1291 320L1264 262L1274 235L1282 217L1269 198L1262 176ZM1490 232L1504 246L1520 250L1537 255L1551 258L1560 271L1569 284L1586 290L1600 300L1536 351L1520 320L1492 283L1500 266L1508 256L1498 246L1490 232Z"/>
<path fill="url(#c)" d="M0 392L30 388L47 389L65 380L81 375L100 373L133 366L156 356L170 344L185 347L207 356L230 364L249 376L265 383L281 389L291 395L300 398L319 388L329 385L353 380L378 380L401 363L435 349L451 340L470 338L488 354L507 362L526 366L547 372L561 377L572 387L583 390L590 392L607 378L621 366L631 358L648 349L682 336L702 330L724 333L740 330L754 336L764 341L780 346L790 347L818 362L841 380L862 390L880 392L897 376L908 363L923 349L943 338L964 332L993 339L1018 335L1060 318L1080 333L1097 344L1129 351L1148 357L1161 359L1181 365L1190 376L1200 384L1228 376L1262 356L1278 351L1296 346L1312 343L1334 335L1357 330L1370 326L1383 323L1397 324L1417 329L1440 334L1455 343L1474 353L1487 362L1500 372L1513 365L1531 363L1551 353L1565 350L1575 349L1585 347L1591 345L1600 340V500H0Z"/>
<path fill="url(#m)" opacity=".3" d="M170 344L185 347L207 356L230 364L249 376L265 383L281 389L291 395L300 398L225 439L204 405L173 385L182 372L191 363L181 354L170 344ZM470 338L488 354L507 362L526 366L547 372L561 377L572 387L583 390L590 392L520 433L499 398L472 379L479 365L489 357L479 343L470 338ZM740 330L754 336L764 341L780 346L790 347L818 362L841 380L862 390L880 392L799 439L771 405L743 377L755 366L762 352L751 339L740 330ZM1060 318L1080 333L1097 344L1129 351L1148 357L1161 359L1181 365L1190 376L1200 384L1119 434L1085 394L1063 368L1071 356L1082 342L1068 334L1060 318ZM1370 326L1383 323L1397 324L1417 329L1440 334L1455 343L1474 353L1487 362L1500 372L1425 407L1402 373L1373 361L1380 350L1391 343L1380 331L1370 326Z"/>
<path class="f" d="M0 452C180 408 330 424 520 446S860 470 1040 436 1400 398 1600 430V1400H0Z"/>
</svg>`;
// Heading, notes and action go into the page as they are: fixed text from the code only.
export type FixedMessage=Readonly<{heading:string;notes:readonly string[];action?:string}>;
const message=({heading,notes,action=''}:FixedMessage)=>`<section class="entry message"><p>Taiyou Home</p><h1>${heading}</h1>${notes.map(note=>`<p class="note">${note}</p>`).join('')}${action}</section>`;
const welcome=(line:string,action='')=>`<h1>Taiyou Home</h1><section class="entry"><p>${line}</p>${action}</section>`;
// Any other greeting is the small hours' "Good night", which reads as a goodbye on the way in.
const reasons:Readonly<Record<string,string>>={'Good morning':'start your day','Good afternoon':'carry on','Good evening':'wrap up the day'};
const invitation=(greeting:string)=>{const reason=reasons[greeting];return reason?`${greeting}. <span>Sign in to ${reason}.</span>`:'Welcome back. <span>Sign in to continue.</span>';};
const views:Readonly<Record<SignInView,(greeting:string)=>string>>={
 'sign-in':greeting=>welcome(invitation(greeting),'<form action="/api/v1/auth/start" method="post"><button class="action" type="submit">Sign in with Hugging Face</button></form>'),
 'not-configured':()=>welcome('Sign-in is not configured.'),
 // One wording for every failure, so the page never hints at the reason.
 failed:()=>message({heading:'Sign-in did not work',notes:['Please go back to the start and try again.'],action:'<a class="action" href="/">Try again</a>'}),
 unavailable:()=>message({heading:'Workspace access unavailable',notes:['Close this window and use the approved access recovery procedure.']})
};
// `styleSource` is the policy's name for exactly the style block in `html`.
export type SkyPage=Readonly<{html:string;styleSource:string}>;
async function skyPage(kind:string,words:string,now:number):Promise<SkyPage>{
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(css));
 return {
  styleSource:"'sha256-"+btoa(String.fromCharCode(...new Uint8Array(digest)))+"'",
  html:`<!doctype html><html lang="en" class="${skyPhase(now)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Taiyou Home</title><style>${css}</style></head><body><main${kind&&` class="${kind}"`}>${scene}${words}</main></body></html>`
 };
}
export const signInPage=(view:SignInView,now:number):Promise<SkyPage>=>skyPage(view==='sign-in'||view==='not-configured'?'home':'noted',views[view](greetingAt(now)),now);
export const linkPage=(words:FixedMessage,now:number):Promise<SkyPage>=>skyPage('noted link',message(words),now);
