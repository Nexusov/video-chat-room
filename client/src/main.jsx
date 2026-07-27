import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app';
import './shared/styles/global.scss';

const rootElement = document.getElementById('root');

/** Mounts the React application into the document root */
const renderApplication = () => {
    if (!rootElement) {
        throw new Error('Не найден корневой элемент приложения');
    }

    createRoot(rootElement).render(
        <StrictMode>
            <App />
        </StrictMode>,
    );
};

renderApplication();

