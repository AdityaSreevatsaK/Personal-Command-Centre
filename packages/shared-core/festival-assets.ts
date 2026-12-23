// Exact names of the reviewed festival pictures the owner app may serve. No wildcard.
export const FESTIVAL_PICTURE_NAMES=['akshaya-tritiya',
 'ayudha-puja',
 'bali-padyami',
 'christmas',
 'deepavali',
 'eid-al-adha',
 'eid-al-fitr',
 'eid-milad',
 'ganesha-chaturthi',
 'good-friday',
 'gowri-habba',
 'guru-purnima',
 'hanuma-jayanti',
 'holi',
 'krishna-janmashtami',
 'maha-shivaratri',
 'mahavira-jayanti',
 'makara-sankranti',
 'muharram',
 'nagara-panchami',
 'naraka-chaturdashi',
 'navaratri',
 'raksha-bandhan',
 'rama-navami',
 'ugadi',
 'vaikuntha-ekadashi',
 'varalakshmi',
 'vijayadashami'] as const;
export type FestivalPictureName=typeof FESTIVAL_PICTURE_NAMES[number];
export const festivalAssetPath=(name:FestivalPictureName):string=>'/assets/festival-'+name+'.webp';
const PATHS:ReadonlySet<string>=new Set(FESTIVAL_PICTURE_NAMES.map(festivalAssetPath));
export const isFestivalAsset=(path:string):boolean=>PATHS.has(path);
