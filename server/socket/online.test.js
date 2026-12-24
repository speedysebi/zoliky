import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import express from 'express';
import { Server } from 'socket.io';
import { io as clientIo } from 'socket.io-client';
import { setupAdminRoutes } from '../admin/routes.js';
import { Game } from '../game/game.js';
import { resolveInviteCode } from '../invite.js';
import { attachSocketHandlers } from './handlers.js';

let cleanup = () => {};
afterEach(() => cleanup());

async function setup(options) {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer);
  const game = new Game();
  attachSocketHandlers(io, game, options);
  setupAdminRoutes(app, game, io);
  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${httpServer.address().port}`;
  const sockets = [];
  cleanup = () => { sockets.forEach(s => s.disconnect()); io.close(); };
  const join = async (name, extra = {}) => {
    const socket = clientIo(url, { transports: ['websocket'], forceNew: true });
    sockets.push(socket);
    const res = await new Promise(resolve => socket.emit('join', { name, ...extra }, resolve));
    return { socket, ...res };
  };
  const online = id => game.player(id).connected;
  return { game, url, join, online };
}

async function startedMatch(options) {
  const table = await setup(options);
  const host = await table.join('Host');
  const guest = await table.join('Guest');
  host.socket.emit('startMatch');
  await vi.waitFor(() => expect(table.game.phase).toBe('cutting'));
  return { ...table, host, guest };
}

describe('dropped connections', () => {
  it('keeps the match and the host role when the host drops and returns', async () => {
    const { game, join, online, host } = await startedMatch();
    host.socket.disconnect();
    await vi.waitFor(() => expect(online(host.playerId)).toBe(false));
    expect(game.phase).toBe('cutting');
    const back = await join('Host', { reconnectToken: host.reconnectToken });
    expect(back.playerId).toBe(host.playerId);
    expect(game.hostId).toBe(host.playerId);
  });

  it('ignores an old socket closing after the player has reconnected', async () => {
    const { game, join, online, host, guest } = await startedMatch();
    await join('Host', { reconnectToken: host.reconnectToken });
    host.socket.disconnect();
    guest.socket.disconnect(); // observable event that follows the host's disconnect
    await vi.waitFor(() => expect(online(guest.playerId)).toBe(false));
    expect(online(host.playerId)).toBe(true);
    expect(game.phase).toBe('cutting');
  });

  it('hands the host role over after the grace period', async () => {
    const { game, host, guest } = await startedMatch({ graceMs: 30 });
    host.socket.disconnect();
    await vi.waitFor(() => expect(game.hostId).toBe(guest.playerId));
    expect(game.phase).toBe('cutting');
    expect(game.players).toHaveLength(2);
  });

  it('gives the host role to the first player back if everyone was gone', async () => {
    const { game, join, online, host, guest } = await startedMatch({ graceMs: 30 });
    guest.socket.disconnect();
    host.socket.disconnect();
    await vi.waitFor(() => expect(online(host.playerId)).toBe(false));
    await new Promise(resolve => setTimeout(resolve, 100));
    await join('Guest', { reconnectToken: guest.reconnectToken });
    expect(game.hostId).toBe(guest.playerId);
  });

  it('frees lobby seats after the grace period', async () => {
    const { game, join } = await setup({ graceMs: 30 });
    const host = await join('Host');
    const guest = await join('Guest');
    host.socket.disconnect();
    await vi.waitFor(() => expect(game.players.map(p => p.name)).toEqual(['Guest']));
    expect(game.hostId).toBe(guest.playerId);
  });

  it('resets a match that everyone abandoned', async () => {
    const { game, host, guest } = await startedMatch({ abandonMs: 30 });
    host.socket.disconnect();
    guest.socket.disconnect();
    await vi.waitFor(() => expect(game.phase).toBe('lobby'));
    expect(game.players).toEqual([]);
  });
});

describe('starting over', () => {
  it('only lets the host start a new game, dropping absent players', async () => {
    const { game, join, online, host, guest } = await startedMatch();
    game.player(host.playerId).score = 40;
    host.socket.emit('endMatch');
    await vi.waitFor(() => expect(game.phase).toBe('matchEnd'));
    expect(() => game.newMatch(guest.playerId)).toThrow(/host/);
    guest.socket.disconnect();
    await vi.waitFor(() => expect(online(guest.playerId)).toBe(false));
    host.socket.emit('newMatch');
    await vi.waitFor(() => expect(game.phase).toBe('lobby'));
    expect(game.players.map(p => [p.name, p.score])).toEqual([['Host', 0]]);
    expect((await join('Guest')).ok).toBe(true);
    host.socket.emit('startMatch');
    await vi.waitFor(() => expect(game.phase).toBe('cutting'));
  });

  it('admin reset opens an empty lobby', async () => {
    const { game, url, join } = await startedMatch();
    await fetch(`${url}/api/reset`, { method: 'POST' });
    expect(game.phase).toBe('lobby');
    const fresh = await join('Fresh');
    expect(fresh.ok).toBe(true);
    expect(game.players.map(p => p.name)).toEqual(['Fresh']);
    expect(game.hostId).toBe(fresh.playerId);
  });
});

describe('invite code', () => {
  it('rejects missing or wrong codes and accepts the right one', async () => {
    const { game, join } = await setup({ inviteCode: 'family-table' });
    expect(await join('A')).toMatchObject({ ok: false, reason: 'invite' });
    expect(await join('A', { inviteCode: 'wrong-table' })).toMatchObject({ ok: false, reason: 'invite' });
    expect(game.players).toEqual([]);
    expect((await join('A', { inviteCode: 'family-table' })).ok).toBe(true);
  });

  it('generates a code by default and refuses short ones', () => {
    expect(resolveInviteCode(undefined)).toMatch(/^[0-9a-f]{10}$/);
    expect(resolveInviteCode(' family-table ')).toBe('family-table');
    expect(() => resolveInviteCode('abc')).toThrow(/at least 8/);
  });
});
