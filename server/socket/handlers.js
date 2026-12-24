import { matchesInviteCode } from '../invite.js';

const MINUTE = 60 * 1000;

export function attachSocketHandlers(io, game, {
  inviteCode = null,
  graceMs = 2 * MINUTE, // how long a dropped player keeps the host role or a lobby seat
  abandonMs = 6 * 60 * MINUTE // how long a match with nobody connected is kept
} = {}) {
  const socketToPlayer = new Map();
  const graceTimers = new Map();
  let abandonTimer = null;

  const isOnline = playerId => [...socketToPlayer.values()].includes(playerId);

  // Replace a host who has been gone longer than the grace period.
  function settleHost() {
    const host = game.players.find(p => p.id === game.hostId);
    if (host && !host.connected && !graceTimers.has(host.id)) game.transferHost();
  }

  function startGrace(playerId) {
    clearTimeout(graceTimers.get(playerId));
    graceTimers.set(playerId, setTimeout(() => {
      graceTimers.delete(playerId);
      if (isOnline(playerId)) return;
      if (game.phase === 'lobby') game.removePlayer(playerId);
      settleHost();
      broadcast();
    }, graceMs).unref());
  }

  function startAbandon() {
    clearTimeout(abandonTimer);
    abandonTimer = setTimeout(() => {
      if (socketToPlayer.size === 0) game.reset();
    }, abandonMs).unref();
  }

  function broadcast() {
    for (const [socketId, playerId] of socketToPlayer) {
      io.to(socketId).emit('state', game.getStateFor(playerId));
    }
  }

  io.on('connection', socket => {
    socket.on('join', (payload, ack) => {
      try {
        if (inviteCode && !matchesInviteCode(inviteCode, payload?.inviteCode)) {
          if (typeof ack === 'function') {
            ack({ ok: false, reason: 'invite', error: 'That invite code is not right. Check the link you were sent.' });
          }
          return;
        }
        const playerId = game.join(payload?.name, payload?.reconnectToken);
        const reconnectToken = game.player(playerId).reconnectToken;
        socketToPlayer.set(socket.id, playerId);
        socket.playerId = playerId; // Store playerId on socket for admin access
        game.markConnected(playerId, true);
        clearTimeout(graceTimers.get(playerId));
        graceTimers.delete(playerId);
        clearTimeout(abandonTimer);
        settleHost();
        if (typeof ack === 'function') ack({ ok: true, playerId, reconnectToken });
        broadcast();
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    const moves = {
      configure: (pid, p) => game.setConfig(pid, p ?? {}),
      startMatch: pid => game.startMatch(pid),
      cut: (pid, p) => game.cutDeck(pid, p?.index),
      draw: (pid, p) => game.draw(pid, p?.source, p?.plan),
      meld: (pid, p) => game.meld(pid, p?.melds),
      addToMeld: (pid, p) => game.addToMeld(pid, p?.meldId, p?.cardIds, p?.where),
      discard: (pid, p) => game.discard(pid, p?.cardId),
      nextRound: pid => game.nextRound(pid),
      adjustCarryover: (pid, p) => game.adjustCarryover(pid, p?.assignment),
      confirmCarryover: pid => game.confirmCarryover(pid),
      endMatch: pid => game.endMatch(pid),
      newMatch: pid => game.newMatch(pid)
    };

    for (const [event, fn] of Object.entries(moves)) {
      socket.on(event, payload => {
        const playerId = socketToPlayer.get(socket.id);
        if (!playerId) return socket.emit('gameError', { message: 'Join first' });
        try {
          fn(playerId, payload);
          broadcast();
        } catch (err) {
          socket.emit('gameError', { message: err.message });
        }
      });
    }

    socket.on('disconnect', () => {
      const playerId = socketToPlayer.get(socket.id);
      socketToPlayer.delete(socket.id);
      // A reconnect can arrive before the old socket times out, so only a
      // player with no sockets left counts as gone.
      if (playerId && !isOnline(playerId)) {
        game.markConnected(playerId, false);
        startGrace(playerId);
        if (socketToPlayer.size === 0) startAbandon();
        broadcast();
      }
    });
  });
}
