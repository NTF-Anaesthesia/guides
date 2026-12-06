// guides Worker entry. Who is signed in comes from ntf-id over the service binding env.ID.
import { handle } from './app.js';

export default {
  fetch(request, env) {
    return handle(request, env);
  },
};
