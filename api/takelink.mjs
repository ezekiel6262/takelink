import { createApp } from '../src/server.mjs';

const handler = createApp({ readOnly: true }).listeners('request')[0];

export default function serve(request, response) {
  return handler(request, response);
}
