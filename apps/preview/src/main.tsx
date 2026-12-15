import React from 'react';
import { createRoot } from 'react-dom/client';
import { PreviewShell } from './shell/PreviewShell';
import './styles/preview.css';

const root = document.getElementById('root');
if (!root) throw new Error('Preview root missing');
createRoot(root).render(<React.StrictMode><PreviewShell /></React.StrictMode>);
