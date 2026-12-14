function configureProxy(app, env = process.env) {
  // Render terminates the public connection at its reverse proxy. Local/direct
  // servers trust no forwarding headers unless explicitly configured.
  const configured = env.TRUST_PROXY_HOPS?.trim();
  const hops = configured || (env.RENDER === 'true' ? '1' : '0');
  if (!/^\d+$/.test(hops) || Number(hops) > 10) {
    throw new Error('TRUST_PROXY_HOPS must be an integer from 0 to 10.');
  }
  app.set('trust proxy', Number(hops) || false);
}

module.exports = { configureProxy };
