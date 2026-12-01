export function publisher(env) {
  return /^ca-pub-\d{16}$/.test(env.ADSENSE_CLIENT || '') ? env.ADSENSE_CLIENT : null;
}

export function publicRoute(request, env) {
  const url = new URL(request.url);
  if (!['GET','HEAD'].includes(request.method)) return null;
  const client = publisher(env);
  if (url.pathname === '/ads.txt') {
    return new Response(client ? 'google.com, '+client.slice(3)+', DIRECT, f08c47fec0942fa0\n' : '', {
      status: client ? 200 : 404, headers: {'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}
    });
  }
  if (url.pathname === '/' && !url.search && !/(?:^|;\s*)epi_session=/.test(request.headers.get('Cookie') || '')) {
    return new Response(null, {status:302, headers:{Location:'/guide.html','Cache-Control':'private, no-store',Vary:'Cookie'}});
  }
  return null;
}
