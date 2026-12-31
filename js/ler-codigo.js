// Lê com a câmara, dentro da app, o código que outro dispositivo teu mostra (ver ligarOutro, em ecra-conta.js). Com a câmara do telemóvel, a ligação abre no browser que
// ele tiver escolhido, e num Samsung costuma ser o dele: a conta ficava ligada aí, e não na app. Aqui fica logo onde deve.
// Quem lê o código é o browser (BarcodeDetector). O Chrome do Android sabe; o do Windows não, e aí cola-se a ligação.
import { dormir } from './util.js';

export async function pode() {
  try { return !!navigator.mediaDevices?.getUserMedia && (await BarcodeDetector.getSupportedFormats()).includes('qr_code'); } catch { return false; }
}

// entender(texto) devolve o que o código quer dizer, ou null se não for dos nossos. Devolve isso, ou null se entretanto se desistir (sinal).
export async function ler(video, entender, sinal) {
  const fluxo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }), parar = () => { for (const x of fluxo.getTracks()) x.stop(); };
  try {
    const leitor = new BarcodeDetector({ formats: ['qr_code'] });
    video.srcObject = fluxo;
    if (!sinal.aborted) await video.play().catch(() => { /* fechou-se a janela nesse instante */ });
    while (!sinal.aborted) {
      for (const c of await leitor.detect(video).catch(() => [])) { const x = entender(c.rawValue); if (x) return x; } // sem imagem ainda, dá erro: espera-se pela seguinte
      await dormir(150);
    }
    return null;
  } finally { parar(); }
}
