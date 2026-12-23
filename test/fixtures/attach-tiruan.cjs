#!/usr/bin/env node
// Sama gunanya dengan server/griphub-attach di app: stdin/stdout ke soket host. Keluar 3 bila host tidak berjalan.
"use strict";
const net = require("node:net");
const path = require("node:path");
const os = require("node:os");
const sock = process.env.GRIPHUB_SOCK || path.join(process.env.HOME || os.homedir(), ".griphub", "host.sock");
const socket = net.connect(sock);
let connected = false;
socket.once("connect", () => {
	connected = true;
	process.stdin.pipe(socket);
	socket.pipe(process.stdout, { end: false });
});
socket.on("error", (e) => {
	process.stderr.write(connected ? `griphub-attach: connection lost: ${e.message}\n` : `griphub-attach: cannot connect to ${sock}: the host is not running (${e.code})\n`);
	process.exitCode = connected ? 1 : 3;
	process.stdin.destroy();
});
socket.on("close", () => {
	process.stdin.unpipe(socket);
	process.stdin.destroy();
});
process.stdout.on("error", () => socket.destroy());
