import {controllerPath} from '../../../../../packages/shared-core/controller-routes';
import type {Directory,Link} from '../../../../api/src/modules/gateway/domain';
import {projectDirectory} from '../../../../api/src/modules/gateway/view-acceptance';
import {ReadError} from '../../core/scoped-read';
import {featureTransport,object,readData,type FeatureSession} from './feature-read';
import {createResilientRead,type ResilientRead} from './resilient-read';
export type HomeShortcuts=ResilientRead<Directory>;
// One read of the Applications directory, checked by its own decoder. Links only:
// adding, favourites and launch history stay on the Applications page.
export function createHomeShortcuts(session:FeatureSession,instanceKey:string,transport:typeof fetch=fetch):HomeShortcuts{
 const path=controllerPath('getApplicationDirectory'),read=featureTransport(session,instanceKey,'gateway',p=>p===path,transport),current=()=>session.canAccess(instanceKey,'gateway');
 return createResilientRead(async signal=>{const x=await readData(read,path,signal),directory=object(x)?projectDirectory(x.scope,x.projection):null;if(!directory||signal.aborted||!current())throw new ReadError('failed');return directory;},current);
}
// The first links in the order the Applications page shows them.
export function firstShortcuts({categories,links}:Directory,limit=8):readonly Link[]{
 return categories.flatMap(category=>links.filter(link=>link.categoryId===category.id)).slice(0,limit);
}
