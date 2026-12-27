// As horas que ficam guardadas (quando se abriu uma posição, quando mudou um stop) são sempre a hora certa, mesmo com o relógio do dispositivo
// errado. A diferença mede-se em relogio.js.
export const relogio = { desvio: 0 };
export const agora = () => Date.now() + relogio.desvio;
