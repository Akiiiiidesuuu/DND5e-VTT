import React, { useEffect } from 'react';
import { useVttStore } from './stores/useVttStore';
import { LobbyPage } from './pages/LobbyPage';
import { TablePage } from './pages/TablePage';

export const App: React.FC = () => {
  const { roomCode, initSocketListeners } = useVttStore();

  useEffect(() => {
    initSocketListeners();
  }, [initSocketListeners]);

  return roomCode ? <TablePage /> : <LobbyPage />;
};

export default App;
