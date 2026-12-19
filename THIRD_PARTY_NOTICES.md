# Third-Party Notices

`antigravity-pele` (`agy-pele`) bundles and builds upon the following open-source projects. In accordance with their respective licenses, their copyright notices and license texts are reproduced below.

---

## 1. Obsidian Pele (`pele` v1.13.0)

- **Repository**: <https://github.com/obsidianmd/pele>
- **Homepage**: <https://pele.run>
- **Author**: kepano (Steph Ango / Obsidian)
- **License**: MIT License

The prebuilt distribution bundles under `dist/` and `sidecars/pele_studio/dist/` inline `pele@1.13.0`:

```text
MIT License

Copyright (c) 2026 kepano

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

---

## 2. Mermaid.js Parser Compatibility Heritage

- **Project**: <https://mermaid.js.org>
- **License**: MIT License

As noted by upstream `obsidianmd/pele`, Pele's parser compatibility specifications and grammar definitions for standard Mermaid 12.1 diagrams derive from Mermaid.js under the MIT License.

---

## 3. Lucide Icons (`rotate-ccw`)

- **Project**: <https://lucide.dev>
- **License**: ISC License

Upstream `pele` includes the `rotate-ccw` reset icon from Lucide v1.14.0 under the ISC License:

```text
Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```

---

## 4. Flexoki Color Scheme

- **Homepage**: <https://stephango.com/flexoki>
- **Author**: Steph Ango (kepano)
- **License**: MIT License

`antigravity-pele` adopts the Flexoki Light and Dark inky color palettes as its default visual theme across inline cards, exported SVG/PNG assets, and Pele Studio.

---

## 5. Model Context Protocol Apps SDK (`@modelcontextprotocol/ext-apps` v2.2.0)

- **Repository**: <https://github.com/modelcontextprotocol/ext-apps>
- **License**: MIT / Apache-2.0 transition (see upstream `LICENSE` below; `package.json` declares `MIT`)
- **Usage**: Build-time `devDependency` used to bundle MCP Apps `ui://` single-file HTML views under `dist/ui/*.html`. Note that `@modelcontextprotocol/ext-apps/app-with-deps` also inlines `@modelcontextprotocol/client` v2.6.0 (`Apache-2.0`), `@modelcontextprotocol/core` v2.6.0 (`Apache-2.0`), and `zod` v4 (`MIT`, Copyright (c) 2025 Colin McDonnell).

Upstream transition notice:

```text
The MCP project is undergoing a licensing transition from the MIT License to the
Apache License, Version 2.0 ("Apache-2.0"). All new code and specification
contributions to the project are licensed under Apache-2.0. Documentation
contributions (excluding specifications) are licensed under CC-BY-4.0.

Contributions for which relicensing consent has been obtained are licensed under
Apache-2.0. Contributions made by authors who originally licensed their work
under the MIT License and who have not yet granted explicit permission to
relicense remain licensed under the MIT License.

No rights beyond those granted by the applicable original license are conveyed
for such contributions.
```

Full Apache License 2.0 text: <https://www.apache.org/licenses/LICENSE-2.0>

```text
MIT License

Copyright (c) 2024-2025 Model Context Protocol a Series of LF Projects, LLC.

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

---

## 6. Standard Schema Specification (`@standard-schema/spec` v1.1.0)

- **Repository**: <https://github.com/standard-schema/standard-schema>
- **Homepage**: <https://standardschema.dev>
- **Author**: Colin McDonnell
- **License**: MIT License
- **Usage**: Runtime dependency of `@modelcontextprotocol/ext-apps` (build-time only for `pele-diagrams`, defining the `~standard` validation contract compatible with `dist/ui/*.html`).

```text
MIT License

Copyright (c) 2024 Colin McDonnell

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

---

## 7. Zod (`zod` v4.6.7)

- **Repository**: <https://github.com/colinhacks/zod>
- **Author**: Colin McDonnell
- **License**: MIT License
- **Usage**: `devDependency` satisfying `@modelcontextprotocol/ext-apps` peer dependency (`^4.2.0`). Not imported directly by `src/mcp/schemas.ts` or core Node bundles (`dist/cli.cjs`, `dist/mcp.cjs`, `dist/mcp-worker.cjs`); notice included for completeness when `@modelcontextprotocol/ext-apps/app-with-deps` is bundled into `dist/ui/*.html`.

```text
MIT License

Copyright (c) 2025 Colin McDonnell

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
