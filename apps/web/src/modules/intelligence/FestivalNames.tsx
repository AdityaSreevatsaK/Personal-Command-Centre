import './festival-names.css';
import React from 'react';
import {isKannada} from './festival-names';
// A Kannada name says so, for screen readers and for the font.
export const FestivalNames=({names}:{names:readonly string[]})=><>{names.map((name,index)=><React.Fragment key={index}>{index>0&&', '}{isKannada(name)?<span className="festival-kannada" lang="kn">{name}</span>:name}</React.Fragment>)}</>;
