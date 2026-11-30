// =============================================================================
// SERVICIO DE COMPRESIÓN AL VUELO - DOCTOR PYME SG-SST
// Wrapper retrocompatible respaldado por el pipeline centralizado fileOptimizer.js
// =============================================================================
import {
  optimizeImageClient,
  optimizeSignatureCanvas
} from './fileOptimizer.js';

class CompressionService {
  /**
   * Comprime una imagen (File o Blob) antes de subirla.
   * Soporta firma moderna (file, { maxWidth, maxHeight, calidad, category })
   * y firma legacy posicional (file, maxWidth, maxHeight, calidad).
   */
  async comprimirImagen(fileOrBlob, opciones = {}, legacyMaxHeight = null, legacyCalidad = null) {
    let opts = {};
    if (typeof opciones === 'number') {
      opts = {
        maxDim: Math.max(opciones, Number(legacyMaxHeight) || opciones),
        quality: typeof legacyCalidad === 'number' ? legacyCalidad : 0.76
      };
    } else if (opciones && typeof opciones === 'object') {
      opts = {
        maxDim: Math.max(opciones.maxDim || 0, opciones.maxWidth || 0, opciones.maxHeight || 0) || 1600,
        quality: opciones.calidad || opciones.quality || 0.76
      };
    }
    const category = (opciones && opciones.category) || 'photo';
    const res = await optimizeImageClient(fileOrBlob, category, opts);
    return {
      ok: true,
      dataUrl: res.dataUrl,
      blob: res.blob || fileOrBlob,
      mime: res.mime,
      originalSize: res.originalBytes,
      compressedSize: res.compressedBytes,
      ahorroPorcentaje: res.savingsPct,
      ancho: res.width,
      alto: res.height
    };
  }

  /**
   * Comprime y recorta la firma capturada en <canvas> o DataURL a WebP transparente <= 800px
   */
  async comprimirFirmaCanvas(canvasOrDataUrl) {
    return optimizeSignatureCanvas(canvasOrDataUrl, 800);
  }

  // Alias reparado (anteriormente faltaba y lanzaba TypeError)
  async comprimirFirma(canvasOrDataUrl) {
    return this.comprimirFirmaCanvas(canvasOrDataUrl);
  }
}

export const compressionService = new CompressionService();
export const comprimirImagen = (fileOrBlob, opciones, h, q) => compressionService.comprimirImagen(fileOrBlob, opciones, h, q);
export const comprimirFoto = (fileOrBlob, opciones, h, q) => compressionService.comprimirImagen(fileOrBlob, opciones, h, q);
export const comprimirFirma = (canvasOrDataUrl) => compressionService.comprimirFirma(canvasOrDataUrl);
