const app = require('./app');

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[LMP Backend] Server running on http://localhost:${PORT}`);
  console.log(`[LMP Backend] Health: http://localhost:${PORT}/health`);
});

server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
