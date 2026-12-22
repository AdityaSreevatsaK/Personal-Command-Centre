// Typed domain operation registry. Legacy reads and legacy owner POST remain compatible.
export const PUBLIC_NEWS_ROUTES=Object.freeze({
 getNews:'/api/v1/intelligence/v2',
 getCalendar:'/api/v1/intelligence/calendar',
 refreshNews:'/api/v1/intelligence/refreshNews',
 refreshMorningNews:'/api/v1/intelligence/refreshMorningNews'
} as const);
