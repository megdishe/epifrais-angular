import {api} from './api.mjs';
import {publicRoute} from './public-site.mjs';
export default {
  async fetch(request, env) {
    const route = publicRoute(request, env);
    if (route) return route;
    if (new URL(request.url).pathname.startsWith('/api/')) return api(request, env);
    return env.ASSETS.fetch(request);
  }
};
