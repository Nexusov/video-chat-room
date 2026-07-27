import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { HomePage } from '../pages/HomePage';
import { RoomPage } from '../pages/RoomPage';
import { PendingParticipantProvider } from './model/PendingParticipantContext';

/** Application routes shared by production and tests */
export const AppRoutes = () => (
    <Routes>
        <Route element={<HomePage />} path="/" />
        <Route element={<RoomPage />} path="/room/:roomId" />
        <Route element={<Navigate replace to="/" />} path="*" />
    </Routes>
);

/** Browser application root with transient participant context */
export const App = () => (
    <BrowserRouter>
        <PendingParticipantProvider>
            <AppRoutes />
        </PendingParticipantProvider>
    </BrowserRouter>
);

