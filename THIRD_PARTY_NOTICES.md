# Third-Party Notices

This project depends on and builds upon third-party open-source software.

## Ghostty / libghostty-vt

- Project: https://github.com/ghostty-org/ghostty
- Role in restty: core terminal state engine (`libghostty-vt`) compiled to WASM; Braille sprite layout in `src/renderer/shapes/braille.ts`
- License: MIT
- Copyright:
  - Copyright (c) 2024 Mitchell Hashimoto, Ghostty contributors

Full Ghostty MIT notice:

```text
MIT License

Copyright (c) 2024 Mitchell Hashimoto, Ghostty contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Thank you to the Ghostty maintainers and contributors.

## text-shaper

- Project: https://github.com/wiedymi/text-shaper
- Role in restty: text shaping, glyph rasterization, and atlas generation
- License: MIT
- Copyright:
  - Copyright (c) 2025 wiedymi

`text-shaper` is maintained by the same author and is a core part of restty's rendering pipeline.
