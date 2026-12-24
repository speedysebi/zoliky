import { useEffect, useState, useCallback } from 'react';
import { socket } from './socket.js';
import Lobby from './components/Lobby.jsx';
import CutScreen from './components/CutScreen.jsx';
import Table from './components/Table.jsx';
import RoundEndSummary from './components/RoundEndSummary.jsx';
import JokerCarryoverReview from './components/JokerCarryoverReview.jsx';
import MatchEndSummary from './components/MatchEndSummary.jsx';

const storage = {
  get(key) {
    try { return window.localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { window.localStorage.setItem(key, value); } catch { /* storage unavailable */ }
  }
};

// Invite links look like https://host/#code=XXXX. The fragment is never sent in HTTP requests.
function initialInviteCode() {
  const fromLink = new URLSearchParams(window.location.hash.slice(1)).get('code');
  return fromLink || storage.get('zoliky-invite-code') || '';
}

export default function App() {
  const [state, setState] = useState(null);
  const [playerId, setPlayerId] = useState(null);
  const [error, setError] = useState(null);
  const [joining, setJoining] = useState(false);
  const [name, setName] = useState(() => storage.get('zoliky-name') || '');

  const [inviteCode, setInviteCode] = useState(initialInviteCode);

  const send = useCallback((event, payload = {}) => {
    // Socket.IO would queue the move and deliver it before we have our seat back
    if (!socket.connected) { setError('Reconnecting… try again in a moment.'); return; }
    socket.emit(event, payload);
  }, []);

  const requestSeat = useCallback((seatName, code) => {
    const savedName = storage.get('zoliky-name');
    const reconnectToken = savedName === seatName ? storage.get('zoliky-reconnect-token') : null;
    const payload = { name: seatName, reconnectToken };
    if (code) payload.inviteCode = code;
    socket.emit('join', payload, res => {
      setJoining(false);
      if (res.ok) {
        storage.set('zoliky-name', seatName);
        storage.set('zoliky-reconnect-token', res.reconnectToken);
        if (code) storage.set('zoliky-invite-code', code);
        setPlayerId(res.playerId);
        setError(null);
      } else {
        setPlayerId(null);
        setError(res.error);
      }
    });
  }, []);

  const join = useCallback((joinName, joinCode) => {
    const trimmed = joinName.trim();
    const code = joinCode.trim();
    if (!trimmed) return;
    setName(trimmed);
    setInviteCode(code);
    setJoining(true);
    if (!socket.connected) socket.connect();
    requestSeat(trimmed, code);
  }, [requestSeat]);

  useEffect(() => {
    const onState = s => setState(s);
    const onError = e => setError(e.message);
    const onConnect = () => {
      if (playerId) requestSeat(name, inviteCode);
    };
    const onDisconnect = reason => {
      // Kicked or reset by the admin: Socket.IO does not reconnect by itself
      if (reason !== 'io server disconnect') return;
      setPlayerId(null);
      setState(null);
      setError('You were disconnected from the table. You can join again.');
    };
    socket.on('state', onState);
    socket.on('gameError', onError);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    return () => {
      socket.off('state', onState);
      socket.off('gameError', onError);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, [playerId, name, inviteCode, requestSeat]);

  let screen;
  if (!playerId || !state) {
    screen = <JoinScreen name={name} code={inviteCode} joining={joining} onJoin={join} />;
  } else if (state.phase === 'lobby') {
    screen = <Lobby state={state} send={send} />;
  } else if (state.phase === 'cutting') {
    screen = <CutScreen key={state.roundNumber} state={state} send={send} />;
  } else if (state.phase === 'playing') {
    screen = <Table state={state} send={send} />;
  } else if (state.phase === 'roundEnd') {
    screen = <RoundEndSummary state={state} send={send} />;
  } else if (state.phase === 'carryover') {
    screen = <JokerCarryoverReview key={state.roundNumber} state={state} send={send} />;
  } else if (state.phase === 'matchEnd') {
    screen = <MatchEndSummary state={state} send={send} />;
  }

  return (
    <div className="app">
      {error && (
        <div className="toast" onClick={() => setError(null)}>
          {error} <span className="dismiss">✕</span>
        </div>
      )}
      {playerId && state && <OfflineNotice state={state} send={send} />}
      {screen}
    </div>
  );
}

function OfflineNotice({ state, send }) {
  const offline = state.players.filter(p => !p.connected);
  if (offline.length === 0 || state.phase === 'lobby' || state.phase === 'matchEnd') return null;
  const isHost = state.players.find(p => p.id === state.youId)?.isHost;
  return (
    <div className="offline-notice">
      <span>Waiting for {offline.map(p => p.name).join(', ')} to reconnect…</span>
      {isHost && (
        <button onClick={() => window.confirm('End the match for everyone?') && send('endMatch')}>
          End match
        </button>
      )}
    </div>
  );
}

function JoinScreen({ name, code, joining, onJoin }) {
  const [value, setValue] = useState(name);
  const [codeValue, setCodeValue] = useState(code);
  return (
    <div className="join-screen">
      <h1>Žolíky</h1>
      <form onSubmit={e => { e.preventDefault(); onJoin(value, codeValue); }}>
        <input
          placeholder="Your name"
          value={value}
          onChange={e => setValue(e.target.value)}
          maxLength={20}
          autoFocus
        />
        <input
          placeholder="Invite code"
          value={codeValue}
          onChange={e => setCodeValue(e.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
        />
        <button type="submit" disabled={joining || !value.trim()}>
          {joining ? 'Joining…' : 'Join table'}
        </button>
      </form>
    </div>
  );
}
