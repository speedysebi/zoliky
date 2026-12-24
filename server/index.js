import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { Game } from './game/game.js';
import { attachSocketHandlers } from './socket/handlers.js';
import { setupAdminRoutes } from './admin/routes.js';
import { resolveInviteCode } from './invite.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PORT = Number(process.env.ADMIN_PORT) || 3001;
const inviteCode = resolveInviteCode(process.env.INVITE_CODE);
const invite = `/#code=${encodeURIComponent(inviteCode)}`;

// Game server
const app = express();
app.use(express.static(path.join(__dirname, '../client/dist')));

const httpServer = createServer(app);
const io = new Server(httpServer);
const game = new Game();
attachSocketHandlers(io, game, { inviteCode });

// Admin panel server
const adminApp = express();
setupAdminRoutes(adminApp, game, io);

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log('\nŽolíky server running. Players open one of these URLs:\n');
  console.log(`  http://localhost:${PORT}${invite}  (this device)`);
  for (const addrs of Object.values(networkInterfaces())) {
    for (const addr of addrs || []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        console.log(`  http://${addr.address}:${PORT}${invite}  (LAN)`);
      }
    }
  }
  console.log(`\nInvite code: ${inviteCode}`);
  if (!process.env.INVITE_CODE) console.log('(changes on every restart; set INVITE_CODE to keep it)');
  console.log('');
});

// The admin API has no authentication, so keep it reachable only from the host.
adminApp.listen(ADMIN_PORT, '127.0.0.1', () => {
  console.log(`Admin panel running at http://localhost:${ADMIN_PORT}\n`);
});
