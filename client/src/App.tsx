import React, { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { getStoredRoomAuth, useVttStore } from './stores/useVttStore';
import { LobbyPage } from './pages/LobbyPage';
import { TablePage } from './pages/TablePage';
import { ConfirmDialog } from './components/common/ConfirmDialog';
import { GlobalToasts } from './components/common/GlobalToasts';

export const App: React.FC = () => {
  const { roomCode, connected, nickname, initSocketListeners, joinRoom, pushToast } = useVttStore(
    useShallow((s) => ({
      roomCode: s.roomCode,
      connected: s.connected,
      nickname: s.nickname,
      initSocketListeners: s.initSocketListeners,
      joinRoom: s.joinRoom,
      pushToast: s.pushToast,
    }))
  );

  const autoRejoinTriedRef = useRef(false);

  useEffect(() => {
    initSocketListeners();
  }, [initSocketListeners]);

  // Auto-rejoin seamlessly after F5 page refresh when URL has ?room=CODE and localStorage has valid sessionToken
  useEffect(() => {
    if (!connected || roomCode || autoRejoinTriedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room')?.trim().toUpperCase();
    if (!urlRoom) return;
    const storedAuth = getStoredRoomAuth(urlRoom);
    const cleanName = nickname.trim();
    if (!storedAuth?.sessionToken || !cleanName) return;

    autoRejoinTriedRef.current = true;
    void joinRoom(urlRoom, cleanName, storedAuth.role).then((res) => {
      if (res.ok) {
        pushToast(`🔄 已自动恢复连接至房间 ${urlRoom}`, 'gold');
      } else if (res.error) {
        pushToast(`⚠️ 自动重连房间 ${urlRoom} 失败：${res.error}`, 'warn');
      }
    });
  }, [connected, roomCode, nickname, joinRoom, pushToast]);

  return (
    <>
      {roomCode ? <TablePage /> : <LobbyPage />}
      <GlobalToasts />
      <ConfirmDialog />
    </>
  );
};

export default App;
