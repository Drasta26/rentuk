# Document reader files

Open-source files RentUK uses to read an uploaded receipt, invoice or certificate **on the landlord's own device**.
They are served from this site, load only when a document is added, and send nothing anywhere. Unchanged copies, apart from removed source-map comments.

| File | From (npm) | Licence |
|---|---|---|
| `pdf.min.mjs`, `pdf.worker.min.mjs` | pdfjs-dist 6.5.438 (`legacy/build`) | Apache-2.0 |
| `jbig2.wasm`, `openjpeg.wasm` | pdfjs-dist 6.5.438 (`wasm`) | see `LICENSE_JBIG2`, `LICENSE_OPENJPEG` |
| `tesseract.min.js`, `worker.min.js` | tesseract.js 7.0.0 (`dist`) | Apache-2.0 |
| `tesseract-core-simd-lstm.wasm.js` | tesseract.js-core 7.0.0 | Apache-2.0 |
| `eng.traineddata.gz` | @tesseract.js-data/eng 1.0.0 (`4.0.0_best_int`) | package MIT; Tesseract data Apache-2.0 |

After changing any file here, bump `READER_CACHE` in `sw.js`.
