// Factual dates manually checked against Government of Karnataka DPAR 12 HHL
// 2026, 21 Nov 2026, Notification-II, p.4 (one-based). Not live panchang data.
// December 2026 and later additions are listed in public-feeds.ts with their sources.
// Keep source dates separate from family observance confirmation or reminders.
import {importFestivalCalendar,REVIEWED_ADDITIONS,type FestivalRow} from './upstream/public-feeds';
const DOCUMENT='https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf';
export const CALENDAR_CHECKED_AT='2026-12-22T18:35:00.000Z'; // 00:05 IST on 23 December 2026
// Seven independently selected factual Bengaluru dates, not a scraped calendar.
const KANNADA_SOURCE="https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027";
const regionalObservances=[["rama-navami","Shri Rama Navami","2027-04-15"],["hanuman-jayanti","Hanuman Jayanti (Chaitra)","2027-04-20"],["guru-purnima","Guru Purnima","2027-07-18"],["nagara-panchami","Nagara Panchami","2027-08-06"],["varalakshmi-vrat","Varalakshmi Vrat","2027-08-13"],["raksha-bandhan","Raksha Bandhan","2027-08-17"],["krishna-janmashtami","Krishna Janmashtami","2027-08-25"]] as const;
const publicHolidays=[
 ['makara-sankranti','Makara Sankranti','2027-01-15'],
 ['republic-day','Republic Day','2027-01-26'],
 ['maha-shivaratri','Maha Shivaratri','2027-03-06'],
 ['ramzan-holiday','Khutub-e-Ramzan (notified date)','2027-03-10'],
 ['good-friday','Good Friday','2027-03-26'],
 ['ugadi-holiday','Ugadi (notified holiday)','2027-04-07'],
 ['ambedkar-jayanti','Dr B R Ambedkar Jayanti','2027-04-14'],
 ['may-day','May Day','2027-05-01'],
 ['bakrid-holiday','Bakrid (notified date)','2027-05-17'],
 ['muharram-holiday','Last day of Muharram (notified date)','2027-06-16'],
 ['vinayaka-vrata','Varasiddhi Vinayaka Vrata','2027-09-04'],
 ['mahalaya','Mahalaya Amavasye','2027-09-29'],
 ['gandhi-jayanti','Gandhi Jayanti','2027-10-02'],
 ['valmiki-jayanti','Valmiki Jayanti','2027-10-15'],
 ['naraka-chaturdashi','Naraka Chaturdashi','2027-10-28'],
 ['deepavali','Deepavali (notified holiday)','2027-10-30'],
 ['kannada-rajyotsava','Kannada Rajyotsava','2027-11-01'],
 ['kanakadasa-jayanti','Kanakadasa Jayanti','2027-11-16']
] as const;
const notedObservances=[
 ['mahavira-jayanti','Mahaveer Jayanti','2027-04-18'],
 ['basaveshwara-jayanti','Basaveshwara Jayanti','2027-05-09'],
 ['eid-milad','Eid-Milad (notified date)','2027-08-15'],
 ['mahanavami','Mahanavami / Ayudha Pooja','2027-10-09'],
 ['vijaya-dashami','Vijaya Dashami','2027-10-10'],
 ['christmas','Christmas','2027-12-25']
] as const;
// The six noted dates fall on weekly holidays, so not listed as additional
// notified public holidays. The independently cross-checked Ugadi date is an
// observance, distinct from the notified state holiday.
const REVIEWED_ANNUAL_FACTS=[["vasant-panchami","Vasant Panchami","2027-02-11","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["ratha-saptami","Ratha Saptami","2027-02-13","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["madhva-navami","Madhva Navami","2027-02-15","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["kamana-habba","Kamana Habba (Holi Hunnime)","2027-03-21","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["holi-colours","Holi (colours)","2027-03-22","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["bengaluru-karaga","Bengaluru Karaga","2027-04-20","https://cosmapath.com/kannada-calendar/"],["akshaya-tritiya","Akshaya Tritiya","2027-05-09","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["narasimha-jayanti","Narasimha Jayanti","2027-05-18","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["buddha-purnima","Buddha Purnima","2027-05-20","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["kara-hunnime","Kara Hunnime","2027-06-18","https://cosmapath.com/kannada-calendar/2027/06/"],["devshayani-ekadashi","Ashadha / Devshayani Ekadashi","2027-07-14","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["gowri-habba","Gowri Habba","2027-09-03","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["onam","Onam","2027-09-12","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["ananta-vrata","Ananta Padmanabha Vrata","2027-09-14","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["vishwakarma","Vishwakarma Puja","2027-09-17","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["navaratri","Navaratri begins","2027-09-30","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["ayudha-observance","Maha Navami / Ayudha Puja","2027-10-08","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["dasara-observance","Vijayadashami / Dasara","2027-10-09","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["kaveri-sankramana","Kaveri Sankramana","2027-10-18","https://cosmapath.com/kannada-calendar/"],["deepavali-observance","Deepavali / Lakshmi Puja","2027-10-29","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["bali-padyami","Bali Padyami","2027-10-30","https://www.stutimandir.com/kannada-calendar-2027"],["tulasi-habba","Tulasi Habba / Tulasi Vivah","2027-11-11","https://www.stutimandir.com/kannada-calendar-2027"],["karthika-hunnime","Karthika Hunnime","2027-11-14","https://www.stutimandir.com/kannada-calendar-2027"],["guru-nanak-jayanti","Guru Nanak Jayanti","2027-11-14","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["kadalekai-parishe","Kadalekai Parishe","2027-11-22","https://cosmapath.com/kannada-calendar/"],["hanumad-vrata","Hanumad Vrata / Karnataka Hanuman Jayanti","2027-12-11","https://www.stutimandir.com/kannada-calendar-2027"],["datta-jayanti","Dattatreya Jayanti","2027-12-13","https://www.drikpanchang.com/kannada/calendar/kannada-calendar.html?geoname-id=1277333&year=2027"],["huttari","Huttari Habba","2027-12-13","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["independence-day","Independence Day","2027-08-15","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["shab-e-barat","Shab-e-Barat (notified date)","2027-01-24","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["monthi-fest","Monthi Fest / Nativity of Mary","2027-09-08","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"],["christmas-eve","Christmas Eve","2027-12-24","https://ifxng3igsmvptlcs.public.blob.vercel-storage.com/doc/event/474f5044-9924-438b-b0d0-6dc1e1e4aaf5-NMWBeAvKollYkhm47B8nyd9Pf78LQ1.pdf"]] as const;
export function reviewedKarnatakaCalendar(now:number):readonly FestivalRow[]|null{
 if(!Number.isSafeInteger(now)||now<Date.parse(CALENDAR_CHECKED_AT)||now>=Date.parse('2028-01-01T00:00:00+05:30'))return null;
 return importFestivalCalendar([
  ...REVIEWED_ADDITIONS.map(([id,title,date,kind,sources])=>({id,title,date,kind,sources})),
  ...REVIEWED_ANNUAL_FACTS.map(([id,title,date,source])=>({id,title,date,kind:'observance',sources:[source]})),
  ...publicHolidays.map(([id,title,date])=>({id,title,date,kind:'public_holiday',sources:[DOCUMENT]})),
  ...notedObservances.map(([id,title,date])=>({id,title,date,kind:'observance',sources:[DOCUMENT]})),
  ...regionalObservances.map(([id,title,date])=>({id,title,date,kind:'observance',sources:[KANNADA_SOURCE]})),
  {id:'yugadi',title:'Yugadi (Kannada New Year)',date:'2027-04-07',kind:'observance',sources:['https://www.mypanchang.com/ugadi?locid=8388604&yr=2027','https://www.drikpanchang.com/festivals/yugadi/yugadi-newyear-date.html?geoname-id=1277333&year=2027']}
 ]);
}
