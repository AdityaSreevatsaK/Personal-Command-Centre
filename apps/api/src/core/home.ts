import type { Projection, Revision, UtcInstant } from '../../../../packages/shared-core/contracts';
import type { Density } from '../../../../packages/shared-core/tokens';
export type Preferences = {theme:'light'|'dark';density:Density;revision:Revision};
export type Home = {preferences:Preferences; briefing:Projection<never>; agenda:Projection<never>; tasks:Projection<never>; goals:Projection<never>; generatedAt:UtcInstant};
export type StateRow = {theme:'light'|'dark';density:Density;revision:number;epoch:number};
export interface Statement { bind(...values:unknown[]):Statement; first<T>():Promise<T|null> }
export interface Database {prepare(query:string):Statement}
export const READ_STATE='SELECT theme, density, revision, epoch FROM fixture_owner_state WHERE owner_id = ?';
export const UPDATE_STATE='UPDATE fixture_owner_state SET theme = ?, density = ?, revision = revision + CASE WHEN theme != ? OR density != ? THEN 1 ELSE 0 END, epoch = epoch + CASE WHEN theme != ? OR density != ? THEN 1 ELSE 0 END WHERE owner_id = ? AND revision = ? AND revision < 9007199254740991 AND epoch < 9007199254740991 RETURNING theme, density, revision, epoch';
export async function readState(db:Database, ownerId:string){return db.prepare(READ_STATE).bind(ownerId).first<StateRow>()}
export async function updateState(db:Database, ownerId:string, prior:number, prefs:Omit<Preferences,'revision'>){return db.prepare(UPDATE_STATE).bind(prefs.theme,prefs.density,prefs.theme,prefs.density,prefs.theme,prefs.density,ownerId,prior).first<StateRow>()}
export function preferences(row:StateRow):Preferences {return {theme:row.theme,density:row.density,revision:row.revision}}
export function projectHome(row:StateRow, now:number):Home {
  const unavailable={freshness:{status:'unavailable' as const,observedAt:null},coverage:'unknown' as const,data:null};
  return {preferences:preferences(row),briefing:unavailable,agenda:unavailable,tasks:unavailable,goals:unavailable,generatedAt:new Date(now).toISOString()};
}
