# The receipt reader

This folder builds the files in `vendor/reader/`. The app itself never needs it.

- `reader.c` is a small neural network engine, written for Tilly. It compiles to three WebAssembly files (about 45 KB each). `scan.js` picks the fastest one a browser can run.
- `trim.py` and `export.py` turn two published networks into `find.bin` (finds lines of print in a photo) and `read.bin` (reads a line).
- `build.sh` does all of it: `sh engine/build.sh`.

## Where the networks come from

They are PP-OCRv6 from the [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) project, Apache License 2.0, Copyright (c) 2016 PaddlePaddle Authors: the "tiny" text detector and the "small" text recognizer, taken from the ONNX files that [light-ocr](https://github.com/arcships/light-ocr) publishes on npm. The license text is in `scripts/third-party/apache-2.0.txt`.

Changes made for Tilly:

- The recognizer only knows the 146 characters US receipts use. Everything else (mostly Chinese and Japanese characters) is cut away.
- Weights are stored as 8-bit numbers (16-bit in small layers).
- Both are saved in Tilly's own file layout, which `reader.c` reads.

## How well it reads

Checked in Chrome in December 2026:

- 62 public scans of store receipts it had never been tuned on ([SROIE](https://github.com/zzzDavid/ICDAR-2019-SROIE), every tenth one): the right total on 60, the right date on 59. The Tesseract scanner Tilly used before got 38 totals right on the same scans.
- When Tilly says a receipt adds up, it was within two cents every time.

Real phone photos are harder than flat scans, so the app always asks people to look over the lines.
