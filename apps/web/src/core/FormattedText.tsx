import React,{memo,type ReactNode} from 'react';
import {orTyped,parseText,parseTitle,unlinked,type Block,type Inline} from '../../../../packages/shared-core/formatted-text';
import './formatted-text.css';
// Shows typed text with its formatting. Only elements are built here, never HTML from a string,
// so a typed tag appears as the text it is.
function words(nodes:readonly Inline[]):ReactNode[]{
 return nodes.map((node,index)=>{
  if(node.type==='text')return node.text;
  if(node.type==='code')return <code key={index}>{node.text}</code>;
  // Both parts are isolated, so a direction character in the words cannot turn the site round.
  if(node.type==='link')return <a key={index} href={node.href} title={node.href} {...(node.href.startsWith('mailto:')?{}:{target:'_blank'})} rel="noopener noreferrer" referrerPolicy="no-referrer">{node.site?<><bdi>{words(node.children)}</bdi><bdi className="ft-site"> ({node.site})</bdi></>:words(node.children)}</a>;
  const Mark=node.type;return <Mark key={index}>{words(node.children)}</Mark>;
 });
}
function content(blocks:readonly Block[]):ReactNode[]{
 return blocks.map((block,index)=>{
  switch(block.type){
   case 'paragraph':return <p key={index}>{words(block.children)}</p>;
   // The page and the item have the first three levels.
   case 'heading':{const Heading=(['h4','h5','h6'] as const)[Math.min(block.level,3)-1]!;return <Heading key={index} data-level={block.level}>{words(block.children)}</Heading>;}
   case 'code':return <pre key={index}>{block.info&&<span className="ft-info">{block.info}</span>}<code>{block.text}</code></pre>;
   case 'list':return block.ordered?<ol key={index}>{block.items.map((item,place)=><li key={place} value={item.number}>{content(item.children)}</li>)}</ol>:<ul key={index}>{block.items.map((item,place)=><li key={place}>{content(item.children)}</li>)}</ul>;
   case 'quote':return <blockquote key={index}>{content(block.children)}</blockquote>;
   // A wide table scrolls by itself, so it can take the keyboard.
   case 'table':return <div key={index} className="ft-table" role="region" aria-label="Table" tabIndex={0}><table><thead><tr>{block.head.map((cell,place)=><th key={place} scope="col">{words(cell)}</th>)}</tr></thead><tbody>{block.rows.map((row,line)=><tr key={line}>{row.map((cell,place)=><td key={place}>{words(cell)}</td>)}</tr>)}</tbody></table></div>;
   case 'rule':return <hr key={index}/>;
  }
 });
}
export const FormattedText=memo(({text}:{text:string})=><div className="ft">{orTyped<ReactNode>(()=>content(parseText(text)),<p>{text}</p>)}</div>);
// Inside a button or another link, a link shows only its words.
export const FormattedTitle=memo(({text,links=true}:{text:string;links?:boolean})=><span className="ft-line">{orTyped<ReactNode>(()=>{const title=parseTitle(text);return words(links?title:unlinked(title));},text)}</span>);
export const FormatHint=({id}:{id:string})=><small id={id} className="ft-hint">Formatting: **bold**, *italic*, `code`, # heading, - list, [link](https://…)</small>;
