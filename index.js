'use strict';

const http = require('node:http');
const router = require('./lib/router');

const server = http.createServer((req, res) => {
  req.user = 'shared';
  router.route(req, res);
})
.on('error', e => {
  console.error('Server Error', e);
})
.on('clientError', e => {
  console.error('Client Error', e);
});

const port = process.env.PORT || 8000;

server.listen(port, '0.0.0.0', () => {
  console.info(`Listening on ${port}`);
});
