// Service worker mínimo: torna o site instalável ("Adicionar à tela inicial").
// Não guarda nada em cache de propósito: a fila precisa estar sempre atualizada.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {
  /* deixa o navegador buscar normalmente na rede */
});
