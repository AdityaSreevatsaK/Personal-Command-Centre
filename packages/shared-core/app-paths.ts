// Addresses the single-page app answers. The Worker serves the app for these and
// the browser routes within them, so both sides read one list. API, asset and
// protocol paths are never listed here.
const PAGE=/^\/(?:overview|news|festivals|calendar|planner|wellness|wellness-medical|wellness-entries|wellness-setup|wellness-workouts|wellness-doctor|applications|finance|notifications|notes|prompts|bills|outings|expenses|learning|github|weather|credits)(?:\/(?:[A-Za-z0-9_-]|%[0-9A-Fa-f]{2})+){0,3}$/;
export const isAppPath=(path:string):boolean=>path==='/'||path.length<=1024&&PAGE.test(path);
