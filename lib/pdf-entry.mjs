/* Junta o pdf.js e o seu «worker» num script clássico, para funcionar também ao abrir index.html do disco. */
import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs';
globalThis.pdfjsWorker = worker;
globalThis.PdfJs = { getDocument, GlobalWorkerOptions };
