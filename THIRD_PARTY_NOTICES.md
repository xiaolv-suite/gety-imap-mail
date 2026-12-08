# Third-party notices

This connector bundles the following third-party code and data into
`dist/main.js`. Their licenses apply to those parts.

## Adobe CMap resources (via PDF.js)

The `.bcmap` data embedded in `src/mail/attachments/cmaps.ts` is derived from
the Adobe CMap resources shipped with `pdfjs-dist 6.5.438` (Mozilla PDF.js),
used to extract Chinese text from PDF attachments.

The full license text is kept at `src/mail/attachments/CMAPS-LICENSE.txt` and is
reproduced here:

```
Copyright 1990-2009 Adobe Systems Incorporated.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

Redistributions of source code must retain the above copyright notice, this
list of conditions and the following disclaimer.

Redistributions in binary form must reproduce the above copyright notice,
this list of conditions and the following disclaimer in the documentation
and/or other materials provided with the distribution.

Neither the name of Adobe Systems Incorporated nor the names of its
contributors may be used to endorse or promote products derived from this
software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE
ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE
LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR
CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF
SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS
INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE)
ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.
```

## Bundled dependencies

| Package                   | Purpose              | License          | Source                                                            |
| ------------------------- | -------------------- | ---------------- | ----------------------------------------------------------------- |
| `pdfjs-dist` / `unpdf`    | PDF text extraction  | Apache-2.0 / MIT | https://github.com/mozilla/pdf.js · https://github.com/unjs/unpdf |
| `xlsx` (SheetJS)          | XLSX text extraction | Apache-2.0       | https://sheetjs.com/                                              |
| `fflate`                  | DOCX unzip           | MIT              | https://github.com/101arrowz/fflate                               |
| `postal-mime`             | MIME parsing         | MIT              | https://github.com/postalsys/postal-mime                          |
| `linkedom`                | HTML → Markdown DOM  | MIT              | https://github.com/WebReflection/linkedom                         |
| `iconv-lite` (transitive) | Legacy charsets      | MIT              | https://github.com/ashtuchkin/iconv-lite                          |

Deno's bundled Node compatibility layer is used at run time; see the Deno
license (MIT).
