import {festivalAssetPath,type FestivalPictureName} from '../../../../../packages/shared-core/festival-assets';
// Public domain or CC0 works only, each checked on its own Commons or museum
// record on 23 December 2026. Shipped as 512x640 crops without metadata.
type Work=Readonly<{alt:string;title:string;creator:string;licence:'Public domain'|'CC0';sourceUrl:string}>;
const WORKS:Readonly<Record<FestivalPictureName,Work>>={
 'akshaya-tritiya':{alt:'Vishnu and Lakshmi enthroned on the shoulders of Garuda',title:'Garuda carrying Vishnu and Lakshmi',creator:'Unknown artist, about 1820',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:Lakshmi_Vishnu.jpg'},
 'ayudha-puja':{alt:'Saraswati playing the veena beside a river, with a peacock',title:'Saraswati',creator:'Raja Ravi Varma, 1894',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:Saraswati_by_Raja_Ravi_Varma.jpg'},
 'bali-padyami':{alt:'King Bali pouring water into the hands of Vamana',title:'Vamana accepting water from Bali',creator:'Unknown artist, Mughal style, late 17th century',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:Vi%E1%B9%A3%E1%B9%87u_as_V%C4%81mana_accepting_water_from_Bali_as_token_of_a_gift.jpg'},
 christmas:{alt:'Mary and Joseph kneeling beside the infant Jesus',title:'The Nativity',creator:'Lorenzo Lotto, 1523',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:The_Nativity_-_Lorenzo_Lotto_(1523)_National_Gallery_of_Art.jpg'},
 deepavali:{alt:'Women lighting sparklers on a terrace under fireworks',title:'Royal Women Celebrating Diwali',creator:'Unknown artist, Lucknow, about 1760',licence:'CC0',sourceUrl:'https://clevelandart.org/art/1971.82'},
 'eid-al-adha':{alt:'The Great Mosque of Mecca with the Kaaba at its centre',title:'View of Masjid al-Haram',creator:'Raja Ravi Varma, 1900',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:1900_view_of_Masjid_al-Haram.jpg'},
 'eid-al-fitr':{alt:'A ceramic mosque lamp painted with red carnations',title:'Mosque Lamp',creator:'Iznik, Turkey, 1585–95',licence:'CC0',sourceUrl:'https://clevelandart.org/art/1944.236'},
 'eid-milad':{alt:'The Prophet’s Mosque in Medina with its green dome',title:'Views of Mecca, Medina and Jerusalem (detail)',creator:'Raja Ravi Varma, 1900',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:1900_views_of_Mecca,_Medina_and_Jerusalem.jpg'},
 'ganesha-chaturthi':{alt:'Ganesha riding his mouse beside a lotus pond',title:'Ganesha on his vahana',creator:'Unknown artist, India, 1910',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:Ganesh_on_his_vahana,_a_mouse_or_rat.jpg'},
 'good-friday':{alt:'Jesus wearing the crown of thorns and carrying the cross',title:'Christ Carrying the Cross',creator:'El Greco, about 1577–87',licence:'CC0',sourceUrl:'https://commons.wikimedia.org/wiki/File:Christ_Carrying_the_Cross_MET_DT714.jpg'},
 'gowri-habba':{alt:'Gowri seated on a lotus with Shiva, Ganesha and Kartikeya',title:'The Holy Family',creator:'Unknown artist, Mankot-Basohli, about 1750',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:The_Holy_Family,_Shiva,_Parvati,_with_their_sons_Ganesha_and_Karttikeya,_National_Museum,_New_Delhi_(cropped2).jpg'},
 'guru-purnima':{alt:'The sage Vyasa bending to speak to a worm in a meadow',title:'Vyasa conversation with worm',creator:'Unknown artist, Mughal India, about 1598',licence:'CC0',sourceUrl:'https://commons.wikimedia.org/wiki/File:Vyasa_conversation_with_worm.jpg'},
 'hanuma-jayanti':{alt:'Hanuman carrying the mountain of herbs and his mace',title:'Hanuman fetches the herb-bearing mountain',creator:'Ravi Varma Press, 1910',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:Hanuman_fetches_the_herb-bearing_mountain,_in_a_print_from_the_Ravi_Varma_Press,_1910\'s.jpg'},
 holi:{alt:'Krishna and Radha playing Holi among clouds of colour',title:'A Holi Festival',creator:'Unknown artist, Lucknow, 19th century',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:A_Holi_Festival_-_Krishna_Radha_and_Gopis.jpg'},
 'krishna-janmashtami':{alt:'The child Krishna holding on to his mother Yashoda',title:'Yashoda with Krishna',creator:'Raja Ravi Varma, before 1911',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:Yashoda_with_Krishna,_Raja_Ravi_Varma.jpg'},
 'maha-shivaratri':{alt:'Shiva and Parvati enthroned with Ganesha and Nandi',title:'Shankar',creator:'Ravi Varma Press, 1910s',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:A_version_from_the_Ravi_Varma_press-_%22Shankar,%22_c.1910\'s.jpg'},
 'mahavira-jayanti':{alt:'Queen Trishala holding the newborn Mahavira',title:'Birth of Mahavira, from a Kalpa-sutra',creator:'Unknown artist, Gujarat, about 1400',licence:'CC0',sourceUrl:'https://clevelandart.org/art/1976.27.b'},
 'makara-sankranti':{alt:'The sun god Surya within a ring of red rays',title:'Suryabhagavan',creator:'Unknown artist, Tiruchirappalli, about 1825',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:Suryabhagavan.jpg'},
 muharram:{alt:'The Bara Imambara in Lucknow',title:'Exterior of Asaf-ud-Daula’s Imambara',creator:'Felice A. Beato, 1858',licence:'CC0',sourceUrl:'https://clevelandart.org/art/2019.170.19'},
 'nagara-panchami':{alt:'Krishna standing on the serpent Kaliya beside the river',title:'Kaliya’s wives and Krishna',creator:'Unknown artist, Kangra, about 1785–90; photograph by Ismoon',licence:'CC0',sourceUrl:'https://commons.wikimedia.org/wiki/File:Kaliya\'s_wifes_and_Krishna._Kangra_c.1785-90._Painting_of_India.JPG'},
 'naraka-chaturdashi':{alt:'Krishna on Garuda meeting the war elephants of Narakasura',title:'Krishna Battles the Armies of the Demon Naraka',creator:'Unknown artist, Delhi-Agra area, about 1520–40',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:Krishna_Narakasura.jpg'},
 navaratri:{alt:'Durga with her lion, Lakshmi, Saraswati, Ganesha and Kartikeya',title:'Shri Shri Durga',creator:'Chore Bagan Art Studio, about 1885–95',licence:'CC0',sourceUrl:'https://commons.wikimedia.org/wiki/File:Shri_Shri_Durga_MET_DP-16219-015.jpg'},
 'raksha-bandhan':{alt:'Two wrists with rakhis tied around them',title:'Rakhi tied to brothers by their sister',creator:'Greeshma856, 2025',licence:'CC0',sourceUrl:'https://commons.wikimedia.org/wiki/File:RakshaBandan.jpg'},
 'rama-navami':{alt:'Rama and Sita enthroned with Hanuman and Rama’s brothers',title:'Ramapanchayan',creator:'Raja Ravi Varma, before 1906',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:Ramapanchayan,_Raja_Ravi_Varma_(Lithograph).jpg'},
 ugadi:{alt:'Raw mangoes, mango leaves and neem flowers on blue cloth',title:'Ugadhi 2024',creator:'Shivani Nancharla, 2024',licence:'CC0',sourceUrl:'https://commons.wikimedia.org/wiki/File:Ugadhi_2024.jpg'},
 'vaikuntha-ekadashi':{alt:'Vishnu and Lakshmi enthroned in Vaikuntha',title:'A Vision of Vishnu (Vaikuntha Darshana)',creator:'Attributed to Murad and Lupha, about 1710–15',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:Brooklyn_Museum_-_A_Vision_of_Vishnu_(Vaikuntha_Darshana).jpg'},
 varalakshmi:{alt:'Lakshmi standing on a red lotus between two elephants',title:'Goddess Lakshmi',creator:'Raja Ravi Varma, 1896',licence:'Public domain',sourceUrl:'https://commons.wikimedia.org/wiki/File:Raja_Ravi_Varma,_Goddess_Lakshmi,_1896.jpg'},
 vijayadashami:{alt:'Rama and Lakshmana facing the ten-headed Ravana',title:'Rama and Lakshmana Fighting Ravana',creator:'Unknown artist, Chamba, about 1765',licence:'CC0',sourceUrl:'https://clevelandart.org/art/1953.357'}
};
const PICTURES:ReadonlyMap<string,FestivalPictureName>=new Map([
 ['vaikuntha-ekadashi-2026','vaikuntha-ekadashi'],['hanumad-vrata-2026','hanuma-jayanti'],['christmas-2026','christmas'],
 ['makara-sankranti','makara-sankranti'],['maha-shivaratri','maha-shivaratri'],['ramzan-holiday','eid-al-fitr'],
 ['holi-colours','holi'],['good-friday','good-friday'],['yugadi','ugadi'],['rama-navami','rama-navami'],
 ['mahavira-jayanti','mahavira-jayanti'],['akshaya-tritiya','akshaya-tritiya'],['bakrid-holiday','eid-al-adha'],
 ['muharram-holiday','muharram'],['guru-purnima','guru-purnima'],['nagara-panchami','nagara-panchami'],
 ['varalakshmi-vrat','varalakshmi'],['eid-milad','eid-milad'],['raksha-bandhan','raksha-bandhan'],
 ['krishna-janmashtami','krishna-janmashtami'],['gowri-habba','gowri-habba'],['vinayaka-vrata','ganesha-chaturthi'],
 ['navaratri','navaratri'],['ayudha-observance','ayudha-puja'],['dasara-observance','vijayadashami'],
 ['naraka-chaturdashi','naraka-chaturdashi'],['deepavali-observance','deepavali'],['bali-padyami','bali-padyami'],
 ['hanumad-vrata','hanuma-jayanti'],['christmas','christmas']
]);
export type FestivalImage=Readonly<{src:string;alt:string}>;
export type FestivalCredit=Readonly<{src:string;title:string;creator:string;licence:string;sourceUrl:string}>;
export function festivalImage(id:string):FestivalImage|null{const name=PICTURES.get(id);return name===undefined?null:{src:festivalAssetPath(name),alt:WORKS[name].alt};}
// One credit per picture, in calendar order.
export const FESTIVAL_CREDITS:readonly FestivalCredit[]=[...new Set(PICTURES.values())].map(name=>{const {title,creator,licence,sourceUrl}=WORKS[name];return {src:festivalAssetPath(name),title,creator,licence,sourceUrl};});
