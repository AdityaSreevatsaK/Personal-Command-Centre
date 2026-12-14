import React from 'react';
import {createRoot} from 'react-dom/client';
import {HomeShell} from './shell/HomeShell';
import './shell/shell.css';
const root=document.getElementById('root');if(!root)throw Error('Missing app root');
createRoot(root).render(<React.StrictMode><HomeShell/></React.StrictMode>);
