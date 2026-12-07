// src/index.ts
import { Connector, del, upsert } from "@gety-ai/connector-sdk";

// C:/Users/Admin/AppData/Local/deno/npm/registry.npmjs.org/postal-mime/2.7.6/src/decode-strings.js
var textEncoder = new TextEncoder();
var base64Chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
var base64Lookup = new Uint8Array(256);
for (let i = 0; i < base64Chars.length; i++) {
  base64Lookup[base64Chars.charCodeAt(i)] = i;
}
function decodeBase64(base64) {
  let bufferLength = Math.ceil(base64.length / 4) * 3;
  const len = base64.length;
  let p = 0;
  if (base64.length % 4 === 3) {
    bufferLength--;
  } else if (base64.length % 4 === 2) {
    bufferLength -= 2;
  } else if (base64[base64.length - 1] === "=") {
    bufferLength--;
    if (base64[base64.length - 2] === "=") {
      bufferLength--;
    }
  }
  const arrayBuffer = new ArrayBuffer(bufferLength);
  const bytes = new Uint8Array(arrayBuffer);
  for (let i = 0; i < len; i += 4) {
    let encoded1 = base64Lookup[base64.charCodeAt(i)];
    let encoded2 = base64Lookup[base64.charCodeAt(i + 1)];
    let encoded3 = base64Lookup[base64.charCodeAt(i + 2)];
    let encoded4 = base64Lookup[base64.charCodeAt(i + 3)];
    bytes[p++] = encoded1 << 2 | encoded2 >> 4;
    bytes[p++] = (encoded2 & 15) << 4 | encoded3 >> 2;
    bytes[p++] = (encoded3 & 3) << 6 | encoded4 & 63;
  }
  return arrayBuffer;
}
var charsetAliases = /* @__PURE__ */ new Map([
  [
    "iso-8859-8-i",
    "iso-8859-8"
  ],
  [
    "iso-8859-8-e",
    "iso-8859-8"
  ]
]);
function getDecoder(charset) {
  charset = (charset || "utf8").trim().toLowerCase();
  charset = charsetAliases.get(charset) || charset;
  let decoder2;
  try {
    decoder2 = new TextDecoder(charset);
  } catch (err) {
    decoder2 = new TextDecoder("windows-1252");
  }
  return decoder2;
}
async function blobToArrayBuffer(blob) {
  if ("arrayBuffer" in blob) {
    return await blob.arrayBuffer();
  }
  const fr = new FileReader();
  return new Promise((resolve, reject) => {
    fr.onload = function(e) {
      resolve(e.target.result);
    };
    fr.onerror = function(e) {
      reject(fr.error);
    };
    fr.readAsArrayBuffer(blob);
  });
}
function getHex(c) {
  if (c >= 48 && c <= 57 || c >= 97 && c <= 102 || c >= 65 && c <= 70) {
    return String.fromCharCode(c);
  }
  return false;
}
function decodeWord(charset, encoding, str) {
  let splitPos = charset.indexOf("*");
  if (splitPos >= 0) {
    charset = charset.substr(0, splitPos);
  }
  encoding = encoding.toUpperCase();
  let byteStr;
  if (encoding === "Q") {
    str = str.replace(/=\s+([0-9a-fA-F])/g, "=$1").replace(/[_\s]/g, " ");
    let buf = textEncoder.encode(str);
    let encodedBytes = [];
    for (let i = 0, len = buf.length; i < len; i++) {
      let c = buf[i];
      if (i <= len - 2 && c === 61) {
        let c1 = getHex(buf[i + 1]);
        let c2 = getHex(buf[i + 2]);
        if (c1 && c2) {
          let c3 = parseInt(c1 + c2, 16);
          encodedBytes.push(c3);
          i += 2;
          continue;
        }
      }
      encodedBytes.push(c);
    }
    byteStr = new ArrayBuffer(encodedBytes.length);
    let dataView = new DataView(byteStr);
    for (let i = 0, len = encodedBytes.length; i < len; i++) {
      dataView.setUint8(i, encodedBytes[i]);
    }
  } else if (encoding === "B") {
    byteStr = decodeBase64(str.replace(/[^a-zA-Z0-9\+\/=]+/g, ""));
  } else {
    byteStr = textEncoder.encode(str);
  }
  return getDecoder(charset).decode(byteStr);
}
function decodeWords(str) {
  let joinString = true;
  let done = false;
  while (!done) {
    let result = (str || "").toString().replace(/(=\?([^?]+)\?[Bb]\?([^?]*)\?=)\s*(?==\?([^?]+)\?[Bb]\?[^?]*\?=)/g, (match, left, chLeft, encodedLeftStr, chRight) => {
      if (!joinString) {
        return match;
      }
      if (chLeft === chRight && encodedLeftStr.length % 4 === 0 && !/=$/.test(encodedLeftStr)) {
        return left + "__\0JOIN\0__";
      }
      return match;
    }).replace(/(=\?([^?]+)\?[Qq]\?[^?]*\?=)\s*(?==\?([^?]+)\?[Qq]\?[^?]*\?=)/g, (match, left, chLeft, chRight) => {
      if (!joinString) {
        return match;
      }
      if (chLeft === chRight) {
        return left + "__\0JOIN\0__";
      }
      return match;
    }).replace(/(\?=)?__\x00JOIN\x00__(=\?([^?]+)\?[QqBb]\?)?/g, "").replace(/(=\?[^?]+\?[QqBb]\?[^?]*\?=)\s+(?==\?[^?]+\?[QqBb]\?[^?]*\?=)/g, "$1").replace(/=\?([\w_\-*]+)\?([QqBb])\?([^?]*)\?=/g, (m, charset, encoding, text) => decodeWord(charset, encoding, text));
    if (joinString && result.indexOf("\uFFFD") >= 0) {
      joinString = false;
    } else {
      return result;
    }
  }
}
function decodeURIComponentWithCharset(encodedStr, charset) {
  charset = charset || "utf-8";
  let encodedBytes = [];
  for (let i = 0; i < encodedStr.length; i++) {
    let c = encodedStr.charAt(i);
    if (c === "%" && /^[a-f0-9]{2}/i.test(encodedStr.substr(i + 1, 2))) {
      let byte = encodedStr.substr(i + 1, 2);
      i += 2;
      encodedBytes.push(parseInt(byte, 16));
    } else if (c.charCodeAt(0) > 126) {
      c = textEncoder.encode(c);
      for (let j = 0; j < c.length; j++) {
        encodedBytes.push(c[j]);
      }
    } else {
      encodedBytes.push(c.charCodeAt(0));
    }
  }
  const byteStr = new ArrayBuffer(encodedBytes.length);
  const dataView = new DataView(byteStr);
  for (let i = 0, len = encodedBytes.length; i < len; i++) {
    dataView.setUint8(i, encodedBytes[i]);
  }
  return getDecoder(charset).decode(byteStr);
}
function decodeParameterValueContinuations(header) {
  let paramKeys = /* @__PURE__ */ new Map();
  Object.keys(header.params).forEach((key2) => {
    let match = key2.match(/\*((\d+)\*?)?$/);
    if (!match) {
      return;
    }
    let actualKey = key2.substr(0, match.index).toLowerCase();
    let nr = Number(match[2]) || 0;
    let paramVal;
    if (!paramKeys.has(actualKey)) {
      paramVal = {
        charset: false,
        values: []
      };
      paramKeys.set(actualKey, paramVal);
    } else {
      paramVal = paramKeys.get(actualKey);
    }
    let value = header.params[key2];
    if (nr === 0 && match[0].charAt(match[0].length - 1) === "*" && (match = value.match(/^([^']*)'[^']*'(.*)$/))) {
      paramVal.charset = match[1] || "utf-8";
      value = match[2];
    }
    paramVal.values.push({
      nr,
      value
    });
    delete header.params[key2];
  });
  paramKeys.forEach((paramVal, key2) => {
    header.params[key2] = decodeURIComponentWithCharset(paramVal.values.sort((a, b) => a.nr - b.nr).map((a) => a.value).join(""), paramVal.charset);
  });
}

// C:/Users/Admin/AppData/Local/deno/npm/registry.npmjs.org/postal-mime/2.7.6/src/pass-through-decoder.js
var PassThroughDecoder = class {
  constructor() {
    this.chunks = [];
  }
  update(line) {
    this.chunks.push(line);
    this.chunks.push("\n");
  }
  finalize() {
    return blobToArrayBuffer(new Blob(this.chunks, {
      type: "application/octet-stream"
    }));
  }
};

// C:/Users/Admin/AppData/Local/deno/npm/registry.npmjs.org/postal-mime/2.7.6/src/base64-decoder.js
var Base64Decoder = class {
  constructor(opts) {
    opts = opts || {};
    this.decoder = opts.decoder || new TextDecoder();
    this.maxChunkSize = 100 * 1024;
    this.chunks = [];
    this.remainder = "";
  }
  update(buffer) {
    let str = this.decoder.decode(buffer);
    str = str.replace(/[^a-zA-Z0-9+\/]+/g, "");
    this.remainder += str;
    if (this.remainder.length >= this.maxChunkSize) {
      let allowedBytes = Math.floor(this.remainder.length / 4) * 4;
      let base64Str;
      if (allowedBytes === this.remainder.length) {
        base64Str = this.remainder;
        this.remainder = "";
      } else {
        base64Str = this.remainder.substr(0, allowedBytes);
        this.remainder = this.remainder.substr(allowedBytes);
      }
      if (base64Str.length) {
        this.chunks.push(decodeBase64(base64Str));
      }
    }
  }
  finalize() {
    if (this.remainder && !/^=+$/.test(this.remainder)) {
      this.chunks.push(decodeBase64(this.remainder));
    }
    return blobToArrayBuffer(new Blob(this.chunks, {
      type: "application/octet-stream"
    }));
  }
};

// C:/Users/Admin/AppData/Local/deno/npm/registry.npmjs.org/postal-mime/2.7.6/src/qp-decoder.js
var VALID_QP_REGEX = /^=[a-f0-9]{2}$/i;
var QP_SPLIT_REGEX = /(?==[a-f0-9]{2})/i;
var SOFT_LINE_BREAK_REGEX = /=\r?\n/g;
var PARTIAL_QP_ENDING_REGEX = /=[a-fA-F0-9]?$/;
var QPDecoder = class {
  constructor(opts) {
    opts = opts || {};
    this.decoder = opts.decoder || new TextDecoder();
    this.maxChunkSize = 100 * 1024;
    this.remainder = "";
    this.chunks = [];
  }
  decodeQPBytes(encodedBytes) {
    let buf = new ArrayBuffer(encodedBytes.length);
    let dataView = new DataView(buf);
    for (let i = 0, len = encodedBytes.length; i < len; i++) {
      dataView.setUint8(i, parseInt(encodedBytes[i], 16));
    }
    return buf;
  }
  decodeChunks(str) {
    str = str.replace(SOFT_LINE_BREAK_REGEX, "");
    let list = str.split(QP_SPLIT_REGEX);
    let encodedBytes = [];
    for (let part of list) {
      if (part.charAt(0) !== "=") {
        if (encodedBytes.length) {
          this.chunks.push(this.decodeQPBytes(encodedBytes));
          encodedBytes = [];
        }
        this.chunks.push(part);
        continue;
      }
      if (part.length === 3) {
        if (VALID_QP_REGEX.test(part)) {
          encodedBytes.push(part.substr(1));
        } else {
          if (encodedBytes.length) {
            this.chunks.push(this.decodeQPBytes(encodedBytes));
            encodedBytes = [];
          }
          this.chunks.push(part);
        }
        continue;
      }
      if (part.length > 3) {
        const firstThree = part.substr(0, 3);
        if (VALID_QP_REGEX.test(firstThree)) {
          encodedBytes.push(part.substr(1, 2));
          this.chunks.push(this.decodeQPBytes(encodedBytes));
          encodedBytes = [];
          part = part.substr(3);
          this.chunks.push(part);
        } else {
          if (encodedBytes.length) {
            this.chunks.push(this.decodeQPBytes(encodedBytes));
            encodedBytes = [];
          }
          this.chunks.push(part);
        }
      }
    }
    if (encodedBytes.length) {
      this.chunks.push(this.decodeQPBytes(encodedBytes));
    }
  }
  update(buffer) {
    let str = this.decoder.decode(buffer) + "\n";
    str = this.remainder + str;
    if (str.length < this.maxChunkSize) {
      this.remainder = str;
      return;
    }
    this.remainder = "";
    let partialEnding = str.match(PARTIAL_QP_ENDING_REGEX);
    if (partialEnding) {
      if (partialEnding.index === 0) {
        this.remainder = str;
        return;
      }
      this.remainder = str.substr(partialEnding.index);
      str = str.substr(0, partialEnding.index);
    }
    this.decodeChunks(str);
  }
  finalize() {
    if (this.remainder.length) {
      this.decodeChunks(this.remainder);
      this.remainder = "";
    }
    return blobToArrayBuffer(new Blob(this.chunks, {
      type: "application/octet-stream"
    }));
  }
};

// C:/Users/Admin/AppData/Local/deno/npm/registry.npmjs.org/postal-mime/2.7.6/src/mime-node.js
var defaultDecoder = getDecoder();
var MimeNode = class {
  constructor(options) {
    this.options = options || {};
    this.postalMime = this.options.postalMime;
    this.root = !!this.options.parentNode;
    this.childNodes = [];
    if (this.options.parentNode) {
      this.parentNode = this.options.parentNode;
      this.depth = this.parentNode.depth + 1;
      if (this.depth > this.options.maxNestingDepth) {
        throw new Error(`Maximum MIME nesting depth of ${this.options.maxNestingDepth} levels exceeded`);
      }
      this.options.parentNode.childNodes.push(this);
    } else {
      this.depth = 0;
    }
    this.state = "header";
    this.headerLines = [];
    this.headerSize = 0;
    const parentMultipartType = this.options.parentMultipartType || null;
    const defaultContentType = parentMultipartType === "digest" ? "message/rfc822" : "text/plain";
    this.contentType = {
      value: defaultContentType,
      default: true
    };
    this.contentTransferEncoding = {
      value: "8bit"
    };
    this.contentDisposition = {
      value: ""
    };
    this.headers = [];
    this.contentDecoder = false;
  }
  setupContentDecoder(transferEncoding) {
    if (/base64/i.test(transferEncoding)) {
      this.contentDecoder = new Base64Decoder();
    } else if (/quoted-printable/i.test(transferEncoding)) {
      this.contentDecoder = new QPDecoder({
        decoder: getDecoder(this.contentType.parsed.params.charset)
      });
    } else {
      this.contentDecoder = new PassThroughDecoder();
    }
  }
  async finalize() {
    if (this.state === "finished") {
      return;
    }
    if (this.state === "header") {
      this.processHeaders();
    }
    let boundaries = this.postalMime.boundaries;
    for (let i = boundaries.length - 1; i >= 0; i--) {
      let boundary = boundaries[i];
      if (boundary.node === this) {
        boundaries.splice(i, 1);
        break;
      }
    }
    await this.finalizeChildNodes();
    this.content = this.contentDecoder ? await this.contentDecoder.finalize() : null;
    this.contentDecoder = false;
    this.state = "finished";
  }
  async finalizeChildNodes() {
    for (let childNode of this.childNodes) {
      await childNode.finalize();
    }
  }
  // Strip RFC 822 comments (parenthesized text) from structured header values
  stripComments(str) {
    let result = "";
    let depth = 0;
    let escaped = false;
    let inQuote = false;
    for (let i = 0; i < str.length; i++) {
      const chr = str.charAt(i);
      if (escaped) {
        if (depth === 0) {
          result += chr;
        }
        escaped = false;
        continue;
      }
      if (chr === "\\") {
        escaped = true;
        if (depth === 0) {
          result += chr;
        }
        continue;
      }
      if (chr === '"' && depth === 0) {
        inQuote = !inQuote;
        result += chr;
        continue;
      }
      if (!inQuote) {
        if (chr === "(") {
          depth++;
          continue;
        }
        if (chr === ")" && depth > 0) {
          depth--;
          continue;
        }
      }
      if (depth === 0) {
        result += chr;
      }
    }
    return result;
  }
  parseStructuredHeader(str) {
    str = this.stripComments(str);
    let response = {
      value: false,
      params: {}
    };
    let key2 = false;
    let value = "";
    let stage = "value";
    let quote2 = false;
    let escaped = false;
    let chr;
    for (let i = 0, len = str.length; i < len; i++) {
      chr = str.charAt(i);
      switch (stage) {
        case "key":
          if (chr === "=") {
            key2 = value.trim().toLowerCase();
            stage = "value";
            value = "";
            break;
          }
          value += chr;
          break;
        case "value":
          if (escaped) {
            value += chr;
          } else if (chr === "\\") {
            escaped = true;
            continue;
          } else if (quote2 && chr === quote2) {
            quote2 = false;
          } else if (!quote2 && chr === '"') {
            quote2 = chr;
          } else if (!quote2 && chr === ";") {
            if (key2 === false) {
              response.value = value.trim();
            } else {
              response.params[key2] = value.trim();
            }
            stage = "key";
            value = "";
          } else {
            value += chr;
          }
          escaped = false;
          break;
      }
    }
    value = value.trim();
    if (stage === "value") {
      if (key2 === false) {
        response.value = value;
      } else {
        response.params[key2] = value;
      }
    } else if (value) {
      response.params[value.toLowerCase()] = "";
    }
    if (response.value) {
      response.value = response.value.toLowerCase();
    }
    decodeParameterValueContinuations(response);
    return response;
  }
  decodeFlowedText(str, delSp) {
    return str.split(/\r?\n/).reduce((previousValue, currentValue) => {
      if (previousValue.endsWith(" ") && previousValue !== "-- " && !previousValue.endsWith("\n-- ")) {
        if (delSp) {
          return previousValue.slice(0, -1) + currentValue;
        } else {
          return previousValue + currentValue;
        }
      } else {
        return previousValue + "\n" + currentValue;
      }
    }).replace(/^ /gm, "");
  }
  getTextContent() {
    if (!this.content) {
      return "";
    }
    let str = getDecoder(this.contentType.parsed.params.charset).decode(this.content);
    if (/^flowed$/i.test(this.contentType.parsed.params.format)) {
      str = this.decodeFlowedText(str, /^yes$/i.test(this.contentType.parsed.params.delsp));
    }
    return str;
  }
  processHeaders() {
    for (let i = this.headerLines.length - 1; i >= 0; i--) {
      let line = this.headerLines[i];
      if (i && /^\s/.test(line)) {
        this.headerLines[i - 1] += "\n" + line;
        this.headerLines.splice(i, 1);
      }
    }
    this.rawHeaderLines = [];
    for (let i = this.headerLines.length - 1; i >= 0; i--) {
      let rawLine = this.headerLines[i];
      let sep = rawLine.indexOf(":");
      let rawKey = sep < 0 ? rawLine.trim() : rawLine.substr(0, sep).trim();
      this.rawHeaderLines.push({
        key: rawKey.toLowerCase(),
        line: rawLine
      });
      let normalizedLine = rawLine.replace(/\s+/g, " ");
      sep = normalizedLine.indexOf(":");
      let key2 = sep < 0 ? normalizedLine.trim() : normalizedLine.substr(0, sep).trim();
      let value = sep < 0 ? "" : normalizedLine.substr(sep + 1).trim();
      this.headers.push({
        key: key2.toLowerCase(),
        originalKey: key2,
        value
      });
      switch (key2.toLowerCase()) {
        case "content-type":
          if (this.contentType.default) {
            this.contentType = {
              value,
              parsed: {}
            };
          }
          break;
        case "content-transfer-encoding":
          this.contentTransferEncoding = {
            value,
            parsed: {}
          };
          break;
        case "content-disposition":
          this.contentDisposition = {
            value,
            parsed: {}
          };
          break;
        case "content-id":
          this.contentId = value;
          break;
        case "content-description":
          this.contentDescription = value;
          break;
      }
    }
    this.contentType.parsed = this.parseStructuredHeader(this.contentType.value);
    this.contentType.multipart = /^multipart\//i.test(this.contentType.parsed.value) ? this.contentType.parsed.value.substr(this.contentType.parsed.value.indexOf("/") + 1) : false;
    if (this.contentType.multipart && this.contentType.parsed.params.boundary) {
      this.postalMime.boundaries.push({
        value: textEncoder.encode(this.contentType.parsed.params.boundary),
        node: this
      });
    }
    this.contentDisposition.parsed = this.parseStructuredHeader(this.contentDisposition.value);
    this.contentTransferEncoding.encoding = this.contentTransferEncoding.value.toLowerCase().split(/[^\w-]/).shift();
    this.setupContentDecoder(this.contentTransferEncoding.encoding);
  }
  feed(line) {
    switch (this.state) {
      case "header":
        if (!line.length) {
          this.state = "body";
          return this.processHeaders();
        }
        this.headerSize += line.length;
        if (this.headerSize > this.options.maxHeadersSize) {
          let error = new Error(`Maximum header size of ${this.options.maxHeadersSize} bytes exceeded`);
          throw error;
        }
        this.headerLines.push(defaultDecoder.decode(line));
        break;
      case "body": {
        this.contentDecoder.update(line);
      }
    }
  }
};

// C:/Users/Admin/AppData/Local/deno/npm/registry.npmjs.org/postal-mime/2.7.6/src/html-entities.js
var htmlEntities = {
  "&AElig": "\xC6",
  "&AElig;": "\xC6",
  "&AMP": "&",
  "&AMP;": "&",
  "&Aacute": "\xC1",
  "&Aacute;": "\xC1",
  "&Abreve;": "\u0102",
  "&Acirc": "\xC2",
  "&Acirc;": "\xC2",
  "&Acy;": "\u0410",
  "&Afr;": "\u{1D504}",
  "&Agrave": "\xC0",
  "&Agrave;": "\xC0",
  "&Alpha;": "\u0391",
  "&Amacr;": "\u0100",
  "&And;": "\u2A53",
  "&Aogon;": "\u0104",
  "&Aopf;": "\u{1D538}",
  "&ApplyFunction;": "\u2061",
  "&Aring": "\xC5",
  "&Aring;": "\xC5",
  "&Ascr;": "\u{1D49C}",
  "&Assign;": "\u2254",
  "&Atilde": "\xC3",
  "&Atilde;": "\xC3",
  "&Auml": "\xC4",
  "&Auml;": "\xC4",
  "&Backslash;": "\u2216",
  "&Barv;": "\u2AE7",
  "&Barwed;": "\u2306",
  "&Bcy;": "\u0411",
  "&Because;": "\u2235",
  "&Bernoullis;": "\u212C",
  "&Beta;": "\u0392",
  "&Bfr;": "\u{1D505}",
  "&Bopf;": "\u{1D539}",
  "&Breve;": "\u02D8",
  "&Bscr;": "\u212C",
  "&Bumpeq;": "\u224E",
  "&CHcy;": "\u0427",
  "&COPY": "\xA9",
  "&COPY;": "\xA9",
  "&Cacute;": "\u0106",
  "&Cap;": "\u22D2",
  "&CapitalDifferentialD;": "\u2145",
  "&Cayleys;": "\u212D",
  "&Ccaron;": "\u010C",
  "&Ccedil": "\xC7",
  "&Ccedil;": "\xC7",
  "&Ccirc;": "\u0108",
  "&Cconint;": "\u2230",
  "&Cdot;": "\u010A",
  "&Cedilla;": "\xB8",
  "&CenterDot;": "\xB7",
  "&Cfr;": "\u212D",
  "&Chi;": "\u03A7",
  "&CircleDot;": "\u2299",
  "&CircleMinus;": "\u2296",
  "&CirclePlus;": "\u2295",
  "&CircleTimes;": "\u2297",
  "&ClockwiseContourIntegral;": "\u2232",
  "&CloseCurlyDoubleQuote;": "\u201D",
  "&CloseCurlyQuote;": "\u2019",
  "&Colon;": "\u2237",
  "&Colone;": "\u2A74",
  "&Congruent;": "\u2261",
  "&Conint;": "\u222F",
  "&ContourIntegral;": "\u222E",
  "&Copf;": "\u2102",
  "&Coproduct;": "\u2210",
  "&CounterClockwiseContourIntegral;": "\u2233",
  "&Cross;": "\u2A2F",
  "&Cscr;": "\u{1D49E}",
  "&Cup;": "\u22D3",
  "&CupCap;": "\u224D",
  "&DD;": "\u2145",
  "&DDotrahd;": "\u2911",
  "&DJcy;": "\u0402",
  "&DScy;": "\u0405",
  "&DZcy;": "\u040F",
  "&Dagger;": "\u2021",
  "&Darr;": "\u21A1",
  "&Dashv;": "\u2AE4",
  "&Dcaron;": "\u010E",
  "&Dcy;": "\u0414",
  "&Del;": "\u2207",
  "&Delta;": "\u0394",
  "&Dfr;": "\u{1D507}",
  "&DiacriticalAcute;": "\xB4",
  "&DiacriticalDot;": "\u02D9",
  "&DiacriticalDoubleAcute;": "\u02DD",
  "&DiacriticalGrave;": "`",
  "&DiacriticalTilde;": "\u02DC",
  "&Diamond;": "\u22C4",
  "&DifferentialD;": "\u2146",
  "&Dopf;": "\u{1D53B}",
  "&Dot;": "\xA8",
  "&DotDot;": "\u20DC",
  "&DotEqual;": "\u2250",
  "&DoubleContourIntegral;": "\u222F",
  "&DoubleDot;": "\xA8",
  "&DoubleDownArrow;": "\u21D3",
  "&DoubleLeftArrow;": "\u21D0",
  "&DoubleLeftRightArrow;": "\u21D4",
  "&DoubleLeftTee;": "\u2AE4",
  "&DoubleLongLeftArrow;": "\u27F8",
  "&DoubleLongLeftRightArrow;": "\u27FA",
  "&DoubleLongRightArrow;": "\u27F9",
  "&DoubleRightArrow;": "\u21D2",
  "&DoubleRightTee;": "\u22A8",
  "&DoubleUpArrow;": "\u21D1",
  "&DoubleUpDownArrow;": "\u21D5",
  "&DoubleVerticalBar;": "\u2225",
  "&DownArrow;": "\u2193",
  "&DownArrowBar;": "\u2913",
  "&DownArrowUpArrow;": "\u21F5",
  "&DownBreve;": "\u0311",
  "&DownLeftRightVector;": "\u2950",
  "&DownLeftTeeVector;": "\u295E",
  "&DownLeftVector;": "\u21BD",
  "&DownLeftVectorBar;": "\u2956",
  "&DownRightTeeVector;": "\u295F",
  "&DownRightVector;": "\u21C1",
  "&DownRightVectorBar;": "\u2957",
  "&DownTee;": "\u22A4",
  "&DownTeeArrow;": "\u21A7",
  "&Downarrow;": "\u21D3",
  "&Dscr;": "\u{1D49F}",
  "&Dstrok;": "\u0110",
  "&ENG;": "\u014A",
  "&ETH": "\xD0",
  "&ETH;": "\xD0",
  "&Eacute": "\xC9",
  "&Eacute;": "\xC9",
  "&Ecaron;": "\u011A",
  "&Ecirc": "\xCA",
  "&Ecirc;": "\xCA",
  "&Ecy;": "\u042D",
  "&Edot;": "\u0116",
  "&Efr;": "\u{1D508}",
  "&Egrave": "\xC8",
  "&Egrave;": "\xC8",
  "&Element;": "\u2208",
  "&Emacr;": "\u0112",
  "&EmptySmallSquare;": "\u25FB",
  "&EmptyVerySmallSquare;": "\u25AB",
  "&Eogon;": "\u0118",
  "&Eopf;": "\u{1D53C}",
  "&Epsilon;": "\u0395",
  "&Equal;": "\u2A75",
  "&EqualTilde;": "\u2242",
  "&Equilibrium;": "\u21CC",
  "&Escr;": "\u2130",
  "&Esim;": "\u2A73",
  "&Eta;": "\u0397",
  "&Euml": "\xCB",
  "&Euml;": "\xCB",
  "&Exists;": "\u2203",
  "&ExponentialE;": "\u2147",
  "&Fcy;": "\u0424",
  "&Ffr;": "\u{1D509}",
  "&FilledSmallSquare;": "\u25FC",
  "&FilledVerySmallSquare;": "\u25AA",
  "&Fopf;": "\u{1D53D}",
  "&ForAll;": "\u2200",
  "&Fouriertrf;": "\u2131",
  "&Fscr;": "\u2131",
  "&GJcy;": "\u0403",
  "&GT": ">",
  "&GT;": ">",
  "&Gamma;": "\u0393",
  "&Gammad;": "\u03DC",
  "&Gbreve;": "\u011E",
  "&Gcedil;": "\u0122",
  "&Gcirc;": "\u011C",
  "&Gcy;": "\u0413",
  "&Gdot;": "\u0120",
  "&Gfr;": "\u{1D50A}",
  "&Gg;": "\u22D9",
  "&Gopf;": "\u{1D53E}",
  "&GreaterEqual;": "\u2265",
  "&GreaterEqualLess;": "\u22DB",
  "&GreaterFullEqual;": "\u2267",
  "&GreaterGreater;": "\u2AA2",
  "&GreaterLess;": "\u2277",
  "&GreaterSlantEqual;": "\u2A7E",
  "&GreaterTilde;": "\u2273",
  "&Gscr;": "\u{1D4A2}",
  "&Gt;": "\u226B",
  "&HARDcy;": "\u042A",
  "&Hacek;": "\u02C7",
  "&Hat;": "^",
  "&Hcirc;": "\u0124",
  "&Hfr;": "\u210C",
  "&HilbertSpace;": "\u210B",
  "&Hopf;": "\u210D",
  "&HorizontalLine;": "\u2500",
  "&Hscr;": "\u210B",
  "&Hstrok;": "\u0126",
  "&HumpDownHump;": "\u224E",
  "&HumpEqual;": "\u224F",
  "&IEcy;": "\u0415",
  "&IJlig;": "\u0132",
  "&IOcy;": "\u0401",
  "&Iacute": "\xCD",
  "&Iacute;": "\xCD",
  "&Icirc": "\xCE",
  "&Icirc;": "\xCE",
  "&Icy;": "\u0418",
  "&Idot;": "\u0130",
  "&Ifr;": "\u2111",
  "&Igrave": "\xCC",
  "&Igrave;": "\xCC",
  "&Im;": "\u2111",
  "&Imacr;": "\u012A",
  "&ImaginaryI;": "\u2148",
  "&Implies;": "\u21D2",
  "&Int;": "\u222C",
  "&Integral;": "\u222B",
  "&Intersection;": "\u22C2",
  "&InvisibleComma;": "\u2063",
  "&InvisibleTimes;": "\u2062",
  "&Iogon;": "\u012E",
  "&Iopf;": "\u{1D540}",
  "&Iota;": "\u0399",
  "&Iscr;": "\u2110",
  "&Itilde;": "\u0128",
  "&Iukcy;": "\u0406",
  "&Iuml": "\xCF",
  "&Iuml;": "\xCF",
  "&Jcirc;": "\u0134",
  "&Jcy;": "\u0419",
  "&Jfr;": "\u{1D50D}",
  "&Jopf;": "\u{1D541}",
  "&Jscr;": "\u{1D4A5}",
  "&Jsercy;": "\u0408",
  "&Jukcy;": "\u0404",
  "&KHcy;": "\u0425",
  "&KJcy;": "\u040C",
  "&Kappa;": "\u039A",
  "&Kcedil;": "\u0136",
  "&Kcy;": "\u041A",
  "&Kfr;": "\u{1D50E}",
  "&Kopf;": "\u{1D542}",
  "&Kscr;": "\u{1D4A6}",
  "&LJcy;": "\u0409",
  "&LT": "<",
  "&LT;": "<",
  "&Lacute;": "\u0139",
  "&Lambda;": "\u039B",
  "&Lang;": "\u27EA",
  "&Laplacetrf;": "\u2112",
  "&Larr;": "\u219E",
  "&Lcaron;": "\u013D",
  "&Lcedil;": "\u013B",
  "&Lcy;": "\u041B",
  "&LeftAngleBracket;": "\u27E8",
  "&LeftArrow;": "\u2190",
  "&LeftArrowBar;": "\u21E4",
  "&LeftArrowRightArrow;": "\u21C6",
  "&LeftCeiling;": "\u2308",
  "&LeftDoubleBracket;": "\u27E6",
  "&LeftDownTeeVector;": "\u2961",
  "&LeftDownVector;": "\u21C3",
  "&LeftDownVectorBar;": "\u2959",
  "&LeftFloor;": "\u230A",
  "&LeftRightArrow;": "\u2194",
  "&LeftRightVector;": "\u294E",
  "&LeftTee;": "\u22A3",
  "&LeftTeeArrow;": "\u21A4",
  "&LeftTeeVector;": "\u295A",
  "&LeftTriangle;": "\u22B2",
  "&LeftTriangleBar;": "\u29CF",
  "&LeftTriangleEqual;": "\u22B4",
  "&LeftUpDownVector;": "\u2951",
  "&LeftUpTeeVector;": "\u2960",
  "&LeftUpVector;": "\u21BF",
  "&LeftUpVectorBar;": "\u2958",
  "&LeftVector;": "\u21BC",
  "&LeftVectorBar;": "\u2952",
  "&Leftarrow;": "\u21D0",
  "&Leftrightarrow;": "\u21D4",
  "&LessEqualGreater;": "\u22DA",
  "&LessFullEqual;": "\u2266",
  "&LessGreater;": "\u2276",
  "&LessLess;": "\u2AA1",
  "&LessSlantEqual;": "\u2A7D",
  "&LessTilde;": "\u2272",
  "&Lfr;": "\u{1D50F}",
  "&Ll;": "\u22D8",
  "&Lleftarrow;": "\u21DA",
  "&Lmidot;": "\u013F",
  "&LongLeftArrow;": "\u27F5",
  "&LongLeftRightArrow;": "\u27F7",
  "&LongRightArrow;": "\u27F6",
  "&Longleftarrow;": "\u27F8",
  "&Longleftrightarrow;": "\u27FA",
  "&Longrightarrow;": "\u27F9",
  "&Lopf;": "\u{1D543}",
  "&LowerLeftArrow;": "\u2199",
  "&LowerRightArrow;": "\u2198",
  "&Lscr;": "\u2112",
  "&Lsh;": "\u21B0",
  "&Lstrok;": "\u0141",
  "&Lt;": "\u226A",
  "&Map;": "\u2905",
  "&Mcy;": "\u041C",
  "&MediumSpace;": "\u205F",
  "&Mellintrf;": "\u2133",
  "&Mfr;": "\u{1D510}",
  "&MinusPlus;": "\u2213",
  "&Mopf;": "\u{1D544}",
  "&Mscr;": "\u2133",
  "&Mu;": "\u039C",
  "&NJcy;": "\u040A",
  "&Nacute;": "\u0143",
  "&Ncaron;": "\u0147",
  "&Ncedil;": "\u0145",
  "&Ncy;": "\u041D",
  "&NegativeMediumSpace;": "\u200B",
  "&NegativeThickSpace;": "\u200B",
  "&NegativeThinSpace;": "\u200B",
  "&NegativeVeryThinSpace;": "\u200B",
  "&NestedGreaterGreater;": "\u226B",
  "&NestedLessLess;": "\u226A",
  "&NewLine;": "\n",
  "&Nfr;": "\u{1D511}",
  "&NoBreak;": "\u2060",
  "&NonBreakingSpace;": "\xA0",
  "&Nopf;": "\u2115",
  "&Not;": "\u2AEC",
  "&NotCongruent;": "\u2262",
  "&NotCupCap;": "\u226D",
  "&NotDoubleVerticalBar;": "\u2226",
  "&NotElement;": "\u2209",
  "&NotEqual;": "\u2260",
  "&NotEqualTilde;": "\u2242\u0338",
  "&NotExists;": "\u2204",
  "&NotGreater;": "\u226F",
  "&NotGreaterEqual;": "\u2271",
  "&NotGreaterFullEqual;": "\u2267\u0338",
  "&NotGreaterGreater;": "\u226B\u0338",
  "&NotGreaterLess;": "\u2279",
  "&NotGreaterSlantEqual;": "\u2A7E\u0338",
  "&NotGreaterTilde;": "\u2275",
  "&NotHumpDownHump;": "\u224E\u0338",
  "&NotHumpEqual;": "\u224F\u0338",
  "&NotLeftTriangle;": "\u22EA",
  "&NotLeftTriangleBar;": "\u29CF\u0338",
  "&NotLeftTriangleEqual;": "\u22EC",
  "&NotLess;": "\u226E",
  "&NotLessEqual;": "\u2270",
  "&NotLessGreater;": "\u2278",
  "&NotLessLess;": "\u226A\u0338",
  "&NotLessSlantEqual;": "\u2A7D\u0338",
  "&NotLessTilde;": "\u2274",
  "&NotNestedGreaterGreater;": "\u2AA2\u0338",
  "&NotNestedLessLess;": "\u2AA1\u0338",
  "&NotPrecedes;": "\u2280",
  "&NotPrecedesEqual;": "\u2AAF\u0338",
  "&NotPrecedesSlantEqual;": "\u22E0",
  "&NotReverseElement;": "\u220C",
  "&NotRightTriangle;": "\u22EB",
  "&NotRightTriangleBar;": "\u29D0\u0338",
  "&NotRightTriangleEqual;": "\u22ED",
  "&NotSquareSubset;": "\u228F\u0338",
  "&NotSquareSubsetEqual;": "\u22E2",
  "&NotSquareSuperset;": "\u2290\u0338",
  "&NotSquareSupersetEqual;": "\u22E3",
  "&NotSubset;": "\u2282\u20D2",
  "&NotSubsetEqual;": "\u2288",
  "&NotSucceeds;": "\u2281",
  "&NotSucceedsEqual;": "\u2AB0\u0338",
  "&NotSucceedsSlantEqual;": "\u22E1",
  "&NotSucceedsTilde;": "\u227F\u0338",
  "&NotSuperset;": "\u2283\u20D2",
  "&NotSupersetEqual;": "\u2289",
  "&NotTilde;": "\u2241",
  "&NotTildeEqual;": "\u2244",
  "&NotTildeFullEqual;": "\u2247",
  "&NotTildeTilde;": "\u2249",
  "&NotVerticalBar;": "\u2224",
  "&Nscr;": "\u{1D4A9}",
  "&Ntilde": "\xD1",
  "&Ntilde;": "\xD1",
  "&Nu;": "\u039D",
  "&OElig;": "\u0152",
  "&Oacute": "\xD3",
  "&Oacute;": "\xD3",
  "&Ocirc": "\xD4",
  "&Ocirc;": "\xD4",
  "&Ocy;": "\u041E",
  "&Odblac;": "\u0150",
  "&Ofr;": "\u{1D512}",
  "&Ograve": "\xD2",
  "&Ograve;": "\xD2",
  "&Omacr;": "\u014C",
  "&Omega;": "\u03A9",
  "&Omicron;": "\u039F",
  "&Oopf;": "\u{1D546}",
  "&OpenCurlyDoubleQuote;": "\u201C",
  "&OpenCurlyQuote;": "\u2018",
  "&Or;": "\u2A54",
  "&Oscr;": "\u{1D4AA}",
  "&Oslash": "\xD8",
  "&Oslash;": "\xD8",
  "&Otilde": "\xD5",
  "&Otilde;": "\xD5",
  "&Otimes;": "\u2A37",
  "&Ouml": "\xD6",
  "&Ouml;": "\xD6",
  "&OverBar;": "\u203E",
  "&OverBrace;": "\u23DE",
  "&OverBracket;": "\u23B4",
  "&OverParenthesis;": "\u23DC",
  "&PartialD;": "\u2202",
  "&Pcy;": "\u041F",
  "&Pfr;": "\u{1D513}",
  "&Phi;": "\u03A6",
  "&Pi;": "\u03A0",
  "&PlusMinus;": "\xB1",
  "&Poincareplane;": "\u210C",
  "&Popf;": "\u2119",
  "&Pr;": "\u2ABB",
  "&Precedes;": "\u227A",
  "&PrecedesEqual;": "\u2AAF",
  "&PrecedesSlantEqual;": "\u227C",
  "&PrecedesTilde;": "\u227E",
  "&Prime;": "\u2033",
  "&Product;": "\u220F",
  "&Proportion;": "\u2237",
  "&Proportional;": "\u221D",
  "&Pscr;": "\u{1D4AB}",
  "&Psi;": "\u03A8",
  "&QUOT": '"',
  "&QUOT;": '"',
  "&Qfr;": "\u{1D514}",
  "&Qopf;": "\u211A",
  "&Qscr;": "\u{1D4AC}",
  "&RBarr;": "\u2910",
  "&REG": "\xAE",
  "&REG;": "\xAE",
  "&Racute;": "\u0154",
  "&Rang;": "\u27EB",
  "&Rarr;": "\u21A0",
  "&Rarrtl;": "\u2916",
  "&Rcaron;": "\u0158",
  "&Rcedil;": "\u0156",
  "&Rcy;": "\u0420",
  "&Re;": "\u211C",
  "&ReverseElement;": "\u220B",
  "&ReverseEquilibrium;": "\u21CB",
  "&ReverseUpEquilibrium;": "\u296F",
  "&Rfr;": "\u211C",
  "&Rho;": "\u03A1",
  "&RightAngleBracket;": "\u27E9",
  "&RightArrow;": "\u2192",
  "&RightArrowBar;": "\u21E5",
  "&RightArrowLeftArrow;": "\u21C4",
  "&RightCeiling;": "\u2309",
  "&RightDoubleBracket;": "\u27E7",
  "&RightDownTeeVector;": "\u295D",
  "&RightDownVector;": "\u21C2",
  "&RightDownVectorBar;": "\u2955",
  "&RightFloor;": "\u230B",
  "&RightTee;": "\u22A2",
  "&RightTeeArrow;": "\u21A6",
  "&RightTeeVector;": "\u295B",
  "&RightTriangle;": "\u22B3",
  "&RightTriangleBar;": "\u29D0",
  "&RightTriangleEqual;": "\u22B5",
  "&RightUpDownVector;": "\u294F",
  "&RightUpTeeVector;": "\u295C",
  "&RightUpVector;": "\u21BE",
  "&RightUpVectorBar;": "\u2954",
  "&RightVector;": "\u21C0",
  "&RightVectorBar;": "\u2953",
  "&Rightarrow;": "\u21D2",
  "&Ropf;": "\u211D",
  "&RoundImplies;": "\u2970",
  "&Rrightarrow;": "\u21DB",
  "&Rscr;": "\u211B",
  "&Rsh;": "\u21B1",
  "&RuleDelayed;": "\u29F4",
  "&SHCHcy;": "\u0429",
  "&SHcy;": "\u0428",
  "&SOFTcy;": "\u042C",
  "&Sacute;": "\u015A",
  "&Sc;": "\u2ABC",
  "&Scaron;": "\u0160",
  "&Scedil;": "\u015E",
  "&Scirc;": "\u015C",
  "&Scy;": "\u0421",
  "&Sfr;": "\u{1D516}",
  "&ShortDownArrow;": "\u2193",
  "&ShortLeftArrow;": "\u2190",
  "&ShortRightArrow;": "\u2192",
  "&ShortUpArrow;": "\u2191",
  "&Sigma;": "\u03A3",
  "&SmallCircle;": "\u2218",
  "&Sopf;": "\u{1D54A}",
  "&Sqrt;": "\u221A",
  "&Square;": "\u25A1",
  "&SquareIntersection;": "\u2293",
  "&SquareSubset;": "\u228F",
  "&SquareSubsetEqual;": "\u2291",
  "&SquareSuperset;": "\u2290",
  "&SquareSupersetEqual;": "\u2292",
  "&SquareUnion;": "\u2294",
  "&Sscr;": "\u{1D4AE}",
  "&Star;": "\u22C6",
  "&Sub;": "\u22D0",
  "&Subset;": "\u22D0",
  "&SubsetEqual;": "\u2286",
  "&Succeeds;": "\u227B",
  "&SucceedsEqual;": "\u2AB0",
  "&SucceedsSlantEqual;": "\u227D",
  "&SucceedsTilde;": "\u227F",
  "&SuchThat;": "\u220B",
  "&Sum;": "\u2211",
  "&Sup;": "\u22D1",
  "&Superset;": "\u2283",
  "&SupersetEqual;": "\u2287",
  "&Supset;": "\u22D1",
  "&THORN": "\xDE",
  "&THORN;": "\xDE",
  "&TRADE;": "\u2122",
  "&TSHcy;": "\u040B",
  "&TScy;": "\u0426",
  "&Tab;": "	",
  "&Tau;": "\u03A4",
  "&Tcaron;": "\u0164",
  "&Tcedil;": "\u0162",
  "&Tcy;": "\u0422",
  "&Tfr;": "\u{1D517}",
  "&Therefore;": "\u2234",
  "&Theta;": "\u0398",
  "&ThickSpace;": "\u205F\u200A",
  "&ThinSpace;": "\u2009",
  "&Tilde;": "\u223C",
  "&TildeEqual;": "\u2243",
  "&TildeFullEqual;": "\u2245",
  "&TildeTilde;": "\u2248",
  "&Topf;": "\u{1D54B}",
  "&TripleDot;": "\u20DB",
  "&Tscr;": "\u{1D4AF}",
  "&Tstrok;": "\u0166",
  "&Uacute": "\xDA",
  "&Uacute;": "\xDA",
  "&Uarr;": "\u219F",
  "&Uarrocir;": "\u2949",
  "&Ubrcy;": "\u040E",
  "&Ubreve;": "\u016C",
  "&Ucirc": "\xDB",
  "&Ucirc;": "\xDB",
  "&Ucy;": "\u0423",
  "&Udblac;": "\u0170",
  "&Ufr;": "\u{1D518}",
  "&Ugrave": "\xD9",
  "&Ugrave;": "\xD9",
  "&Umacr;": "\u016A",
  "&UnderBar;": "_",
  "&UnderBrace;": "\u23DF",
  "&UnderBracket;": "\u23B5",
  "&UnderParenthesis;": "\u23DD",
  "&Union;": "\u22C3",
  "&UnionPlus;": "\u228E",
  "&Uogon;": "\u0172",
  "&Uopf;": "\u{1D54C}",
  "&UpArrow;": "\u2191",
  "&UpArrowBar;": "\u2912",
  "&UpArrowDownArrow;": "\u21C5",
  "&UpDownArrow;": "\u2195",
  "&UpEquilibrium;": "\u296E",
  "&UpTee;": "\u22A5",
  "&UpTeeArrow;": "\u21A5",
  "&Uparrow;": "\u21D1",
  "&Updownarrow;": "\u21D5",
  "&UpperLeftArrow;": "\u2196",
  "&UpperRightArrow;": "\u2197",
  "&Upsi;": "\u03D2",
  "&Upsilon;": "\u03A5",
  "&Uring;": "\u016E",
  "&Uscr;": "\u{1D4B0}",
  "&Utilde;": "\u0168",
  "&Uuml": "\xDC",
  "&Uuml;": "\xDC",
  "&VDash;": "\u22AB",
  "&Vbar;": "\u2AEB",
  "&Vcy;": "\u0412",
  "&Vdash;": "\u22A9",
  "&Vdashl;": "\u2AE6",
  "&Vee;": "\u22C1",
  "&Verbar;": "\u2016",
  "&Vert;": "\u2016",
  "&VerticalBar;": "\u2223",
  "&VerticalLine;": "|",
  "&VerticalSeparator;": "\u2758",
  "&VerticalTilde;": "\u2240",
  "&VeryThinSpace;": "\u200A",
  "&Vfr;": "\u{1D519}",
  "&Vopf;": "\u{1D54D}",
  "&Vscr;": "\u{1D4B1}",
  "&Vvdash;": "\u22AA",
  "&Wcirc;": "\u0174",
  "&Wedge;": "\u22C0",
  "&Wfr;": "\u{1D51A}",
  "&Wopf;": "\u{1D54E}",
  "&Wscr;": "\u{1D4B2}",
  "&Xfr;": "\u{1D51B}",
  "&Xi;": "\u039E",
  "&Xopf;": "\u{1D54F}",
  "&Xscr;": "\u{1D4B3}",
  "&YAcy;": "\u042F",
  "&YIcy;": "\u0407",
  "&YUcy;": "\u042E",
  "&Yacute": "\xDD",
  "&Yacute;": "\xDD",
  "&Ycirc;": "\u0176",
  "&Ycy;": "\u042B",
  "&Yfr;": "\u{1D51C}",
  "&Yopf;": "\u{1D550}",
  "&Yscr;": "\u{1D4B4}",
  "&Yuml;": "\u0178",
  "&ZHcy;": "\u0416",
  "&Zacute;": "\u0179",
  "&Zcaron;": "\u017D",
  "&Zcy;": "\u0417",
  "&Zdot;": "\u017B",
  "&ZeroWidthSpace;": "\u200B",
  "&Zeta;": "\u0396",
  "&Zfr;": "\u2128",
  "&Zopf;": "\u2124",
  "&Zscr;": "\u{1D4B5}",
  "&aacute": "\xE1",
  "&aacute;": "\xE1",
  "&abreve;": "\u0103",
  "&ac;": "\u223E",
  "&acE;": "\u223E\u0333",
  "&acd;": "\u223F",
  "&acirc": "\xE2",
  "&acirc;": "\xE2",
  "&acute": "\xB4",
  "&acute;": "\xB4",
  "&acy;": "\u0430",
  "&aelig": "\xE6",
  "&aelig;": "\xE6",
  "&af;": "\u2061",
  "&afr;": "\u{1D51E}",
  "&agrave": "\xE0",
  "&agrave;": "\xE0",
  "&alefsym;": "\u2135",
  "&aleph;": "\u2135",
  "&alpha;": "\u03B1",
  "&amacr;": "\u0101",
  "&amalg;": "\u2A3F",
  "&amp": "&",
  "&amp;": "&",
  "&and;": "\u2227",
  "&andand;": "\u2A55",
  "&andd;": "\u2A5C",
  "&andslope;": "\u2A58",
  "&andv;": "\u2A5A",
  "&ang;": "\u2220",
  "&ange;": "\u29A4",
  "&angle;": "\u2220",
  "&angmsd;": "\u2221",
  "&angmsdaa;": "\u29A8",
  "&angmsdab;": "\u29A9",
  "&angmsdac;": "\u29AA",
  "&angmsdad;": "\u29AB",
  "&angmsdae;": "\u29AC",
  "&angmsdaf;": "\u29AD",
  "&angmsdag;": "\u29AE",
  "&angmsdah;": "\u29AF",
  "&angrt;": "\u221F",
  "&angrtvb;": "\u22BE",
  "&angrtvbd;": "\u299D",
  "&angsph;": "\u2222",
  "&angst;": "\xC5",
  "&angzarr;": "\u237C",
  "&aogon;": "\u0105",
  "&aopf;": "\u{1D552}",
  "&ap;": "\u2248",
  "&apE;": "\u2A70",
  "&apacir;": "\u2A6F",
  "&ape;": "\u224A",
  "&apid;": "\u224B",
  "&apos;": "'",
  "&approx;": "\u2248",
  "&approxeq;": "\u224A",
  "&aring": "\xE5",
  "&aring;": "\xE5",
  "&ascr;": "\u{1D4B6}",
  "&ast;": "*",
  "&asymp;": "\u2248",
  "&asympeq;": "\u224D",
  "&atilde": "\xE3",
  "&atilde;": "\xE3",
  "&auml": "\xE4",
  "&auml;": "\xE4",
  "&awconint;": "\u2233",
  "&awint;": "\u2A11",
  "&bNot;": "\u2AED",
  "&backcong;": "\u224C",
  "&backepsilon;": "\u03F6",
  "&backprime;": "\u2035",
  "&backsim;": "\u223D",
  "&backsimeq;": "\u22CD",
  "&barvee;": "\u22BD",
  "&barwed;": "\u2305",
  "&barwedge;": "\u2305",
  "&bbrk;": "\u23B5",
  "&bbrktbrk;": "\u23B6",
  "&bcong;": "\u224C",
  "&bcy;": "\u0431",
  "&bdquo;": "\u201E",
  "&becaus;": "\u2235",
  "&because;": "\u2235",
  "&bemptyv;": "\u29B0",
  "&bepsi;": "\u03F6",
  "&bernou;": "\u212C",
  "&beta;": "\u03B2",
  "&beth;": "\u2136",
  "&between;": "\u226C",
  "&bfr;": "\u{1D51F}",
  "&bigcap;": "\u22C2",
  "&bigcirc;": "\u25EF",
  "&bigcup;": "\u22C3",
  "&bigodot;": "\u2A00",
  "&bigoplus;": "\u2A01",
  "&bigotimes;": "\u2A02",
  "&bigsqcup;": "\u2A06",
  "&bigstar;": "\u2605",
  "&bigtriangledown;": "\u25BD",
  "&bigtriangleup;": "\u25B3",
  "&biguplus;": "\u2A04",
  "&bigvee;": "\u22C1",
  "&bigwedge;": "\u22C0",
  "&bkarow;": "\u290D",
  "&blacklozenge;": "\u29EB",
  "&blacksquare;": "\u25AA",
  "&blacktriangle;": "\u25B4",
  "&blacktriangledown;": "\u25BE",
  "&blacktriangleleft;": "\u25C2",
  "&blacktriangleright;": "\u25B8",
  "&blank;": "\u2423",
  "&blk12;": "\u2592",
  "&blk14;": "\u2591",
  "&blk34;": "\u2593",
  "&block;": "\u2588",
  "&bne;": "=\u20E5",
  "&bnequiv;": "\u2261\u20E5",
  "&bnot;": "\u2310",
  "&bopf;": "\u{1D553}",
  "&bot;": "\u22A5",
  "&bottom;": "\u22A5",
  "&bowtie;": "\u22C8",
  "&boxDL;": "\u2557",
  "&boxDR;": "\u2554",
  "&boxDl;": "\u2556",
  "&boxDr;": "\u2553",
  "&boxH;": "\u2550",
  "&boxHD;": "\u2566",
  "&boxHU;": "\u2569",
  "&boxHd;": "\u2564",
  "&boxHu;": "\u2567",
  "&boxUL;": "\u255D",
  "&boxUR;": "\u255A",
  "&boxUl;": "\u255C",
  "&boxUr;": "\u2559",
  "&boxV;": "\u2551",
  "&boxVH;": "\u256C",
  "&boxVL;": "\u2563",
  "&boxVR;": "\u2560",
  "&boxVh;": "\u256B",
  "&boxVl;": "\u2562",
  "&boxVr;": "\u255F",
  "&boxbox;": "\u29C9",
  "&boxdL;": "\u2555",
  "&boxdR;": "\u2552",
  "&boxdl;": "\u2510",
  "&boxdr;": "\u250C",
  "&boxh;": "\u2500",
  "&boxhD;": "\u2565",
  "&boxhU;": "\u2568",
  "&boxhd;": "\u252C",
  "&boxhu;": "\u2534",
  "&boxminus;": "\u229F",
  "&boxplus;": "\u229E",
  "&boxtimes;": "\u22A0",
  "&boxuL;": "\u255B",
  "&boxuR;": "\u2558",
  "&boxul;": "\u2518",
  "&boxur;": "\u2514",
  "&boxv;": "\u2502",
  "&boxvH;": "\u256A",
  "&boxvL;": "\u2561",
  "&boxvR;": "\u255E",
  "&boxvh;": "\u253C",
  "&boxvl;": "\u2524",
  "&boxvr;": "\u251C",
  "&bprime;": "\u2035",
  "&breve;": "\u02D8",
  "&brvbar": "\xA6",
  "&brvbar;": "\xA6",
  "&bscr;": "\u{1D4B7}",
  "&bsemi;": "\u204F",
  "&bsim;": "\u223D",
  "&bsime;": "\u22CD",
  "&bsol;": "\\",
  "&bsolb;": "\u29C5",
  "&bsolhsub;": "\u27C8",
  "&bull;": "\u2022",
  "&bullet;": "\u2022",
  "&bump;": "\u224E",
  "&bumpE;": "\u2AAE",
  "&bumpe;": "\u224F",
  "&bumpeq;": "\u224F",
  "&cacute;": "\u0107",
  "&cap;": "\u2229",
  "&capand;": "\u2A44",
  "&capbrcup;": "\u2A49",
  "&capcap;": "\u2A4B",
  "&capcup;": "\u2A47",
  "&capdot;": "\u2A40",
  "&caps;": "\u2229\uFE00",
  "&caret;": "\u2041",
  "&caron;": "\u02C7",
  "&ccaps;": "\u2A4D",
  "&ccaron;": "\u010D",
  "&ccedil": "\xE7",
  "&ccedil;": "\xE7",
  "&ccirc;": "\u0109",
  "&ccups;": "\u2A4C",
  "&ccupssm;": "\u2A50",
  "&cdot;": "\u010B",
  "&cedil": "\xB8",
  "&cedil;": "\xB8",
  "&cemptyv;": "\u29B2",
  "&cent": "\xA2",
  "&cent;": "\xA2",
  "&centerdot;": "\xB7",
  "&cfr;": "\u{1D520}",
  "&chcy;": "\u0447",
  "&check;": "\u2713",
  "&checkmark;": "\u2713",
  "&chi;": "\u03C7",
  "&cir;": "\u25CB",
  "&cirE;": "\u29C3",
  "&circ;": "\u02C6",
  "&circeq;": "\u2257",
  "&circlearrowleft;": "\u21BA",
  "&circlearrowright;": "\u21BB",
  "&circledR;": "\xAE",
  "&circledS;": "\u24C8",
  "&circledast;": "\u229B",
  "&circledcirc;": "\u229A",
  "&circleddash;": "\u229D",
  "&cire;": "\u2257",
  "&cirfnint;": "\u2A10",
  "&cirmid;": "\u2AEF",
  "&cirscir;": "\u29C2",
  "&clubs;": "\u2663",
  "&clubsuit;": "\u2663",
  "&colon;": ":",
  "&colone;": "\u2254",
  "&coloneq;": "\u2254",
  "&comma;": ",",
  "&commat;": "@",
  "&comp;": "\u2201",
  "&compfn;": "\u2218",
  "&complement;": "\u2201",
  "&complexes;": "\u2102",
  "&cong;": "\u2245",
  "&congdot;": "\u2A6D",
  "&conint;": "\u222E",
  "&copf;": "\u{1D554}",
  "&coprod;": "\u2210",
  "&copy": "\xA9",
  "&copy;": "\xA9",
  "&copysr;": "\u2117",
  "&crarr;": "\u21B5",
  "&cross;": "\u2717",
  "&cscr;": "\u{1D4B8}",
  "&csub;": "\u2ACF",
  "&csube;": "\u2AD1",
  "&csup;": "\u2AD0",
  "&csupe;": "\u2AD2",
  "&ctdot;": "\u22EF",
  "&cudarrl;": "\u2938",
  "&cudarrr;": "\u2935",
  "&cuepr;": "\u22DE",
  "&cuesc;": "\u22DF",
  "&cularr;": "\u21B6",
  "&cularrp;": "\u293D",
  "&cup;": "\u222A",
  "&cupbrcap;": "\u2A48",
  "&cupcap;": "\u2A46",
  "&cupcup;": "\u2A4A",
  "&cupdot;": "\u228D",
  "&cupor;": "\u2A45",
  "&cups;": "\u222A\uFE00",
  "&curarr;": "\u21B7",
  "&curarrm;": "\u293C",
  "&curlyeqprec;": "\u22DE",
  "&curlyeqsucc;": "\u22DF",
  "&curlyvee;": "\u22CE",
  "&curlywedge;": "\u22CF",
  "&curren": "\xA4",
  "&curren;": "\xA4",
  "&curvearrowleft;": "\u21B6",
  "&curvearrowright;": "\u21B7",
  "&cuvee;": "\u22CE",
  "&cuwed;": "\u22CF",
  "&cwconint;": "\u2232",
  "&cwint;": "\u2231",
  "&cylcty;": "\u232D",
  "&dArr;": "\u21D3",
  "&dHar;": "\u2965",
  "&dagger;": "\u2020",
  "&daleth;": "\u2138",
  "&darr;": "\u2193",
  "&dash;": "\u2010",
  "&dashv;": "\u22A3",
  "&dbkarow;": "\u290F",
  "&dblac;": "\u02DD",
  "&dcaron;": "\u010F",
  "&dcy;": "\u0434",
  "&dd;": "\u2146",
  "&ddagger;": "\u2021",
  "&ddarr;": "\u21CA",
  "&ddotseq;": "\u2A77",
  "&deg": "\xB0",
  "&deg;": "\xB0",
  "&delta;": "\u03B4",
  "&demptyv;": "\u29B1",
  "&dfisht;": "\u297F",
  "&dfr;": "\u{1D521}",
  "&dharl;": "\u21C3",
  "&dharr;": "\u21C2",
  "&diam;": "\u22C4",
  "&diamond;": "\u22C4",
  "&diamondsuit;": "\u2666",
  "&diams;": "\u2666",
  "&die;": "\xA8",
  "&digamma;": "\u03DD",
  "&disin;": "\u22F2",
  "&div;": "\xF7",
  "&divide": "\xF7",
  "&divide;": "\xF7",
  "&divideontimes;": "\u22C7",
  "&divonx;": "\u22C7",
  "&djcy;": "\u0452",
  "&dlcorn;": "\u231E",
  "&dlcrop;": "\u230D",
  "&dollar;": "$",
  "&dopf;": "\u{1D555}",
  "&dot;": "\u02D9",
  "&doteq;": "\u2250",
  "&doteqdot;": "\u2251",
  "&dotminus;": "\u2238",
  "&dotplus;": "\u2214",
  "&dotsquare;": "\u22A1",
  "&doublebarwedge;": "\u2306",
  "&downarrow;": "\u2193",
  "&downdownarrows;": "\u21CA",
  "&downharpoonleft;": "\u21C3",
  "&downharpoonright;": "\u21C2",
  "&drbkarow;": "\u2910",
  "&drcorn;": "\u231F",
  "&drcrop;": "\u230C",
  "&dscr;": "\u{1D4B9}",
  "&dscy;": "\u0455",
  "&dsol;": "\u29F6",
  "&dstrok;": "\u0111",
  "&dtdot;": "\u22F1",
  "&dtri;": "\u25BF",
  "&dtrif;": "\u25BE",
  "&duarr;": "\u21F5",
  "&duhar;": "\u296F",
  "&dwangle;": "\u29A6",
  "&dzcy;": "\u045F",
  "&dzigrarr;": "\u27FF",
  "&eDDot;": "\u2A77",
  "&eDot;": "\u2251",
  "&eacute": "\xE9",
  "&eacute;": "\xE9",
  "&easter;": "\u2A6E",
  "&ecaron;": "\u011B",
  "&ecir;": "\u2256",
  "&ecirc": "\xEA",
  "&ecirc;": "\xEA",
  "&ecolon;": "\u2255",
  "&ecy;": "\u044D",
  "&edot;": "\u0117",
  "&ee;": "\u2147",
  "&efDot;": "\u2252",
  "&efr;": "\u{1D522}",
  "&eg;": "\u2A9A",
  "&egrave": "\xE8",
  "&egrave;": "\xE8",
  "&egs;": "\u2A96",
  "&egsdot;": "\u2A98",
  "&el;": "\u2A99",
  "&elinters;": "\u23E7",
  "&ell;": "\u2113",
  "&els;": "\u2A95",
  "&elsdot;": "\u2A97",
  "&emacr;": "\u0113",
  "&empty;": "\u2205",
  "&emptyset;": "\u2205",
  "&emptyv;": "\u2205",
  "&emsp13;": "\u2004",
  "&emsp14;": "\u2005",
  "&emsp;": "\u2003",
  "&eng;": "\u014B",
  "&ensp;": "\u2002",
  "&eogon;": "\u0119",
  "&eopf;": "\u{1D556}",
  "&epar;": "\u22D5",
  "&eparsl;": "\u29E3",
  "&eplus;": "\u2A71",
  "&epsi;": "\u03B5",
  "&epsilon;": "\u03B5",
  "&epsiv;": "\u03F5",
  "&eqcirc;": "\u2256",
  "&eqcolon;": "\u2255",
  "&eqsim;": "\u2242",
  "&eqslantgtr;": "\u2A96",
  "&eqslantless;": "\u2A95",
  "&equals;": "=",
  "&equest;": "\u225F",
  "&equiv;": "\u2261",
  "&equivDD;": "\u2A78",
  "&eqvparsl;": "\u29E5",
  "&erDot;": "\u2253",
  "&erarr;": "\u2971",
  "&escr;": "\u212F",
  "&esdot;": "\u2250",
  "&esim;": "\u2242",
  "&eta;": "\u03B7",
  "&eth": "\xF0",
  "&eth;": "\xF0",
  "&euml": "\xEB",
  "&euml;": "\xEB",
  "&euro;": "\u20AC",
  "&excl;": "!",
  "&exist;": "\u2203",
  "&expectation;": "\u2130",
  "&exponentiale;": "\u2147",
  "&fallingdotseq;": "\u2252",
  "&fcy;": "\u0444",
  "&female;": "\u2640",
  "&ffilig;": "\uFB03",
  "&fflig;": "\uFB00",
  "&ffllig;": "\uFB04",
  "&ffr;": "\u{1D523}",
  "&filig;": "\uFB01",
  "&fjlig;": "fj",
  "&flat;": "\u266D",
  "&fllig;": "\uFB02",
  "&fltns;": "\u25B1",
  "&fnof;": "\u0192",
  "&fopf;": "\u{1D557}",
  "&forall;": "\u2200",
  "&fork;": "\u22D4",
  "&forkv;": "\u2AD9",
  "&fpartint;": "\u2A0D",
  "&frac12": "\xBD",
  "&frac12;": "\xBD",
  "&frac13;": "\u2153",
  "&frac14": "\xBC",
  "&frac14;": "\xBC",
  "&frac15;": "\u2155",
  "&frac16;": "\u2159",
  "&frac18;": "\u215B",
  "&frac23;": "\u2154",
  "&frac25;": "\u2156",
  "&frac34": "\xBE",
  "&frac34;": "\xBE",
  "&frac35;": "\u2157",
  "&frac38;": "\u215C",
  "&frac45;": "\u2158",
  "&frac56;": "\u215A",
  "&frac58;": "\u215D",
  "&frac78;": "\u215E",
  "&frasl;": "\u2044",
  "&frown;": "\u2322",
  "&fscr;": "\u{1D4BB}",
  "&gE;": "\u2267",
  "&gEl;": "\u2A8C",
  "&gacute;": "\u01F5",
  "&gamma;": "\u03B3",
  "&gammad;": "\u03DD",
  "&gap;": "\u2A86",
  "&gbreve;": "\u011F",
  "&gcirc;": "\u011D",
  "&gcy;": "\u0433",
  "&gdot;": "\u0121",
  "&ge;": "\u2265",
  "&gel;": "\u22DB",
  "&geq;": "\u2265",
  "&geqq;": "\u2267",
  "&geqslant;": "\u2A7E",
  "&ges;": "\u2A7E",
  "&gescc;": "\u2AA9",
  "&gesdot;": "\u2A80",
  "&gesdoto;": "\u2A82",
  "&gesdotol;": "\u2A84",
  "&gesl;": "\u22DB\uFE00",
  "&gesles;": "\u2A94",
  "&gfr;": "\u{1D524}",
  "&gg;": "\u226B",
  "&ggg;": "\u22D9",
  "&gimel;": "\u2137",
  "&gjcy;": "\u0453",
  "&gl;": "\u2277",
  "&glE;": "\u2A92",
  "&gla;": "\u2AA5",
  "&glj;": "\u2AA4",
  "&gnE;": "\u2269",
  "&gnap;": "\u2A8A",
  "&gnapprox;": "\u2A8A",
  "&gne;": "\u2A88",
  "&gneq;": "\u2A88",
  "&gneqq;": "\u2269",
  "&gnsim;": "\u22E7",
  "&gopf;": "\u{1D558}",
  "&grave;": "`",
  "&gscr;": "\u210A",
  "&gsim;": "\u2273",
  "&gsime;": "\u2A8E",
  "&gsiml;": "\u2A90",
  "&gt": ">",
  "&gt;": ">",
  "&gtcc;": "\u2AA7",
  "&gtcir;": "\u2A7A",
  "&gtdot;": "\u22D7",
  "&gtlPar;": "\u2995",
  "&gtquest;": "\u2A7C",
  "&gtrapprox;": "\u2A86",
  "&gtrarr;": "\u2978",
  "&gtrdot;": "\u22D7",
  "&gtreqless;": "\u22DB",
  "&gtreqqless;": "\u2A8C",
  "&gtrless;": "\u2277",
  "&gtrsim;": "\u2273",
  "&gvertneqq;": "\u2269\uFE00",
  "&gvnE;": "\u2269\uFE00",
  "&hArr;": "\u21D4",
  "&hairsp;": "\u200A",
  "&half;": "\xBD",
  "&hamilt;": "\u210B",
  "&hardcy;": "\u044A",
  "&harr;": "\u2194",
  "&harrcir;": "\u2948",
  "&harrw;": "\u21AD",
  "&hbar;": "\u210F",
  "&hcirc;": "\u0125",
  "&hearts;": "\u2665",
  "&heartsuit;": "\u2665",
  "&hellip;": "\u2026",
  "&hercon;": "\u22B9",
  "&hfr;": "\u{1D525}",
  "&hksearow;": "\u2925",
  "&hkswarow;": "\u2926",
  "&hoarr;": "\u21FF",
  "&homtht;": "\u223B",
  "&hookleftarrow;": "\u21A9",
  "&hookrightarrow;": "\u21AA",
  "&hopf;": "\u{1D559}",
  "&horbar;": "\u2015",
  "&hscr;": "\u{1D4BD}",
  "&hslash;": "\u210F",
  "&hstrok;": "\u0127",
  "&hybull;": "\u2043",
  "&hyphen;": "\u2010",
  "&iacute": "\xED",
  "&iacute;": "\xED",
  "&ic;": "\u2063",
  "&icirc": "\xEE",
  "&icirc;": "\xEE",
  "&icy;": "\u0438",
  "&iecy;": "\u0435",
  "&iexcl": "\xA1",
  "&iexcl;": "\xA1",
  "&iff;": "\u21D4",
  "&ifr;": "\u{1D526}",
  "&igrave": "\xEC",
  "&igrave;": "\xEC",
  "&ii;": "\u2148",
  "&iiiint;": "\u2A0C",
  "&iiint;": "\u222D",
  "&iinfin;": "\u29DC",
  "&iiota;": "\u2129",
  "&ijlig;": "\u0133",
  "&imacr;": "\u012B",
  "&image;": "\u2111",
  "&imagline;": "\u2110",
  "&imagpart;": "\u2111",
  "&imath;": "\u0131",
  "&imof;": "\u22B7",
  "&imped;": "\u01B5",
  "&in;": "\u2208",
  "&incare;": "\u2105",
  "&infin;": "\u221E",
  "&infintie;": "\u29DD",
  "&inodot;": "\u0131",
  "&int;": "\u222B",
  "&intcal;": "\u22BA",
  "&integers;": "\u2124",
  "&intercal;": "\u22BA",
  "&intlarhk;": "\u2A17",
  "&intprod;": "\u2A3C",
  "&iocy;": "\u0451",
  "&iogon;": "\u012F",
  "&iopf;": "\u{1D55A}",
  "&iota;": "\u03B9",
  "&iprod;": "\u2A3C",
  "&iquest": "\xBF",
  "&iquest;": "\xBF",
  "&iscr;": "\u{1D4BE}",
  "&isin;": "\u2208",
  "&isinE;": "\u22F9",
  "&isindot;": "\u22F5",
  "&isins;": "\u22F4",
  "&isinsv;": "\u22F3",
  "&isinv;": "\u2208",
  "&it;": "\u2062",
  "&itilde;": "\u0129",
  "&iukcy;": "\u0456",
  "&iuml": "\xEF",
  "&iuml;": "\xEF",
  "&jcirc;": "\u0135",
  "&jcy;": "\u0439",
  "&jfr;": "\u{1D527}",
  "&jmath;": "\u0237",
  "&jopf;": "\u{1D55B}",
  "&jscr;": "\u{1D4BF}",
  "&jsercy;": "\u0458",
  "&jukcy;": "\u0454",
  "&kappa;": "\u03BA",
  "&kappav;": "\u03F0",
  "&kcedil;": "\u0137",
  "&kcy;": "\u043A",
  "&kfr;": "\u{1D528}",
  "&kgreen;": "\u0138",
  "&khcy;": "\u0445",
  "&kjcy;": "\u045C",
  "&kopf;": "\u{1D55C}",
  "&kscr;": "\u{1D4C0}",
  "&lAarr;": "\u21DA",
  "&lArr;": "\u21D0",
  "&lAtail;": "\u291B",
  "&lBarr;": "\u290E",
  "&lE;": "\u2266",
  "&lEg;": "\u2A8B",
  "&lHar;": "\u2962",
  "&lacute;": "\u013A",
  "&laemptyv;": "\u29B4",
  "&lagran;": "\u2112",
  "&lambda;": "\u03BB",
  "&lang;": "\u27E8",
  "&langd;": "\u2991",
  "&langle;": "\u27E8",
  "&lap;": "\u2A85",
  "&laquo": "\xAB",
  "&laquo;": "\xAB",
  "&larr;": "\u2190",
  "&larrb;": "\u21E4",
  "&larrbfs;": "\u291F",
  "&larrfs;": "\u291D",
  "&larrhk;": "\u21A9",
  "&larrlp;": "\u21AB",
  "&larrpl;": "\u2939",
  "&larrsim;": "\u2973",
  "&larrtl;": "\u21A2",
  "&lat;": "\u2AAB",
  "&latail;": "\u2919",
  "&late;": "\u2AAD",
  "&lates;": "\u2AAD\uFE00",
  "&lbarr;": "\u290C",
  "&lbbrk;": "\u2772",
  "&lbrace;": "{",
  "&lbrack;": "[",
  "&lbrke;": "\u298B",
  "&lbrksld;": "\u298F",
  "&lbrkslu;": "\u298D",
  "&lcaron;": "\u013E",
  "&lcedil;": "\u013C",
  "&lceil;": "\u2308",
  "&lcub;": "{",
  "&lcy;": "\u043B",
  "&ldca;": "\u2936",
  "&ldquo;": "\u201C",
  "&ldquor;": "\u201E",
  "&ldrdhar;": "\u2967",
  "&ldrushar;": "\u294B",
  "&ldsh;": "\u21B2",
  "&le;": "\u2264",
  "&leftarrow;": "\u2190",
  "&leftarrowtail;": "\u21A2",
  "&leftharpoondown;": "\u21BD",
  "&leftharpoonup;": "\u21BC",
  "&leftleftarrows;": "\u21C7",
  "&leftrightarrow;": "\u2194",
  "&leftrightarrows;": "\u21C6",
  "&leftrightharpoons;": "\u21CB",
  "&leftrightsquigarrow;": "\u21AD",
  "&leftthreetimes;": "\u22CB",
  "&leg;": "\u22DA",
  "&leq;": "\u2264",
  "&leqq;": "\u2266",
  "&leqslant;": "\u2A7D",
  "&les;": "\u2A7D",
  "&lescc;": "\u2AA8",
  "&lesdot;": "\u2A7F",
  "&lesdoto;": "\u2A81",
  "&lesdotor;": "\u2A83",
  "&lesg;": "\u22DA\uFE00",
  "&lesges;": "\u2A93",
  "&lessapprox;": "\u2A85",
  "&lessdot;": "\u22D6",
  "&lesseqgtr;": "\u22DA",
  "&lesseqqgtr;": "\u2A8B",
  "&lessgtr;": "\u2276",
  "&lesssim;": "\u2272",
  "&lfisht;": "\u297C",
  "&lfloor;": "\u230A",
  "&lfr;": "\u{1D529}",
  "&lg;": "\u2276",
  "&lgE;": "\u2A91",
  "&lhard;": "\u21BD",
  "&lharu;": "\u21BC",
  "&lharul;": "\u296A",
  "&lhblk;": "\u2584",
  "&ljcy;": "\u0459",
  "&ll;": "\u226A",
  "&llarr;": "\u21C7",
  "&llcorner;": "\u231E",
  "&llhard;": "\u296B",
  "&lltri;": "\u25FA",
  "&lmidot;": "\u0140",
  "&lmoust;": "\u23B0",
  "&lmoustache;": "\u23B0",
  "&lnE;": "\u2268",
  "&lnap;": "\u2A89",
  "&lnapprox;": "\u2A89",
  "&lne;": "\u2A87",
  "&lneq;": "\u2A87",
  "&lneqq;": "\u2268",
  "&lnsim;": "\u22E6",
  "&loang;": "\u27EC",
  "&loarr;": "\u21FD",
  "&lobrk;": "\u27E6",
  "&longleftarrow;": "\u27F5",
  "&longleftrightarrow;": "\u27F7",
  "&longmapsto;": "\u27FC",
  "&longrightarrow;": "\u27F6",
  "&looparrowleft;": "\u21AB",
  "&looparrowright;": "\u21AC",
  "&lopar;": "\u2985",
  "&lopf;": "\u{1D55D}",
  "&loplus;": "\u2A2D",
  "&lotimes;": "\u2A34",
  "&lowast;": "\u2217",
  "&lowbar;": "_",
  "&loz;": "\u25CA",
  "&lozenge;": "\u25CA",
  "&lozf;": "\u29EB",
  "&lpar;": "(",
  "&lparlt;": "\u2993",
  "&lrarr;": "\u21C6",
  "&lrcorner;": "\u231F",
  "&lrhar;": "\u21CB",
  "&lrhard;": "\u296D",
  "&lrm;": "\u200E",
  "&lrtri;": "\u22BF",
  "&lsaquo;": "\u2039",
  "&lscr;": "\u{1D4C1}",
  "&lsh;": "\u21B0",
  "&lsim;": "\u2272",
  "&lsime;": "\u2A8D",
  "&lsimg;": "\u2A8F",
  "&lsqb;": "[",
  "&lsquo;": "\u2018",
  "&lsquor;": "\u201A",
  "&lstrok;": "\u0142",
  "&lt": "<",
  "&lt;": "<",
  "&ltcc;": "\u2AA6",
  "&ltcir;": "\u2A79",
  "&ltdot;": "\u22D6",
  "&lthree;": "\u22CB",
  "&ltimes;": "\u22C9",
  "&ltlarr;": "\u2976",
  "&ltquest;": "\u2A7B",
  "&ltrPar;": "\u2996",
  "&ltri;": "\u25C3",
  "&ltrie;": "\u22B4",
  "&ltrif;": "\u25C2",
  "&lurdshar;": "\u294A",
  "&luruhar;": "\u2966",
  "&lvertneqq;": "\u2268\uFE00",
  "&lvnE;": "\u2268\uFE00",
  "&mDDot;": "\u223A",
  "&macr": "\xAF",
  "&macr;": "\xAF",
  "&male;": "\u2642",
  "&malt;": "\u2720",
  "&maltese;": "\u2720",
  "&map;": "\u21A6",
  "&mapsto;": "\u21A6",
  "&mapstodown;": "\u21A7",
  "&mapstoleft;": "\u21A4",
  "&mapstoup;": "\u21A5",
  "&marker;": "\u25AE",
  "&mcomma;": "\u2A29",
  "&mcy;": "\u043C",
  "&mdash;": "\u2014",
  "&measuredangle;": "\u2221",
  "&mfr;": "\u{1D52A}",
  "&mho;": "\u2127",
  "&micro": "\xB5",
  "&micro;": "\xB5",
  "&mid;": "\u2223",
  "&midast;": "*",
  "&midcir;": "\u2AF0",
  "&middot": "\xB7",
  "&middot;": "\xB7",
  "&minus;": "\u2212",
  "&minusb;": "\u229F",
  "&minusd;": "\u2238",
  "&minusdu;": "\u2A2A",
  "&mlcp;": "\u2ADB",
  "&mldr;": "\u2026",
  "&mnplus;": "\u2213",
  "&models;": "\u22A7",
  "&mopf;": "\u{1D55E}",
  "&mp;": "\u2213",
  "&mscr;": "\u{1D4C2}",
  "&mstpos;": "\u223E",
  "&mu;": "\u03BC",
  "&multimap;": "\u22B8",
  "&mumap;": "\u22B8",
  "&nGg;": "\u22D9\u0338",
  "&nGt;": "\u226B\u20D2",
  "&nGtv;": "\u226B\u0338",
  "&nLeftarrow;": "\u21CD",
  "&nLeftrightarrow;": "\u21CE",
  "&nLl;": "\u22D8\u0338",
  "&nLt;": "\u226A\u20D2",
  "&nLtv;": "\u226A\u0338",
  "&nRightarrow;": "\u21CF",
  "&nVDash;": "\u22AF",
  "&nVdash;": "\u22AE",
  "&nabla;": "\u2207",
  "&nacute;": "\u0144",
  "&nang;": "\u2220\u20D2",
  "&nap;": "\u2249",
  "&napE;": "\u2A70\u0338",
  "&napid;": "\u224B\u0338",
  "&napos;": "\u0149",
  "&napprox;": "\u2249",
  "&natur;": "\u266E",
  "&natural;": "\u266E",
  "&naturals;": "\u2115",
  "&nbsp": "\xA0",
  "&nbsp;": "\xA0",
  "&nbump;": "\u224E\u0338",
  "&nbumpe;": "\u224F\u0338",
  "&ncap;": "\u2A43",
  "&ncaron;": "\u0148",
  "&ncedil;": "\u0146",
  "&ncong;": "\u2247",
  "&ncongdot;": "\u2A6D\u0338",
  "&ncup;": "\u2A42",
  "&ncy;": "\u043D",
  "&ndash;": "\u2013",
  "&ne;": "\u2260",
  "&neArr;": "\u21D7",
  "&nearhk;": "\u2924",
  "&nearr;": "\u2197",
  "&nearrow;": "\u2197",
  "&nedot;": "\u2250\u0338",
  "&nequiv;": "\u2262",
  "&nesear;": "\u2928",
  "&nesim;": "\u2242\u0338",
  "&nexist;": "\u2204",
  "&nexists;": "\u2204",
  "&nfr;": "\u{1D52B}",
  "&ngE;": "\u2267\u0338",
  "&nge;": "\u2271",
  "&ngeq;": "\u2271",
  "&ngeqq;": "\u2267\u0338",
  "&ngeqslant;": "\u2A7E\u0338",
  "&nges;": "\u2A7E\u0338",
  "&ngsim;": "\u2275",
  "&ngt;": "\u226F",
  "&ngtr;": "\u226F",
  "&nhArr;": "\u21CE",
  "&nharr;": "\u21AE",
  "&nhpar;": "\u2AF2",
  "&ni;": "\u220B",
  "&nis;": "\u22FC",
  "&nisd;": "\u22FA",
  "&niv;": "\u220B",
  "&njcy;": "\u045A",
  "&nlArr;": "\u21CD",
  "&nlE;": "\u2266\u0338",
  "&nlarr;": "\u219A",
  "&nldr;": "\u2025",
  "&nle;": "\u2270",
  "&nleftarrow;": "\u219A",
  "&nleftrightarrow;": "\u21AE",
  "&nleq;": "\u2270",
  "&nleqq;": "\u2266\u0338",
  "&nleqslant;": "\u2A7D\u0338",
  "&nles;": "\u2A7D\u0338",
  "&nless;": "\u226E",
  "&nlsim;": "\u2274",
  "&nlt;": "\u226E",
  "&nltri;": "\u22EA",
  "&nltrie;": "\u22EC",
  "&nmid;": "\u2224",
  "&nopf;": "\u{1D55F}",
  "&not": "\xAC",
  "&not;": "\xAC",
  "&notin;": "\u2209",
  "&notinE;": "\u22F9\u0338",
  "&notindot;": "\u22F5\u0338",
  "&notinva;": "\u2209",
  "&notinvb;": "\u22F7",
  "&notinvc;": "\u22F6",
  "&notni;": "\u220C",
  "&notniva;": "\u220C",
  "&notnivb;": "\u22FE",
  "&notnivc;": "\u22FD",
  "&npar;": "\u2226",
  "&nparallel;": "\u2226",
  "&nparsl;": "\u2AFD\u20E5",
  "&npart;": "\u2202\u0338",
  "&npolint;": "\u2A14",
  "&npr;": "\u2280",
  "&nprcue;": "\u22E0",
  "&npre;": "\u2AAF\u0338",
  "&nprec;": "\u2280",
  "&npreceq;": "\u2AAF\u0338",
  "&nrArr;": "\u21CF",
  "&nrarr;": "\u219B",
  "&nrarrc;": "\u2933\u0338",
  "&nrarrw;": "\u219D\u0338",
  "&nrightarrow;": "\u219B",
  "&nrtri;": "\u22EB",
  "&nrtrie;": "\u22ED",
  "&nsc;": "\u2281",
  "&nsccue;": "\u22E1",
  "&nsce;": "\u2AB0\u0338",
  "&nscr;": "\u{1D4C3}",
  "&nshortmid;": "\u2224",
  "&nshortparallel;": "\u2226",
  "&nsim;": "\u2241",
  "&nsime;": "\u2244",
  "&nsimeq;": "\u2244",
  "&nsmid;": "\u2224",
  "&nspar;": "\u2226",
  "&nsqsube;": "\u22E2",
  "&nsqsupe;": "\u22E3",
  "&nsub;": "\u2284",
  "&nsubE;": "\u2AC5\u0338",
  "&nsube;": "\u2288",
  "&nsubset;": "\u2282\u20D2",
  "&nsubseteq;": "\u2288",
  "&nsubseteqq;": "\u2AC5\u0338",
  "&nsucc;": "\u2281",
  "&nsucceq;": "\u2AB0\u0338",
  "&nsup;": "\u2285",
  "&nsupE;": "\u2AC6\u0338",
  "&nsupe;": "\u2289",
  "&nsupset;": "\u2283\u20D2",
  "&nsupseteq;": "\u2289",
  "&nsupseteqq;": "\u2AC6\u0338",
  "&ntgl;": "\u2279",
  "&ntilde": "\xF1",
  "&ntilde;": "\xF1",
  "&ntlg;": "\u2278",
  "&ntriangleleft;": "\u22EA",
  "&ntrianglelefteq;": "\u22EC",
  "&ntriangleright;": "\u22EB",
  "&ntrianglerighteq;": "\u22ED",
  "&nu;": "\u03BD",
  "&num;": "#",
  "&numero;": "\u2116",
  "&numsp;": "\u2007",
  "&nvDash;": "\u22AD",
  "&nvHarr;": "\u2904",
  "&nvap;": "\u224D\u20D2",
  "&nvdash;": "\u22AC",
  "&nvge;": "\u2265\u20D2",
  "&nvgt;": ">\u20D2",
  "&nvinfin;": "\u29DE",
  "&nvlArr;": "\u2902",
  "&nvle;": "\u2264\u20D2",
  "&nvlt;": "<\u20D2",
  "&nvltrie;": "\u22B4\u20D2",
  "&nvrArr;": "\u2903",
  "&nvrtrie;": "\u22B5\u20D2",
  "&nvsim;": "\u223C\u20D2",
  "&nwArr;": "\u21D6",
  "&nwarhk;": "\u2923",
  "&nwarr;": "\u2196",
  "&nwarrow;": "\u2196",
  "&nwnear;": "\u2927",
  "&oS;": "\u24C8",
  "&oacute": "\xF3",
  "&oacute;": "\xF3",
  "&oast;": "\u229B",
  "&ocir;": "\u229A",
  "&ocirc": "\xF4",
  "&ocirc;": "\xF4",
  "&ocy;": "\u043E",
  "&odash;": "\u229D",
  "&odblac;": "\u0151",
  "&odiv;": "\u2A38",
  "&odot;": "\u2299",
  "&odsold;": "\u29BC",
  "&oelig;": "\u0153",
  "&ofcir;": "\u29BF",
  "&ofr;": "\u{1D52C}",
  "&ogon;": "\u02DB",
  "&ograve": "\xF2",
  "&ograve;": "\xF2",
  "&ogt;": "\u29C1",
  "&ohbar;": "\u29B5",
  "&ohm;": "\u03A9",
  "&oint;": "\u222E",
  "&olarr;": "\u21BA",
  "&olcir;": "\u29BE",
  "&olcross;": "\u29BB",
  "&oline;": "\u203E",
  "&olt;": "\u29C0",
  "&omacr;": "\u014D",
  "&omega;": "\u03C9",
  "&omicron;": "\u03BF",
  "&omid;": "\u29B6",
  "&ominus;": "\u2296",
  "&oopf;": "\u{1D560}",
  "&opar;": "\u29B7",
  "&operp;": "\u29B9",
  "&oplus;": "\u2295",
  "&or;": "\u2228",
  "&orarr;": "\u21BB",
  "&ord;": "\u2A5D",
  "&order;": "\u2134",
  "&orderof;": "\u2134",
  "&ordf": "\xAA",
  "&ordf;": "\xAA",
  "&ordm": "\xBA",
  "&ordm;": "\xBA",
  "&origof;": "\u22B6",
  "&oror;": "\u2A56",
  "&orslope;": "\u2A57",
  "&orv;": "\u2A5B",
  "&oscr;": "\u2134",
  "&oslash": "\xF8",
  "&oslash;": "\xF8",
  "&osol;": "\u2298",
  "&otilde": "\xF5",
  "&otilde;": "\xF5",
  "&otimes;": "\u2297",
  "&otimesas;": "\u2A36",
  "&ouml": "\xF6",
  "&ouml;": "\xF6",
  "&ovbar;": "\u233D",
  "&par;": "\u2225",
  "&para": "\xB6",
  "&para;": "\xB6",
  "&parallel;": "\u2225",
  "&parsim;": "\u2AF3",
  "&parsl;": "\u2AFD",
  "&part;": "\u2202",
  "&pcy;": "\u043F",
  "&percnt;": "%",
  "&period;": ".",
  "&permil;": "\u2030",
  "&perp;": "\u22A5",
  "&pertenk;": "\u2031",
  "&pfr;": "\u{1D52D}",
  "&phi;": "\u03C6",
  "&phiv;": "\u03D5",
  "&phmmat;": "\u2133",
  "&phone;": "\u260E",
  "&pi;": "\u03C0",
  "&pitchfork;": "\u22D4",
  "&piv;": "\u03D6",
  "&planck;": "\u210F",
  "&planckh;": "\u210E",
  "&plankv;": "\u210F",
  "&plus;": "+",
  "&plusacir;": "\u2A23",
  "&plusb;": "\u229E",
  "&pluscir;": "\u2A22",
  "&plusdo;": "\u2214",
  "&plusdu;": "\u2A25",
  "&pluse;": "\u2A72",
  "&plusmn": "\xB1",
  "&plusmn;": "\xB1",
  "&plussim;": "\u2A26",
  "&plustwo;": "\u2A27",
  "&pm;": "\xB1",
  "&pointint;": "\u2A15",
  "&popf;": "\u{1D561}",
  "&pound": "\xA3",
  "&pound;": "\xA3",
  "&pr;": "\u227A",
  "&prE;": "\u2AB3",
  "&prap;": "\u2AB7",
  "&prcue;": "\u227C",
  "&pre;": "\u2AAF",
  "&prec;": "\u227A",
  "&precapprox;": "\u2AB7",
  "&preccurlyeq;": "\u227C",
  "&preceq;": "\u2AAF",
  "&precnapprox;": "\u2AB9",
  "&precneqq;": "\u2AB5",
  "&precnsim;": "\u22E8",
  "&precsim;": "\u227E",
  "&prime;": "\u2032",
  "&primes;": "\u2119",
  "&prnE;": "\u2AB5",
  "&prnap;": "\u2AB9",
  "&prnsim;": "\u22E8",
  "&prod;": "\u220F",
  "&profalar;": "\u232E",
  "&profline;": "\u2312",
  "&profsurf;": "\u2313",
  "&prop;": "\u221D",
  "&propto;": "\u221D",
  "&prsim;": "\u227E",
  "&prurel;": "\u22B0",
  "&pscr;": "\u{1D4C5}",
  "&psi;": "\u03C8",
  "&puncsp;": "\u2008",
  "&qfr;": "\u{1D52E}",
  "&qint;": "\u2A0C",
  "&qopf;": "\u{1D562}",
  "&qprime;": "\u2057",
  "&qscr;": "\u{1D4C6}",
  "&quaternions;": "\u210D",
  "&quatint;": "\u2A16",
  "&quest;": "?",
  "&questeq;": "\u225F",
  "&quot": '"',
  "&quot;": '"',
  "&rAarr;": "\u21DB",
  "&rArr;": "\u21D2",
  "&rAtail;": "\u291C",
  "&rBarr;": "\u290F",
  "&rHar;": "\u2964",
  "&race;": "\u223D\u0331",
  "&racute;": "\u0155",
  "&radic;": "\u221A",
  "&raemptyv;": "\u29B3",
  "&rang;": "\u27E9",
  "&rangd;": "\u2992",
  "&range;": "\u29A5",
  "&rangle;": "\u27E9",
  "&raquo": "\xBB",
  "&raquo;": "\xBB",
  "&rarr;": "\u2192",
  "&rarrap;": "\u2975",
  "&rarrb;": "\u21E5",
  "&rarrbfs;": "\u2920",
  "&rarrc;": "\u2933",
  "&rarrfs;": "\u291E",
  "&rarrhk;": "\u21AA",
  "&rarrlp;": "\u21AC",
  "&rarrpl;": "\u2945",
  "&rarrsim;": "\u2974",
  "&rarrtl;": "\u21A3",
  "&rarrw;": "\u219D",
  "&ratail;": "\u291A",
  "&ratio;": "\u2236",
  "&rationals;": "\u211A",
  "&rbarr;": "\u290D",
  "&rbbrk;": "\u2773",
  "&rbrace;": "}",
  "&rbrack;": "]",
  "&rbrke;": "\u298C",
  "&rbrksld;": "\u298E",
  "&rbrkslu;": "\u2990",
  "&rcaron;": "\u0159",
  "&rcedil;": "\u0157",
  "&rceil;": "\u2309",
  "&rcub;": "}",
  "&rcy;": "\u0440",
  "&rdca;": "\u2937",
  "&rdldhar;": "\u2969",
  "&rdquo;": "\u201D",
  "&rdquor;": "\u201D",
  "&rdsh;": "\u21B3",
  "&real;": "\u211C",
  "&realine;": "\u211B",
  "&realpart;": "\u211C",
  "&reals;": "\u211D",
  "&rect;": "\u25AD",
  "&reg": "\xAE",
  "&reg;": "\xAE",
  "&rfisht;": "\u297D",
  "&rfloor;": "\u230B",
  "&rfr;": "\u{1D52F}",
  "&rhard;": "\u21C1",
  "&rharu;": "\u21C0",
  "&rharul;": "\u296C",
  "&rho;": "\u03C1",
  "&rhov;": "\u03F1",
  "&rightarrow;": "\u2192",
  "&rightarrowtail;": "\u21A3",
  "&rightharpoondown;": "\u21C1",
  "&rightharpoonup;": "\u21C0",
  "&rightleftarrows;": "\u21C4",
  "&rightleftharpoons;": "\u21CC",
  "&rightrightarrows;": "\u21C9",
  "&rightsquigarrow;": "\u219D",
  "&rightthreetimes;": "\u22CC",
  "&ring;": "\u02DA",
  "&risingdotseq;": "\u2253",
  "&rlarr;": "\u21C4",
  "&rlhar;": "\u21CC",
  "&rlm;": "\u200F",
  "&rmoust;": "\u23B1",
  "&rmoustache;": "\u23B1",
  "&rnmid;": "\u2AEE",
  "&roang;": "\u27ED",
  "&roarr;": "\u21FE",
  "&robrk;": "\u27E7",
  "&ropar;": "\u2986",
  "&ropf;": "\u{1D563}",
  "&roplus;": "\u2A2E",
  "&rotimes;": "\u2A35",
  "&rpar;": ")",
  "&rpargt;": "\u2994",
  "&rppolint;": "\u2A12",
  "&rrarr;": "\u21C9",
  "&rsaquo;": "\u203A",
  "&rscr;": "\u{1D4C7}",
  "&rsh;": "\u21B1",
  "&rsqb;": "]",
  "&rsquo;": "\u2019",
  "&rsquor;": "\u2019",
  "&rthree;": "\u22CC",
  "&rtimes;": "\u22CA",
  "&rtri;": "\u25B9",
  "&rtrie;": "\u22B5",
  "&rtrif;": "\u25B8",
  "&rtriltri;": "\u29CE",
  "&ruluhar;": "\u2968",
  "&rx;": "\u211E",
  "&sacute;": "\u015B",
  "&sbquo;": "\u201A",
  "&sc;": "\u227B",
  "&scE;": "\u2AB4",
  "&scap;": "\u2AB8",
  "&scaron;": "\u0161",
  "&sccue;": "\u227D",
  "&sce;": "\u2AB0",
  "&scedil;": "\u015F",
  "&scirc;": "\u015D",
  "&scnE;": "\u2AB6",
  "&scnap;": "\u2ABA",
  "&scnsim;": "\u22E9",
  "&scpolint;": "\u2A13",
  "&scsim;": "\u227F",
  "&scy;": "\u0441",
  "&sdot;": "\u22C5",
  "&sdotb;": "\u22A1",
  "&sdote;": "\u2A66",
  "&seArr;": "\u21D8",
  "&searhk;": "\u2925",
  "&searr;": "\u2198",
  "&searrow;": "\u2198",
  "&sect": "\xA7",
  "&sect;": "\xA7",
  "&semi;": ";",
  "&seswar;": "\u2929",
  "&setminus;": "\u2216",
  "&setmn;": "\u2216",
  "&sext;": "\u2736",
  "&sfr;": "\u{1D530}",
  "&sfrown;": "\u2322",
  "&sharp;": "\u266F",
  "&shchcy;": "\u0449",
  "&shcy;": "\u0448",
  "&shortmid;": "\u2223",
  "&shortparallel;": "\u2225",
  "&shy": "\xAD",
  "&shy;": "\xAD",
  "&sigma;": "\u03C3",
  "&sigmaf;": "\u03C2",
  "&sigmav;": "\u03C2",
  "&sim;": "\u223C",
  "&simdot;": "\u2A6A",
  "&sime;": "\u2243",
  "&simeq;": "\u2243",
  "&simg;": "\u2A9E",
  "&simgE;": "\u2AA0",
  "&siml;": "\u2A9D",
  "&simlE;": "\u2A9F",
  "&simne;": "\u2246",
  "&simplus;": "\u2A24",
  "&simrarr;": "\u2972",
  "&slarr;": "\u2190",
  "&smallsetminus;": "\u2216",
  "&smashp;": "\u2A33",
  "&smeparsl;": "\u29E4",
  "&smid;": "\u2223",
  "&smile;": "\u2323",
  "&smt;": "\u2AAA",
  "&smte;": "\u2AAC",
  "&smtes;": "\u2AAC\uFE00",
  "&softcy;": "\u044C",
  "&sol;": "/",
  "&solb;": "\u29C4",
  "&solbar;": "\u233F",
  "&sopf;": "\u{1D564}",
  "&spades;": "\u2660",
  "&spadesuit;": "\u2660",
  "&spar;": "\u2225",
  "&sqcap;": "\u2293",
  "&sqcaps;": "\u2293\uFE00",
  "&sqcup;": "\u2294",
  "&sqcups;": "\u2294\uFE00",
  "&sqsub;": "\u228F",
  "&sqsube;": "\u2291",
  "&sqsubset;": "\u228F",
  "&sqsubseteq;": "\u2291",
  "&sqsup;": "\u2290",
  "&sqsupe;": "\u2292",
  "&sqsupset;": "\u2290",
  "&sqsupseteq;": "\u2292",
  "&squ;": "\u25A1",
  "&square;": "\u25A1",
  "&squarf;": "\u25AA",
  "&squf;": "\u25AA",
  "&srarr;": "\u2192",
  "&sscr;": "\u{1D4C8}",
  "&ssetmn;": "\u2216",
  "&ssmile;": "\u2323",
  "&sstarf;": "\u22C6",
  "&star;": "\u2606",
  "&starf;": "\u2605",
  "&straightepsilon;": "\u03F5",
  "&straightphi;": "\u03D5",
  "&strns;": "\xAF",
  "&sub;": "\u2282",
  "&subE;": "\u2AC5",
  "&subdot;": "\u2ABD",
  "&sube;": "\u2286",
  "&subedot;": "\u2AC3",
  "&submult;": "\u2AC1",
  "&subnE;": "\u2ACB",
  "&subne;": "\u228A",
  "&subplus;": "\u2ABF",
  "&subrarr;": "\u2979",
  "&subset;": "\u2282",
  "&subseteq;": "\u2286",
  "&subseteqq;": "\u2AC5",
  "&subsetneq;": "\u228A",
  "&subsetneqq;": "\u2ACB",
  "&subsim;": "\u2AC7",
  "&subsub;": "\u2AD5",
  "&subsup;": "\u2AD3",
  "&succ;": "\u227B",
  "&succapprox;": "\u2AB8",
  "&succcurlyeq;": "\u227D",
  "&succeq;": "\u2AB0",
  "&succnapprox;": "\u2ABA",
  "&succneqq;": "\u2AB6",
  "&succnsim;": "\u22E9",
  "&succsim;": "\u227F",
  "&sum;": "\u2211",
  "&sung;": "\u266A",
  "&sup1": "\xB9",
  "&sup1;": "\xB9",
  "&sup2": "\xB2",
  "&sup2;": "\xB2",
  "&sup3": "\xB3",
  "&sup3;": "\xB3",
  "&sup;": "\u2283",
  "&supE;": "\u2AC6",
  "&supdot;": "\u2ABE",
  "&supdsub;": "\u2AD8",
  "&supe;": "\u2287",
  "&supedot;": "\u2AC4",
  "&suphsol;": "\u27C9",
  "&suphsub;": "\u2AD7",
  "&suplarr;": "\u297B",
  "&supmult;": "\u2AC2",
  "&supnE;": "\u2ACC",
  "&supne;": "\u228B",
  "&supplus;": "\u2AC0",
  "&supset;": "\u2283",
  "&supseteq;": "\u2287",
  "&supseteqq;": "\u2AC6",
  "&supsetneq;": "\u228B",
  "&supsetneqq;": "\u2ACC",
  "&supsim;": "\u2AC8",
  "&supsub;": "\u2AD4",
  "&supsup;": "\u2AD6",
  "&swArr;": "\u21D9",
  "&swarhk;": "\u2926",
  "&swarr;": "\u2199",
  "&swarrow;": "\u2199",
  "&swnwar;": "\u292A",
  "&szlig": "\xDF",
  "&szlig;": "\xDF",
  "&target;": "\u2316",
  "&tau;": "\u03C4",
  "&tbrk;": "\u23B4",
  "&tcaron;": "\u0165",
  "&tcedil;": "\u0163",
  "&tcy;": "\u0442",
  "&tdot;": "\u20DB",
  "&telrec;": "\u2315",
  "&tfr;": "\u{1D531}",
  "&there4;": "\u2234",
  "&therefore;": "\u2234",
  "&theta;": "\u03B8",
  "&thetasym;": "\u03D1",
  "&thetav;": "\u03D1",
  "&thickapprox;": "\u2248",
  "&thicksim;": "\u223C",
  "&thinsp;": "\u2009",
  "&thkap;": "\u2248",
  "&thksim;": "\u223C",
  "&thorn": "\xFE",
  "&thorn;": "\xFE",
  "&tilde;": "\u02DC",
  "&times": "\xD7",
  "&times;": "\xD7",
  "&timesb;": "\u22A0",
  "&timesbar;": "\u2A31",
  "&timesd;": "\u2A30",
  "&tint;": "\u222D",
  "&toea;": "\u2928",
  "&top;": "\u22A4",
  "&topbot;": "\u2336",
  "&topcir;": "\u2AF1",
  "&topf;": "\u{1D565}",
  "&topfork;": "\u2ADA",
  "&tosa;": "\u2929",
  "&tprime;": "\u2034",
  "&trade;": "\u2122",
  "&triangle;": "\u25B5",
  "&triangledown;": "\u25BF",
  "&triangleleft;": "\u25C3",
  "&trianglelefteq;": "\u22B4",
  "&triangleq;": "\u225C",
  "&triangleright;": "\u25B9",
  "&trianglerighteq;": "\u22B5",
  "&tridot;": "\u25EC",
  "&trie;": "\u225C",
  "&triminus;": "\u2A3A",
  "&triplus;": "\u2A39",
  "&trisb;": "\u29CD",
  "&tritime;": "\u2A3B",
  "&trpezium;": "\u23E2",
  "&tscr;": "\u{1D4C9}",
  "&tscy;": "\u0446",
  "&tshcy;": "\u045B",
  "&tstrok;": "\u0167",
  "&twixt;": "\u226C",
  "&twoheadleftarrow;": "\u219E",
  "&twoheadrightarrow;": "\u21A0",
  "&uArr;": "\u21D1",
  "&uHar;": "\u2963",
  "&uacute": "\xFA",
  "&uacute;": "\xFA",
  "&uarr;": "\u2191",
  "&ubrcy;": "\u045E",
  "&ubreve;": "\u016D",
  "&ucirc": "\xFB",
  "&ucirc;": "\xFB",
  "&ucy;": "\u0443",
  "&udarr;": "\u21C5",
  "&udblac;": "\u0171",
  "&udhar;": "\u296E",
  "&ufisht;": "\u297E",
  "&ufr;": "\u{1D532}",
  "&ugrave": "\xF9",
  "&ugrave;": "\xF9",
  "&uharl;": "\u21BF",
  "&uharr;": "\u21BE",
  "&uhblk;": "\u2580",
  "&ulcorn;": "\u231C",
  "&ulcorner;": "\u231C",
  "&ulcrop;": "\u230F",
  "&ultri;": "\u25F8",
  "&umacr;": "\u016B",
  "&uml": "\xA8",
  "&uml;": "\xA8",
  "&uogon;": "\u0173",
  "&uopf;": "\u{1D566}",
  "&uparrow;": "\u2191",
  "&updownarrow;": "\u2195",
  "&upharpoonleft;": "\u21BF",
  "&upharpoonright;": "\u21BE",
  "&uplus;": "\u228E",
  "&upsi;": "\u03C5",
  "&upsih;": "\u03D2",
  "&upsilon;": "\u03C5",
  "&upuparrows;": "\u21C8",
  "&urcorn;": "\u231D",
  "&urcorner;": "\u231D",
  "&urcrop;": "\u230E",
  "&uring;": "\u016F",
  "&urtri;": "\u25F9",
  "&uscr;": "\u{1D4CA}",
  "&utdot;": "\u22F0",
  "&utilde;": "\u0169",
  "&utri;": "\u25B5",
  "&utrif;": "\u25B4",
  "&uuarr;": "\u21C8",
  "&uuml": "\xFC",
  "&uuml;": "\xFC",
  "&uwangle;": "\u29A7",
  "&vArr;": "\u21D5",
  "&vBar;": "\u2AE8",
  "&vBarv;": "\u2AE9",
  "&vDash;": "\u22A8",
  "&vangrt;": "\u299C",
  "&varepsilon;": "\u03F5",
  "&varkappa;": "\u03F0",
  "&varnothing;": "\u2205",
  "&varphi;": "\u03D5",
  "&varpi;": "\u03D6",
  "&varpropto;": "\u221D",
  "&varr;": "\u2195",
  "&varrho;": "\u03F1",
  "&varsigma;": "\u03C2",
  "&varsubsetneq;": "\u228A\uFE00",
  "&varsubsetneqq;": "\u2ACB\uFE00",
  "&varsupsetneq;": "\u228B\uFE00",
  "&varsupsetneqq;": "\u2ACC\uFE00",
  "&vartheta;": "\u03D1",
  "&vartriangleleft;": "\u22B2",
  "&vartriangleright;": "\u22B3",
  "&vcy;": "\u0432",
  "&vdash;": "\u22A2",
  "&vee;": "\u2228",
  "&veebar;": "\u22BB",
  "&veeeq;": "\u225A",
  "&vellip;": "\u22EE",
  "&verbar;": "|",
  "&vert;": "|",
  "&vfr;": "\u{1D533}",
  "&vltri;": "\u22B2",
  "&vnsub;": "\u2282\u20D2",
  "&vnsup;": "\u2283\u20D2",
  "&vopf;": "\u{1D567}",
  "&vprop;": "\u221D",
  "&vrtri;": "\u22B3",
  "&vscr;": "\u{1D4CB}",
  "&vsubnE;": "\u2ACB\uFE00",
  "&vsubne;": "\u228A\uFE00",
  "&vsupnE;": "\u2ACC\uFE00",
  "&vsupne;": "\u228B\uFE00",
  "&vzigzag;": "\u299A",
  "&wcirc;": "\u0175",
  "&wedbar;": "\u2A5F",
  "&wedge;": "\u2227",
  "&wedgeq;": "\u2259",
  "&weierp;": "\u2118",
  "&wfr;": "\u{1D534}",
  "&wopf;": "\u{1D568}",
  "&wp;": "\u2118",
  "&wr;": "\u2240",
  "&wreath;": "\u2240",
  "&wscr;": "\u{1D4CC}",
  "&xcap;": "\u22C2",
  "&xcirc;": "\u25EF",
  "&xcup;": "\u22C3",
  "&xdtri;": "\u25BD",
  "&xfr;": "\u{1D535}",
  "&xhArr;": "\u27FA",
  "&xharr;": "\u27F7",
  "&xi;": "\u03BE",
  "&xlArr;": "\u27F8",
  "&xlarr;": "\u27F5",
  "&xmap;": "\u27FC",
  "&xnis;": "\u22FB",
  "&xodot;": "\u2A00",
  "&xopf;": "\u{1D569}",
  "&xoplus;": "\u2A01",
  "&xotime;": "\u2A02",
  "&xrArr;": "\u27F9",
  "&xrarr;": "\u27F6",
  "&xscr;": "\u{1D4CD}",
  "&xsqcup;": "\u2A06",
  "&xuplus;": "\u2A04",
  "&xutri;": "\u25B3",
  "&xvee;": "\u22C1",
  "&xwedge;": "\u22C0",
  "&yacute": "\xFD",
  "&yacute;": "\xFD",
  "&yacy;": "\u044F",
  "&ycirc;": "\u0177",
  "&ycy;": "\u044B",
  "&yen": "\xA5",
  "&yen;": "\xA5",
  "&yfr;": "\u{1D536}",
  "&yicy;": "\u0457",
  "&yopf;": "\u{1D56A}",
  "&yscr;": "\u{1D4CE}",
  "&yucy;": "\u044E",
  "&yuml": "\xFF",
  "&yuml;": "\xFF",
  "&zacute;": "\u017A",
  "&zcaron;": "\u017E",
  "&zcy;": "\u0437",
  "&zdot;": "\u017C",
  "&zeetrf;": "\u2128",
  "&zeta;": "\u03B6",
  "&zfr;": "\u{1D537}",
  "&zhcy;": "\u0436",
  "&zigrarr;": "\u21DD",
  "&zopf;": "\u{1D56B}",
  "&zscr;": "\u{1D4CF}",
  "&zwj;": "\u200D",
  "&zwnj;": "\u200C"
};
var html_entities_default = htmlEntities;

// C:/Users/Admin/AppData/Local/deno/npm/registry.npmjs.org/postal-mime/2.7.6/src/text-format.js
function decodeHTMLEntities(str) {
  return str.replace(/&(#\d+|#x[a-f0-9]+|[a-z]+\d*);?/gi, (match, entity) => {
    if (typeof html_entities_default[match] === "string") {
      return html_entities_default[match];
    }
    if (entity.charAt(0) !== "#" || match.charAt(match.length - 1) !== ";") {
      return match;
    }
    let codePoint;
    if (entity.charAt(1) === "x") {
      codePoint = parseInt(entity.substr(2), 16);
    } else {
      codePoint = parseInt(entity.substr(1), 10);
    }
    let output = "";
    if (codePoint >= 55296 && codePoint <= 57343 || codePoint > 1114111) {
      return "\uFFFD";
    }
    if (codePoint > 65535) {
      codePoint -= 65536;
      output += String.fromCharCode(codePoint >>> 10 & 1023 | 55296);
      codePoint = 56320 | codePoint & 1023;
    }
    output += String.fromCharCode(codePoint);
    return output;
  });
}
function escapeHtml(str) {
  return str.trim().replace(/[<>"'?&]/g, (c) => {
    let hex = c.charCodeAt(0).toString(16);
    if (hex.length < 2) {
      hex = "0" + hex;
    }
    return "&#x" + hex.toUpperCase() + ";";
  });
}
function textToHtml(str) {
  let html = escapeHtml(str).replace(/\n/g, "<br />");
  return "<div>" + html + "</div>";
}
function htmlToText(str) {
  str = str.replace(/\r?\n/g, "").replace(/<\!\-\-.*?\-\->/gi, " ").replace(/<br\b[^>]*>/gi, "\n").replace(/<\/?(p|div|table|tr|td|th)\b[^>]*>/gi, "\n\n").replace(/<script\b[^>]*>.*?<\/script\b[^>]*>/gi, " ").replace(/^.*<body\b[^>]*>/i, "").replace(/^.*<\/head\b[^>]*>/i, "").replace(/^.*<\!doctype\b[^>]*>/i, "").replace(/<\/body\b[^>]*>.*$/i, "").replace(/<\/html\b[^>]*>.*$/i, "").replace(/<a\b[^>]*href\s*=\s*["']?([^\s"']+)[^>]*>/gi, " ($1) ").replace(/<\/?(span|em|i|strong|b|u|a)\b[^>]*>/gi, "").replace(/<li\b[^>]*>[\n\u0001\s]*/gi, "* ").replace(/<hr\b[^>]*>/g, "\n-------------\n").replace(/<[^>]*>/g, " ").replace(/\u0001/g, "\n").replace(/[ \t]+/g, " ").replace(/^\s+$/gm, "").replace(/\n\n+/g, "\n\n").replace(/^\n+/, "\n").replace(/\n+$/, "\n");
  str = decodeHTMLEntities(str);
  return str;
}
function formatTextAddress(address) {
  return [].concat(address.name || []).concat(address.name ? `<${address.address}>` : address.address).join(" ");
}
function formatTextAddresses(addresses) {
  let parts = [];
  let processAddress = (address, partCounter) => {
    if (partCounter) {
      parts.push(", ");
    }
    if (address.group) {
      let groupStart = `${address.name}:`;
      let groupEnd = `;`;
      parts.push(groupStart);
      address.group.forEach(processAddress);
      parts.push(groupEnd);
    } else {
      parts.push(formatTextAddress(address));
    }
  };
  addresses.forEach(processAddress);
  return parts.join("");
}
function formatHtmlAddress(address) {
  return `<a href="mailto:${escapeHtml(address.address)}" class="postal-email-address">${escapeHtml(address.name || `<${address.address}>`)}</a>`;
}
function formatHtmlAddresses(addresses) {
  let parts = [];
  let processAddress = (address, partCounter) => {
    if (partCounter) {
      parts.push('<span class="postal-email-address-separator">, </span>');
    }
    if (address.group) {
      let groupStart = `<span class="postal-email-address-group">${escapeHtml(address.name)}:</span>`;
      let groupEnd = `<span class="postal-email-address-group">;</span>`;
      parts.push(groupStart);
      address.group.forEach(processAddress);
      parts.push(groupEnd);
    } else {
      parts.push(formatHtmlAddress(address));
    }
  };
  addresses.forEach(processAddress);
  return parts.join(" ");
}
function foldLines(str, lineLength, afterSpace) {
  str = (str || "").toString();
  lineLength = lineLength || 76;
  let pos = 0, len = str.length, result = "", line, match;
  while (pos < len) {
    line = str.substr(pos, lineLength);
    if (line.length < lineLength) {
      result += line;
      break;
    }
    if (match = line.match(/^[^\n\r]*(\r?\n|\r)/)) {
      line = match[0];
      result += line;
      pos += line.length;
      continue;
    } else if ((match = line.match(/(\s+)[^\s]*$/)) && match[0].length - (afterSpace ? (match[1] || "").length : 0) < line.length) {
      line = line.substr(0, line.length - (match[0].length - (afterSpace ? (match[1] || "").length : 0)));
    } else if (match = str.substr(pos + line.length).match(/^[^\s]+(\s*)/)) {
      line = line + match[0].substr(0, match[0].length - (!afterSpace ? (match[1] || "").length : 0));
    }
    result += line;
    pos += line.length;
    if (pos < len) {
      result += "\r\n";
    }
  }
  return result;
}
function formatTextHeader(message) {
  let rows = [];
  if (message.from) {
    rows.push({
      key: "From",
      val: formatTextAddress(message.from)
    });
  }
  if (message.subject) {
    rows.push({
      key: "Subject",
      val: message.subject
    });
  }
  if (message.date) {
    let dateOptions = {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hour12: false
    };
    let dateStr = typeof Intl === "undefined" ? message.date : new Intl.DateTimeFormat("default", dateOptions).format(new Date(message.date));
    rows.push({
      key: "Date",
      val: dateStr
    });
  }
  if (message.to && message.to.length) {
    rows.push({
      key: "To",
      val: formatTextAddresses(message.to)
    });
  }
  if (message.cc && message.cc.length) {
    rows.push({
      key: "Cc",
      val: formatTextAddresses(message.cc)
    });
  }
  if (message.bcc && message.bcc.length) {
    rows.push({
      key: "Bcc",
      val: formatTextAddresses(message.bcc)
    });
  }
  let maxKeyLength = rows.map((r) => r.key.length).reduce((acc, cur) => {
    return cur > acc ? cur : acc;
  }, 0);
  rows = rows.flatMap((row) => {
    let sepLen = maxKeyLength - row.key.length;
    let prefix = `${row.key}: ${" ".repeat(sepLen)}`;
    let emptyPrefix = `${" ".repeat(row.key.length + 1)} ${" ".repeat(sepLen)}`;
    let foldedLines = foldLines(row.val, 80, true).split(/\r?\n/).map((line) => line.trim());
    return foldedLines.map((line, i) => `${i ? emptyPrefix : prefix}${line}`);
  });
  let maxLineLength = rows.map((r) => r.length).reduce((acc, cur) => {
    return cur > acc ? cur : acc;
  }, 0);
  let lineMarker = "-".repeat(maxLineLength);
  let template = `
${lineMarker}
${rows.join("\n")}
${lineMarker}
`;
  return template;
}
function formatHtmlHeader(message) {
  let rows = [];
  if (message.from) {
    rows.push(`<div class="postal-email-header-key">From</div><div class="postal-email-header-value">${formatHtmlAddress(message.from)}</div>`);
  }
  if (message.subject) {
    rows.push(`<div class="postal-email-header-key">Subject</div><div class="postal-email-header-value postal-email-header-subject">${escapeHtml(message.subject)}</div>`);
  }
  if (message.date) {
    let dateOptions = {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hour12: false
    };
    let dateStr = typeof Intl === "undefined" ? message.date : new Intl.DateTimeFormat("default", dateOptions).format(new Date(message.date));
    rows.push(`<div class="postal-email-header-key">Date</div><div class="postal-email-header-value postal-email-header-date" data-date="${escapeHtml(message.date)}">${escapeHtml(dateStr)}</div>`);
  }
  if (message.to && message.to.length) {
    rows.push(`<div class="postal-email-header-key">To</div><div class="postal-email-header-value">${formatHtmlAddresses(message.to)}</div>`);
  }
  if (message.cc && message.cc.length) {
    rows.push(`<div class="postal-email-header-key">Cc</div><div class="postal-email-header-value">${formatHtmlAddresses(message.cc)}</div>`);
  }
  if (message.bcc && message.bcc.length) {
    rows.push(`<div class="postal-email-header-key">Bcc</div><div class="postal-email-header-value">${formatHtmlAddresses(message.bcc)}</div>`);
  }
  let template = `<div class="postal-email-header">${rows.length ? '<div class="postal-email-header-row">' : ""}${rows.join('</div>\n<div class="postal-email-header-row">')}${rows.length ? "</div>" : ""}</div>`;
  return template;
}

// C:/Users/Admin/AppData/Local/deno/npm/registry.npmjs.org/postal-mime/2.7.6/src/address-parser.js
function _handleAddress(tokens, depth) {
  let isGroup = false;
  let state = "text";
  let address;
  let addresses = [];
  let data = {
    address: [],
    comment: [],
    group: [],
    text: [],
    textWasQuoted: []
    // Track which text tokens came from inside quotes
  };
  let i;
  let len;
  let insideQuotes = false;
  for (i = 0, len = tokens.length; i < len; i++) {
    let token = tokens[i];
    let prevToken = i ? tokens[i - 1] : null;
    if (token.type === "operator") {
      switch (token.value) {
        case "<":
          state = "address";
          insideQuotes = false;
          break;
        case "(":
          state = "comment";
          insideQuotes = false;
          break;
        case ":":
          state = "group";
          isGroup = true;
          insideQuotes = false;
          break;
        case '"':
          insideQuotes = !insideQuotes;
          state = "text";
          break;
        default:
          state = "text";
          insideQuotes = false;
          break;
      }
    } else if (token.value) {
      if (state === "address") {
        token.value = token.value.replace(/^[^<]*<\s*/, "");
      }
      if (prevToken && prevToken.noBreak && data[state].length) {
        data[state][data[state].length - 1] += token.value;
        if (state === "text" && insideQuotes) {
          data.textWasQuoted[data.textWasQuoted.length - 1] = true;
        }
      } else {
        data[state].push(token.value);
        if (state === "text") {
          data.textWasQuoted.push(insideQuotes);
        }
      }
    }
  }
  if (!data.text.length && data.comment.length) {
    data.text = data.comment;
    data.comment = [];
  }
  if (isGroup) {
    data.text = data.text.join(" ");
    let groupMembers = [];
    if (data.group.length) {
      let parsedGroup = addressParser(data.group.join(","), {
        _depth: depth + 1
      });
      parsedGroup.forEach((member) => {
        if (member.group) {
          groupMembers = groupMembers.concat(member.group);
        } else {
          groupMembers.push(member);
        }
      });
    }
    addresses.push({
      name: decodeWords(data.text || address && address.name),
      group: groupMembers
    });
  } else {
    if (!data.address.length && data.text.length) {
      for (i = data.text.length - 1; i >= 0; i--) {
        if (!data.textWasQuoted[i] && data.text[i].match(/^[^@\s]+@[^@\s]+$/)) {
          data.address = data.text.splice(i, 1);
          data.textWasQuoted.splice(i, 1);
          break;
        }
      }
      let _regexHandler = function(address2) {
        if (!data.address.length) {
          data.address = [
            address2.trim()
          ];
          return " ";
        } else {
          return address2;
        }
      };
      if (!data.address.length) {
        for (i = data.text.length - 1; i >= 0; i--) {
          if (!data.textWasQuoted[i]) {
            data.text[i] = data.text[i].replace(/\s*\b[^@\s]+@[^\s]+\b\s*/, _regexHandler).trim();
            if (data.address.length) {
              break;
            }
          }
        }
      }
    }
    if (!data.text.length && data.comment.length) {
      data.text = data.comment;
      data.comment = [];
    }
    if (data.address.length > 1) {
      data.text = data.text.concat(data.address.splice(1));
    }
    data.text = data.text.join(" ");
    data.address = data.address.join(" ");
    if (!data.address && /^=\?[^=]+?=$/.test(data.text.trim())) {
      const decodedText = decodeWords(data.text);
      if (/<[^<>]+@[^<>]+>/.test(decodedText)) {
        const parsedSubAddresses = addressParser(decodedText);
        if (parsedSubAddresses && parsedSubAddresses.length) {
          return parsedSubAddresses;
        }
      }
      return [
        {
          address: "",
          name: decodedText
        }
      ];
    }
    address = {
      address: data.address || data.text || "",
      name: decodeWords(data.text || data.address || "")
    };
    if (address.address === address.name) {
      if ((address.address || "").match(/@/)) {
        address.name = "";
      } else {
        address.address = "";
      }
    }
    addresses.push(address);
  }
  return addresses;
}
var Tokenizer = class {
  constructor(str) {
    this.str = (str || "").toString();
    this.operatorCurrent = "";
    this.operatorExpecting = "";
    this.node = null;
    this.escaped = false;
    this.list = [];
    this.operators = {
      '"': '"',
      "(": ")",
      "<": ">",
      ",": "",
      ":": ";",
      // Semicolons are not a legal delimiter per the RFC2822 grammar other
      // than for terminating a group, but they are also not valid for any
      // other use in this context.  Given that some mail clients have
      // historically allowed the semicolon as a delimiter equivalent to the
      // comma in their UI, it makes sense to treat them the same as a comma
      // when used outside of a group.
      ";": ""
    };
  }
  /**
     * Tokenizes the original input string
     *
     * @return {Array} An array of operator|text tokens
     */
  tokenize() {
    let list = [];
    for (let i = 0, len = this.str.length; i < len; i++) {
      let chr = this.str.charAt(i);
      let nextChr = i < len - 1 ? this.str.charAt(i + 1) : null;
      this.checkChar(chr, nextChr);
    }
    this.list.forEach((node) => {
      node.value = (node.value || "").toString().trim();
      if (node.value) {
        list.push(node);
      }
    });
    return list;
  }
  /**
     * Checks if a character is an operator or text and acts accordingly
     *
     * @param {String} chr Character from the address field
     */
  checkChar(chr, nextChr) {
    if (this.escaped) {
    } else if (chr === this.operatorExpecting) {
      this.node = {
        type: "operator",
        value: chr
      };
      if (nextChr && ![
        " ",
        "	",
        "\r",
        "\n",
        ",",
        ";"
      ].includes(nextChr)) {
        this.node.noBreak = true;
      }
      this.list.push(this.node);
      this.node = null;
      this.operatorExpecting = "";
      this.escaped = false;
      return;
    } else if (!this.operatorExpecting && chr in this.operators) {
      this.node = {
        type: "operator",
        value: chr
      };
      this.list.push(this.node);
      this.node = null;
      this.operatorExpecting = this.operators[chr];
      this.escaped = false;
      return;
    } else if (this.operatorExpecting === '"' && chr === "\\") {
      this.escaped = true;
      return;
    }
    if (!this.node) {
      this.node = {
        type: "text",
        value: ""
      };
      this.list.push(this.node);
    }
    if (chr === "\n") {
      chr = " ";
    }
    if (chr.charCodeAt(0) >= 33 || [
      " ",
      "	"
    ].includes(chr)) {
      this.node.value += chr;
    }
    this.escaped = false;
  }
};
var MAX_NESTED_GROUP_DEPTH = 50;
function addressParser(str, options) {
  options = options || {};
  let depth = options._depth || 0;
  if (depth > MAX_NESTED_GROUP_DEPTH) {
    return [];
  }
  let tokenizer = new Tokenizer(str);
  let tokens = tokenizer.tokenize();
  let addresses = [];
  let address = [];
  let parsedAddresses = [];
  tokens.forEach((token) => {
    if (token.type === "operator" && (token.value === "," || token.value === ";")) {
      if (address.length) {
        addresses.push(address);
      }
      address = [];
    } else {
      address.push(token);
    }
  });
  if (address.length) {
    addresses.push(address);
  }
  addresses.forEach((address2) => {
    address2 = _handleAddress(address2, depth);
    if (address2.length) {
      parsedAddresses = parsedAddresses.concat(address2);
    }
  });
  if (options.flatten) {
    let addresses2 = [];
    let walkAddressList = (list) => {
      list.forEach((address2) => {
        if (address2.group) {
          return walkAddressList(address2.group);
        } else {
          addresses2.push(address2);
        }
      });
    };
    walkAddressList(parsedAddresses);
    return addresses2;
  }
  return parsedAddresses;
}
var address_parser_default = addressParser;

// C:/Users/Admin/AppData/Local/deno/npm/registry.npmjs.org/postal-mime/2.7.6/src/base64-encoder.js
function base64ArrayBuffer(arrayBuffer) {
  var base64 = "";
  var encodings = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var bytes = new Uint8Array(arrayBuffer);
  var byteLength = bytes.byteLength;
  var byteRemainder = byteLength % 3;
  var mainLength = byteLength - byteRemainder;
  var a, b, c, d;
  var chunk;
  for (var i = 0; i < mainLength; i = i + 3) {
    chunk = bytes[i] << 16 | bytes[i + 1] << 8 | bytes[i + 2];
    a = (chunk & 16515072) >> 18;
    b = (chunk & 258048) >> 12;
    c = (chunk & 4032) >> 6;
    d = chunk & 63;
    base64 += encodings[a] + encodings[b] + encodings[c] + encodings[d];
  }
  if (byteRemainder == 1) {
    chunk = bytes[mainLength];
    a = (chunk & 252) >> 2;
    b = (chunk & 3) << 4;
    base64 += encodings[a] + encodings[b] + "==";
  } else if (byteRemainder == 2) {
    chunk = bytes[mainLength] << 8 | bytes[mainLength + 1];
    a = (chunk & 64512) >> 10;
    b = (chunk & 1008) >> 4;
    c = (chunk & 15) << 2;
    base64 += encodings[a] + encodings[b] + encodings[c] + "=";
  }
  return base64;
}

// C:/Users/Admin/AppData/Local/deno/npm/registry.npmjs.org/postal-mime/2.7.6/src/postal-mime.js
var MAX_NESTING_DEPTH = 256;
var MAX_HEADERS_SIZE = 2 * 1024 * 1024;
var MAX_RFC822_NESTING_DEPTH = 10;
function toCamelCase(key2) {
  return key2.replace(/-(.)/g, (o, c) => c.toUpperCase());
}
function parseLimitOption(value, defaultValue, name) {
  if (value === void 0 || value === null) {
    return defaultValue;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new TypeError(`${name} must be a non-negative integer`);
  }
  return value;
}
var PostalMime = class _PostalMime {
  // async so that an invalid option rejects the returned promise instead of throwing
  // synchronously, which would escape a `.catch()` chain
  static async parse(buf, options) {
    const parser = new _PostalMime(options);
    return parser.parse(buf);
  }
  // rfc822NestingDepth is internal state that nested parsers receive from their parent.
  // It is deliberately a separate argument rather than an option, so that forwarding a
  // caller supplied options object can not seed it and switch the recursion limit off.
  constructor(options, rfc822NestingDepth = 0) {
    this.options = options || {};
    this.mimeOptions = {
      maxNestingDepth: parseLimitOption(this.options.maxNestingDepth, MAX_NESTING_DEPTH, "maxNestingDepth"),
      maxHeadersSize: parseLimitOption(this.options.maxHeadersSize, MAX_HEADERS_SIZE, "maxHeadersSize")
    };
    this.maxRfc822NestingDepth = parseLimitOption(this.options.maxRfc822NestingDepth, MAX_RFC822_NESTING_DEPTH, "maxRfc822NestingDepth");
    this.rfc822NestingDepth = rfc822NestingDepth;
    this.root = this.currentNode = new MimeNode({
      postalMime: this,
      ...this.mimeOptions
    });
    this.boundaries = [];
    this.textContent = {};
    this.attachments = [];
    this.attachmentEncoding = (this.options.attachmentEncoding || "").toString().replace(/[-_\s]/g, "").trim().toLowerCase() || "arraybuffer";
    this.started = false;
  }
  async finalize() {
    await this.root.finalize();
  }
  async processLine(line, isFinal) {
    let boundaries = this.boundaries;
    if (boundaries.length && line.length > 2 && line[0] === 45 && line[1] === 45) {
      for (let i = boundaries.length - 1; i >= 0; i--) {
        let boundary = boundaries[i];
        if (line.length < boundary.value.length + 2) {
          continue;
        }
        let boundaryMatches = true;
        for (let j = 0; j < boundary.value.length; j++) {
          if (line[j + 2] !== boundary.value[j]) {
            boundaryMatches = false;
            break;
          }
        }
        if (!boundaryMatches) {
          continue;
        }
        let boundaryEnd = boundary.value.length + 2;
        let isTerminator = false;
        if (line.length >= boundary.value.length + 4 && line[boundary.value.length + 2] === 45 && line[boundary.value.length + 3] === 45) {
          isTerminator = true;
          boundaryEnd = boundary.value.length + 4;
        }
        let hasValidTrailing = true;
        for (let j = boundaryEnd; j < line.length; j++) {
          if (line[j] !== 32 && line[j] !== 9) {
            hasValidTrailing = false;
            break;
          }
        }
        if (!hasValidTrailing) {
          continue;
        }
        if (isTerminator) {
          await boundary.node.finalize();
          this.currentNode = boundary.node.parentNode || this.root;
        } else {
          await boundary.node.finalizeChildNodes();
          this.currentNode = new MimeNode({
            postalMime: this,
            parentNode: boundary.node,
            parentMultipartType: boundary.node.contentType.multipart,
            ...this.mimeOptions
          });
        }
        if (isFinal) {
          return this.finalize();
        }
        return;
      }
    }
    this.currentNode.feed(line);
    if (isFinal) {
      return this.finalize();
    }
  }
  readLine() {
    let startPos = this.readPos;
    let endPos = this.readPos;
    while (this.readPos < this.av.length) {
      const c = this.av[this.readPos++];
      if (c !== 13 && c !== 10) {
        endPos = this.readPos;
      }
      if (c === 10) {
        return {
          bytes: new Uint8Array(this.buf, startPos, endPos - startPos),
          done: this.readPos >= this.av.length
        };
      }
    }
    return {
      bytes: new Uint8Array(this.buf, startPos, endPos - startPos),
      done: this.readPos >= this.av.length
    };
  }
  async processNodeTree() {
    let textContent2 = {};
    let textTypes = /* @__PURE__ */ new Set();
    let textMap = this.textMap = /* @__PURE__ */ new Map();
    let forceRfc822Attachments = this.forceRfc822Attachments();
    let walk = async (node, alternative, related) => {
      alternative = alternative || false;
      related = related || false;
      if (!node.contentType.multipart) {
        const inlineRfc822 = this.isInlineMessageRfc822(node) && !forceRfc822Attachments;
        const rfc822DepthExceeded = inlineRfc822 && this.rfc822NestingDepth >= this.maxRfc822NestingDepth;
        if (inlineRfc822 && !rfc822DepthExceeded) {
          const subParser = new _PostalMime({
            // Only the limits are inherited. Options that decide how a part
            // is classified stay with the parser that was configured.
            ...this.mimeOptions,
            maxRfc822NestingDepth: this.maxRfc822NestingDepth,
            // attachments are encoded by the parent parser, keep raw buffers here
            attachmentEncoding: "arraybuffer"
          }, this.rfc822NestingDepth + 1);
          node.subMessage = await subParser.parse(node.content);
          if (!textMap.has(node)) {
            textMap.set(node, {});
          }
          let textEntry = textMap.get(node);
          if (node.subMessage.text || !node.subMessage.html) {
            textEntry.plain = textEntry.plain || [];
            textEntry.plain.push({
              type: "subMessage",
              value: node.subMessage
            });
            textTypes.add("plain");
          }
          if (node.subMessage.html) {
            textEntry.html = textEntry.html || [];
            textEntry.html.push({
              type: "subMessage",
              value: node.subMessage
            });
            textTypes.add("html");
          }
          if (subParser.textMap) {
            subParser.textMap.forEach((subTextEntry, subTextNode) => {
              textMap.set(subTextNode, subTextEntry);
            });
          }
          for (let attachment of node.subMessage.attachments || []) {
            this.attachments.push(attachment);
          }
        } else if (this.isInlineTextNode(node)) {
          let textType = node.contentType.parsed.value.substr(node.contentType.parsed.value.indexOf("/") + 1);
          let selectorNode = alternative || node;
          if (!textMap.has(selectorNode)) {
            textMap.set(selectorNode, {});
          }
          let textEntry = textMap.get(selectorNode);
          textEntry[textType] = textEntry[textType] || [];
          textEntry[textType].push({
            type: "text",
            value: node.getTextContent()
          });
          textTypes.add(textType);
        } else if (node.content) {
          const filename = node.contentDisposition?.parsed?.params?.filename || node.contentType.parsed.params.name || null;
          const attachment = {
            filename: filename ? decodeWords(filename) : null,
            mimeType: node.contentType.parsed.value,
            disposition: node.contentDisposition?.parsed?.value || null
          };
          if (related && node.contentId && !rfc822DepthExceeded) {
            attachment.related = true;
          }
          if (rfc822DepthExceeded) {
            attachment.rfc822DepthExceeded = true;
          }
          if (node.contentDescription) {
            attachment.description = node.contentDescription;
          }
          if (node.contentId) {
            attachment.contentId = node.contentId;
          }
          switch (node.contentType.parsed.value) {
            // Special handling for calendar events
            case "text/calendar":
            case "application/ics": {
              if (node.contentType.parsed.params.method) {
                attachment.method = node.contentType.parsed.params.method.toString().toUpperCase().trim();
              }
              const decodedText = node.getTextContent().replace(/\r?\n/g, "\n").replace(/\n*$/, "\n");
              attachment.content = textEncoder.encode(decodedText);
              break;
            }
            // Regular attachments
            default:
              attachment.content = node.content;
          }
          this.attachments.push(attachment);
        }
      } else if (node.contentType.multipart === "alternative") {
        alternative = node;
      } else if (node.contentType.multipart === "related") {
        related = node;
      }
      for (let childNode of node.childNodes) {
        await walk(childNode, alternative, related);
      }
    };
    await walk(this.root, false, false);
    textMap.forEach((mapEntry) => {
      textTypes.forEach((textType) => {
        if (!textContent2[textType]) {
          textContent2[textType] = [];
        }
        if (mapEntry[textType]) {
          mapEntry[textType].forEach((textEntry) => {
            switch (textEntry.type) {
              case "text":
                textContent2[textType].push(textEntry.value);
                break;
              case "subMessage":
                {
                  switch (textType) {
                    case "html":
                      textContent2[textType].push(formatHtmlHeader(textEntry.value));
                      break;
                    case "plain":
                      textContent2[textType].push(formatTextHeader(textEntry.value));
                      break;
                  }
                }
                break;
            }
          });
        } else {
          let alternativeType;
          switch (textType) {
            case "html":
              alternativeType = "plain";
              break;
            case "plain":
              alternativeType = "html";
              break;
          }
          (mapEntry[alternativeType] || []).forEach((textEntry) => {
            switch (textEntry.type) {
              case "text":
                switch (textType) {
                  case "html":
                    textContent2[textType].push(textToHtml(textEntry.value));
                    break;
                  case "plain":
                    textContent2[textType].push(htmlToText(textEntry.value));
                    break;
                }
                break;
              case "subMessage":
                {
                  switch (textType) {
                    case "html":
                      textContent2[textType].push(formatHtmlHeader(textEntry.value));
                      break;
                    case "plain":
                      textContent2[textType].push(formatTextHeader(textEntry.value));
                      break;
                  }
                }
                break;
            }
          });
        }
      });
    });
    Object.keys(textContent2).forEach((textType) => {
      textContent2[textType] = textContent2[textType].join("\n");
    });
    this.textContent = textContent2;
  }
  isInlineTextNode(node) {
    if (node.contentDisposition?.parsed?.value === "attachment") {
      return false;
    }
    switch (node.contentType.parsed?.value) {
      case "text/html":
      case "text/plain":
        return true;
      case "text/calendar":
      case "text/csv":
      default:
        return false;
    }
  }
  isInlineMessageRfc822(node) {
    if (node.contentType.parsed?.value !== "message/rfc822") {
      return false;
    }
    let disposition = node.contentDisposition?.parsed?.value || (this.options.rfc822Attachments ? "attachment" : "inline");
    return disposition === "inline";
  }
  // Check if this is a specially crafted report email where message/rfc822 content should not be inlined
  forceRfc822Attachments() {
    if (this.options.forceRfc822Attachments) {
      return true;
    }
    let forceRfc822Attachments = false;
    let walk = (node) => {
      if (!node.contentType.multipart) {
        if (node.contentType.parsed && [
          "message/delivery-status",
          "message/feedback-report"
        ].includes(node.contentType.parsed.value)) {
          forceRfc822Attachments = true;
        }
      }
      for (let childNode of node.childNodes) {
        walk(childNode);
      }
    };
    walk(this.root);
    return forceRfc822Attachments;
  }
  async resolveStream(stream) {
    let chunkLen = 0;
    let chunks = [];
    const reader = stream.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      chunks.push(value);
      chunkLen += value.length;
    }
    const result = new Uint8Array(chunkLen);
    let chunkPointer = 0;
    for (let chunk of chunks) {
      result.set(chunk, chunkPointer);
      chunkPointer += chunk.length;
    }
    return result;
  }
  async parse(buf) {
    if (this.started) {
      throw new Error("Can not reuse parser, create a new PostalMime object");
    }
    this.started = true;
    if (buf && typeof buf.getReader === "function") {
      buf = await this.resolveStream(buf);
    }
    buf = buf || new ArrayBuffer(0);
    if (typeof buf === "string") {
      buf = textEncoder.encode(buf);
    }
    if (buf instanceof Blob || Object.prototype.toString.call(buf) === "[object Blob]") {
      buf = await blobToArrayBuffer(buf);
    }
    if (buf.buffer instanceof ArrayBuffer) {
      buf = new Uint8Array(buf).buffer;
    }
    this.buf = buf;
    this.av = new Uint8Array(buf);
    this.readPos = 0;
    while (this.readPos < this.av.length) {
      const line = this.readLine();
      await this.processLine(line.bytes, line.done);
    }
    await this.processNodeTree();
    const message = {
      headers: this.root.headers.map((entry) => ({
        key: entry.key,
        originalKey: entry.originalKey,
        value: entry.value
      })).reverse()
    };
    for (const key2 of [
      "from",
      "sender"
    ]) {
      const addressHeader = this.root.headers.find((line) => line.key === key2);
      if (addressHeader && addressHeader.value) {
        const addresses = address_parser_default(addressHeader.value);
        if (addresses && addresses.length) {
          message[key2] = addresses[0];
        }
      }
    }
    for (const key2 of [
      "delivered-to",
      "return-path"
    ]) {
      const addressHeader = this.root.headers.find((line) => line.key === key2);
      if (addressHeader && addressHeader.value) {
        const addresses = address_parser_default(addressHeader.value);
        if (addresses && addresses.length && addresses[0].address) {
          const camelKey = toCamelCase(key2);
          message[camelKey] = addresses[0].address;
        }
      }
    }
    for (const key2 of [
      "to",
      "cc",
      "bcc",
      "reply-to"
    ]) {
      const addressHeaders = this.root.headers.filter((line) => line.key === key2);
      let addresses = [];
      addressHeaders.filter((entry) => entry && entry.value).map((entry) => address_parser_default(entry.value)).forEach((parsed) => addresses = addresses.concat(parsed || []));
      if (addresses && addresses.length) {
        const camelKey = toCamelCase(key2);
        message[camelKey] = addresses;
      }
    }
    for (const key2 of [
      "subject",
      "message-id",
      "in-reply-to",
      "references"
    ]) {
      const header = this.root.headers.find((line) => line.key === key2);
      if (header && header.value) {
        const camelKey = toCamelCase(key2);
        message[camelKey] = decodeWords(header.value);
      }
    }
    let dateHeader = this.root.headers.find((line) => line.key === "date");
    if (dateHeader) {
      let date = new Date(dateHeader.value);
      if (date.toString() === "Invalid Date") {
        date = dateHeader.value;
      } else {
        date = date.toISOString();
      }
      message.date = date;
    }
    if (this.textContent?.html) {
      message.html = this.textContent.html;
    }
    if (this.textContent?.plain) {
      message.text = this.textContent.plain;
    }
    message.attachments = this.attachments;
    message.headerLines = (this.root.rawHeaderLines || []).slice().reverse();
    switch (this.attachmentEncoding) {
      case "arraybuffer":
        break;
      case "base64":
        for (let attachment of message.attachments || []) {
          if (attachment?.content) {
            attachment.content = base64ArrayBuffer(attachment.content);
            attachment.encoding = "base64";
          }
        }
        break;
      case "utf8":
        let attachmentDecoder = new TextDecoder("utf8");
        for (let attachment of message.attachments || []) {
          if (attachment?.content) {
            attachment.content = attachmentDecoder.decode(attachment.content);
            attachment.encoding = "utf8";
          }
        }
        break;
      default:
        throw new Error("Unknown attachment encoding");
    }
    return message;
  }
};

// src/imap/state.ts
var STATE_VERSION = 1;
var DEFAULT_FULL_SCAN_INTERVAL_MS = 24 * 60 * 60 * 1e3;
var DEFAULT_FULL_SCAN_POLLS = 20;
var MAX_SAFE_UID = Number.MAX_SAFE_INTEGER;
function emptyState() {
  return {
    v: STATE_VERSION,
    folders: {}
  };
}
function folderKey(name) {
  return String(name ?? "").trim().normalize("NFC");
}
function toUid(value) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(MAX_SAFE_UID, Math.trunc(n));
}
function toSinceDays(value) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(36500, Math.trunc(n));
}
function initialLastUid(uidNext) {
  return Math.max(0, toUid(uidNext) - 1);
}
function createFolderState(uidValidity, uidNext, sinceDays, now = Date.now()) {
  const lastUid = initialLastUid(uidNext);
  return {
    uidValidity: String(uidValidity),
    lastUid,
    lastFullScanAt: new Date(now).toISOString(),
    pollsSinceFullScan: 0,
    backfill: {
      beforeUid: lastUid + 1,
      sinceDays: toSinceDays(sinceDays),
      active: true
    }
  };
}
function normalizeState(raw) {
  if (!raw || typeof raw !== "object") return emptyState();
  const value = raw;
  if (toUid(value.v) !== STATE_VERSION) return emptyState();
  const foldersRaw = value.folders;
  if (!foldersRaw || typeof foldersRaw !== "object" || Array.isArray(foldersRaw)) {
    return emptyState();
  }
  const folders = {};
  for (const [rawName, rawFolder] of Object.entries(foldersRaw)) {
    if (!rawFolder || typeof rawFolder !== "object") continue;
    const key2 = folderKey(rawName);
    if (!key2) continue;
    const folder = rawFolder;
    const uidValidity = String(folder.uidValidity ?? "").trim();
    if (!uidValidity) continue;
    const lastUid = toUid(folder.lastUid);
    const backfillRaw = folder.backfill;
    const backfill = backfillRaw && typeof backfillRaw === "object" ? {
      beforeUid: Math.max(1, toUid(backfillRaw.beforeUid) || lastUid + 1),
      sinceDays: toSinceDays(backfillRaw.sinceDays),
      active: backfillRaw.active !== false
    } : void 0;
    folders[key2] = {
      uidValidity,
      lastUid,
      lastFullScanAt: typeof folder.lastFullScanAt === "string" ? folder.lastFullScanAt : void 0,
      pollsSinceFullScan: Math.max(0, toUid(folder.pollsSinceFullScan)),
      ...backfill ? {
        backfill
      } : {}
    };
  }
  return {
    v: STATE_VERSION,
    folders
  };
}
function getFolderState(state, folder) {
  return state.folders[folderKey(folder)];
}
function needsUidValidityReset(state, folder, uidValidity) {
  const current = getFolderState(state, folder);
  if (!current) return true;
  return current.uidValidity !== String(uidValidity);
}
function needsUidNextReset(folderState, uidNext) {
  const next = toUid(uidNext);
  return next > 0 && next <= folderState.lastUid;
}
function filterNewUids(uids, lastUid) {
  return uids.map(toUid).filter((uid) => uid > lastUid).sort((a, b) => a - b);
}
function filterBackfillUids(uids, beforeUid) {
  return uids.map(toUid).filter((uid) => uid > 0 && uid < beforeUid).sort((a, b) => b - a);
}
function advanceIncremental(folder, uids) {
  if (uids.length === 0) return folder;
  const lastUid = Math.max(folder.lastUid, ...uids.map(toUid));
  return {
    ...folder,
    lastUid
  };
}
function advanceBackfill(folder, uids) {
  if (!folder.backfill || uids.length === 0) return folder;
  const smallest = Math.min(...uids.map(toUid));
  return {
    ...folder,
    backfill: {
      ...folder.backfill,
      beforeUid: Math.min(folder.backfill.beforeUid, smallest)
    }
  };
}
function finishBackfill(folder) {
  if (!folder.backfill) return folder;
  return {
    ...folder,
    backfill: {
      ...folder.backfill,
      active: false
    }
  };
}
function bumpPollCounter(folder) {
  return {
    ...folder,
    pollsSinceFullScan: folder.pollsSinceFullScan + 1
  };
}
function isFullScanDue(folder, now = Date.now(), policy = {}) {
  const maxPolls = Math.max(1, toUid(policy.maxPolls ?? DEFAULT_FULL_SCAN_POLLS));
  if (folder.pollsSinceFullScan >= maxPolls) return true;
  const interval = Math.max(0, policy.intervalMs ?? DEFAULT_FULL_SCAN_INTERVAL_MS);
  if (!folder.lastFullScanAt) return true;
  const last = Date.parse(folder.lastFullScanAt);
  if (!Number.isFinite(last)) return true;
  return now - last >= interval;
}
function completeFullScan(folder, now = Date.now()) {
  return {
    ...folder,
    lastFullScanAt: new Date(now).toISOString(),
    pollsSinceFullScan: 0
  };
}
function estimateStateBytes(state) {
  return new TextEncoder().encode(JSON.stringify(state)).byteLength;
}

// src/imap/client.ts
import * as nodeTls from "node:tls";
var encoder = new TextEncoder();
var decoder = new TextDecoder();
var ALLOWED_COMMANDS = /* @__PURE__ */ new Set([
  "CAPABILITY",
  "NOOP",
  "LOGOUT",
  "ID",
  "LOGIN",
  "LIST",
  "XLIST",
  "EXAMINE"
]);
var FORBIDDEN_COMMANDS = /* @__PURE__ */ new Set([
  "STORE",
  "COPY",
  "MOVE",
  "EXPUNGE",
  "APPEND",
  "CREATE",
  "DELETE",
  "RENAME",
  "SUBSCRIBE",
  "UNSUBSCRIBE",
  "CLOSE",
  "AUTHENTICATE",
  "SELECT"
]);
var MAX_LITERAL_BYTES = 25 * 1024 * 1024;
var MAX_LINE_BYTES = 1024 * 1024;
var ImapError = class extends Error {
  command;
  status;
  response;
  constructor(message, options = {}) {
    super(message);
    this.name = "ImapError";
    this.command = options.command;
    this.status = options.response?.status;
    this.response = options.response;
  }
};
var ImapTimeoutError = class extends ImapError {
  constructor(command, timeoutMs) {
    super(`IMAP \u547D\u4EE4\u8D85\u65F6\uFF08${timeoutMs}ms\uFF09\uFF1A${command}`, {
      command
    });
    this.name = "ImapTimeoutError";
  }
};
var DenoTransport = class {
  conn;
  constructor(conn) {
    this.conn = conn;
  }
  read(buf) {
    return this.conn.read(buf);
  }
  async write(data) {
    let offset = 0;
    while (offset < data.byteLength) {
      const written = await this.conn.write(data.subarray(offset));
      offset += written;
    }
  }
  close() {
    try {
      this.conn.close();
    } catch {
    }
  }
};
var NodeTlsTransport = class {
  #socket;
  #chunks = [];
  #offset = 0;
  #ended = false;
  #failure = null;
  #wake = null;
  constructor(options) {
    this.#socket = nodeTls.connect({
      host: options.host,
      port: options.port,
      servername: options.servername,
      rejectUnauthorized: false,
      timeout: options.timeoutMs
    });
    this.#socket.on("data", (chunk) => {
      this.#chunks.push(new Uint8Array(chunk));
      this.#signal();
    });
    this.#socket.on("end", () => {
      this.#ended = true;
      this.#signal();
    });
    this.#socket.on("close", () => {
      this.#ended = true;
      this.#signal();
    });
    this.#socket.on("error", (error) => {
      this.#failure = error;
      this.#signal();
    });
    options.signal?.addEventListener("abort", () => this.close(), {
      once: true
    });
  }
  async read(buf) {
    while (true) {
      if (this.#chunks.length > 0) {
        const head = this.#chunks[0];
        const available = head.byteLength - this.#offset;
        const take = Math.min(available, buf.byteLength);
        buf.set(head.subarray(this.#offset, this.#offset + take), 0);
        this.#offset += take;
        if (this.#offset >= head.byteLength) {
          this.#chunks.shift();
          this.#offset = 0;
        }
        return take;
      }
      if (this.#failure) throw this.#failure;
      if (this.#ended) return null;
      await new Promise((resolve) => {
        this.#wake = resolve;
      });
    }
  }
  write(data) {
    return new Promise((resolve, reject) => {
      this.#socket.write(data, (error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
  close() {
    try {
      this.#socket.destroy();
    } catch {
    }
    this.#signal();
  }
  #signal() {
    const wake = this.#wake;
    this.#wake = null;
    wake?.();
  }
};
var ImapConnection = class _ImapConnection {
  #transport;
  #tagSeq = 0;
  #buffer = new Uint8Array(0);
  #greeting = "";
  #closed = false;
  options;
  constructor(transport, options) {
    this.#transport = transport;
    this.options = options;
  }
  static async open(options) {
    const security = options.security ?? "ssl";
    const timeout = options.connectTimeoutMs ?? 2e4;
    const transport = await openTransport(options, security, timeout);
    const connection = new _ImapConnection(transport, options);
    try {
      const greeting = await connection.#readLogicalLine(timeout);
      if (!/^\* (OK|PREAUTH)\b/i.test(greeting.text)) {
        throw new ImapError(`IMAP \u670D\u52A1\u7AEF\u95EE\u5019\u5F02\u5E38\uFF1A${safeText(greeting.text)}`);
      }
      connection.#greeting = greeting.text;
      if (security === "starttls") {
        await connection.#startTls(timeout);
      }
      return connection;
    } catch (error) {
      connection.close();
      throw error;
    }
  }
  get greeting() {
    return this.#greeting;
  }
  /** 发送命令并读取到对应 tag 的完整响应。 */
  async command(text) {
    this.#assertNoInjection(text);
    this.#assertAllowed(text);
    const tag = `G${++this.#tagSeq}`;
    const timeout = this.options.commandTimeoutMs ?? 6e4;
    try {
      return await withTimeout(labelOf(text), timeout, async () => {
        await this.#transport.write(encoder.encode(`${tag} ${text}\r
`));
        return await this.#readUntilTag(tag, timeout);
      }, () => this.#transport.close());
    } catch (error) {
      if (error instanceof ImapError) throw error;
      throw new ImapError(`IMAP \u8FDE\u63A5\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`, {
        command: text
      });
    }
  }
  async login(user, pass) {
    return await this.command(`LOGIN ${quote(user)} ${quote(pass)}`);
  }
  async id(fields) {
    const pairs = Object.entries(fields).map(([key2, value]) => `${quote(key2)} ${quote(value)}`).join(" ");
    return await this.command(`ID (${pairs})`);
  }
  close() {
    if (this.#closed) return;
    this.#closed = true;
    this.#transport.close();
  }
  async logout() {
    if (this.#closed) return;
    try {
      await this.command("LOGOUT");
    } catch {
    }
    this.close();
  }
  async #startTls(timeoutMs) {
    const tag = `G${++this.#tagSeq}`;
    const response = await withTimeout("STARTTLS", timeoutMs, async () => {
      await this.#transport.write(encoder.encode(`${tag} STARTTLS\r
`));
      return await this.#readUntilTag(tag, timeoutMs);
    }, () => this.#transport.close());
    if (response.status !== "OK") {
      throw new ImapError(`STARTTLS \u5931\u8D25\uFF1A${safeText(response.text)}`, {
        command: "STARTTLS",
        response
      });
    }
    if (!(this.#transport instanceof DenoTransport)) {
      throw new ImapError("STARTTLS \u4EC5\u652F\u6301\u5185\u7F6E TLS \u4F20\u8F93");
    }
    const upgraded = await Deno.startTls(this.#transport.conn, {
      hostname: this.options.host
    });
    this.#transport = new DenoTransport(upgraded);
  }
  async #readUntilTag(tag, timeoutMs) {
    const lines = [];
    const literals = [];
    while (true) {
      const line = await this.#readLogicalLine(timeoutMs);
      lines.push(line);
      literals.push(...line.literals);
      if (line.text.startsWith(`${tag} `)) {
        return {
          tag,
          status: (line.text.split(" ")[1] ?? "").toUpperCase(),
          text: line.text,
          lines,
          literals
        };
      }
      if (/^\* BYE\b/i.test(line.text)) {
        this.#transport.close();
        return {
          tag,
          status: "BYE",
          text: line.text,
          lines,
          literals
        };
      }
    }
  }
  /** 读取一个逻辑行：`{n}` 之后是 n 字节 literal，行在 literal 之后继续。 */
  async #readLogicalLine(timeoutMs) {
    const literals = [];
    let text = "";
    let lineBytes = 0;
    while (true) {
      const lf = this.#buffer.indexOf(10);
      if (lf < 0) {
        if (this.#buffer.byteLength > MAX_LINE_BYTES) {
          this.#transport.close();
          throw new ImapError(`IMAP \u5355\u884C\u8D85\u8FC7\u4E0A\u9650\uFF08${MAX_LINE_BYTES} \u5B57\u8282\uFF09`);
        }
        await this.#fill(timeoutMs);
        continue;
      }
      let part = decoder.decode(this.#buffer.subarray(0, lf + 1));
      this.#buffer = this.#buffer.subarray(lf + 1);
      part = part.replace(/\r?\n$/, "");
      const literal = /\{(\d+)\+?\}$/.exec(part);
      text += part;
      lineBytes += encoder.encode(part).byteLength;
      if (lineBytes > MAX_LINE_BYTES) {
        this.#transport.close();
        throw new ImapError(`IMAP \u5355\u884C\u8D85\u8FC7\u4E0A\u9650\uFF08${MAX_LINE_BYTES} \u5B57\u8282\uFF09`);
      }
      if (!literal) return {
        text,
        literals
      };
      const size = Number(literal[1]);
      if (!Number.isSafeInteger(size) || size < 0 || size > MAX_LITERAL_BYTES) {
        this.#transport.close();
        throw new ImapError(`IMAP literal \u5927\u5C0F\u8D85\u8FC7\u4E0A\u9650\uFF08${size} \u5B57\u8282\uFF0C\u4E0A\u9650 ${MAX_LITERAL_BYTES}\uFF09`, {
          command: "FETCH literal"
        });
      }
      while (this.#buffer.byteLength < size) {
        await this.#fill(timeoutMs);
      }
      literals.push(this.#buffer.slice(0, size));
      this.#buffer = this.#buffer.subarray(size);
    }
  }
  async #fill(timeoutMs) {
    const chunk = new Uint8Array(64 * 1024);
    const read = await withTimeout("read", timeoutMs, () => this.#transport.read(chunk), () => this.#transport.close());
    if (read === null) throw new ImapError("IMAP \u8FDE\u63A5\u5DF2\u88AB\u670D\u52A1\u7AEF\u5173\u95ED");
    const merged = new Uint8Array(this.#buffer.byteLength + read);
    merged.set(this.#buffer, 0);
    merged.set(chunk.subarray(0, read), this.#buffer.byteLength);
    this.#buffer = merged;
    if (this.#buffer.byteLength > MAX_LITERAL_BYTES + MAX_LINE_BYTES) {
      this.#transport.close();
      throw new ImapError(`IMAP \u54CD\u5E94\u7F13\u51B2\u8D85\u8FC7\u4E0A\u9650\uFF08${this.#buffer.byteLength} \u5B57\u8282\uFF09`);
    }
  }
  /**
  * 命令是单行协议：任何 CR/LF/NUL 都可能拼接出白名单之外的第二条命令。
  * 在解析 verb 之前直接拒绝，不依赖调用方 quote。
  */
  #assertNoInjection(text) {
    if (/[\r\n\0]/.test(text)) {
      this.#transport.close();
      throw new ImapError("IMAP \u547D\u4EE4\u4E0D\u80FD\u5305\u542B CR/LF/NUL\uFF08\u62D2\u7EDD\u547D\u4EE4\u6CE8\u5165\uFF09");
    }
  }
  #assertAllowed(text) {
    const trimmed = text.trim();
    const verb = (trimmed.split(/\s+/)[0] ?? "").toUpperCase();
    if (verb === "UID") {
      const sub = (trimmed.split(/\s+/)[1] ?? "").toUpperCase();
      if (sub === "SEARCH") return;
      if (sub === "FETCH") {
        this.#assertReadOnlyFetch(trimmed);
        return;
      }
      throw new ImapError(`IMAP \u53EA\u8BFB\u5BA2\u6237\u7AEF\u62D2\u7EDD\u547D\u4EE4\uFF1AUID ${sub}`);
    }
    if (verb === "SELECT") {
      throw new ImapError("IMAP \u53EA\u8BFB\u5BA2\u6237\u7AEF\u53EA\u5141\u8BB8 EXAMINE\uFF0C\u7981\u6B62 SELECT\uFF08\u4F1A\u4EE5\u8BFB\u5199\u65B9\u5F0F\u6253\u5F00\u90AE\u7BB1\uFF09");
    }
    if (FORBIDDEN_COMMANDS.has(verb)) {
      throw new ImapError(`IMAP \u53EA\u8BFB\u5BA2\u6237\u7AEF\u62D2\u7EDD\u5199\u547D\u4EE4\uFF1A${verb}`);
    }
    if (!ALLOWED_COMMANDS.has(verb)) {
      throw new ImapError(`IMAP \u53EA\u8BFB\u5BA2\u6237\u7AEF\u62D2\u7EDD\u547D\u4EE4\uFF1A${verb || "(empty)"}`);
    }
  }
  /**
  * FETCH 只允许 BODY.PEEK：逐个检查每次 `BODY[` 出现，任何非 PEEK 的
  * BODY/BINARY 或 RFC822/RFC822.TEXT 都会写入 \Seen。
  */
  #assertReadOnlyFetch(text) {
    if (/\bBINARY(\.[A-Z]+)?\[/i.test(text)) {
      throw new ImapError("IMAP \u53EA\u8BFB\u5BA2\u6237\u7AEF\u62D2\u7EDD BINARY FETCH\uFF08\u53EF\u80FD\u5199\u5165 \\Seen\uFF09");
    }
    const withoutPeek = text.replace(/BODY\.PEEK\[[^\]]*\]/gi, "");
    if (/\bBODY\[/i.test(withoutPeek)) {
      throw new ImapError("IMAP \u53EA\u8BFB\u5BA2\u6237\u7AEF\u62D2\u7EDD\u975E PEEK \u7684 FETCH\uFF08\u4F1A\u5199\u5165 \\Seen\uFF09");
    }
    const withoutSafeRfc822 = text.replace(/\bRFC822\.SIZE\b/gi, "").replace(/\bRFC822\.HEADER\b/gi, "");
    if (/\bRFC822\b/i.test(withoutSafeRfc822)) {
      throw new ImapError("IMAP \u53EA\u8BFB\u5BA2\u6237\u7AEF\u62D2\u7EDD RFC822 / RFC822.TEXT\uFF08\u4F1A\u5199\u5165 \\Seen\uFF09");
    }
  }
};
function labelOf(text) {
  const parts = text.trim().split(/\s+/);
  const verb = (parts[0] ?? "").toUpperCase();
  return verb === "UID" ? `UID ${(parts[1] ?? "").toUpperCase()}` : verb;
}
async function withTimeout(label, timeoutMs, run, onTimeout) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      onTimeout();
      reject(new ImapTimeoutError(label, timeoutMs));
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      run(),
      timeout
    ]);
  } finally {
    if (timer !== void 0) clearTimeout(timer);
  }
}
async function openTransport(options, security, timeoutMs) {
  const signal = options.signal;
  if (security === "plain" || security === "starttls") {
    const conn2 = await withTimeout("connect", timeoutMs, () => Deno.connect({
      hostname: options.host,
      port: options.port
    }), () => {
    });
    attachAbort(signal, conn2);
    return new DenoTransport(conn2);
  }
  if (options.verifyTls === false) {
    return new NodeTlsTransport({
      host: options.host,
      port: options.port,
      // node:tls 不允许把 IP 当作 servername。
      servername: isIpAddress(options.host) ? "" : options.host,
      signal,
      timeoutMs
    });
  }
  const conn = await withTimeout("connect", timeoutMs, () => Deno.connectTls({
    hostname: options.host,
    port: options.port,
    alpnProtocols: [
      "imap"
    ]
  }), () => {
  });
  attachAbort(signal, conn);
  return new DenoTransport(conn);
}
function attachAbort(signal, conn) {
  if (!signal) return;
  if (signal.aborted) {
    try {
      conn.close();
    } catch {
    }
    return;
  }
  signal.addEventListener("abort", () => {
    try {
      conn.close();
    } catch {
    }
  }, {
    once: true
  });
}
function quote(value) {
  if (/[\r\n]/.test(value)) {
    throw new ImapError("IMAP \u53C2\u6570\u4E0D\u80FD\u5305\u542B\u6362\u884C");
  }
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}
function safeText(text) {
  return text.replace(/[\r\n]+/g, " ").slice(0, 200);
}
function isIpAddress(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":");
}

// src/imap/provider.ts
var NETEASE_HOSTS = [
  "163.com",
  "126.com",
  "yeah.net",
  "188.com",
  "vip.163.com"
];
var QQ_HOSTS = [
  "qq.com",
  "foxmail.com",
  "exmail.qq.com"
];
var GMAIL_HOSTS = [
  "gmail.com",
  "googlemail.com",
  "google.com"
];
var ICLOUD_HOSTS = [
  "icloud.com",
  "me.com",
  "mac.com"
];
var FASTMAIL_HOSTS = [
  "fastmail.com",
  "fastmail.fm",
  "messagingengine.com"
];
function parseServer(value) {
  const raw = String(value ?? "").trim();
  if (!raw) throw new Error("IMAP \u670D\u52A1\u5668\u5730\u5740\u4E0D\u80FD\u4E3A\u7A7A");
  const match = /^\[([^\]]+)\](?::(\d+))?$/.exec(raw) ?? /^([^:\s/]+)(?::(\d+))?$/.exec(raw);
  if (!match) {
    throw new Error(`IMAP \u670D\u52A1\u5668\u5730\u5740\u683C\u5F0F\u5E94\u4E3A host:port\uFF1A${raw}`);
  }
  const host = match[1].toLowerCase();
  const port = match[2] ? Number(match[2]) : 993;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`IMAP \u7AEF\u53E3\u65E0\u6548\uFF1A${raw}`);
  }
  return {
    host,
    port
  };
}
function profileFor(host) {
  const name = host.toLowerCase();
  const is2 = (suffixes) => suffixes.some((suffix) => name === suffix || name.endsWith(`.${suffix}`));
  if (is2(NETEASE_HOSTS)) {
    return {
      id: "netease",
      requireId: true,
      sendId: true,
      useXlist: true,
      fetchBatch: 10
    };
  }
  if (is2(QQ_HOSTS)) {
    return {
      id: "qq",
      requireId: false,
      sendId: true,
      useXlist: true,
      fetchBatch: 10
    };
  }
  if (is2(GMAIL_HOSTS)) {
    return {
      id: "gmail",
      requireId: false,
      sendId: true,
      useXlist: false,
      fetchBatch: 20
    };
  }
  if (is2(ICLOUD_HOSTS)) {
    return {
      id: "icloud",
      requireId: false,
      sendId: false,
      useXlist: false,
      fetchBatch: 20
    };
  }
  if (is2(FASTMAIL_HOSTS)) {
    return {
      id: "fastmail",
      requireId: false,
      sendId: false,
      useXlist: false,
      fetchBatch: 20
    };
  }
  return {
    id: "generic",
    requireId: false,
    // 只在 post-auth CAPABILITY 广告 ID 时发送；未广告的服务器不发。
    sendId: true,
    useXlist: false,
    fetchBatch: 20
  };
}
var ROLE_ALIASES = {
  sent: [
    "\u5DF2\u53D1\u9001",
    "\u5DF2\u53D1\u9001\u90AE\u4EF6",
    "Sent",
    "Sent Messages",
    "&XfJT0ZAB-"
  ],
  drafts: [
    "\u8349\u7A3F\u7BB1",
    "\u8349\u7A3F",
    "Drafts"
  ],
  trash: [
    "\u5DF2\u5220\u9664",
    "\u5DF2\u5220\u9664\u90AE\u4EF6",
    "Deleted Messages",
    "Trash"
  ],
  junk: [
    "\u5783\u573E\u90AE\u4EF6",
    "Junk",
    "Spam"
  ],
  archive: [
    "\u5F52\u6863",
    "\u5B58\u6863",
    "Archive"
  ],
  all: [
    "\u6240\u6709\u90AE\u4EF6",
    "All Mail"
  ]
};
var SPECIAL_USE_ROLE = {
  "\\inbox": "inbox",
  "\\sent": "sent",
  "\\drafts": "drafts",
  "\\trash": "trash",
  "\\junk": "junk",
  "\\archive": "archive",
  "\\all": "all",
  "\\flagged": "flagged"
};
function roleOf(folder) {
  for (const flag of folder.flags) {
    const role = SPECIAL_USE_ROLE[flag.toLowerCase()];
    if (role) return role;
  }
  return void 0;
}
function resolveFolder(requested, folders) {
  const want = requested.trim();
  if (!want) return void 0;
  const lower = want.toLowerCase();
  const exact = folders.find((folder) => folder.wire === want || folder.decoded === want);
  if (exact) return exact;
  const loose = folders.find((folder) => folder.wire.toLowerCase() === lower || folder.decoded.toLowerCase() === lower);
  if (loose) return loose;
  for (const [role, aliases2] of Object.entries(ROLE_ALIASES)) {
    const names = [
      role,
      ...aliases2
    ].map((name) => name.toLowerCase());
    if (!names.includes(lower)) continue;
    const byRole = folders.find((folder) => roleOf(folder) === role);
    if (byRole) return byRole;
    const byName = folders.find((folder) => {
      const decoded = folder.decoded.toLowerCase();
      return aliases2.some((alias) => alias.toLowerCase() === decoded);
    });
    if (byName) return byName;
  }
  return void 0;
}
function decodeModifiedUtf7(value) {
  return value.replace(/&([^-]*)-/g, (_, base64) => {
    if (base64 === "") return "&";
    const normalized = base64.replace(/,/g, "/");
    const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
    try {
      const binary = atob(padded);
      let out = "";
      for (let i = 0; i + 1 < binary.length; i += 2) {
        out += String.fromCharCode(binary.charCodeAt(i) << 8 | binary.charCodeAt(i + 1));
      }
      return out;
    } catch {
      return `&${base64}-`;
    }
  });
}

// src/imap/session.ts
var ID_FIELDS = {
  name: "Gety",
  vendor: "Gety",
  "support-email": "support@gety.ai"
};
var ImapSession = class _ImapSession {
  profile;
  capabilities;
  address;
  #client;
  constructor(client, profile, capabilities, address) {
    this.#client = client;
    this.profile = profile;
    this.capabilities = capabilities;
    this.address = address;
  }
  static async open(config) {
    const address = parseServer(config.server);
    const profile = profileFor(address.host);
    const client = await ImapConnection.open({
      host: address.host,
      port: address.port,
      security: config.security,
      verifyTls: config.verifyTls,
      signal: config.signal,
      commandTimeoutMs: config.commandTimeoutMs
    });
    try {
      let response = await client.command("CAPABILITY");
      let capabilities = readCapabilities(response);
      if (!/^\* PREAUTH\b/i.test(client.greeting)) {
        const login = await client.login(config.username, config.password);
        if (login.status !== "OK") {
          throw authError(login);
        }
        response = await client.command("CAPABILITY");
        capabilities = readCapabilities(response);
      }
      const session = new _ImapSession(client, profile, capabilities, address);
      await session.#identify(config.appVersion);
      return session;
    } catch (error) {
      client.close();
      throw error;
    }
  }
  async #identify(appVersion) {
    const shouldSend = this.profile.requireId || this.profile.sendId && this.capabilities.has("ID");
    if (!shouldSend) return;
    const response = await this.#client.id({
      ...ID_FIELDS,
      version: appVersion
    });
    if (response.status === "OK") return;
    if (this.profile.requireId) {
      throw new ImapError("IMAP ID \u88AB\u670D\u52A1\u5668\u62D2\u7EDD\uFF08163/126 \u9700\u8981\u5B83\u6765\u907F\u514D Unsafe Login\uFF09", {
        command: "ID",
        response
      });
    }
    console.info(`IMAP ID not accepted (${response.status}); continuing`);
  }
  async list() {
    const commands = this.profile.useXlist ? [
      "XLIST",
      "LIST"
    ] : [
      "LIST",
      "XLIST"
    ];
    let lastError = null;
    for (const command of commands) {
      if (!this.capabilities.has(command) && command === "XLIST") continue;
      try {
        const response = await this.#client.command(`${command} "" "*"`);
        if (response.status !== "OK") {
          lastError = new ImapError(`LIST \u5931\u8D25\uFF1A${response.text}`, {
            command,
            response
          });
          continue;
        }
        return parseListResponse(response);
      } catch (error) {
        if (error instanceof ImapError) lastError = error;
        else throw error;
      }
    }
    if (lastError) throw lastError;
    return [];
  }
  async examine(folder) {
    const response = await this.#client.command(`EXAMINE ${quoteMailbox(folder)}`);
    if (response.status === "OK") {
      return parseMailboxStatus(response, true);
    }
    if (/unsafe login/i.test(response.text)) {
      throw new ImapError(`${folder} \u62D2\u7EDD\u4E86\u53EA\u8BFB\u6253\u5F00\uFF08Unsafe Login\uFF09\uFF1A\u8BF7\u786E\u8BA4 163/126 \u4F7F\u7528\u6388\u6743\u7801\u5E76\u5DF2\u5F00\u542F IMAP`, {
        command: "EXAMINE",
        response
      });
    }
    throw new ImapError(`\u65E0\u6CD5\u53EA\u8BFB\u6253\u5F00\u6587\u4EF6\u5939 ${folder}\uFF1A${response.text}`, {
      command: "EXAMINE",
      response
    });
  }
  async searchAll() {
    return await this.#search("ALL");
  }
  async searchUidFrom(uid) {
    return await this.#search(`UID ${Math.max(1, uid)}:*`);
  }
  async searchSince(days) {
    if (days <= 0) return await this.searchAll();
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1e3);
    return await this.#search(`SINCE ${formatSearchDate(since)}`);
  }
  async fetchMeta(uids) {
    if (uids.length === 0) return [];
    const response = await this.#client.command(`UID FETCH ${uids.join(",")} (UID FLAGS INTERNALDATE RFC822.SIZE)`);
    this.#assertOk(response, "UID FETCH");
    const out = [];
    for (const line of response.lines) {
      if (!/^\* \d+ FETCH\b/i.test(line.text)) continue;
      const uid = Number(one(line.text, /\bUID (\d+)/i));
      if (!uid) continue;
      out.push({
        uid,
        flags: parseFlags(line.text),
        internalDate: parseInternalDate(one(line.text, /\bINTERNALDATE "([^"]*)"/i)) ?? /* @__PURE__ */ new Date(0),
        size: Number(one(line.text, /\bRFC822\.SIZE (\d+)/i)) || 0
      });
    }
    return out;
  }
  async fetchRaw(uids) {
    if (uids.length === 0) return [];
    const response = await this.#client.command(`UID FETCH ${uids.join(",")} (UID BODY.PEEK[])`);
    this.#assertOk(response, "UID FETCH");
    return collectLiterals(response).map(({ uid, data }) => ({
      uid,
      raw: data
    }));
  }
  /** 只取头部，用于超过大小上限的邮件生成 stub。 */
  async fetchHeader(uids) {
    if (uids.length === 0) return [];
    const response = await this.#client.command(`UID FETCH ${uids.join(",")} (UID BODY.PEEK[HEADER])`);
    this.#assertOk(response, "UID FETCH");
    return collectLiterals(response).map(({ uid, data }) => ({
      uid,
      header: data
    }));
  }
  async close() {
    await this.#client.logout();
  }
  async #search(criteria) {
    const response = await this.#client.command(`UID SEARCH ${criteria}`);
    this.#assertOk(response, "UID SEARCH");
    const line = response.lines.find((item) => /^\* SEARCH\b/i.test(item.text));
    if (!line) return [];
    return line.text.replace(/^\* SEARCH\s*/i, "").trim().split(/\s+/).filter(Boolean).map(Number).filter((uid) => Number.isSafeInteger(uid) && uid > 0);
  }
  #assertOk(response, command) {
    if (response.status === "OK") return;
    throw new ImapError(`${command} \u5931\u8D25\uFF1A${response.text}`, {
      command,
      response
    });
  }
};
function authError(response) {
  const text = response.text.toLowerCase();
  if (/unsafe login/.test(text)) {
    return new ImapError("163/126 \u62A5\u544A Unsafe Login\uFF1A\u8BF7\u786E\u8BA4\u4F7F\u7528\u5BA2\u6237\u7AEF\u6388\u6743\u7801\uFF0C\u5E76\u5728\u7F51\u9875\u7AEF\u5F00\u542F IMAP", {
      command: "LOGIN",
      response
    });
  }
  return new ImapError("\u767B\u5F55\u5931\u8D25\uFF1A\u8BF7\u68C0\u67E5\u90AE\u7BB1\u5730\u5740\u4E0E\u6388\u6743\u7801/\u5E94\u7528\u4E13\u7528\u5BC6\u7801\uFF0C\u5E76\u786E\u8BA4\u90AE\u7BB1\u5DF2\u5F00\u542F IMAP", {
    command: "LOGIN",
    response
  });
}
function readCapabilities(response) {
  const capabilities = /* @__PURE__ */ new Set();
  for (const line of response.lines) {
    const match = /^\* CAPABILITY\s+(.*)$/i.exec(line.text) ?? /\[CAPABILITY\s+([^\]]*)\]/i.exec(line.text);
    if (!match) continue;
    for (const item of match[1].trim().split(/\s+/)) {
      if (item) capabilities.add(item.toUpperCase());
    }
  }
  return capabilities;
}
function parseListResponse(response) {
  const folders = [];
  for (const line of response.lines) {
    const match = /^\* (?:LIST|XLIST)\s+\((.*?)\)\s+(?:"([^"]*)"|NIL)\s+(.+)$/i.exec(line.text);
    if (!match) continue;
    const name = parseMailboxName(match[3], line.literals);
    if (!name) continue;
    folders.push({
      wire: name,
      decoded: decodeModifiedUtf7(name),
      delimiter: match[2] ?? "",
      flags: match[1].trim().split(/\s+/).filter(Boolean)
    });
  }
  return folders;
}
function parseMailboxName(rest, literals) {
  const trimmed = rest.trim();
  if (/^".*"$/.test(trimmed)) return unquote(trimmed);
  if (/\{\d+\}$/.test(trimmed) && literals.length > 0) {
    return new TextDecoder().decode(literals[0]);
  }
  const atom = trimmed.split(/\s+/)[0];
  return atom || null;
}
function parseMailboxStatus(response, readOnly) {
  const text = response.lines.map((line) => line.text).join("\n");
  return {
    exists: Number(/^\* (\d+) EXISTS/mi.exec(text)?.[1] ?? 0),
    uidValidity: one(text, /\[UIDVALIDITY (\d+)\]/i) ?? "0",
    uidNext: Number(one(text, /\[UIDNEXT (\d+)\]/i) ?? 0),
    readOnly: readOnly || /\[READ-ONLY\]/i.test(text)
  };
}
function collectLiterals(response) {
  const out = [];
  for (const line of response.lines) {
    if (!/^\* \d+ FETCH\b/i.test(line.text)) continue;
    if (line.literals.length === 0) continue;
    const uid = Number(one(line.text, /\bUID (\d+)/i));
    if (!uid) continue;
    out.push({
      uid,
      data: line.literals[0]
    });
  }
  return out;
}
var MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec"
];
function parseInternalDate(value) {
  if (!value) return null;
  const match = /^\s*(\d{1,2})-([A-Za-z]{3})-(\d{4}) (\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})\s*$/.exec(value);
  if (!match) {
    const fallback = new Date(value);
    return Number.isNaN(fallback.getTime()) ? null : fallback;
  }
  const [, day, monthName, year, hour, minute, second, sign, offHour, offMin] = match;
  const month = MONTHS.indexOf(monthName.toLowerCase());
  if (month < 0) return null;
  const offsetMinutes = (Number(offHour) * 60 + Number(offMin)) * (sign === "-" ? -1 : 1);
  const utc = Date.UTC(Number(year), month, Number(day), Number(hour), Number(minute), Number(second)) - offsetMinutes * 60 * 1e3;
  return new Date(utc);
}
function formatSearchDate(date) {
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec"
  ];
  return `${date.getDate()}-${months[date.getMonth()]}-${date.getFullYear()}`;
}
function parseFlags(text) {
  const match = /\bFLAGS \(([^)]*)\)/i.exec(text);
  if (!match) return [];
  return match[1].trim().split(/\s+/).filter(Boolean);
}
function one(text, pattern) {
  return pattern.exec(text)?.[1];
}
function quoteMailbox(name) {
  if (/[\r\n]/.test(name)) throw new ImapError("\u6587\u4EF6\u5939\u540D\u4E0D\u80FD\u5305\u542B\u6362\u884C");
  return `"${name.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}
function unquote(value) {
  return value.slice(1, -1).replace(/\\(.)/g, "$1");
}

// src/mail/parse/clean.ts
var OUTLOOK_CN = /^-{2,}\s*原始邮件\s*-{2,}$/i;
var OUTLOOK_EN = /^-{2,}\s*Original Message\s*-{2,}$/i;
var GMAIL_ON = /^(?:On\s+.+wrote:|在\s*.+写道[:：])\s*$/i;
var HEADER_START = /^(?:From|发件人)\s*[:：]/i;
var HEADER_NEXT = /^(?:Sent|Date|发送时间|日期|To|收件人|Subject|主题)\s*[:：]/i;
var SIGNATURE_MARK = /^--\s?$/;
var SIGN_OFF = /^(?:best regards|kind regards|regards|thanks|thank you|此致|祝好|谢谢|顺颂商祺)[,，!！。\s]*$/i;
var CONTACT_HINT = /(?:电话|手机|tel|phone|邮箱|email|@|公司|地址|微信|www\.|https?:)/i;
var DISCLAIMER = /(?:保密声明|保密信息|免责声明|confidential|disclaimer|未经(?:授权|许可))/i;
function normalizedLines(text) {
  return String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
}
function normalizeMarkdown(text, maxLineChars = 4e3) {
  let value = String(text ?? "").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "");
  value = value.replace(/\n{3,}/g, "\n\n");
  const linked = value.split("\n").flatMap((line) => wrapLine(line, maxLineChars));
  return linked.join("\n").trim();
}
function wrapLine(line, max) {
  if (max <= 0 || line.length <= max) return [
    line
  ];
  const out = [];
  let rest = line;
  while (rest.length > max) {
    let cut = rest.lastIndexOf(" ", max);
    if (cut < max * 0.5) cut = max;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}
function isQuoteStart(lines, index) {
  const line = lines[index].trim();
  if (OUTLOOK_CN.test(line) || OUTLOOK_EN.test(line) || GMAIL_ON.test(line)) {
    return true;
  }
  if (HEADER_START.test(line)) {
    const next = lines.slice(index + 1, index + 4).map((l) => l.trim());
    if (next.filter((l) => HEADER_NEXT.test(l)).length >= 2) return true;
  }
  if (/^>/.test(line) && (index === 0 || !lines[index - 1].trim()) && /^>/.test((lines[index + 1] ?? "").trim())) {
    return true;
  }
  return false;
}
function findSignatureStart(lines, scan = 20) {
  const start = Math.max(0, lines.length - scan);
  for (let i = start; i < lines.length; i++) {
    if (SIGNATURE_MARK.test(lines[i].trim())) return i;
  }
  const signStart = Math.max(0, lines.length - 12);
  for (let i = signStart; i < lines.length; i++) {
    if (!SIGN_OFF.test(lines[i].trim())) continue;
    const tail = lines.slice(i + 1).filter((l) => l.trim());
    if (tail.length === 0) continue;
    if (tail.length <= 8 && tail.some((l) => CONTACT_HINT.test(l))) {
      return i;
    }
  }
  return -1;
}
function stripDisclaimer(lines) {
  const start = Math.max(0, lines.length - 15);
  for (let i = start; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.length > 80 && DISCLAIMER.test(line)) {
      return lines.slice(0, i);
    }
  }
  return lines;
}
function splitSignature(lines) {
  const index = findSignatureStart(lines);
  if (index < 0) return {
    lines,
    signature: ""
  };
  return {
    lines: lines.slice(0, index),
    signature: lines.slice(index).join("\n").trim()
  };
}
function splitQuotedAndSignature(text, options = {}) {
  const raw = String(text ?? "");
  const lines = stripDisclaimer(normalizedLines(raw));
  let quoteAt = -1;
  for (let i = 0; i < lines.length; i++) {
    if (isQuoteStart(lines, i)) {
      quoteAt = i;
      break;
    }
  }
  let bodyLines = quoteAt >= 0 ? lines.slice(0, quoteAt) : [
    ...lines
  ];
  let quotedLines = quoteAt >= 0 ? lines.slice(quoteAt) : [];
  const bodySig = splitSignature(bodyLines);
  bodyLines = bodySig.lines;
  let signature = bodySig.signature;
  if (!signature && quotedLines.length > 0) {
    const quotedSig = splitSignature(quotedLines);
    quotedLines = quotedSig.lines;
    signature = quotedSig.signature;
  }
  const body = bodyLines.join("\n").trim();
  const quoted = normalizeMarkdown(quotedLines.join("\n"), 4e3).slice(0, options.maxQuotedChars ?? 2e4);
  const fallback = options.quotedFallbackChars ?? 40;
  const bodyFromQuote = body.length < fallback && quoted.length > 0;
  return {
    body,
    quoted,
    signature,
    hasQuoted: quoted.length > 0,
    bodyFromQuote,
    signatureStripped: signature.length > 0,
    originalLength: raw.length
  };
}
function stripSubjectPrefixes(subject) {
  let value = String(subject ?? "").replace(/\s+/g, " ").trim();
  const prefix = /^(?:re|fwd|fw|回复|答复|转发)\s*(?:\[\d+\])?\s*[:：]\s*/i;
  for (let i = 0; i < 8; i++) {
    const next = value.replace(prefix, "").trim();
    if (next === value) break;
    value = next;
  }
  return value;
}
function buildEmailTitle(subject, from, date) {
  const cleanSubject = stripSubjectPrefixes(subject) || "(\u65E0\u4E3B\u9898)";
  const who = (from?.name || from?.address || "\u672A\u77E5\u53D1\u4EF6\u4EBA").trim();
  const day = date && !Number.isNaN(Date.parse(date)) ? new Date(date).toISOString().slice(0, 10) : "\u672A\u77E5\u65E5\u671F";
  return `${cleanSubject.slice(0, 80)} \xB7 ${who.slice(0, 40)} \xB7 ${day}`.slice(0, 120);
}
function truncateText(text, maxChars) {
  if (maxChars <= 0 || text.length <= maxChars) {
    return {
      text,
      truncated: false
    };
  }
  return {
    text: text.slice(0, maxChars).trimEnd(),
    truncated: true
  };
}

// C:/Users/Admin/AppData/Local/deno/npm/registry.npmjs.org/linkedom/0.18.15/worker.js
var CHANGED = Symbol("changed");
var CLASS_LIST = Symbol("classList");
var CUSTOM_ELEMENTS = Symbol("CustomElements");
var CONTENT = Symbol("content");
var DATASET = Symbol("dataset");
var DOCTYPE = Symbol("doctype");
var DOM_PARSER = Symbol("DOMParser");
var END = Symbol("end");
var EVENT_TARGET = Symbol("EventTarget");
var GLOBALS = Symbol("globals");
var IMAGE = Symbol("image");
var MIME = Symbol("mime");
var MUTATION_OBSERVER = Symbol("MutationObserver");
var NEXT = Symbol("next");
var OWNER_ELEMENT = Symbol("ownerElement");
var PREV = Symbol("prev");
var PRIVATE = Symbol("private");
var SHEET = Symbol("sheet");
var START = Symbol("start");
var STYLE = Symbol("style");
var UPGRADE = Symbol("upgrade");
var VALUE = Symbol("value");
var _a;
var decodeMap = /* @__PURE__ */ new Map([
  [
    0,
    65533
  ],
  // C1 Unicode control character reference replacements
  [
    128,
    8364
  ],
  [
    130,
    8218
  ],
  [
    131,
    402
  ],
  [
    132,
    8222
  ],
  [
    133,
    8230
  ],
  [
    134,
    8224
  ],
  [
    135,
    8225
  ],
  [
    136,
    710
  ],
  [
    137,
    8240
  ],
  [
    138,
    352
  ],
  [
    139,
    8249
  ],
  [
    140,
    338
  ],
  [
    142,
    381
  ],
  [
    145,
    8216
  ],
  [
    146,
    8217
  ],
  [
    147,
    8220
  ],
  [
    148,
    8221
  ],
  [
    149,
    8226
  ],
  [
    150,
    8211
  ],
  [
    151,
    8212
  ],
  [
    152,
    732
  ],
  [
    153,
    8482
  ],
  [
    154,
    353
  ],
  [
    155,
    8250
  ],
  [
    156,
    339
  ],
  [
    158,
    382
  ],
  [
    159,
    376
  ]
]);
var fromCodePoint = (
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition, n/no-unsupported-features/es-builtins
  (_a = String.fromCodePoint) !== null && _a !== void 0 ? _a : (codePoint) => {
    let output = "";
    if (codePoint > 65535) {
      codePoint -= 65536;
      output += String.fromCharCode(codePoint >>> 10 & 1023 | 55296);
      codePoint = 56320 | codePoint & 1023;
    }
    output += String.fromCharCode(codePoint);
    return output;
  }
);
function replaceCodePoint(codePoint) {
  var _a2;
  if (codePoint >= 55296 && codePoint <= 57343 || codePoint > 1114111) {
    return 65533;
  }
  return (_a2 = decodeMap.get(codePoint)) !== null && _a2 !== void 0 ? _a2 : codePoint;
}
function decodeBase642(input) {
  const binary = (
    // eslint-disable-next-line n/no-unsupported-features/node-builtins
    typeof atob === "function" ? (
      // eslint-disable-next-line n/no-unsupported-features/node-builtins
      atob(input)
    ) : (
      // eslint-disable-next-line n/no-unsupported-features/node-builtins
      typeof Buffer.from === "function" ? Buffer.from(input, "base64").toString("binary") : new Buffer(input, "base64").toString("binary")
    )
  );
  const evenLength = binary.length & -2;
  const out = new Uint16Array(evenLength / 2);
  for (let index = 0, outIndex = 0; index < evenLength; index += 2) {
    const lo = binary.charCodeAt(index);
    const hi = binary.charCodeAt(index + 1);
    out[outIndex++] = lo | hi << 8;
  }
  return out;
}
var htmlDecodeTree = /* @__PURE__ */ decodeBase642("QR08ALkAAgH6AYsDNQR2BO0EPgXZBQEGLAbdBxMISQrvCmQLfQurDKQNLw4fD4YPpA+6D/IPAAAAAAAAAAAAAAAAKhBMEY8TmxUWF2EYLBkxGuAa3RsJHDscWR8YIC8jSCSIJcMl6ie3Ku8rEC0CLjoupS7kLgAIRU1hYmNmZ2xtbm9wcnN0dVQAWgBeAGUAaQBzAHcAfgCBAIQAhwCSAJoAoACsALMAbABpAGcAO4DGAMZAUAA7gCYAJkBjAHUAdABlADuAwQDBQHIiZXZlAAJhAAFpeW0AcgByAGMAO4DCAMJAEGRyAADgNdgE3XIAYQB2AGUAO4DAAMBA8CFoYZFj4SFjcgBhZAAAoFMqAAFncIsAjgBvAG4ABGFmAADgNdg43fAlbHlGdW5jdGlvbgCgYSBpAG4AZwA7gMUAxUAAAWNzpACoAHIAAOA12Jzc6SFnbgCgVCJpAGwAZABlADuAwwDDQG0AbAA7gMQAxEAABGFjZWZvcnN1xQDYANoA7QDxAPYA+QD8AAABY3LJAM8AayNzbGFzaAAAoBYidgHTANUAAKDnKmUAZAAAoAYjeQARZIABY3J0AOAA5QDrAGEidXNlAACgNSLuI291bGxpcwCgLCFhAJJjcgAA4DXYBd1wAGYAAOA12Dnd5SF2ZdhiYwDyAOoAbSJwZXEAAKBOIgAHSE9hY2RlZmhpbG9yc3UXARoBHwE6AVIBVQFiAWQBZgGCAakB6QHtAfIBYwB5ACdkUABZADuAqQCpQIABY3B5ACUBKAE1AfUhdGUGYWmg0iJ0KGFsRGlmZmVyZW50aWFsRAAAoEUhbCJleXMAAKAtIQACYWVpb0EBRAFKAU0B8iFvbgxhZABpAGwAO4DHAMdAcgBjAAhhbiJpbnQAAKAwIm8AdAAKYQABZG5ZAV0BaSJsbGEAuGB0I2VyRG90ALdg8gA5AWkAp2NyImNsZQAAAkRNUFRwAXQBeQF9AW8AdAAAoJkiaSJudXMAAKCWIuwhdXMAoJUiaSJtZXMAAKCXIm8AAAFjc4cBlAFrKndpc2VDb250b3VySW50ZWdyYWwAAKAyImUjQ3VybHkAAAFEUZwBpAFvJXVibGVRdW90ZQAAoB0gdSJvdGUAAKAZIAACbG5wdbABtgHNAdgBbwBuAGWgNyIAoHQqgAFnaXQAvAHBAcUB8iJ1ZW50AKBhIm4AdAAAoC8i7yV1ckludGVncmFsAKAuIgABZnLRAdMBAKACIe8iZHVjdACgECJuLnRlckNsb2Nrd2lzZUNvbnRvdXJJbnRlZ3JhbAAAoDMi7yFzcwCgLypjAHIAAOA12J7ccABDoNMiYQBwAACgTSKABURKU1phY2VmaW9zAAsCEgIVAhgCGwIsAjQCOQI9AnMCfwNvoEUh9CJyYWhkAKARKWMAeQACZGMAeQAFZGMAeQAPZIABZ3JzACECJQIoAuchZXIAoCEgcgAAoKEhaAB2AACg5CoAAWF5MAIzAvIhb24OYRRkbAB0oAciYQCUY3IAAOA12AfdAAFhZkECawIAAWNtRQJnAvIjaXRpY2FsAAJBREdUUAJUAl8CYwJjInV0ZQC0YG8AdAFZAloC2WJiJGxlQWN1dGUA3WJyImF2ZQBgYGkibGRlANxi7yFuZACgxCJmJWVyZW50aWFsRAAAoEYhcAR9AgAAAAAAAIECjgIAABoDZgAA4DXYO91EoagAhQKJAm8AdAAAoNwgcSJ1YWwAAKBQIuIhbGUAA0NETFJVVpkCqAK1Au8C/wIRA28AbgB0AG8AdQByAEkAbgB0AGUAZwByAGEA7ADEAW8AdAKvAgAAAACwAqhgbiNBcnJvdwAAoNMhAAFlb7kC0AJmAHQAgAFBUlQAwQLGAs0CciJyb3cAAKDQIekkZ2h0QXJyb3cAoNQhZQDlACsCbgBnAAABTFLWAugC5SFmdAABQVLcAuECciJyb3cAAKD4J+kkZ2h0QXJyb3cAoPon6SRnaHRBcnJvdwCg+SdpImdodAAAAUFU9gL7AnIicm93AACg0iFlAGUAAKCoInAAQQIGAwAAAAALA3Iicm93AACg0SFvJHduQXJyb3cAAKDVIWUlcnRpY2FsQmFyAACgJSJuAAADQUJMUlRhJAM2AzoDWgNxA3oDciJyb3cAAKGTIUJVLAMwA2EAcgAAoBMpcCNBcnJvdwAAoPUhciJldmUAEWPlIWZ00gJDAwAASwMAAFIDaSVnaHRWZWN0b3IAAKBQKWUkZVZlY3RvcgAAoF4p5SJjdG9yQqC9IWEAcgAAoFYpaSJnaHQA1AFiAwAAaQNlJGVWZWN0b3IAAKBfKeUiY3RvckKgwSFhAHIAAKBXKWUAZQBBoKQiciJyb3cAAKCnIXIAcgBvAPcAtAIAAWN0gwOHA3IAAOA12J/c8iFvaxBhAAhOVGFjZGZnbG1vcHFzdHV4owOlA6kDsAO/A8IDxgPNA9ID8gP9AwEEFAQeBCAEJQRHAEphSAA7gNAA0EBjAHUAdABlADuAyQDJQIABYWl5ALYDuQO+A/Ihb24aYXIAYwA7gMoAykAtZG8AdAAWYXIAAOA12AjdcgBhAHYAZQA7gMgAyEDlIm1lbnQAoAgiAAFhcNYD2QNjAHIAEmF0AHkAUwLhAwAAAADpA20lYWxsU3F1YXJlAACg+yVlJ3J5U21hbGxTcXVhcmUAAKCrJQABZ3D2A/kDbwBuABhhZgAA4DXYPN3zImlsb26VY3UAAAFhaQYEDgRsAFSgdSppImxkZQAAoEIi7CNpYnJpdW0AoMwhAAFjaRgEGwRyAACgMCFtAACgcyphAJdjbQBsADuAywDLQAABaXApBC0E8yF0cwCgAyLvJG5lbnRpYWxFAKBHIYACY2Zpb3MAPQQ/BEMEXQRyBHkAJGRyAADgNdgJ3WwibGVkAFMCTAQAAAAAVARtJWFsbFNxdWFyZQAAoPwlZSdyeVNtYWxsU3F1YXJlAACgqiVwA2UEAABpBAAAAABtBGYAAOA12D3dwSFsbACgACLyI2llcnRyZgCgMSFjAPIAcQQABkpUYWJjZGZnb3JzdIgEiwSOBJMElwSkBKcEqwStBLIE5QTqBGMAeQADZDuAPgA+QO0hbWFkoJMD3GNyImV2ZQAeYYABZWl5AJ0EoASjBOQhaWwiYXIAYwAcYRNkbwB0ACBhcgAA4DXYCt0AoNkicABmAADgNdg+3eUiYXRlcgADRUZHTFNUvwTIBM8E1QTZBOAEcSJ1YWwATKBlIuUhc3MAoNsidSRsbEVxdWFsAACgZyJyI2VhdGVyAACgoirlIXNzAKB3IuwkYW50RXF1YWwAoH4qaSJsZGUAAKBzImMAcgAA4DXYotwAoGsiAARBYWNmaW9zdfkE/QQFBQgFCwUTBSIFKwVSIkRjeQAqZAABY3QBBQQFZQBrAMdiXmDpIXJjJGFyAACgDCFsJWJlcnRTcGFjZQAAoAsh8AEYBQAAGwVmAACgDSHpJXpvbnRhbExpbmUAoAAlAAFjdCYFKAXyABIF8iFvayZhbQBwAEQBMQU5BW8AdwBuAEgAdQBtAPAAAAFxInVhbAAAoE8iAAdFSk9hY2RmZ21ub3N0dVMFVgVZBVwFYwVtBXAFcwV6BZAFtgXFBckFzQVjAHkAFWTsIWlnMmFjAHkAAWRjAHUAdABlADuAzQDNQAABaXlnBWwFcgBjADuAzgDOQBhkbwB0ADBhcgAAoBEhcgBhAHYAZQA7gMwAzEAAoREhYXB/BYsFAAFjZ4MFhQVyACphaSNuYXJ5SQAAoEghbABpAGUA8wD6AvQBlQUAAKUFZaAsIgABZ3KaBZ4F8iFhbACgKyLzI2VjdGlvbgCgwiJpI3NpYmxlAAABQ1SsBbEFbyJtbWEAAKBjIGkibWVzAACgYiCAAWdwdAC8Bb8FwwVvAG4ALmFmAADgNdhA3WEAmWNjAHIAAKAQIWkibGRlAChh6wHSBQAA1QVjAHkABmRsADuAzwDPQIACY2Zvc3UA4QXpBe0F8gX9BQABaXnlBegFcgBjADRhGWRyAADgNdgN3XAAZgAA4DXYQd3jAfcFAAD7BXIAAOA12KXc8iFjeQhk6yFjeQRkgANISmFjZm9zAAwGDwYSBhUGHQYhBiYGYwB5ACVkYwB5AAxk8CFwYZpjAAFleRkGHAbkIWlsNmEaZHIAAOA12A7dcABmAADgNdhC3WMAcgAA4DXYptyABUpUYWNlZmxtb3N0AD0GQAZDBl4GawZkB2gHcAd0B80H2gdjAHkACWQ7gDwAPECAAmNtbnByAEwGTwZSBlUGWwb1IXRlOWHiIWRhm2NnAACg6ifsI2FjZXRyZgCgEiFyAACgniGAAWFleQBkBmcGagbyIW9uPWHkIWlsO2EbZAABZnNvBjQHdAAABUFDREZSVFVWYXKABp4GpAbGBssG3AYDByEHwQIqBwABbnKEBowGZyVsZUJyYWNrZXQAAKDoJ/Ihb3cAoZAhQlKTBpcGYQByAACg5CHpJGdodEFycm93AKDGIWUjaWxpbmcAAKAII28A9QGqBgAAsgZiJWxlQnJhY2tldAAAoOYnbgDUAbcGAAC+BmUkZVZlY3RvcgAAoGEp5SJjdG9yQqDDIWEAcgAAoFkpbCJvb3IAAKAKI2kiZ2h0AAABQVbSBtcGciJyb3cAAKCUIeUiY3RvcgCgTikAAWVy4AbwBmUAAKGjIkFW5gbrBnIicm93AACgpCHlImN0b3IAoFopaSNhbmdsZQBCorIi+wYAAAAA/wZhAHIAAKDPKXEidWFsAACgtCJwAIABRFRWAAoHEQcYB+8kd25WZWN0b3IAoFEpZSRlVmVjdG9yAACgYCnlImN0b3JCoL8hYQByAACgWCnlImN0b3JCoLwhYQByAACgUilpAGcAaAB0AGEAcgByAG8A9wDMAnMAAANFRkdMU1Q/B0cHTgdUB1gHXwfxJXVhbEdyZWF0ZXIAoNoidSRsbEVxdWFsAACgZiJyI2VhdGVyAACgdiLlIXNzAKChKuwkYW50RXF1YWwAoH0qaSJsZGUAAKByInIAAOA12A/dZaDYIuYjdGFycm93AKDaIWkiZG90AD9hgAFucHcAege1B7kHZwAAAkxSbHKCB5QHmwerB+UhZnQAAUFSiAeNB3Iicm93AACg9SfpJGdodEFycm93AKD3J+kkZ2h0QXJyb3cAoPYn5SFmdAABYXLcAqEHaQBnAGgAdABhAHIAcgBvAPcA5wJpAGcAaAB0AGEAcgByAG8A9wDuAmYAAOA12EPdZQByAAABTFK/B8YHZSRmdEFycm93AACgmSHpJGdodEFycm93AKCYIYABY2h0ANMH1QfXB/IAWgYAoLAh8iFva0FhAKBqIgAEYWNlZmlvc3XpB+wH7gf/BwMICQgOCBEIcAAAoAUpeQAcZAABZGzyB/kHaSR1bVNwYWNlAACgXyBsI2ludHJmAACgMyFyAADgNdgQ3e4jdXNQbHVzAKATInAAZgAA4DXYRN1jAPIA/gecY4AESmFjZWZvc3R1ACEIJAgoCDUIgQiFCDsKQApHCmMAeQAKZGMidXRlAENhgAFhZXkALggxCDQI8iFvbkdh5CFpbEVhHWSAAWdzdwA7CGEIfQjhInRpdmWAAU1UVgBECEwIWQhlJWRpdW1TcGFjZQAAoAsgaABpAAABY25SCFMIawBTAHAAYQBjAOUASwhlAHIAeQBUAGgAaQDuAFQI9CFlZAABR0xnCHUIcgBlAGEAdABlAHIARwByAGUAYQB0AGUA8gDrBGUAcwBzAEwAZQBzAPMA2wdMImluZQAKYHIAAOA12BHdAAJCbnB0jAiRCJkInAhyImVhawAAoGAgwiZyZWFraW5nU3BhY2WgYGYAAKAVIUOq7CqzCMIIzQgAAOcIGwkAAAAAAAAtCQAAbwkAAIcJAACdCcAJGQoAADQKAAFvdbYIvAjuI2dydWVudACgYiJwIkNhcAAAoG0ibyh1YmxlVmVydGljYWxCYXIAAKAmIoABbHF4ANII1wjhCOUibWVudACgCSL1IWFsVKBgImkibGRlAADgQiI4A2kic3RzAACgBCJyI2VhdGVyAACjbyJFRkdMU1T1CPoIAgkJCQ0JFQlxInVhbAAAoHEidSRsbEVxdWFsAADgZyI4A3IjZWF0ZXIAAOBrIjgD5SFzcwCgeSLsJGFudEVxdWFsAOB+KjgDaSJsZGUAAKB1IvUhbXBEASAJJwnvI3duSHVtcADgTiI4A3EidWFsAADgTyI4A2UAAAFmczEJRgn0JFRyaWFuZ2xlQqLqIj0JAAAAAEIJYQByAADgzyk4A3EidWFsAACg7CJzAICibiJFR0xTVABRCVYJXAlhCWkJcSJ1YWwAAKBwInIjZWF0ZXIAAKB4IuUhc3MA4GoiOAPsJGFudEVxdWFsAOB9KjgDaSJsZGUAAKB0IuUic3RlZAABR0x1CX8J8iZlYXRlckdyZWF0ZXIA4KIqOAPlI3NzTGVzcwDgoSo4A/IjZWNlZGVzAKGAIkVTjwmVCXEidWFsAADgryo4A+wkYW50RXF1YWwAoOAiAAFlaaAJqQl2JmVyc2VFbGVtZW50AACgDCLnJWh0VHJpYW5nbGVCousitgkAAAAAuwlhAHIAAODQKTgDcSJ1YWwAAKDtIgABcXXDCeAJdSNhcmVTdQAAAWJwywnVCfMhZXRF4I8iOANxInVhbAAAoOIi5SJyc2V0ReCQIjgDcSJ1YWwAAKDjIoABYmNwAOYJ8AkNCvMhZXRF4IIi0iBxInVhbAAAoIgi4yJlZWRzgKGBIkVTVAD6CQAKBwpxInVhbAAA4LAqOAPsJGFudEVxdWFsAKDhImkibGRlAADgfyI4A+UicnNldEXggyLSIHEidWFsAACgiSJpImxkZQCAoUEiRUZUACIKJwouCnEidWFsAACgRCJ1JGxsRXF1YWwAAKBHImkibGRlAACgSSJlJXJ0aWNhbEJhcgAAoCQiYwByAADgNdip3GkAbABkAGUAO4DRANFAnWMAB0VhY2RmZ21vcHJzdHV2XgphCmgKcgp2CnoKgQqRCpYKqwqtCrsKyArNCuwhaWdSYWMAdQB0AGUAO4DTANNAAAFpeWwKcQpyAGMAO4DUANRAHmRiImxhYwBQYXIAAOA12BLdcgBhAHYAZQA7gNIA0kCAAWFlaQCHCooKjQpjAHIATGFnAGEAqWNjInJvbgCfY3AAZgAA4DXYRt3lI25DdXJseQABRFGeCqYKbyV1YmxlUXVvdGUAAKAcIHUib3RlAACgGCAAoFQqAAFjbLEKtQpyAADgNdiq3GEAcwBoADuA2ADYQGkAbAHACsUKZABlADuA1QDVQGUAcwAAoDcqbQBsADuA1gDWQGUAcgAAAUJQ0wrmCgABYXLXCtoKcgAAoD4gYQBjAAABZWvgCuIKAKDeI2UAdAAAoLQjYSVyZW50aGVzaXMAAKDcI4AEYWNmaGlsb3JzAP0KAwsFCwkLCwsMCxELIwtaC3IjdGlhbEQAAKACInkAH2RyAADgNdgT3WkApmOgY/Ujc01pbnVzsWAAAWlwFQsgC24AYwBhAHIAZQBwAGwAYQBuAOUACgVmAACgGSGAobsqZWlvACoLRQtJC+MiZWRlc4CheiJFU1QANAs5C0ALcSJ1YWwAAKCvKuwkYW50RXF1YWwAoHwiaSJsZGUAAKB+Im0AZQAAoDMgAAFkcE0LUQv1IWN0AKAPIm8jcnRpb24AYaA3ImwAAKAdIgABY2leC2ILcgAA4DXYq9yoYwACVWZvc2oLbwtzC3cLTwBUADuAIgAiQHIAAOA12BTdcABmAACgGiFjAHIAAOA12KzcAAZCRWFjZWZoaW9yc3WPC5MLlwupC7YL2AvbC90LhQyTDJoMowzhIXJyAKAQKUcAO4CuAK5AgAFjbnIAnQugC6ML9SF0ZVRhZwAAoOsncgB0oKAhbAAAoBYpgAFhZXkArwuyC7UL8iFvblhh5CFpbFZhIGR2oBwhZSJyc2UAAAFFVb8LzwsAAWxxwwvIC+UibWVudACgCyL1JGlsaWJyaXVtAKDLIXAmRXF1aWxpYnJpdW0AAKBvKXIAAKAcIW8AoWPnIWh0AARBQ0RGVFVWYewLCgwQDDIMNwxeDHwM9gIAAW5y8Av4C2clbGVCcmFja2V0AACg6SfyIW93AKGSIUJM/wsDDGEAcgAAoOUhZSRmdEFycm93AACgxCFlI2lsaW5nAACgCSNvAPUBFgwAAB4MYiVsZUJyYWNrZXQAAKDnJ24A1AEjDAAAKgxlJGVWZWN0b3IAAKBdKeUiY3RvckKgwiFhAHIAAKBVKWwib29yAACgCyMAAWVyOwxLDGUAAKGiIkFWQQxGDHIicm93AACgpiHlImN0b3IAoFspaSNhbmdsZQBCorMiVgwAAAAAWgxhAHIAAKDQKXEidWFsAACgtSJwAIABRFRWAGUMbAxzDO8kd25WZWN0b3IAoE8pZSRlVmVjdG9yAACgXCnlImN0b3JCoL4hYQByAACgVCnlImN0b3JCoMAhYQByAACgUykAAXB1iQyMDGYAAKAdIe4kZEltcGxpZXMAoHAp6SRnaHRhcnJvdwCg2yEAAWNongyhDHIAAKAbIQCgsSHsJGVEZWxheWVkAKD0KYAGSE9hY2ZoaW1vcXN0dQC/DMgMzAzQDOIM5gwKDQ0NFA0ZDU8NVA1YDQABQ2PDDMYMyCFjeSlkeQAoZEYiVGN5ACxkYyJ1dGUAWmEAorwqYWVpedgM2wzeDOEM8iFvbmBh5CFpbF5hcgBjAFxhIWRyAADgNdgW3e8hcnQAAkRMUlXvDPYM/QwEDW8kd25BcnJvdwAAoJMhZSRmdEFycm93AACgkCHpJGdodEFycm93AKCSIXAjQXJyb3cAAKCRIechbWGjY+EkbGxDaXJjbGUAoBgicABmAADgNdhK3XICHw0AAAAAIg10AACgGiLhIXJlgKGhJUlTVQAqDTINSg3uJXRlcnNlY3Rpb24AoJMidQAAAWJwNw1ADfMhZXRFoI8icSJ1YWwAAKCRIuUicnNldEWgkCJxInVhbAAAoJIibiJpb24AAKCUImMAcgAA4DXYrtxhAHIAAKDGIgACYmNtcF8Nag2ODZANc6DQImUAdABFoNAicSJ1YWwAAKCGIgABY2huDYkNZSJlZHMAgKF7IkVTVAB4DX0NhA1xInVhbAAAoLAq7CRhbnRFcXVhbACgfSJpImxkZQAAoH8iVABoAGEA9ADHCwCgESIAodEiZXOVDZ8NciJzZXQARaCDInEidWFsAACghyJlAHQAAKDRIoAFSFJTYWNmaGlvcnMAtQ27Db8NyA3ODdsN3w3+DRgOHQ4jDk8AUgBOADuA3gDeQMEhREUAoCIhAAFIY8MNxg1jAHkAC2R5ACZkAAFidcwNzQ0JYKRjgAFhZXkA1A3XDdoN8iFvbmRh5CFpbGJhImRyAADgNdgX3QABZWnjDe4N8gHoDQAA7Q3lImZvcmUAoDQiYQCYYwABY27yDfkNayNTcGFjZQAA4F8gCiDTInBhY2UAoAkg7CFkZYChPCJFRlQABw4MDhMOcSJ1YWwAAKBDInUkbGxFcXVhbAAAoEUiaSJsZGUAAKBIInAAZgAA4DXYS93pI3BsZURvdACg2yAAAWN0Jw4rDnIAAOA12K/c8iFva2Zh4QpFDlYOYA5qDgAAbg5yDgAAAAAAAAAAAAB5DnwOqA6zDgAADg8RDxYPGg8AAWNySA5ODnUAdABlADuA2gDaQHIAb6CfIeMhaXIAoEkpcgDjAVsOAABdDnkADmR2AGUAbGEAAWl5Yw5oDnIAYwA7gNsA20AjZGIibGFjAHBhcgAA4DXYGN1yAGEAdgBlADuA2QDZQOEhY3JqYQABZGl/Dp8OZQByAAABQlCFDpcOAAFhcokOiw5yAF9gYQBjAAABZWuRDpMOAKDfI2UAdAAAoLUjYSVyZW50aGVzaXMAAKDdI28AbgBQoMMi7CF1cwCgjiIAAWdwqw6uDm8AbgByYWYAAOA12EzdAARBREVUYWRwc78O0g7ZDuEOBQPqDvMOBw9yInJvdwDCoZEhyA4AAMwOYQByAACgEilvJHduQXJyb3cAAKDFIW8kd25BcnJvdwAAoJUhcSV1aWxpYnJpdW0AAKBuKWUAZQBBoKUiciJyb3cAAKClIW8AdwBuAGEAcgByAG8A9wAQA2UAcgAAAUxS+Q4AD2UkZnRBcnJvdwAAoJYh6SRnaHRBcnJvdwCglyFpAGyg0gNvAG4ApWPpIW5nbmFjAHIAAOA12LDcaSJsZGUAaGFtAGwAO4DcANxAgAREYmNkZWZvc3YALQ8xDzUPNw89D3IPdg97D4AP4SFzaACgqyJhAHIAAKDrKnkAEmThIXNobKCpIgCg5ioAAWVyQQ9DDwCgwSKAAWJ0eQBJD00Paw9hAHIAAKAWIGmgFiDjIWFsAAJCTFNUWA9cD18PZg9hAHIAAKAjIukhbmV8YGUkcGFyYXRvcgAAoFgnaSJsZGUAAKBAItQkaGluU3BhY2UAoAogcgAA4DXYGd1wAGYAAOA12E3dYwByAADgNdix3GQiYXNoAACgqiKAAmNlZm9zAI4PkQ+VD5kPng/pIXJjdGHkIWdlAKDAInIAAOA12BrdcABmAADgNdhO3WMAcgAA4DXYstwAAmZpb3OqD64Prw+0D3IAAOA12BvdnmNwAGYAAOA12E/dYwByAADgNdiz3IAEQUlVYWNmb3N1AMgPyw/OD9EP2A/gD+QP6Q/uD2MAeQAvZGMAeQAHZGMAeQAuZGMAdQB0AGUAO4DdAN1AAAFpedwP3w9yAGMAdmErZHIAAOA12BzdcABmAADgNdhQ3WMAcgAA4DXYtNxtAGwAeGEABEhhY2RlZm9z/g8BEAUQDRAQEB0QIBAkEGMAeQAWZGMidXRlAHlhAAFheQkQDBDyIW9ufWEXZG8AdAB7YfIBFRAAABwQbwBXAGkAZAB0AOgAVAhhAJZjcgAAoCghcABmAACgJCFjAHIAAOA12LXc4QtCEEkQTRAAAGcQbRByEAAAAAAAAAAAeRCKEJcQ8hD9EAAAGxEhETIROREAAD4RYwB1AHQAZQA7gOEA4UByImV2ZQADYYCiPiJFZGl1eQBWEFkQWxBgEGUQAOA+IjMDAKA/InIAYwA7gOIA4kB0AGUAO4C0ALRAMGRsAGkAZwA7gOYA5kByoGEgAOA12B7dcgBhAHYAZQA7gOAA4EAAAWVwfBCGEAABZnCAEIQQ8yF5bQCgNSHoAIMQaABhALFjAAFhcI0QWwAAAWNskRCTEHIAAWFnAACgPypkApwQAAAAALEQAKInImFkc3ajEKcQqRCuEG4AZAAAoFUqAKBcKmwib3BlAACgWCoAoFoqAKMgImVsbXJzersQvRDAEN0Q5RDtEACgpCllAACgICJzAGQAYaAhImEEzhDQENIQ1BDWENgQ2hDcEACgqCkAoKkpAKCqKQCgqykAoKwpAKCtKQCgrikAoK8pdAB2oB8iYgBkoL4iAKCdKQABcHTpEOwQaAAAoCIixWDhIXJyAKB8IwABZ3D1EPgQbwBuAAVhZgAA4DXYUt0Ao0giRWFlaW9wBxEJEQ0RDxESERQRAKBwKuMhaXIAoG8qAKBKImQAAKBLInMAJ2DyIW94ZaBIIvEADhFpAG4AZwA7gOUA5UCAAWN0eQAmESoRKxFyAADgNdi23CpgbQBwAGWgSCLxAPgBaQBsAGQAZQA7gOMA40BtAGwAO4DkAORAAAFjaUERRxFvAG4AaQBuAPQA6AFuAHQAAKARKgAITmFiY2RlZmlrbG5vcHJzdWQRaBGXEZ8RpxGrEdIR1hErEjASexKKEn0RThNbE3oTbwB0AACg7SoAAWNybBGJEWsAAAJjZXBzdBF4EX0RghHvIW5nAKBMInAjc2lsb24A9mNyImltZQAAoDUgaQBtAGWgPSJxAACgzSJ2AY0RkRFlAGUAAKC9ImUAZABnoAUjZQAAoAUjcgBrAHSgtSPiIXJrAKC2IwABb3mjEaYRbgDnAHcRMWTxIXVvAKAeIIACY21wcnQAtBG5Eb4RwRHFEeEhdXPloDUi5ABwInR5dgAAoLApcwDpAH0RbgBvAPUA6gCAAWFodwDLEcwRzhGyYwCgNiHlIWVuAKBsInIAAOA12B/dZwCAA2Nvc3R1dncA4xHyEQUSEhIhEiYSKRKAAWFpdQDpEesR7xHwAKMFcgBjAACg7yVwAACgwyKAAWRwdAD4EfwRABJvAHQAAKAAKuwhdXMAoAEqaSJtZXMAAKACKnECCxIAAAAADxLjIXVwAKAGKmEAcgAAoAUm8iNpYW5nbGUAAWR1GhIeEu8hd24AoL0lcAAAoLMlcCJsdXMAAKAEKmUA5QBCD+UAkg9hInJvdwAAoA0pgAFha28ANhJoEncSAAFjbjoSZRJrAIABbHN0AEESRxJNEm8jemVuZ2UAAKDrKXEAdQBhAHIA5QBcBPIjaWFuZ2xlgKG0JWRscgBYElwSYBLvIXduAKC+JeUhZnQAoMIlaSJnaHQAAKC4JWsAAKAjJLEBbRIAAHUSsgFxEgAAcxIAoJIlAKCRJTQAAKCTJWMAawAAoIglAAFlb38ShxJx4D0A5SD1IWl2AOBhIuUgdAAAoBAjAAJwdHd4kRKVEpsSnxJmAADgNdhT3XSgpSJvAG0AAKClIvQhaWUAoMgiAAZESFVWYmRobXB0dXayEsES0RLgEvcS+xIKExoTHxMjEygTNxMAAkxSbHK5ErsSvRK/EgCgVyUAoFQlAKBWJQCgUyUAolAlRFVkdckSyxLNEs8SAKBmJQCgaSUAoGQlAKBnJQACTFJsctgS2hLcEt4SAKBdJQCgWiUAoFwlAKBZJQCjUSVITFJobHLrEu0S7xLxEvMS9RIAoGwlAKBjJQCgYCUAoGslAKBiJQCgXyVvAHgAAKDJKQACTFJscgITBBMGEwgTAKBVJQCgUiUAoBAlAKAMJQCiACVEVWR1EhMUExYTGBMAoGUlAKBoJQCgLCUAoDQlaSJudXMAAKCfIuwhdXMAoJ4iaSJtZXMAAKCgIgACTFJsci8TMRMzEzUTAKBbJQCgWCUAoBglAKAUJQCjAiVITFJobHJCE0QTRhNIE0oTTBMAoGolAKBhJQCgXiUAoDwlAKAkJQCgHCUAAWV2UhNVE3YA5QD5AGIAYQByADuApgCmQAACY2Vpb2ITZhNqE24TcgAA4DXYt9xtAGkAAKBPIG0A5aA9IogRbAAAoVwAYmh0E3YTAKDFKfMhdWIAoMgnbAF+E4QTbABloCIgdAAAoCIgcAAAoU4iRWWJE4sTAKCuKvGgTyI8BeEMqRMAAN8TABQDFB8UAAAjFDQUAAAAAIUUAAAAAI0UAAAAANcU4xT3FPsUAACIFQAAlhWAAWNwcgCuE7ET1RP1IXRlB2GAoikiYWJjZHMAuxO/E8QTzhPSE24AZAAAoEQqciJjdXAAAKBJKgABYXXIE8sTcAAAoEsqcAAAoEcqbwB0AACgQCoA4CkiAP4AAWVv2RPcE3QAAKBBIO4ABAUAAmFlaXXlE+8T9RP4E/AB6hMAAO0TcwAAoE0qbwBuAA1hZABpAGwAO4DnAOdAcgBjAAlhcABzAHOgTCptAACgUCpvAHQAC2GAAWRtbgAIFA0UEhRpAGwAO4C4ALhAcCJ0eXYAAKCyKXQAAIGiADtlGBQZFKJAcgBkAG8A9ABiAXIAAOA12CDdgAFjZWkAKBQqFDIUeQBHZGMAawBtoBMn4SFyawCgEyfHY3IAAKPLJUVjZWZtcz8UQRRHFHcUfBSAFACgwykAocYCZWxGFEkUcQAAoFciZQBhAlAUAAAAAGAUciJyb3cAAAFsclYUWhTlIWZ0AKC6IWkiZ2h0AACguyGAAlJTYWNkAGgUaRRrFG8UcxSuYACgyCRzAHQAAKCbIukhcmMAoJoi4SFzaACgnSJuImludAAAoBAqaQBkAACg7yrjIWlyAKDCKfUhYnN1oGMmaQB0AACgYybsApMUmhS2FAAAwxRvAG4AZaA6APGgVCKrAG0CnxQAAAAAoxRhAHSgLABAYAChASJmbKcUqRTuABMNZQAAAW14rhSyFOUhbnQAoAEiZQDzANIB5wG6FAAAwBRkoEUibwB0AACgbSpuAPQAzAGAAWZyeQDIFMsUzhQA4DXYVN1vAOQA1wEAgakAO3MeAdMUcgAAoBchAAFhb9oU3hRyAHIAAKC1IXMAcwAAoBcnAAFjdeYU6hRyAADgNdi43AABYnDuFPIUZaDPKgCg0SploNAqAKDSKuQhb3QAoO8igANkZWxwcnZ3AAYVEBUbFSEVRBVlFYQV4SFycgABbHIMFQ4VAKA4KQCgNSlwAhYVAAAAABkVcgAAoN4iYwAAoN8i4SFycnCgtiEAoD0pgKIqImJjZG9zACsVMBU6FT4VQRVyImNhcAAAoEgqAAFhdTQVNxVwAACgRipwAACgSipvAHQAAKCNInIAAKBFKgDgKiIA/gACYWxydksVURVuFXMVcgByAG2gtyEAoDwpeQCAAWV2dwBYFWUVaRVxAHACXxUAAAAAYxVyAGUA4wAXFXUA4wAZFWUAZQAAoM4iZSJkZ2UAAKDPImUAbgA7gKQApEBlI2Fycm93AAABbHJ7FX8V5SFmdACgtiFpImdodAAAoLchZQDkAG0VAAFjaYsVkRVvAG4AaQBuAPQAkwFuAHQAAKAxImwiY3R5AACgLSOACUFIYWJjZGVmaGlqbG9yc3R1d3oAuBW7Fb8V1RXgFegV+RUKFhUWHxZUFlcWZRbFFtsW7xb7FgUXChdyAPIAtAJhAHIAAKBlKQACZ2xyc8YVyhXOFdAV5yFlcgCgICDlIXRoAKA4IfIA9QxoAHagECAAoKMiawHZFd4VYSJyb3cAAKAPKWEA4wBfAgABYXnkFecV8iFvbg9hNGQAoUYhYW/tFfQVAAFnciEC8RVyAACgyiF0InNlcQAAoHcqgAFnbG0A/xUCFgUWO4CwALBAdABhALRjcCJ0eXYAAKCxKQABaXIOFhIW8yFodACgfykA4DXYId1hAHIAAAFschsWHRYAoMMhAKDCIYACYWVnc3YAKBauAjYWOhY+Fm0AAKHEIm9zLhY0Fm4AZABzoMQi9SFpdACgZiZhIm1tYQDdY2kAbgAAoPIiAKH3AGlvQxZRFmQAZQAAgfcAO29KFksW90BuI3RpbWVzAACgxyJuAPgAUBZjAHkAUmRjAG8CXhYAAAAAYhZyAG4AAKAeI28AcAAAoA0jgAJscHR1dwBuFnEWdRaSFp4W7CFhciRgZgAA4DXYVd0AotkCZW1wc30WhBaJFo0WcQBkoFAibwB0AACgUSJpIm51cwAAoDgi7CF1cwCgFCLxInVhcmUAoKEiYgBsAGUAYgBhAHIAdwBlAGQAZwDlANcAbgCAAWFkaAClFqoWtBZyAHIAbwD3APUMbwB3AG4AYQByAHIAbwB3APMA8xVhI3Jwb29uAAABbHK8FsAWZQBmAPQAHBZpAGcAaAD0AB4WYgHJFs8WawBhAHIAbwD3AJILbwLUFgAAAADYFnIAbgAAoB8jbwBwAACgDCOAAWNvdADhFukW7BYAAXJ55RboFgDgNdi53FVkbAAAoPYp8iFvaxFhAAFkcvMW9xZvAHQAAKDxImkA5qC/JVsSAAFhaP8WAhdyAPIANQNhAPIA1wvhIm5nbGUAoKYpAAFjaQ4XEBd5AF9k5yJyYXJyAKD/JwAJRGFjZGVmZ2xtbm9wcXJzdHV4MRc4F0YXWxcyBF4XaRd5F40XrBe0F78X2RcVGCEYLRg1GEAYAAFEbzUXgRZvAPQA+BUAAWNzPBdCF3UAdABlADuA6QDpQPQhZXIAoG4qAAJhaW95TRdQF1YXWhfyIW9uG2FyAGOgViI7gOoA6kDsIW9uAKBVIk1kbwB0ABdhAAFEcmIXZhdvAHQAAKBSIgDgNdgi3XKhmipuF3QXYQB2AGUAO4DoAOhAZKCWKm8AdAAAoJgqgKGZKmlscwCAF4UXhxfuInRlcnMAoOcjAKATIWSglSpvAHQAAKCXKoABYXBzAJMXlheiF2MAcgATYXQAeQBzogUinxcAAAAAoRdlAHQAAKAFInAAMaADIDMBqRerFwCgBCAAoAUgAAFnc7AXsRdLYXAAAKACIAABZ3C4F7sXbwBuABlhZgAA4DXYVt2AAWFscwDFF8sXzxdyAHOg1SJsAACg4yl1AHMAAKBxKmkAAKG1A2x21RfYF28AbgC1Y/VjAAJjc3V24BfoF/0XEBgAAWlv5BdWF3IAYwAAoFYiaQLuFwAAAADwF+0ADQThIW50AAFnbPUX+Rd0AHIAAKCWKuUhc3MAoJUqgAFhZWkAAxgGGAoYbABzAD1gcwB0AACgXyJ2AESgYSJEAACgeCrwImFyc2wAoOUpAAFEYRkYHRhvAHQAAKBTInIAcgAAoHEpgAFjZGkAJxgqGO0XcgAAoC8hbwD0AIwCAAFhaDEYMhi3YzuA8ADwQAABbXI5GD0YbAA7gOsA60BvAACgrCCAAWNpcABGGEgYSxhsACFgcwD0ACwEAAFlb08YVxhjAHQAYQB0AGkAbwDuABoEbgBlAG4AdABpAGEAbADlADME4Ql1GAAAgRgAAIMYiBgAAAAAoRilGAAAqhgAALsYvhjRGAAA1xgnGWwAbABpAG4AZwBkAG8AdABzAGUA8QBlF3kARGRtImFsZQAAoEAmgAFpbHIAjRiRGJ0Y7CFpZwCgA/tpApcYAAAAAJoYZwAAoAD7aQBnAACgBPsA4DXYI93sIWlnAKAB++whaWcA4GYAagCAAWFsdACvGLIYthh0AACgbSZpAGcAAKAC+24AcwAAoLElbwBmAJJh8AHCGAAAxhhmAADgNdhX3QABYWvJGMwYbADsAGsEdqDUIgCg2SphI3J0aW50AACgDSoAAWFv2hgiGQABY3PeGB8ZsQPnGP0YBRkSGRUZAAAdGbID7xjyGPQY9xj5GAAA+xg7gL0AvUAAoFMhO4C8ALxAAKBVIQCgWSEAoFshswEBGQAAAxkAoFQhAKBWIbQCCxkOGQAAAAAQGTuAvgC+QACgVyEAoFwhNQAAoFghtgEZGQAAGxkAoFohAKBdITgAAKBeIWwAAKBEIHcAbgAAoCIjYwByAADgNdi73IAIRWFiY2RlZmdpamxub3JzdHYARhlKGVoZXhlmGWkZkhmWGZkZnRmgGa0ZxhnLGc8Z4BkjGmygZyIAoIwqgAFjbXAAUBlTGVgZ9SF0ZfVhbQBhAOSgswM6FgCghipyImV2ZQAfYQABaXliGWUZcgBjAB1hM2RvAHQAIWGAoWUibHFzAMYEcBl6GfGhZSLOBAAAdhlsAGEAbgD0AN8EgKF+KmNkbACBGYQZjBljAACgqSpvAHQAb6CAKmyggioAoIQqZeDbIgD+cwAAoJQqcgAA4DXYJN3noGsirATtIWVsAKA3IWMAeQBTZIChdyJFYWoApxmpGasZAKCSKgCgpSoAoKQqAAJFYWVztBm2Gb0ZwhkAoGkicABwoIoq8iFveACgiipxoIgq8aCIKrUZaQBtAACg5yJwAGYAAOA12FjdYQB2AOUAYwIAAWNp0xnWGXIAAKAKIW0AAKFzImVs3BneGQCgjioAoJAqAIM+ADtjZGxxco0E6xn0GfgZ/BkBGgABY2nvGfEZAKCnKnIAAKB6Km8AdAAAoNci0CFhcgCglSl1ImVzdAAAoHwqgAJhZGVscwAKGvQZFhrVBCAa8AEPGgAAFBpwAHIAbwD4AFkZcgAAoHgpcQAAAWxxxAQbGmwAZQBzAPMASRlpAO0A5AQAAWVuJxouGnIjdG5lcXEAAOBpIgD+xQAsGgAFQWFiY2Vma29zeUAaQxpmGmoabRqDGocalhrCGtMacgDyAMwCAAJpbG1yShpOGlAaVBpyAHMA8ABxD2YAvWBpAGwA9AASBQABZHJYGlsaYwB5AEpkAKGUIWN3YBpkGmkAcgAAoEgpAKCtIWEAcgAAoA8h6SFyYyVhgAFhbHIAcxp7Gn8a8iF0c3WgZSZpAHQAAKBlJuwhaXAAoCYg4yFvbgCguSJyAADgNdgl3XMAAAFld4wakRphInJvdwAAoCUpYSJyb3cAAKAmKYACYW1vcHIAnxqjGqcauhq+GnIAcgAAoP8h9CFodACgOyJrAAABbHKsGrMaZSRmdGFycm93AACgqSHpJGdodGFycm93AKCqIWYAAOA12Fnd4iFhcgCgFSCAAWNsdADIGswa0BpyAADgNdi93GEAcwDoAGka8iFvaydhAAFicNca2xr1IWxsAKBDIOghZW4AoBAg4Qr2GgAA/RoAAAgbExsaGwAAIRs7GwAAAAA+G2IbmRuVG6sbAACyG80b0htjAHUAdABlADuA7QDtQAChYyBpeQEbBhtyAGMAO4DuAO5AOGQAAWN4CxsNG3kANWRjAGwAO4ChAKFAAAFmcssCFhsA4DXYJt1yAGEAdgBlADuA7ADsQIChSCFpbm8AJxsyGzYbAAFpbisbLxtuAHQAAKAMKnQAAKAtIuYhaW4AoNwpdABhAACgKSHsIWlnM2GAAWFvcABDG1sbXhuAAWNndABJG0sbWRtyACthgAFlbHAAcQVRG1UbaQBuAOUAyAVhAHIA9AByBWgAMWFmAACgtyJlAGQAtWEAoggiY2ZvdGkbbRt1G3kb4SFyZQCgBSFpAG4AdKAeImkAZQAAoN0pZABvAPQAWxsAoisiY2VscIEbhRuPG5QbYQBsAACguiIAAWdyiRuNG2UAcgDzACMQ4wCCG2EicmhrAACgFyryIW9kAKA8KgACY2dwdJ8boRukG6gbeQBRZG8AbgAvYWYAAOA12FrdYQC5Y3UAZQBzAHQAO4C/AL9AAAFjabUbuRtyAADgNdi+3G4AAKIIIkVkc3bCG8QbyBvQAwCg+SJvAHQAAKD1Inag9CIAoPMiaaBiIOwhZGUpYesB1hsAANkbYwB5AFZkbAA7gO8A70AAA2NmbW9zdeYb7hvyG/Ub+hsFHAABaXnqG+0bcgBjADVhOWRyAADgNdgn3eEhdGg3YnAAZgAA4DXYW93jAf8bAAADHHIAAOA12L/c8iFjeVhk6yFjeVRkAARhY2ZnaGpvcxUcGhwiHCYcKhwtHDAcNRzwIXBhdqC6A/BjAAFleR4cIRzkIWlsN2E6ZHIAAOA12CjdciJlZW4AOGFjAHkARWRjAHkAXGRwAGYAAOA12FzdYwByAADgNdjA3IALQUJFSGFiY2RlZmdoamxtbm9wcnN0dXYAXhxtHHEcdRx5HN8cBx0dHTwd3B3tHfEdAR4EHh0eLB5FHrwewx7hHgkfPR9LH4ABYXJ0AGQcZxxpHHIA8gBvB/IAxQLhIWlsAKAbKeEhcnIAoA4pZ6BmIgCgiyphAHIAAKBiKWMJjRwAAJAcAACVHAAAAAAAAAAAAACZHJwcAACmHKgcrRwAANIc9SF0ZTph7SJwdHl2AKC0KXIAYQDuAFoG4iFkYbtjZwAAoegnZGyhHKMcAKCRKeUAiwYAoIUqdQBvADuAqwCrQHIAgKOQIWJmaGxwc3QAuhy/HMIcxBzHHMoczhxmoOQhcwAAoB8pcwAAoB0p6wCyGnAAAKCrIWwAAKA5KWkAbQAAoHMpbAAAoKIhAKGrKmFl1hzaHGkAbAAAoBkpc6CtKgDgrSoA/oABYWJyAOUc6RztHHIAcgAAoAwpcgBrAACgcicAAWFr8Rz4HGMAAAFla/Yc9xx7YFtgAAFlc/wc/hwAoIspbAAAAWR1Ax0FHQCgjykAoI0pAAJhZXV5Dh0RHRodHB3yIW9uPmEAAWRpFR0YHWkAbAA8YewAowbiAPccO2QAAmNxcnMkHScdLB05HWEAAKA2KXUAbwDyoBwgqhEAAWR1MB00HeghYXIAoGcpcyJoYXIAAKBLKWgAAKCyIQCiZCJmZ3FzRB1FB5Qdnh10AIACYWhscnQATh1WHWUdbB2NHXIicm93AHSgkCFhAOkAzxxhI3Jwb29uAAABZHVeHWId7yF3bgCgvSFwAACgvCHlJGZ0YXJyb3dzAKDHIWkiZ2h0AIABYWhzAHUdex2DHXIicm93APOglCGdBmEAcgBwAG8AbwBuAPMAzgtxAHUAaQBnAGEAcgByAG8A9wBlGugkcmVldGltZXMAoMsi8aFkIk0HAACaHWwAYQBuAPQAXgcAon0qY2Rnc6YdqR2xHbcdYwAAoKgqbwB0AG+gfypyoIEqAKCDKmXg2iIA/nMAAKCTKoACYWRlZ3MAwB3GHcod1h3ZHXAAcAByAG8A+ACmHG8AdAAAoNYicQAAAWdxzx3SHXQA8gBGB2cAdADyAHQcdADyAFMHaQDtAGMHgAFpbHIA4h3mHeod8yFodACgfClvAG8A8gDKBgDgNdgp3UWgdiIAoJEqYQH1Hf4dcgAAAWR1YB35HWygvCEAoGopbABrAACghCVjAHkAWWQAomoiYWNodAweDx4VHhkecgDyAGsdbwByAG4AZQDyAGAW4SFyZACgaylyAGkAAKD6JQABaW8hHiQe5CFvdEBh9SFzdGGgsCPjIWhlAKCwIwACRWFlczMeNR48HkEeAKBoInAAcKCJKvIhb3gAoIkqcaCHKvGghyo0HmkAbQAAoOYiAARhYm5vcHR3elIeXB5fHoUelh6mHqsetB4AAW5yVh5ZHmcAAKDsJ3IAAKD9IXIA6wCwBmcAgAFsbXIAZh52Hnse5SFmdAABYXKIB2weaQBnAGgAdABhAHIAcgBvAPcAkwfhInBzdG8AoPwnaQBnAGgAdABhAHIAcgBvAPcAmgdwI2Fycm93AAABbHKNHpEeZQBmAPQAxhxpImdodAAAoKwhgAFhZmwAnB6fHqIecgAAoIUpAOA12F3ddQBzAACgLSppIm1lcwAAoDQqYQGvHrMecwB0AACgFyLhAIoOZaHKJbkeRhLuIWdlAKDKJWEAcgBsoCgAdAAAoJMpgAJhY2htdADMHs8e1R7bHt0ecgDyAJ0GbwByAG4AZQDyANYWYQByAGSgyyEAoG0pAKAOIHIAaQAAoL8iAANhY2hpcXTrHu8e1QfzHv0eBh/xIXVvAKA5IHIAAOA12MHcbQDloXIi+h4AAPweAKCNKgCgjyoAAWJ19xwBH28AcqAYIACgGiDyIW9rQmEAhDwAO2NkaGlscXJCBhcfxh0gHyQfKB8sHzEfAAFjaRsfHR8AoKYqcgAAoHkqcgBlAOUAkx3tIWVzAKDJIuEhcnIAoHYpdSJlc3QAAKB7KgABUGk1HzkfYQByAACglillocMlAgdfEnIAAAFkdUIfRx9zImhhcgAAoEop6CFhcgCgZikAAWVuTx9WH3IjdG5lcXEAAOBoIgD+xQBUHwAHRGFjZGVmaGlsbm9wc3VuH3Ifoh+rH68ftx+7H74f5h/uH/MfBwj/HwsgxCFvdACgOiIAAmNscHJ5H30fiR+eH3IAO4CvAK9AAAFldIEfgx8AoEImZaAgJ3MAZQAAoCAnc6CmIXQAbwCAoaYhZGx1AJQfmB+cH28AdwDuAHkDZQBmAPQA6gbwAOkO6yFlcgCgriUAAW95ph+qH+0hbWEAoCkqPGThIXNoAKAUIOElc3VyZWRhbmdsZQCgISJyAADgNdgq3W8AAKAnIYABY2RuAMQfyR/bH3IAbwA7gLUAtUBhoiMi0B8AANMf1x9zAPQAKxFpAHIAAKDwKm8AdAA7gLcAt0B1AHMA4qESIh4TAADjH3WgOCIAoCoqYwHqH+0fcAAAoNsq8gB+GnAAbAB1APMACAgAAWRw9x/7H+UhbHMAoKciZgAA4DXYXt0AAWN0AyAHIHIAAOA12MLc8CFvcwCgPiJsobwDECAVIPQiaW1hcACguCJhAPAAEyAADEdMUlZhYmNkZWZnaGlqbG1vcHJzdHV2dzwgRyBmIG0geSCqILgg2iDeIBEhFSEyIUMhTSFQIZwhnyHSIQAiIyKLIrEivyIUIwABZ3RAIEMgAODZIjgD9uBrItIgBwmAAWVsdABNIF8gYiBmAHQAAAFhclMgWCByInJvdwAAoM0h6SRnaHRhcnJvdwCgziEA4NgiOAP24Goi0iBfCekkZ2h0YXJyb3cAoM8hAAFEZHEgdSDhIXNoAKCvIuEhc2gAoK4igAJiY25wdACCIIYgiSCNIKIgbABhAACgByL1IXRlRGFnAADgICLSIACiSSJFaW9wlSCYIJwgniAA4HAqOANkAADgSyI4A3MASWFyAG8A+AAyCnUAcgBhoG4mbADzoG4mmwjzAa8gAACzIHAAO4CgAKBAbQBwAOXgTiI4AyoJgAJhZW91eQDBIMogzSDWINkg8AHGIAAAyCAAoEMqbwBuAEhh5CFpbEZhbgBnAGSgRyJvAHQAAOBtKjgDcAAAoEIqPWThIXNoAKATIACjYCJBYWRxc3jpIO0g+SD+IAIhDCFyAHIAAKDXIXIAAAFocvIg9SBrAACgJClvoJch9wAGD28AdAAA4FAiOAN1AGkA9gC7CAABZWkGIQohYQByAACgKCntAN8I6SFzdPOgBCLlCHIAAOA12CvdAAJFZXN0/wgcISshLiHxoXEiIiEAABMJ8aFxIgAJAAAnIWwAYQBuAPQAEwlpAO0AGQlyoG8iAKBvIoABQWFwADghOyE/IXIA8gBeIHIAcgAAoK4hYQByAACg8ipzogsiSiEAAAAAxwtkoPwiAKD6ImMAeQBaZIADQUVhZGVzdABcIV8hYiFmIWkhkyGWIXIA8gBXIADgZiI4A3IAcgAAoJohcgAAoCUggKFwImZxcwBwIYQhjiF0AAABYXJ1IXohcgByAG8A9wBlIWkAZwBoAHQAYQByAHIAbwD3AD4h8aFwImAhAACKIWwAYQBuAPQAZwlz4H0qOAMAoG4iaQDtAG0JcqBuImkA5aDqIkUJaQDkADoKAAFwdKMhpyFmAADgNdhf3YCBrAA7aW4AriGvIcchrEBuAIChCSJFZHYAtyG6Ib8hAOD5IjgDbwB0AADg9SI4A+EB1gjEIcYhAKD3IgCg9iJpAHagDCLhAagJzyHRIQCg/iIAoP0igAFhb3IA2CHsIfEhcgCAoSYiYXN0AOAh5SHpIWwAbABlAOwAywhsAADg/SrlIADgAiI4A2wiaW50AACgFCrjoYAi9yEAAPohdQDlAJsJY+CvKjgDZaCAIvEAkwkAAkFhaXQHIgoiFyIeInIA8gBsIHIAcgAAoZshY3cRIhQiAOAzKTgDAOCdITgDZyRodGFycm93AACgmyFyAGkA5aDrIr4JgANjaGltcHF1AC8iPCJHIpwhTSJQIloigKGBImNlcgA2Iv0JOSJ1AOUABgoA4DXYw9zvIXJ0bQKdIQAAAABEImEAcgDhAOEhbQBloEEi8aBEIiYKYQDyAMsIcwB1AAABYnBWIlgi5QDUCeUA3wmAAWJjcABgInMieCKAoYQiRWVzAGci7glqIgDgxSo4A2UAdABl4IIi0iBxAPGgiCJoImMAZaCBIvEA/gmAoYUiRWVzAH8iFgqCIgDgxio4A2UAdABl4IMi0iBxAPGgiSKAIgACZ2lscpIilCKaIpwi7AAMCWwAZABlADuA8QDxQOcAWwlpI2FuZ2xlAAABbHKkIqoi5SFmdGWg6iLxAEUJaSJnaHQAZaDrIvEAvgltoL0DAKEjAGVzuCK8InIAbwAAoBYhcAAAoAcggARESGFkZ2lscnMAziLSItYi2iLeIugi7SICIw8j4SFzaACgrSLhIXJyAKAEKXAAAOBNItIg4SFzaACgrCIAAWV04iLlIgDgZSLSIADgPgDSIG4iZmluAACg3imAAUFldADzIvci+iJyAHIAAKACKQDgZCLSIHLgPADSIGkAZQAA4LQi0iAAAUF0BiMKI3IAcgAAoAMp8iFpZQDgtSLSIGkAbQAA4Dwi0iCAAUFhbgAaIx4jKiNyAHIAAKDWIXIAAAFociMjJiNrAACgIylvoJYh9wD/DuUhYXIAoCcpUxJqFAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVCMAAF4jaSN/I4IjjSOeI8AUAAAAAKYjwCMAANoj3yMAAO8jHiQvJD8kRCQAAWNzVyNsFHUAdABlADuA8wDzQAABaXlhI2cjcgBjoJoiO4D0APRAPmSAAmFiaW9zAHEjdCN3I3EBeiNzAOgAdhTsIWFjUWF2AACgOCrvIWxkAKC8KewhaWdTYQABY3KFI4kjaQByAACgvykA4DXYLN1vA5QjAAAAAJYjAACcI24A22JhAHYAZQA7gPIA8kAAoMEpAAFibaEjjAphAHIAAKC1KQACYWNpdKwjryO6I70jcgDyAFkUAAFpcrMjtiNyAACgvinvIXNzAKC7KW4A5QDZCgCgwCmAAWFlaQDFI8gjyyNjAHIATWFnAGEAyWOAAWNkbgDRI9Qj1iPyIW9uv2MAoLYpdQDzAHgBcABmAADgNdhg3YABYWVsAOQj5yPrI3IAAKC3KXIAcAAAoLkpdQDzAHwBAKMoImFkaW9zdvkj/CMPJBMkFiQbJHIA8gBeFIChXSplZm0AAyQJJAwkcgBvoDQhZgAAoDQhO4CqAKpAO4C6ALpA5yFvZgCgtiJyAACgVipsIm9wZQAAoFcqAKBbKoABY2xvACMkJSQrJPIACCRhAHMAaAA7gPgA+EBsAACgmCJpAGwBMyQ4JGQAZQA7gPUA9UBlAHMAYaCXInMAAKA2Km0AbAA7gPYA9kDiIWFyAKA9I+EKXiQAAHokAAB8JJQkAACYJKkkAAAAALUkEQsAAPAkAAAAAAQleiUAAIMlcgCAoSUiYXN0AGUkbyQBCwCBtgA7bGokayS2QGwAZQDsABgDaQJ1JAAAAAB4JG0AAKDzKgCg/Sp5AD9kcgCAAmNpbXB0AIUkiCSLJJkSjyRuAHQAJWBvAGQALmBpAGwAAKAwIOUhbmsAoDEgcgAA4DXYLd2AAWltbwCdJKAkpCR2oMYD1WNtAGEA9AD+B24AZQAAoA4m9KHAA64kAAC0JGMjaGZvcmsAAKDUItZjAAFhdbgkxCRuAAABY2u9JMIkawBooA8hAKAOIfYAaRpzAACkKwBhYmNkZW1zdNMkIRPXJNsk4STjJOck6yTjIWlyAKAjKmkAcgAAoCIqAAFvdYsW3yQAoCUqAKByKm4AO4CxALFAaQBtAACgJip3AG8AAKAnKoABaXB1APUk+iT+JO4idGludACgFSpmAADgNdhh3W4AZAA7gKMAo0CApHoiRWFjZWlub3N1ABMlFSUYJRslTCVRJVklSSV1JQCgsypwAACgtyp1AOUAPwtjoK8qgKJ6ImFjZW5zACclLSU0JTYlSSVwAHAAcgBvAPgAFyV1AHIAbAB5AGUA8QA/C/EAOAuAAWFlcwA8JUElRSXwInByb3gAoLkqcQBxAACgtSppAG0AAKDoImkA7QBEC20AZQDzoDIgIguAAUVhcwBDJVclRSXwAEAlgAFkZnAATwtfJXElgAFhbHMAZSVpJW0l7CFhcgCgLiPpIW5lAKASI/UhcmYAoBMjdKAdIu8AWQvyIWVsAKCwIgABY2l9JYElcgAA4DXYxdzIY24iY3NwAACgCCAAA2Zpb3BzdZElKxuVJZolnyWkJXIAAOA12C7dcABmAADgNdhi3XIiaW1lAACgVyBjAHIAAOA12MbcgAFhZW8AqiW6JcAldAAAAWVpryW2JXIAbgBpAG8AbgDzABkFbgB0AACgFipzAHQAZaA/APEACRj0AG0LgApBQkhhYmNkZWZoaWxtbm9wcnN0dXgA4yXyJfYl+iVpJpAmpia9JtUm5ib4JlonaCdxJ3UnnietJ7EnyCfiJ+cngAFhcnQA6SXsJe4lcgDyAJkM8gD6AuEhaWwAoBwpYQByAPIA3BVhAHIAAKBkKYADY2RlbnFydAAGJhAmEyYYJiYmKyZaJgABZXUKJg0mAOA9IjEDdABlAFVhaQDjACAN7SJwdHl2AKCzKWcAgKHpJ2RlbAAgJiImJCYAoJIpAKClKeUA9wt1AG8AO4C7ALtAcgAApZIhYWJjZmhscHN0dz0mQCZFJkcmSiZMJk4mUSZVJlgmcAAAoHUpZqDlIXMAAKAgKQCgMylzAACgHinrALka8ACVHmwAAKBFKWkAbQAAoHQpbAAAoKMhAKCdIQABYWleJmImaQBsAACgGilvAG6gNiJhAGwA8wB2C4ABYWJyAG8mciZ2JnIA8gAvEnIAawAAoHMnAAFha3omgSZjAAABZWt/JoAmfWBdYAABZXOFJocmAKCMKWwAAAFkdYwmjiYAoI4pAKCQKQACYWV1eZcmmiajJqUm8iFvbllhAAFkaZ4moSZpAGwAV2HsAA8M4gCAJkBkAAJjbHFzrSawJrUmuiZhAACgNylkImhhcgAAoGkpdQBvAPKgHSCjAWgAAKCzIYABYWNnAMMm0iaUC2wAgKEcIWlwcwDLJs4migxuAOUAoAxhAHIA9ADaC3QAAKCtJYABaWxyANsm3ybjJvMhaHQAoH0pbwBvAPIANgwA4DXYL90AAWFv6ib1JnIAAAFkde8m8SYAoMEhbKDAIQCgbCl2oMED8WOAAWducwD+Jk4nUCdoAHQAAANhaGxyc3QKJxInISc1Jz0nRydyInJvdwB0oJIhYQDpAFYmYSNycG9vbgAAAWR1GiceJ28AdwDuAPAmcAAAoMAh5SFmdAABYWgnJy0ncgByAG8AdwDzAAkMYQByAHAAbwBvAG4A8wATBGklZ2h0YXJyb3dzAACgySFxAHUAaQBnAGEAcgByAG8A9wBZJugkcmVldGltZXMAoMwiZwDaYmkAbgBnAGQAbwB0AHMAZQDxABwYgAFhaG0AYCdjJ2YncgDyAAkMYQDyABMEAKAPIG8idXN0AGGgsSPjIWhlAKCxI+0haWQAoO4qAAJhYnB0fCeGJ4knmScAAW5ygCeDJ2cAAKDtJ3IAAKD+IXIA6wAcDIABYWZsAI8nkieVJ3IAAKCGKQDgNdhj3XUAcwAAoC4qaSJtZXMAAKA1KgABYXCiJ6gncgBnoCkAdAAAoJQp7yJsaW50AKASKmEAcgDyADwnAAJhY2hxuCe8J6EMwCfxIXVvAKA6IHIAAOA12MfcAAFidYAmxCdvAPKgGSCoAYABaGlyAM4n0ifWJ3IAZQDlAE0n7SFlcwCgyiJpAIChuSVlZmwAXAxjEt4n9CFyaQCgzinsInVoYXIAoGgpAKAeIWENBSgJKA0oSyhVKIYoAACLKLAoAAAAAOMo5ygAABApJCkxKW0pcSmHKaYpAACYKgAAAACxKmMidXRlAFthcQB1AO8ABR+ApHsiRWFjZWlucHN5ABwoHignKCooLygyKEEoRihJKACgtCrwASMoAAAlKACguCpvAG4AYWF1AOUAgw1koLAqaQBsAF9hcgBjAF1hgAFFYXMAOCg6KD0oAKC2KnAAAKC6KmkAbQAAoOki7yJsaW50AKATKmkA7QCIDUFkbwB0AGKixSKRFgAAAABTKACgZiqAA0FhY21zdHgAYChkKG8ocyh1KHkogihyAHIAAKDYIXIAAAFocmkoayjrAJAab6CYIfcAzAd0ADuApwCnQGkAO2D3IWFyAKApKW0AAAFpbn4ozQBuAHUA8wDOAHQAAKA2J3IA7+A12DDdIxkAAmFjb3mRKJUonSisKHIAcAAAoG8mAAFoeZkonChjAHkASWRIZHIAdABtAqUoAAAAAKgoaQDkAFsPYQByAGEA7ABsJDuArQCtQAABZ22zKLsobQBhAAChwwNmdroouijCY4CjPCJkZWdsbnByAMgozCjPKNMo1yjaKN4obwB0AACgairxoEMiCw5FoJ4qAKCgKkWgnSoAoJ8qZQAAoEYi7CF1cwCgJCrhIXJyAKByKWEAcgDyAPwMAAJhZWl07Sj8KAEpCCkAAWxz8Sj4KGwAcwBlAHQAbQDpAH8oaABwAACgMyrwImFyc2wAoOQpAAFkbFoPBSllAACgIyNloKoqc6CsKgDgrCoA/oABZmxwABUpGCkfKfQhY3lMZGKgLwBhoMQpcgAAoD8jZgAA4DXYZN1hAAABZHIoKRcDZQBzAHWgYCZpAHQAAKBgJoABY3N1ADYpRilhKQABYXU6KUApcABzoJMiAOCTIgD+cABzoJQiAOCUIgD+dQAAAWJwSylWKQChjyJlcz4NUCllAHQAZaCPIvEAPw0AoZAiZXNIDVspZQB0AGWgkCLxAEkNAKGhJWFmZilbBHIAZQFrKVwEAKChJWEAcgDyAAMNAAJjZW10dyl7KX8pgilyAADgNdjI3HQAbQDuAM4AaQDsAAYpYQByAOYAVw0AAWFyiimOKXIA5qAGJhESAAFhbpIpoylpImdodAAAAWVwmSmgKXAAcwBpAGwAbwDuANkXaADpAKAkcwCvYIACYmNtbnAArin8KY4NJSooKgCkgiJFZGVtbnByc7wpvinCKcgpzCnUKdgp3CkAoMUqbwB0AACgvSpkoIYibwB0AACgwyr1IWx0AKDBKgABRWXQKdIpAKDLKgCgiiLsIXVzAKC/KuEhcnIAoHkpgAFlaXUA4inxKfQpdAAAoYIiZW7oKewpcQDxoIYivSllAHEA8aCKItEpbQAAoMcqAAFicPgp+ikAoNUqAKDTKmMAgKJ7ImFjZW5zAAcqDSoUKhYqRihwAHAAcgBvAPgAIyh1AHIAbAB5AGUA8QCDDfEAfA2AAWFlcwAcKiIqPShwAHAAcgBvAPgAPChxAPEAOShnAACgaiYApoMiMTIzRWRlaGxtbnBzPCo/KkIqRSpHKlIqWCpjKmcqaypzKncqO4C5ALlAO4CyALJAO4CzALNAAKDGKgABb3NLKk4qdAAAoL4qdQBiAACg2CpkoIcibwB0AACgxCpzAAABb3VdKmAqbAAAoMknYgAAoNcq4SFycgCgeyn1IWx0AKDCKgABRWVvKnEqAKDMKgCgiyLsIXVzAKDAKoABZWl1AH0qjCqPKnQAAKGDImVugyqHKnEA8aCHIkYqZQBxAPGgiyJwKm0AAKDIKgABYnCTKpUqAKDUKgCg1iqAAUFhbgCdKqEqrCpyAHIAAKDZIXIAAAFocqYqqCrrAJUab6CZIfcAxQf3IWFyAKAqKWwAaQBnADuA3wDfQOELzyrZKtwq6SrsKvEqAAD1KjQrAAAAAAAAAAAAAEwrbCsAAHErvSsAAAAAAADRK3IC1CoAAAAA2CrnIWV0AKAWI8RjcgDrAOUKgAFhZXkA4SrkKucq8iFvbmVh5CFpbGNhQmRvAPQAIg5sInJlYwAAoBUjcgAA4DXYMd0AAmVpa2/7KhIrKCsuK/IBACsAAAkrZQAAATRm6g0EK28AcgDlAOsNYQBzorgDECsAAAAAEit5AG0A0WMAAWNuFislK2sAAAFhcxsrIStwAHAAcgBvAPgAFw5pAG0AAKA8InMA8AD9DQABYXMsKyEr8AAXDnIAbgA7gP4A/kDsATgrOyswG2QA5QBnAmUAcwCAgdcAO2JkAEMrRCtJK9dAYaCgInIAAKAxKgCgMCqAAWVwcwBRK1MraSvhAAkh4qKkIlsrXysAAAAAYytvAHQAAKA2I2kAcgAAoPEqb+A12GXdcgBrAACg2irhAHgociJpbWUAAKA0IIABYWlwAHYreSu3K2QA5QC+DYADYWRlbXBzdACFK6MrmiunK6wrsCuzK24iZ2xlAACitSVkbHFykCuUK5ornCvvIXduAKC/JeUhZnRloMMl8QACBwCgXCJpImdodABloLkl8QBdDG8AdAAAoOwlaSJudXMAAKA6KuwhdXMAoDkqYgAAoM0p6SFtZQCgOyrlInppdW0AoOIjgAFjaHQAwivKK80rAAFyecYrySsA4DXYydxGZGMAeQBbZPIhb2tnYQABaW/UK9creAD0ANERaCJlYWQAAAFsct4r5ytlAGYAdABhAHIAcgBvAPcAXQbpJGdodGFycm93AKCgIQAJQUhhYmNkZmdobG1vcHJzdHV3CiwNLBEsHSwnLDEsQCxLLFIsYix6LIQsjyzLLOgs7Sz/LAotcgDyAAkDYQByAACgYykAAWNyFSwbLHUAdABlADuA+gD6QPIACQ1yAOMBIywAACUseQBeZHYAZQBtYQABaXkrLDAscgBjADuA+wD7QENkgAFhYmgANyw6LD0scgDyANEO7CFhY3FhYQDyAOAOAAFpckQsSCzzIWh0AKB+KQDgNdgy3XIAYQB2AGUAO4D5APlAYQFWLF8scgAAAWxyWixcLACgvyEAoL4hbABrAACggCUAAWN0Zix2LG8CbCwAAAAAcyxyAG4AZaAcI3IAAKAcI28AcAAAoA8jcgBpAACg+CUAAWFsfiyBLGMAcgBrYTuAqACoQAABZ3CILIssbwBuAHNhZgAA4DXYZt0AA2FkaGxzdZksniynLLgsuyzFLHIAcgBvAPcACQ1vAHcAbgBhAHIAcgBvAPcA2A5hI3Jwb29uAAABbHKvLLMsZQBmAPQAWyxpAGcAaAD0AF0sdQDzAKYOaQAAocUDaGzBLMIs0mNvAG4AxWPwI2Fycm93cwCgyCGAAWNpdADRLOEs5CxvAtcsAAAAAN4scgBuAGWgHSNyAACgHSNvAHAAAKAOI24AZwBvYXIAaQAAoPklYwByAADgNdjK3IABZGlyAPMs9yz6LG8AdAAAoPAi7CFkZWlhaQBmoLUlAKC0JQABYW0DLQYtcgDyAMosbAA7gPwA/EDhIm5nbGUAoKcpgAdBQkRhY2RlZmxub3Byc3oAJy0qLTAtNC2bLZ0toS2/LcMtxy3TLdgt3C3gLfwtcgDyABADYQByAHag6CoAoOkqYQBzAOgA/gIAAW5yOC08LechcnQAoJwpgANla25wcnN0AJkpSC1NLVQtXi1iLYItYQBwAHAA4QAaHG8AdABoAGkAbgDnAKEXgAFoaXIAoSmzJFotbwBwAPQAdCVooJUh7wD4JgABaXVmLWotZwBtAOEAuygAAWJwbi14LXMjZXRuZXEAceCKIgD+AODLKgD+cyNldG5lcQBx4IsiAP4A4MwqAP4AAWhyhi2KLWUAdADhABIraSNhbmdsZQAAAWxyki2WLeUhZnQAoLIiaSJnaHQAAKCzInkAMmThIXNoAKCiIoABZWxyAKcttC24LWKiKCKuLQAAAACyLWEAcgAAoLsicQAAoFoi7CFpcACg7iIAAWJ0vC1eD2EA8gBfD3IAAOA12DPddAByAOkAlS1zAHUAAAFicM0t0C0A4IIi0iAA4IMi0iBwAGYAAOA12GfdcgBvAPAAWQt0AHIA6QCaLQABY3XkLegtcgAA4DXYy9wAAWJw7C30LW4AAAFFZXUt8S0A4IoiAP5uAAABRWV/LfktAOCLIgD+6SJnemFnAKCaKYADY2Vmb3BycwANLhAuJS4pLiMuLi40LukhcmN1YQABZGkULiEuAAFiZxguHC5hAHIAAKBfKmUAcaAnIgCgWSLlIXJwAKAYIXIAAOA12DTdcABmAADgNdho3WWgQCJhAHQA6ABqD2MAcgAA4DXYzNzjCuQRUC4AAFQuAABYLmIuAAAAAGMubS5wLnQuAAAAAIguki4AAJouJxIqEnQAcgDpAB0ScgAA4DXYNd0AAUFhWy5eLnIA8gDnAnIA8gCTB75jAAFBYWYuaS5yAPIA4AJyAPIAjAdhAPAAeh5pAHMAAKD7IoABZHB0APgReS6DLgABZmx9LoAuAOA12GnddQDzAP8RaQBtAOUABBIAAUFhiy6OLnIA8gDuAnIA8gCaBwABY3GVLgoScgAA4DXYzdwAAXB0nS6hLmwAdQDzACUScgDpACASAARhY2VmaW9zdbEuvC7ELsguzC7PLtQu2S5jAAABdXm2LrsudABlADuA/QD9QE9kAAFpecAuwy5yAGMAd2FLZG4AO4ClAKVAcgAA4DXYNt1jAHkAV2RwAGYAAOA12GrdYwByAADgNdjO3AABY23dLt8ueQBOZGwAO4D/AP9AAAVhY2RlZmhpb3N38y73Lv8uAi8MLxAvEy8YLx0vIi9jInV0ZQB6YQABYXn7Lv4u8iFvbn5hN2RvAHQAfGEAAWV0Bi8KL3QAcgDmAB8QYQC2Y3IAAOA12DfdYwB5ADZk5yJyYXJyAKDdIXAAZgAA4DXYa91jAHIAAOA12M/cAAFqbiYvKC8AoA0gagAAoAwg");
var xmlDecodeTree = /* @__PURE__ */ decodeBase642("AAJhZ2xxBwARABMAFQBtAg0AAAAAAA8AcAAmYG8AcwAnYHQAPmB0ADxg9SFvdCJg");
var BinTrieFlags;
(function(BinTrieFlags2) {
  BinTrieFlags2[BinTrieFlags2["VALUE_LENGTH"] = 49152] = "VALUE_LENGTH";
  BinTrieFlags2[BinTrieFlags2["FLAG13"] = 8192] = "FLAG13";
  BinTrieFlags2[BinTrieFlags2["BRANCH_LENGTH"] = 8064] = "BRANCH_LENGTH";
  BinTrieFlags2[BinTrieFlags2["JUMP_TABLE"] = 127] = "JUMP_TABLE";
})(BinTrieFlags || (BinTrieFlags = {}));
var CharCodes$1;
(function(CharCodes2) {
  CharCodes2[CharCodes2["NUM"] = 35] = "NUM";
  CharCodes2[CharCodes2["SEMI"] = 59] = "SEMI";
  CharCodes2[CharCodes2["EQUALS"] = 61] = "EQUALS";
  CharCodes2[CharCodes2["ZERO"] = 48] = "ZERO";
  CharCodes2[CharCodes2["NINE"] = 57] = "NINE";
  CharCodes2[CharCodes2["LOWER_A"] = 97] = "LOWER_A";
  CharCodes2[CharCodes2["LOWER_F"] = 102] = "LOWER_F";
  CharCodes2[CharCodes2["LOWER_X"] = 120] = "LOWER_X";
  CharCodes2[CharCodes2["LOWER_Z"] = 122] = "LOWER_Z";
  CharCodes2[CharCodes2["UPPER_A"] = 65] = "UPPER_A";
  CharCodes2[CharCodes2["UPPER_F"] = 70] = "UPPER_F";
  CharCodes2[CharCodes2["UPPER_Z"] = 90] = "UPPER_Z";
})(CharCodes$1 || (CharCodes$1 = {}));
var TO_LOWER_BIT = 32;
function isNumber(code) {
  return code >= CharCodes$1.ZERO && code <= CharCodes$1.NINE;
}
function isHexadecimalCharacter(code) {
  return code >= CharCodes$1.UPPER_A && code <= CharCodes$1.UPPER_F || code >= CharCodes$1.LOWER_A && code <= CharCodes$1.LOWER_F;
}
function isAsciiAlphaNumeric(code) {
  return code >= CharCodes$1.UPPER_A && code <= CharCodes$1.UPPER_Z || code >= CharCodes$1.LOWER_A && code <= CharCodes$1.LOWER_Z || isNumber(code);
}
function isEntityInAttributeInvalidEnd(code) {
  return code === CharCodes$1.EQUALS || isAsciiAlphaNumeric(code);
}
var EntityDecoderState;
(function(EntityDecoderState2) {
  EntityDecoderState2[EntityDecoderState2["EntityStart"] = 0] = "EntityStart";
  EntityDecoderState2[EntityDecoderState2["NumericStart"] = 1] = "NumericStart";
  EntityDecoderState2[EntityDecoderState2["NumericDecimal"] = 2] = "NumericDecimal";
  EntityDecoderState2[EntityDecoderState2["NumericHex"] = 3] = "NumericHex";
  EntityDecoderState2[EntityDecoderState2["NamedEntity"] = 4] = "NamedEntity";
})(EntityDecoderState || (EntityDecoderState = {}));
var DecodingMode;
(function(DecodingMode2) {
  DecodingMode2[DecodingMode2["Legacy"] = 0] = "Legacy";
  DecodingMode2[DecodingMode2["Strict"] = 1] = "Strict";
  DecodingMode2[DecodingMode2["Attribute"] = 2] = "Attribute";
})(DecodingMode || (DecodingMode = {}));
var EntityDecoder = class {
  constructor(decodeTree, emitCodePoint, errors) {
    this.decodeTree = decodeTree;
    this.emitCodePoint = emitCodePoint;
    this.errors = errors;
    this.state = EntityDecoderState.EntityStart;
    this.consumed = 1;
    this.result = 0;
    this.treeIndex = 0;
    this.excess = 1;
    this.decodeMode = DecodingMode.Strict;
    this.runConsumed = 0;
  }
  /** Resets the instance to make it reusable. */
  startEntity(decodeMode) {
    this.decodeMode = decodeMode;
    this.state = EntityDecoderState.EntityStart;
    this.result = 0;
    this.treeIndex = 0;
    this.excess = 1;
    this.consumed = 1;
    this.runConsumed = 0;
  }
  /**
     * Write an entity to the decoder. This can be called multiple times with partial entities.
     * If the entity is incomplete, the decoder will return -1.
     *
     * Mirrors the implementation of `getDecoder`, but with the ability to stop decoding if the
     * entity is incomplete, and resume when the next string is written.
     *
     * @param input The string containing the entity (or a continuation of the entity).
     * @param offset The offset at which the entity begins. Should be 0 if this is not the first call.
     * @returns The number of characters that were consumed, or -1 if the entity is incomplete.
     */
  write(input, offset) {
    switch (this.state) {
      case EntityDecoderState.EntityStart: {
        if (input.charCodeAt(offset) === CharCodes$1.NUM) {
          this.state = EntityDecoderState.NumericStart;
          this.consumed += 1;
          return this.stateNumericStart(input, offset + 1);
        }
        this.state = EntityDecoderState.NamedEntity;
        return this.stateNamedEntity(input, offset);
      }
      case EntityDecoderState.NumericStart: {
        return this.stateNumericStart(input, offset);
      }
      case EntityDecoderState.NumericDecimal: {
        return this.stateNumericDecimal(input, offset);
      }
      case EntityDecoderState.NumericHex: {
        return this.stateNumericHex(input, offset);
      }
      case EntityDecoderState.NamedEntity: {
        return this.stateNamedEntity(input, offset);
      }
    }
  }
  /**
     * Switches between the numeric decimal and hexadecimal states.
     *
     * Equivalent to the `Numeric character reference state` in the HTML spec.
     *
     * @param input The string containing the entity (or a continuation of the entity).
     * @param offset The current offset.
     * @returns The number of characters that were consumed, or -1 if the entity is incomplete.
     */
  stateNumericStart(input, offset) {
    if (offset >= input.length) {
      return -1;
    }
    if ((input.charCodeAt(offset) | TO_LOWER_BIT) === CharCodes$1.LOWER_X) {
      this.state = EntityDecoderState.NumericHex;
      this.consumed += 1;
      return this.stateNumericHex(input, offset + 1);
    }
    this.state = EntityDecoderState.NumericDecimal;
    return this.stateNumericDecimal(input, offset);
  }
  /**
     * Parses a hexadecimal numeric entity.
     *
     * Equivalent to the `Hexademical character reference state` in the HTML spec.
     *
     * @param input The string containing the entity (or a continuation of the entity).
     * @param offset The current offset.
     * @returns The number of characters that were consumed, or -1 if the entity is incomplete.
     */
  stateNumericHex(input, offset) {
    while (offset < input.length) {
      const char = input.charCodeAt(offset);
      if (isNumber(char) || isHexadecimalCharacter(char)) {
        const digit = char <= CharCodes$1.NINE ? char - CharCodes$1.ZERO : (char | TO_LOWER_BIT) - CharCodes$1.LOWER_A + 10;
        this.result = this.result * 16 + digit;
        this.consumed++;
        offset++;
      } else {
        return this.emitNumericEntity(char, 3);
      }
    }
    return -1;
  }
  /**
     * Parses a decimal numeric entity.
     *
     * Equivalent to the `Decimal character reference state` in the HTML spec.
     *
     * @param input The string containing the entity (or a continuation of the entity).
     * @param offset The current offset.
     * @returns The number of characters that were consumed, or -1 if the entity is incomplete.
     */
  stateNumericDecimal(input, offset) {
    while (offset < input.length) {
      const char = input.charCodeAt(offset);
      if (isNumber(char)) {
        this.result = this.result * 10 + (char - CharCodes$1.ZERO);
        this.consumed++;
        offset++;
      } else {
        return this.emitNumericEntity(char, 2);
      }
    }
    return -1;
  }
  /**
     * Validate and emit a numeric entity.
     *
     * Implements the logic from the `Hexademical character reference start
     * state` and `Numeric character reference end state` in the HTML spec.
     *
     * @param lastCp The last code point of the entity. Used to see if the
     *               entity was terminated with a semicolon.
     * @param expectedLength The minimum number of characters that should be
     *                       consumed. Used to validate that at least one digit
     *                       was consumed.
     * @returns The number of characters that were consumed.
     */
  emitNumericEntity(lastCp, expectedLength) {
    var _a2;
    if (this.consumed <= expectedLength) {
      (_a2 = this.errors) === null || _a2 === void 0 ? void 0 : _a2.absenceOfDigitsInNumericCharacterReference(this.consumed);
      return 0;
    }
    if (lastCp === CharCodes$1.SEMI) {
      this.consumed += 1;
    } else if (this.decodeMode === DecodingMode.Strict) {
      return 0;
    }
    this.emitCodePoint(replaceCodePoint(this.result), this.consumed);
    if (this.errors) {
      if (lastCp !== CharCodes$1.SEMI) {
        this.errors.missingSemicolonAfterCharacterReference();
      }
      this.errors.validateNumericCharacterReference(this.result);
    }
    return this.consumed;
  }
  /**
     * Parses a named entity.
     *
     * Equivalent to the `Named character reference state` in the HTML spec.
     *
     * @param input The string containing the entity (or a continuation of the entity).
     * @param offset The current offset.
     * @returns The number of characters that were consumed, or -1 if the entity is incomplete.
     */
  stateNamedEntity(input, offset) {
    const { decodeTree } = this;
    let current = decodeTree[this.treeIndex];
    let valueLength = (current & BinTrieFlags.VALUE_LENGTH) >> 14;
    while (offset < input.length) {
      if (valueLength === 0 && (current & BinTrieFlags.FLAG13) !== 0) {
        const runLength = (current & BinTrieFlags.BRANCH_LENGTH) >> 7;
        if (this.runConsumed === 0) {
          const firstChar = current & BinTrieFlags.JUMP_TABLE;
          if (input.charCodeAt(offset) !== firstChar) {
            return this.result === 0 ? 0 : this.emitNotTerminatedNamedEntity();
          }
          offset++;
          this.excess++;
          this.runConsumed++;
        }
        while (this.runConsumed < runLength) {
          if (offset >= input.length) {
            return -1;
          }
          const charIndexInPacked = this.runConsumed - 1;
          const packedWord = decodeTree[this.treeIndex + 1 + (charIndexInPacked >> 1)];
          const expectedChar = charIndexInPacked % 2 === 0 ? packedWord & 255 : packedWord >> 8 & 255;
          if (input.charCodeAt(offset) !== expectedChar) {
            this.runConsumed = 0;
            return this.result === 0 ? 0 : this.emitNotTerminatedNamedEntity();
          }
          offset++;
          this.excess++;
          this.runConsumed++;
        }
        this.runConsumed = 0;
        this.treeIndex += 1 + (runLength >> 1);
        current = decodeTree[this.treeIndex];
        valueLength = (current & BinTrieFlags.VALUE_LENGTH) >> 14;
      }
      if (offset >= input.length) break;
      const char = input.charCodeAt(offset);
      if (char === CharCodes$1.SEMI && valueLength !== 0 && (current & BinTrieFlags.FLAG13) !== 0) {
        return this.emitNamedEntityData(this.treeIndex, valueLength, this.consumed + this.excess);
      }
      this.treeIndex = determineBranch(decodeTree, current, this.treeIndex + Math.max(1, valueLength), char);
      if (this.treeIndex < 0) {
        return this.result === 0 || // If we are parsing an attribute
        this.decodeMode === DecodingMode.Attribute && // We shouldn't have consumed any characters after the entity,
        (valueLength === 0 || // And there should be no invalid characters.
        isEntityInAttributeInvalidEnd(char)) ? 0 : this.emitNotTerminatedNamedEntity();
      }
      current = decodeTree[this.treeIndex];
      valueLength = (current & BinTrieFlags.VALUE_LENGTH) >> 14;
      if (valueLength !== 0) {
        if (char === CharCodes$1.SEMI) {
          return this.emitNamedEntityData(this.treeIndex, valueLength, this.consumed + this.excess);
        }
        if (this.decodeMode !== DecodingMode.Strict && (current & BinTrieFlags.FLAG13) === 0) {
          this.result = this.treeIndex;
          this.consumed += this.excess;
          this.excess = 0;
        }
      }
      offset++;
      this.excess++;
    }
    return -1;
  }
  /**
     * Emit a named entity that was not terminated with a semicolon.
     *
     * @returns The number of characters consumed.
     */
  emitNotTerminatedNamedEntity() {
    var _a2;
    const { result, decodeTree } = this;
    const valueLength = (decodeTree[result] & BinTrieFlags.VALUE_LENGTH) >> 14;
    this.emitNamedEntityData(result, valueLength, this.consumed);
    (_a2 = this.errors) === null || _a2 === void 0 ? void 0 : _a2.missingSemicolonAfterCharacterReference();
    return this.consumed;
  }
  /**
     * Emit a named entity.
     *
     * @param result The index of the entity in the decode tree.
     * @param valueLength The number of bytes in the entity.
     * @param consumed The number of characters consumed.
     *
     * @returns The number of characters consumed.
     */
  emitNamedEntityData(result, valueLength, consumed) {
    const { decodeTree } = this;
    this.emitCodePoint(valueLength === 1 ? decodeTree[result] & ~(BinTrieFlags.VALUE_LENGTH | BinTrieFlags.FLAG13) : decodeTree[result + 1], consumed);
    if (valueLength === 3) {
      this.emitCodePoint(decodeTree[result + 2], consumed);
    }
    return consumed;
  }
  /**
     * Signal to the parser that the end of the input was reached.
     *
     * Remaining data will be emitted and relevant errors will be produced.
     *
     * @returns The number of characters consumed.
     */
  end() {
    var _a2;
    switch (this.state) {
      case EntityDecoderState.NamedEntity: {
        return this.result !== 0 && (this.decodeMode !== DecodingMode.Attribute || this.result === this.treeIndex) ? this.emitNotTerminatedNamedEntity() : 0;
      }
      // Otherwise, emit a numeric entity if we have one.
      case EntityDecoderState.NumericDecimal: {
        return this.emitNumericEntity(0, 2);
      }
      case EntityDecoderState.NumericHex: {
        return this.emitNumericEntity(0, 3);
      }
      case EntityDecoderState.NumericStart: {
        (_a2 = this.errors) === null || _a2 === void 0 ? void 0 : _a2.absenceOfDigitsInNumericCharacterReference(this.consumed);
        return 0;
      }
      case EntityDecoderState.EntityStart: {
        return 0;
      }
    }
  }
};
function determineBranch(decodeTree, current, nodeIndex, char) {
  const branchCount = (current & BinTrieFlags.BRANCH_LENGTH) >> 7;
  const jumpOffset = current & BinTrieFlags.JUMP_TABLE;
  if (branchCount === 0) {
    return jumpOffset !== 0 && char === jumpOffset ? nodeIndex : -1;
  }
  if (jumpOffset) {
    const value = char - jumpOffset;
    return value < 0 || value >= branchCount ? -1 : decodeTree[nodeIndex + value] - 1;
  }
  const packedKeySlots = branchCount + 1 >> 1;
  let lo = 0;
  let hi = branchCount - 1;
  while (lo <= hi) {
    const mid = lo + hi >>> 1;
    const slot = mid >> 1;
    const packed = decodeTree[nodeIndex + slot];
    const midKey = packed >> (mid & 1) * 8 & 255;
    if (midKey < char) {
      lo = mid + 1;
    } else if (midKey > char) {
      hi = mid - 1;
    } else {
      return decodeTree[nodeIndex + packedKeySlots + mid];
    }
  }
  return -1;
}
var CharCodes;
(function(CharCodes2) {
  CharCodes2[CharCodes2["Tab"] = 9] = "Tab";
  CharCodes2[CharCodes2["NewLine"] = 10] = "NewLine";
  CharCodes2[CharCodes2["FormFeed"] = 12] = "FormFeed";
  CharCodes2[CharCodes2["CarriageReturn"] = 13] = "CarriageReturn";
  CharCodes2[CharCodes2["Space"] = 32] = "Space";
  CharCodes2[CharCodes2["ExclamationMark"] = 33] = "ExclamationMark";
  CharCodes2[CharCodes2["Number"] = 35] = "Number";
  CharCodes2[CharCodes2["Amp"] = 38] = "Amp";
  CharCodes2[CharCodes2["SingleQuote"] = 39] = "SingleQuote";
  CharCodes2[CharCodes2["DoubleQuote"] = 34] = "DoubleQuote";
  CharCodes2[CharCodes2["Dash"] = 45] = "Dash";
  CharCodes2[CharCodes2["Slash"] = 47] = "Slash";
  CharCodes2[CharCodes2["Zero"] = 48] = "Zero";
  CharCodes2[CharCodes2["Nine"] = 57] = "Nine";
  CharCodes2[CharCodes2["Semi"] = 59] = "Semi";
  CharCodes2[CharCodes2["Lt"] = 60] = "Lt";
  CharCodes2[CharCodes2["Eq"] = 61] = "Eq";
  CharCodes2[CharCodes2["Gt"] = 62] = "Gt";
  CharCodes2[CharCodes2["Questionmark"] = 63] = "Questionmark";
  CharCodes2[CharCodes2["UpperA"] = 65] = "UpperA";
  CharCodes2[CharCodes2["LowerA"] = 97] = "LowerA";
  CharCodes2[CharCodes2["UpperF"] = 70] = "UpperF";
  CharCodes2[CharCodes2["LowerF"] = 102] = "LowerF";
  CharCodes2[CharCodes2["UpperZ"] = 90] = "UpperZ";
  CharCodes2[CharCodes2["LowerZ"] = 122] = "LowerZ";
  CharCodes2[CharCodes2["LowerX"] = 120] = "LowerX";
  CharCodes2[CharCodes2["OpeningSquareBracket"] = 91] = "OpeningSquareBracket";
})(CharCodes || (CharCodes = {}));
var State;
(function(State2) {
  State2[State2["Text"] = 1] = "Text";
  State2[State2["BeforeTagName"] = 2] = "BeforeTagName";
  State2[State2["InTagName"] = 3] = "InTagName";
  State2[State2["InSelfClosingTag"] = 4] = "InSelfClosingTag";
  State2[State2["BeforeClosingTagName"] = 5] = "BeforeClosingTagName";
  State2[State2["InClosingTagName"] = 6] = "InClosingTagName";
  State2[State2["AfterClosingTagName"] = 7] = "AfterClosingTagName";
  State2[State2["BeforeAttributeName"] = 8] = "BeforeAttributeName";
  State2[State2["InAttributeName"] = 9] = "InAttributeName";
  State2[State2["AfterAttributeName"] = 10] = "AfterAttributeName";
  State2[State2["BeforeAttributeValue"] = 11] = "BeforeAttributeValue";
  State2[State2["InAttributeValueDq"] = 12] = "InAttributeValueDq";
  State2[State2["InAttributeValueSq"] = 13] = "InAttributeValueSq";
  State2[State2["InAttributeValueNq"] = 14] = "InAttributeValueNq";
  State2[State2["BeforeDeclaration"] = 15] = "BeforeDeclaration";
  State2[State2["InDeclaration"] = 16] = "InDeclaration";
  State2[State2["InProcessingInstruction"] = 17] = "InProcessingInstruction";
  State2[State2["BeforeComment"] = 18] = "BeforeComment";
  State2[State2["CDATASequence"] = 19] = "CDATASequence";
  State2[State2["InSpecialComment"] = 20] = "InSpecialComment";
  State2[State2["InCommentLike"] = 21] = "InCommentLike";
  State2[State2["BeforeSpecialS"] = 22] = "BeforeSpecialS";
  State2[State2["BeforeSpecialT"] = 23] = "BeforeSpecialT";
  State2[State2["SpecialStartSequence"] = 24] = "SpecialStartSequence";
  State2[State2["InSpecialTag"] = 25] = "InSpecialTag";
  State2[State2["InEntity"] = 26] = "InEntity";
})(State || (State = {}));
function isWhitespace$1(c) {
  return c === CharCodes.Space || c === CharCodes.NewLine || c === CharCodes.Tab || c === CharCodes.FormFeed || c === CharCodes.CarriageReturn;
}
function isEndOfTagSection(c) {
  return c === CharCodes.Slash || c === CharCodes.Gt || isWhitespace$1(c);
}
function isASCIIAlpha(c) {
  return c >= CharCodes.LowerA && c <= CharCodes.LowerZ || c >= CharCodes.UpperA && c <= CharCodes.UpperZ;
}
var QuoteType;
(function(QuoteType2) {
  QuoteType2[QuoteType2["NoValue"] = 0] = "NoValue";
  QuoteType2[QuoteType2["Unquoted"] = 1] = "Unquoted";
  QuoteType2[QuoteType2["Single"] = 2] = "Single";
  QuoteType2[QuoteType2["Double"] = 3] = "Double";
})(QuoteType || (QuoteType = {}));
var Sequences = {
  Cdata: new Uint8Array([
    67,
    68,
    65,
    84,
    65,
    91
  ]),
  CdataEnd: new Uint8Array([
    93,
    93,
    62
  ]),
  CommentEnd: new Uint8Array([
    45,
    45,
    62
  ]),
  ScriptEnd: new Uint8Array([
    60,
    47,
    115,
    99,
    114,
    105,
    112,
    116
  ]),
  StyleEnd: new Uint8Array([
    60,
    47,
    115,
    116,
    121,
    108,
    101
  ]),
  TitleEnd: new Uint8Array([
    60,
    47,
    116,
    105,
    116,
    108,
    101
  ]),
  TextareaEnd: new Uint8Array([
    60,
    47,
    116,
    101,
    120,
    116,
    97,
    114,
    101,
    97
  ]),
  XmpEnd: new Uint8Array([
    60,
    47,
    120,
    109,
    112
  ])
};
var Tokenizer$1 = class Tokenizer2 {
  constructor({ xmlMode = false, decodeEntities = true }, cbs) {
    this.cbs = cbs;
    this.state = State.Text;
    this.buffer = "";
    this.sectionStart = 0;
    this.index = 0;
    this.entityStart = 0;
    this.baseState = State.Text;
    this.isSpecial = false;
    this.running = true;
    this.offset = 0;
    this.currentSequence = void 0;
    this.sequenceIndex = 0;
    this.xmlMode = xmlMode;
    this.decodeEntities = decodeEntities;
    this.entityDecoder = new EntityDecoder(xmlMode ? xmlDecodeTree : htmlDecodeTree, (cp, consumed) => this.emitCodePoint(cp, consumed));
  }
  reset() {
    this.state = State.Text;
    this.buffer = "";
    this.sectionStart = 0;
    this.index = 0;
    this.baseState = State.Text;
    this.currentSequence = void 0;
    this.running = true;
    this.offset = 0;
  }
  write(chunk) {
    this.offset += this.buffer.length;
    this.buffer = chunk;
    this.parse();
  }
  end() {
    if (this.running) this.finish();
  }
  pause() {
    this.running = false;
  }
  resume() {
    this.running = true;
    if (this.index < this.buffer.length + this.offset) {
      this.parse();
    }
  }
  stateText(c) {
    if (c === CharCodes.Lt || !this.decodeEntities && this.fastForwardTo(CharCodes.Lt)) {
      if (this.index > this.sectionStart) {
        this.cbs.ontext(this.sectionStart, this.index);
      }
      this.state = State.BeforeTagName;
      this.sectionStart = this.index;
    } else if (this.decodeEntities && c === CharCodes.Amp) {
      this.startEntity();
    }
  }
  stateSpecialStartSequence(c) {
    const isEnd = this.sequenceIndex === this.currentSequence.length;
    const isMatch = isEnd ? isEndOfTagSection(c) : (c | 32) === this.currentSequence[this.sequenceIndex];
    if (!isMatch) {
      this.isSpecial = false;
    } else if (!isEnd) {
      this.sequenceIndex++;
      return;
    }
    this.sequenceIndex = 0;
    this.state = State.InTagName;
    this.stateInTagName(c);
  }
  /** Look for an end tag. For <title> tags, also decode entities. */
  stateInSpecialTag(c) {
    if (this.sequenceIndex === this.currentSequence.length) {
      if (c === CharCodes.Gt || isWhitespace$1(c)) {
        const endOfText = this.index - this.currentSequence.length;
        if (this.sectionStart < endOfText) {
          const actualIndex = this.index;
          this.index = endOfText;
          this.cbs.ontext(this.sectionStart, endOfText);
          this.index = actualIndex;
        }
        this.isSpecial = false;
        this.sectionStart = endOfText + 2;
        this.stateInClosingTagName(c);
        return;
      }
      this.sequenceIndex = 0;
    }
    if ((c | 32) === this.currentSequence[this.sequenceIndex]) {
      this.sequenceIndex += 1;
    } else if (this.sequenceIndex === 0) {
      if (this.currentSequence === Sequences.TitleEnd) {
        if (this.decodeEntities && c === CharCodes.Amp) {
          this.startEntity();
        }
      } else if (this.fastForwardTo(CharCodes.Lt)) {
        this.sequenceIndex = 1;
      }
    } else {
      this.sequenceIndex = Number(c === CharCodes.Lt);
    }
  }
  stateCDATASequence(c) {
    if (c === Sequences.Cdata[this.sequenceIndex]) {
      if (++this.sequenceIndex === Sequences.Cdata.length) {
        this.state = State.InCommentLike;
        this.currentSequence = Sequences.CdataEnd;
        this.sequenceIndex = 0;
        this.sectionStart = this.index + 1;
      }
    } else {
      this.sequenceIndex = 0;
      this.state = State.InDeclaration;
      this.stateInDeclaration(c);
    }
  }
  /**
     * When we wait for one specific character, we can speed things up
     * by skipping through the buffer until we find it.
     *
     * @returns Whether the character was found.
     */
  fastForwardTo(c) {
    while (++this.index < this.buffer.length + this.offset) {
      if (this.buffer.charCodeAt(this.index - this.offset) === c) {
        return true;
      }
    }
    this.index = this.buffer.length + this.offset - 1;
    return false;
  }
  /**
     * Comments and CDATA end with `-->` and `]]>`.
     *
     * Their common qualities are:
     * - Their end sequences have a distinct character they start with.
     * - That character is then repeated, so we have to check multiple repeats.
     * - All characters but the start character of the sequence can be skipped.
     */
  stateInCommentLike(c) {
    if (c === this.currentSequence[this.sequenceIndex]) {
      if (++this.sequenceIndex === this.currentSequence.length) {
        if (this.currentSequence === Sequences.CdataEnd) {
          this.cbs.oncdata(this.sectionStart, this.index, 2);
        } else {
          this.cbs.oncomment(this.sectionStart, this.index, 2);
        }
        this.sequenceIndex = 0;
        this.sectionStart = this.index + 1;
        this.state = State.Text;
      }
    } else if (this.sequenceIndex === 0) {
      if (this.fastForwardTo(this.currentSequence[0])) {
        this.sequenceIndex = 1;
      }
    } else if (c !== this.currentSequence[this.sequenceIndex - 1]) {
      this.sequenceIndex = 0;
    }
  }
  /**
     * HTML only allows ASCII alpha characters (a-z and A-Z) at the beginning of a tag name.
     *
     * XML allows a lot more characters here (@see https://www.w3.org/TR/REC-xml/#NT-NameStartChar).
     * We allow anything that wouldn't end the tag.
     */
  isTagStartChar(c) {
    return this.xmlMode ? !isEndOfTagSection(c) : isASCIIAlpha(c);
  }
  startSpecial(sequence, offset) {
    this.isSpecial = true;
    this.currentSequence = sequence;
    this.sequenceIndex = offset;
    this.state = State.SpecialStartSequence;
  }
  stateBeforeTagName(c) {
    if (c === CharCodes.ExclamationMark) {
      this.state = State.BeforeDeclaration;
      this.sectionStart = this.index + 1;
    } else if (c === CharCodes.Questionmark) {
      this.state = State.InProcessingInstruction;
      this.sectionStart = this.index + 1;
    } else if (this.isTagStartChar(c)) {
      const lower = c | 32;
      this.sectionStart = this.index;
      if (this.xmlMode) {
        this.state = State.InTagName;
      } else if (lower === Sequences.ScriptEnd[2]) {
        this.state = State.BeforeSpecialS;
      } else if (lower === Sequences.TitleEnd[2] || lower === Sequences.XmpEnd[2]) {
        this.state = State.BeforeSpecialT;
      } else {
        this.state = State.InTagName;
      }
    } else if (c === CharCodes.Slash) {
      this.state = State.BeforeClosingTagName;
    } else {
      this.state = State.Text;
      this.stateText(c);
    }
  }
  stateInTagName(c) {
    if (isEndOfTagSection(c)) {
      this.cbs.onopentagname(this.sectionStart, this.index);
      this.sectionStart = -1;
      this.state = State.BeforeAttributeName;
      this.stateBeforeAttributeName(c);
    }
  }
  stateBeforeClosingTagName(c) {
    if (isWhitespace$1(c)) ;
    else if (c === CharCodes.Gt) {
      this.state = State.Text;
    } else {
      this.state = this.isTagStartChar(c) ? State.InClosingTagName : State.InSpecialComment;
      this.sectionStart = this.index;
    }
  }
  stateInClosingTagName(c) {
    if (c === CharCodes.Gt || isWhitespace$1(c)) {
      this.cbs.onclosetag(this.sectionStart, this.index);
      this.sectionStart = -1;
      this.state = State.AfterClosingTagName;
      this.stateAfterClosingTagName(c);
    }
  }
  stateAfterClosingTagName(c) {
    if (c === CharCodes.Gt || this.fastForwardTo(CharCodes.Gt)) {
      this.state = State.Text;
      this.sectionStart = this.index + 1;
    }
  }
  stateBeforeAttributeName(c) {
    if (c === CharCodes.Gt) {
      this.cbs.onopentagend(this.index);
      if (this.isSpecial) {
        this.state = State.InSpecialTag;
        this.sequenceIndex = 0;
      } else {
        this.state = State.Text;
      }
      this.sectionStart = this.index + 1;
    } else if (c === CharCodes.Slash) {
      this.state = State.InSelfClosingTag;
    } else if (!isWhitespace$1(c)) {
      this.state = State.InAttributeName;
      this.sectionStart = this.index;
    }
  }
  stateInSelfClosingTag(c) {
    if (c === CharCodes.Gt) {
      this.cbs.onselfclosingtag(this.index);
      this.state = State.Text;
      this.sectionStart = this.index + 1;
      this.isSpecial = false;
    } else if (!isWhitespace$1(c)) {
      this.state = State.BeforeAttributeName;
      this.stateBeforeAttributeName(c);
    }
  }
  stateInAttributeName(c) {
    if (c === CharCodes.Eq || isEndOfTagSection(c)) {
      this.cbs.onattribname(this.sectionStart, this.index);
      this.sectionStart = this.index;
      this.state = State.AfterAttributeName;
      this.stateAfterAttributeName(c);
    }
  }
  stateAfterAttributeName(c) {
    if (c === CharCodes.Eq) {
      this.state = State.BeforeAttributeValue;
    } else if (c === CharCodes.Slash || c === CharCodes.Gt) {
      this.cbs.onattribend(QuoteType.NoValue, this.sectionStart);
      this.sectionStart = -1;
      this.state = State.BeforeAttributeName;
      this.stateBeforeAttributeName(c);
    } else if (!isWhitespace$1(c)) {
      this.cbs.onattribend(QuoteType.NoValue, this.sectionStart);
      this.state = State.InAttributeName;
      this.sectionStart = this.index;
    }
  }
  stateBeforeAttributeValue(c) {
    if (c === CharCodes.DoubleQuote) {
      this.state = State.InAttributeValueDq;
      this.sectionStart = this.index + 1;
    } else if (c === CharCodes.SingleQuote) {
      this.state = State.InAttributeValueSq;
      this.sectionStart = this.index + 1;
    } else if (!isWhitespace$1(c)) {
      this.sectionStart = this.index;
      this.state = State.InAttributeValueNq;
      this.stateInAttributeValueNoQuotes(c);
    }
  }
  handleInAttributeValue(c, quote2) {
    if (c === quote2 || !this.decodeEntities && this.fastForwardTo(quote2)) {
      this.cbs.onattribdata(this.sectionStart, this.index);
      this.sectionStart = -1;
      this.cbs.onattribend(quote2 === CharCodes.DoubleQuote ? QuoteType.Double : QuoteType.Single, this.index + 1);
      this.state = State.BeforeAttributeName;
    } else if (this.decodeEntities && c === CharCodes.Amp) {
      this.startEntity();
    }
  }
  stateInAttributeValueDoubleQuotes(c) {
    this.handleInAttributeValue(c, CharCodes.DoubleQuote);
  }
  stateInAttributeValueSingleQuotes(c) {
    this.handleInAttributeValue(c, CharCodes.SingleQuote);
  }
  stateInAttributeValueNoQuotes(c) {
    if (isWhitespace$1(c) || c === CharCodes.Gt) {
      this.cbs.onattribdata(this.sectionStart, this.index);
      this.sectionStart = -1;
      this.cbs.onattribend(QuoteType.Unquoted, this.index);
      this.state = State.BeforeAttributeName;
      this.stateBeforeAttributeName(c);
    } else if (this.decodeEntities && c === CharCodes.Amp) {
      this.startEntity();
    }
  }
  stateBeforeDeclaration(c) {
    if (c === CharCodes.OpeningSquareBracket) {
      this.state = State.CDATASequence;
      this.sequenceIndex = 0;
    } else {
      this.state = c === CharCodes.Dash ? State.BeforeComment : State.InDeclaration;
    }
  }
  stateInDeclaration(c) {
    if (c === CharCodes.Gt || this.fastForwardTo(CharCodes.Gt)) {
      this.cbs.ondeclaration(this.sectionStart, this.index);
      this.state = State.Text;
      this.sectionStart = this.index + 1;
    }
  }
  stateInProcessingInstruction(c) {
    if (c === CharCodes.Gt || this.fastForwardTo(CharCodes.Gt)) {
      this.cbs.onprocessinginstruction(this.sectionStart, this.index);
      this.state = State.Text;
      this.sectionStart = this.index + 1;
    }
  }
  stateBeforeComment(c) {
    if (c === CharCodes.Dash) {
      this.state = State.InCommentLike;
      this.currentSequence = Sequences.CommentEnd;
      this.sequenceIndex = 2;
      this.sectionStart = this.index + 1;
    } else {
      this.state = State.InDeclaration;
    }
  }
  stateInSpecialComment(c) {
    if (c === CharCodes.Gt || this.fastForwardTo(CharCodes.Gt)) {
      this.cbs.oncomment(this.sectionStart, this.index, 0);
      this.state = State.Text;
      this.sectionStart = this.index + 1;
    }
  }
  stateBeforeSpecialS(c) {
    const lower = c | 32;
    if (lower === Sequences.ScriptEnd[3]) {
      this.startSpecial(Sequences.ScriptEnd, 4);
    } else if (lower === Sequences.StyleEnd[3]) {
      this.startSpecial(Sequences.StyleEnd, 4);
    } else {
      this.state = State.InTagName;
      this.stateInTagName(c);
    }
  }
  stateBeforeSpecialT(c) {
    const lower = c | 32;
    switch (lower) {
      case Sequences.TitleEnd[3]: {
        this.startSpecial(Sequences.TitleEnd, 4);
        break;
      }
      case Sequences.TextareaEnd[3]: {
        this.startSpecial(Sequences.TextareaEnd, 4);
        break;
      }
      case Sequences.XmpEnd[3]: {
        this.startSpecial(Sequences.XmpEnd, 4);
        break;
      }
      default: {
        this.state = State.InTagName;
        this.stateInTagName(c);
      }
    }
  }
  startEntity() {
    this.baseState = this.state;
    this.state = State.InEntity;
    this.entityStart = this.index;
    this.entityDecoder.startEntity(this.xmlMode ? DecodingMode.Strict : this.baseState === State.Text || this.baseState === State.InSpecialTag ? DecodingMode.Legacy : DecodingMode.Attribute);
  }
  stateInEntity() {
    const indexInBuffer = this.index - this.offset;
    const length = this.entityDecoder.write(this.buffer, indexInBuffer);
    if (length >= 0) {
      this.state = this.baseState;
      if (length === 0) {
        this.index -= 1;
      }
    } else {
      if (indexInBuffer < this.buffer.length && this.buffer.charCodeAt(indexInBuffer) === CharCodes.Amp) {
        this.state = this.baseState;
        this.index -= 1;
        return;
      }
      this.index = this.offset + this.buffer.length - 1;
    }
  }
  /**
     * Remove data that has already been consumed from the buffer.
     */
  cleanup() {
    if (this.running && this.sectionStart !== this.index) {
      if (this.state === State.Text || this.state === State.InSpecialTag && this.sequenceIndex === 0) {
        this.cbs.ontext(this.sectionStart, this.index);
        this.sectionStart = this.index;
      } else if (this.state === State.InAttributeValueDq || this.state === State.InAttributeValueSq || this.state === State.InAttributeValueNq) {
        this.cbs.onattribdata(this.sectionStart, this.index);
        this.sectionStart = this.index;
      }
    }
  }
  shouldContinue() {
    return this.index < this.buffer.length + this.offset && this.running;
  }
  /**
     * Iterates through the buffer, calling the function corresponding to the current state.
     *
     * States that are more likely to be hit are higher up, as a performance improvement.
     */
  parse() {
    while (this.shouldContinue()) {
      const c = this.buffer.charCodeAt(this.index - this.offset);
      switch (this.state) {
        case State.Text: {
          this.stateText(c);
          break;
        }
        case State.SpecialStartSequence: {
          this.stateSpecialStartSequence(c);
          break;
        }
        case State.InSpecialTag: {
          this.stateInSpecialTag(c);
          break;
        }
        case State.CDATASequence: {
          this.stateCDATASequence(c);
          break;
        }
        case State.InAttributeValueDq: {
          this.stateInAttributeValueDoubleQuotes(c);
          break;
        }
        case State.InAttributeName: {
          this.stateInAttributeName(c);
          break;
        }
        case State.InCommentLike: {
          this.stateInCommentLike(c);
          break;
        }
        case State.InSpecialComment: {
          this.stateInSpecialComment(c);
          break;
        }
        case State.BeforeAttributeName: {
          this.stateBeforeAttributeName(c);
          break;
        }
        case State.InTagName: {
          this.stateInTagName(c);
          break;
        }
        case State.InClosingTagName: {
          this.stateInClosingTagName(c);
          break;
        }
        case State.BeforeTagName: {
          this.stateBeforeTagName(c);
          break;
        }
        case State.AfterAttributeName: {
          this.stateAfterAttributeName(c);
          break;
        }
        case State.InAttributeValueSq: {
          this.stateInAttributeValueSingleQuotes(c);
          break;
        }
        case State.BeforeAttributeValue: {
          this.stateBeforeAttributeValue(c);
          break;
        }
        case State.BeforeClosingTagName: {
          this.stateBeforeClosingTagName(c);
          break;
        }
        case State.AfterClosingTagName: {
          this.stateAfterClosingTagName(c);
          break;
        }
        case State.BeforeSpecialS: {
          this.stateBeforeSpecialS(c);
          break;
        }
        case State.BeforeSpecialT: {
          this.stateBeforeSpecialT(c);
          break;
        }
        case State.InAttributeValueNq: {
          this.stateInAttributeValueNoQuotes(c);
          break;
        }
        case State.InSelfClosingTag: {
          this.stateInSelfClosingTag(c);
          break;
        }
        case State.InDeclaration: {
          this.stateInDeclaration(c);
          break;
        }
        case State.BeforeDeclaration: {
          this.stateBeforeDeclaration(c);
          break;
        }
        case State.BeforeComment: {
          this.stateBeforeComment(c);
          break;
        }
        case State.InProcessingInstruction: {
          this.stateInProcessingInstruction(c);
          break;
        }
        case State.InEntity: {
          this.stateInEntity();
          break;
        }
      }
      this.index++;
    }
    this.cleanup();
  }
  finish() {
    if (this.state === State.InEntity) {
      this.entityDecoder.end();
      this.state = this.baseState;
    }
    this.handleTrailingData();
    this.cbs.onend();
  }
  /** Handle any trailing data. */
  handleTrailingData() {
    const endIndex = this.buffer.length + this.offset;
    if (this.sectionStart >= endIndex) {
      return;
    }
    if (this.state === State.InCommentLike) {
      if (this.currentSequence === Sequences.CdataEnd) {
        this.cbs.oncdata(this.sectionStart, endIndex, 0);
      } else {
        this.cbs.oncomment(this.sectionStart, endIndex, 0);
      }
    } else if (this.state === State.InTagName || this.state === State.BeforeAttributeName || this.state === State.BeforeAttributeValue || this.state === State.AfterAttributeName || this.state === State.InAttributeName || this.state === State.InAttributeValueSq || this.state === State.InAttributeValueDq || this.state === State.InAttributeValueNq || this.state === State.InClosingTagName) ;
    else {
      this.cbs.ontext(this.sectionStart, endIndex);
    }
  }
  emitCodePoint(cp, consumed) {
    if (this.baseState !== State.Text && this.baseState !== State.InSpecialTag) {
      if (this.sectionStart < this.entityStart) {
        this.cbs.onattribdata(this.sectionStart, this.entityStart);
      }
      this.sectionStart = this.entityStart + consumed;
      this.index = this.sectionStart - 1;
      this.cbs.onattribentity(cp);
    } else {
      if (this.sectionStart < this.entityStart) {
        this.cbs.ontext(this.sectionStart, this.entityStart);
      }
      this.sectionStart = this.entityStart + consumed;
      this.index = this.sectionStart - 1;
      this.cbs.ontextentity(cp, this.sectionStart);
    }
  }
};
var formTags = /* @__PURE__ */ new Set([
  "input",
  "option",
  "optgroup",
  "select",
  "button",
  "datalist",
  "textarea"
]);
var pTag = /* @__PURE__ */ new Set([
  "p"
]);
var tableSectionTags = /* @__PURE__ */ new Set([
  "thead",
  "tbody"
]);
var ddtTags = /* @__PURE__ */ new Set([
  "dd",
  "dt"
]);
var rtpTags = /* @__PURE__ */ new Set([
  "rt",
  "rp"
]);
var openImpliesClose = /* @__PURE__ */ new Map([
  [
    "tr",
    /* @__PURE__ */ new Set([
      "tr",
      "th",
      "td"
    ])
  ],
  [
    "th",
    /* @__PURE__ */ new Set([
      "th"
    ])
  ],
  [
    "td",
    /* @__PURE__ */ new Set([
      "thead",
      "th",
      "td"
    ])
  ],
  [
    "body",
    /* @__PURE__ */ new Set([
      "head",
      "link",
      "script"
    ])
  ],
  [
    "li",
    /* @__PURE__ */ new Set([
      "li"
    ])
  ],
  [
    "p",
    pTag
  ],
  [
    "h1",
    pTag
  ],
  [
    "h2",
    pTag
  ],
  [
    "h3",
    pTag
  ],
  [
    "h4",
    pTag
  ],
  [
    "h5",
    pTag
  ],
  [
    "h6",
    pTag
  ],
  [
    "select",
    formTags
  ],
  [
    "input",
    formTags
  ],
  [
    "output",
    formTags
  ],
  [
    "button",
    formTags
  ],
  [
    "datalist",
    formTags
  ],
  [
    "textarea",
    formTags
  ],
  [
    "option",
    /* @__PURE__ */ new Set([
      "option"
    ])
  ],
  [
    "optgroup",
    /* @__PURE__ */ new Set([
      "optgroup",
      "option"
    ])
  ],
  [
    "dd",
    ddtTags
  ],
  [
    "dt",
    ddtTags
  ],
  [
    "address",
    pTag
  ],
  [
    "article",
    pTag
  ],
  [
    "aside",
    pTag
  ],
  [
    "blockquote",
    pTag
  ],
  [
    "details",
    pTag
  ],
  [
    "div",
    pTag
  ],
  [
    "dl",
    pTag
  ],
  [
    "fieldset",
    pTag
  ],
  [
    "figcaption",
    pTag
  ],
  [
    "figure",
    pTag
  ],
  [
    "footer",
    pTag
  ],
  [
    "form",
    pTag
  ],
  [
    "header",
    pTag
  ],
  [
    "hr",
    pTag
  ],
  [
    "main",
    pTag
  ],
  [
    "nav",
    pTag
  ],
  [
    "ol",
    pTag
  ],
  [
    "pre",
    pTag
  ],
  [
    "section",
    pTag
  ],
  [
    "table",
    pTag
  ],
  [
    "ul",
    pTag
  ],
  [
    "rt",
    rtpTags
  ],
  [
    "rp",
    rtpTags
  ],
  [
    "tbody",
    tableSectionTags
  ],
  [
    "tfoot",
    tableSectionTags
  ]
]);
var voidElements$2 = /* @__PURE__ */ new Set([
  "area",
  "base",
  "basefont",
  "br",
  "col",
  "command",
  "embed",
  "frame",
  "hr",
  "img",
  "input",
  "isindex",
  "keygen",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr"
]);
var foreignContextElements = /* @__PURE__ */ new Set([
  "math",
  "svg"
]);
var htmlIntegrationElements = /* @__PURE__ */ new Set([
  "mi",
  "mo",
  "mn",
  "ms",
  "mtext",
  "annotation-xml",
  "foreignobject",
  "desc",
  "title"
]);
var reNameEnd = /\s|\//;
var Parser$2 = class Parser {
  constructor(cbs, options = {}) {
    var _a2, _b, _c, _d, _e, _f;
    this.options = options;
    this.startIndex = 0;
    this.endIndex = 0;
    this.openTagStart = 0;
    this.tagname = "";
    this.attribname = "";
    this.attribvalue = "";
    this.attribs = null;
    this.stack = [];
    this.buffers = [];
    this.bufferOffset = 0;
    this.writeIndex = 0;
    this.ended = false;
    this.cbs = cbs !== null && cbs !== void 0 ? cbs : {};
    this.htmlMode = !this.options.xmlMode;
    this.lowerCaseTagNames = (_a2 = options.lowerCaseTags) !== null && _a2 !== void 0 ? _a2 : this.htmlMode;
    this.lowerCaseAttributeNames = (_b = options.lowerCaseAttributeNames) !== null && _b !== void 0 ? _b : this.htmlMode;
    this.recognizeSelfClosing = (_c = options.recognizeSelfClosing) !== null && _c !== void 0 ? _c : !this.htmlMode;
    this.tokenizer = new ((_d = options.Tokenizer) !== null && _d !== void 0 ? _d : Tokenizer$1)(this.options, this);
    this.foreignContext = [
      !this.htmlMode
    ];
    (_f = (_e = this.cbs).onparserinit) === null || _f === void 0 ? void 0 : _f.call(_e, this);
  }
  // Tokenizer event handlers
  /** @internal */
  ontext(start, endIndex) {
    var _a2, _b;
    const data = this.getSlice(start, endIndex);
    this.endIndex = endIndex - 1;
    (_b = (_a2 = this.cbs).ontext) === null || _b === void 0 ? void 0 : _b.call(_a2, data);
    this.startIndex = endIndex;
  }
  /** @internal */
  ontextentity(cp, endIndex) {
    var _a2, _b;
    this.endIndex = endIndex - 1;
    (_b = (_a2 = this.cbs).ontext) === null || _b === void 0 ? void 0 : _b.call(_a2, fromCodePoint(cp));
    this.startIndex = endIndex;
  }
  /**
     * Checks if the current tag is a void element. Override this if you want
     * to specify your own additional void elements.
     */
  isVoidElement(name) {
    return this.htmlMode && voidElements$2.has(name);
  }
  /** @internal */
  onopentagname(start, endIndex) {
    this.endIndex = endIndex;
    let name = this.getSlice(start, endIndex);
    if (this.lowerCaseTagNames) {
      name = name.toLowerCase();
    }
    this.emitOpenTag(name);
  }
  emitOpenTag(name) {
    var _a2, _b, _c, _d;
    this.openTagStart = this.startIndex;
    this.tagname = name;
    const impliesClose = this.htmlMode && openImpliesClose.get(name);
    if (impliesClose) {
      while (this.stack.length > 0 && impliesClose.has(this.stack[0])) {
        const element = this.stack.shift();
        (_b = (_a2 = this.cbs).onclosetag) === null || _b === void 0 ? void 0 : _b.call(_a2, element, true);
      }
    }
    if (!this.isVoidElement(name)) {
      this.stack.unshift(name);
      if (this.htmlMode) {
        if (foreignContextElements.has(name)) {
          this.foreignContext.unshift(true);
        } else if (htmlIntegrationElements.has(name)) {
          this.foreignContext.unshift(false);
        }
      }
    }
    (_d = (_c = this.cbs).onopentagname) === null || _d === void 0 ? void 0 : _d.call(_c, name);
    if (this.cbs.onopentag) this.attribs = {};
  }
  endOpenTag(isImplied) {
    var _a2, _b;
    this.startIndex = this.openTagStart;
    if (this.attribs) {
      (_b = (_a2 = this.cbs).onopentag) === null || _b === void 0 ? void 0 : _b.call(_a2, this.tagname, this.attribs, isImplied);
      this.attribs = null;
    }
    if (this.cbs.onclosetag && this.isVoidElement(this.tagname)) {
      this.cbs.onclosetag(this.tagname, true);
    }
    this.tagname = "";
  }
  /** @internal */
  onopentagend(endIndex) {
    this.endIndex = endIndex;
    this.endOpenTag(false);
    this.startIndex = endIndex + 1;
  }
  /** @internal */
  onclosetag(start, endIndex) {
    var _a2, _b, _c, _d, _e, _f, _g, _h;
    this.endIndex = endIndex;
    let name = this.getSlice(start, endIndex);
    if (this.lowerCaseTagNames) {
      name = name.toLowerCase();
    }
    if (this.htmlMode && (foreignContextElements.has(name) || htmlIntegrationElements.has(name))) {
      this.foreignContext.shift();
    }
    if (!this.isVoidElement(name)) {
      const pos = this.stack.indexOf(name);
      if (pos !== -1) {
        for (let index = 0; index <= pos; index++) {
          const element = this.stack.shift();
          (_b = (_a2 = this.cbs).onclosetag) === null || _b === void 0 ? void 0 : _b.call(_a2, element, index !== pos);
        }
      } else if (this.htmlMode && name === "p") {
        this.emitOpenTag("p");
        this.closeCurrentTag(true);
      }
    } else if (this.htmlMode && name === "br") {
      (_d = (_c = this.cbs).onopentagname) === null || _d === void 0 ? void 0 : _d.call(_c, "br");
      (_f = (_e = this.cbs).onopentag) === null || _f === void 0 ? void 0 : _f.call(_e, "br", {}, true);
      (_h = (_g = this.cbs).onclosetag) === null || _h === void 0 ? void 0 : _h.call(_g, "br", false);
    }
    this.startIndex = endIndex + 1;
  }
  /** @internal */
  onselfclosingtag(endIndex) {
    this.endIndex = endIndex;
    if (this.recognizeSelfClosing || this.foreignContext[0]) {
      this.closeCurrentTag(false);
      this.startIndex = endIndex + 1;
    } else {
      this.onopentagend(endIndex);
    }
  }
  closeCurrentTag(isOpenImplied) {
    var _a2, _b;
    const name = this.tagname;
    this.endOpenTag(isOpenImplied);
    if (this.stack[0] === name) {
      (_b = (_a2 = this.cbs).onclosetag) === null || _b === void 0 ? void 0 : _b.call(_a2, name, !isOpenImplied);
      this.stack.shift();
    }
  }
  /** @internal */
  onattribname(start, endIndex) {
    this.startIndex = start;
    const name = this.getSlice(start, endIndex);
    this.attribname = this.lowerCaseAttributeNames ? name.toLowerCase() : name;
  }
  /** @internal */
  onattribdata(start, endIndex) {
    this.attribvalue += this.getSlice(start, endIndex);
  }
  /** @internal */
  onattribentity(cp) {
    this.attribvalue += fromCodePoint(cp);
  }
  /** @internal */
  onattribend(quote2, endIndex) {
    var _a2, _b;
    this.endIndex = endIndex;
    (_b = (_a2 = this.cbs).onattribute) === null || _b === void 0 ? void 0 : _b.call(_a2, this.attribname, this.attribvalue, quote2 === QuoteType.Double ? '"' : quote2 === QuoteType.Single ? "'" : quote2 === QuoteType.NoValue ? void 0 : null);
    if (this.attribs && !Object.prototype.hasOwnProperty.call(this.attribs, this.attribname)) {
      this.attribs[this.attribname] = this.attribvalue;
    }
    this.attribvalue = "";
  }
  getInstructionName(value) {
    const index = value.search(reNameEnd);
    let name = index < 0 ? value : value.substr(0, index);
    if (this.lowerCaseTagNames) {
      name = name.toLowerCase();
    }
    return name;
  }
  /** @internal */
  ondeclaration(start, endIndex) {
    this.endIndex = endIndex;
    const value = this.getSlice(start, endIndex);
    if (this.cbs.onprocessinginstruction) {
      const name = this.getInstructionName(value);
      this.cbs.onprocessinginstruction(`!${name}`, `!${value}`);
    }
    this.startIndex = endIndex + 1;
  }
  /** @internal */
  onprocessinginstruction(start, endIndex) {
    this.endIndex = endIndex;
    const value = this.getSlice(start, endIndex);
    if (this.cbs.onprocessinginstruction) {
      const name = this.getInstructionName(value);
      this.cbs.onprocessinginstruction(`?${name}`, `?${value}`);
    }
    this.startIndex = endIndex + 1;
  }
  /** @internal */
  oncomment(start, endIndex, offset) {
    var _a2, _b, _c, _d;
    this.endIndex = endIndex;
    (_b = (_a2 = this.cbs).oncomment) === null || _b === void 0 ? void 0 : _b.call(_a2, this.getSlice(start, endIndex - offset));
    (_d = (_c = this.cbs).oncommentend) === null || _d === void 0 ? void 0 : _d.call(_c);
    this.startIndex = endIndex + 1;
  }
  /** @internal */
  oncdata(start, endIndex, offset) {
    var _a2, _b, _c, _d, _e, _f, _g, _h, _j, _k;
    this.endIndex = endIndex;
    const value = this.getSlice(start, endIndex - offset);
    if (!this.htmlMode || this.options.recognizeCDATA) {
      (_b = (_a2 = this.cbs).oncdatastart) === null || _b === void 0 ? void 0 : _b.call(_a2);
      (_d = (_c = this.cbs).ontext) === null || _d === void 0 ? void 0 : _d.call(_c, value);
      (_f = (_e = this.cbs).oncdataend) === null || _f === void 0 ? void 0 : _f.call(_e);
    } else {
      (_h = (_g = this.cbs).oncomment) === null || _h === void 0 ? void 0 : _h.call(_g, `[CDATA[${value}]]`);
      (_k = (_j = this.cbs).oncommentend) === null || _k === void 0 ? void 0 : _k.call(_j);
    }
    this.startIndex = endIndex + 1;
  }
  /** @internal */
  onend() {
    var _a2, _b;
    if (this.cbs.onclosetag) {
      this.endIndex = this.startIndex;
      for (let index = 0; index < this.stack.length; index++) {
        this.cbs.onclosetag(this.stack[index], true);
      }
    }
    (_b = (_a2 = this.cbs).onend) === null || _b === void 0 ? void 0 : _b.call(_a2);
  }
  /**
     * Resets the parser to a blank state, ready to parse a new HTML document
     */
  reset() {
    var _a2, _b, _c, _d;
    (_b = (_a2 = this.cbs).onreset) === null || _b === void 0 ? void 0 : _b.call(_a2);
    this.tokenizer.reset();
    this.tagname = "";
    this.attribname = "";
    this.attribs = null;
    this.stack.length = 0;
    this.startIndex = 0;
    this.endIndex = 0;
    (_d = (_c = this.cbs).onparserinit) === null || _d === void 0 ? void 0 : _d.call(_c, this);
    this.buffers.length = 0;
    this.foreignContext.length = 0;
    this.foreignContext.unshift(!this.htmlMode);
    this.bufferOffset = 0;
    this.writeIndex = 0;
    this.ended = false;
  }
  /**
     * Resets the parser, then parses a complete document and
     * pushes it to the handler.
     *
     * @param data Document to parse.
     */
  parseComplete(data) {
    this.reset();
    this.end(data);
  }
  getSlice(start, end) {
    while (start - this.bufferOffset >= this.buffers[0].length) {
      this.shiftBuffer();
    }
    let slice = this.buffers[0].slice(start - this.bufferOffset, end - this.bufferOffset);
    while (end - this.bufferOffset > this.buffers[0].length) {
      this.shiftBuffer();
      slice += this.buffers[0].slice(0, end - this.bufferOffset);
    }
    return slice;
  }
  shiftBuffer() {
    this.bufferOffset += this.buffers[0].length;
    this.writeIndex--;
    this.buffers.shift();
  }
  /**
     * Parses a chunk of data and calls the corresponding callbacks.
     *
     * @param chunk Chunk to parse.
     */
  write(chunk) {
    var _a2, _b;
    if (this.ended) {
      (_b = (_a2 = this.cbs).onerror) === null || _b === void 0 ? void 0 : _b.call(_a2, new Error(".write() after done!"));
      return;
    }
    this.buffers.push(chunk);
    if (this.tokenizer.running) {
      this.tokenizer.write(chunk);
      this.writeIndex++;
    }
  }
  /**
     * Parses the end of the buffer and clears the stack, calls onend.
     *
     * @param chunk Optional final chunk to parse.
     */
  end(chunk) {
    var _a2, _b;
    if (this.ended) {
      (_b = (_a2 = this.cbs).onerror) === null || _b === void 0 ? void 0 : _b.call(_a2, new Error(".end() after done!"));
      return;
    }
    if (chunk) this.write(chunk);
    this.ended = true;
    this.tokenizer.end();
  }
  /**
     * Pauses parsing. The parser won't emit events until `resume` is called.
     */
  pause() {
    this.tokenizer.pause();
  }
  /**
     * Resumes parsing after `pause` was called.
     */
  resume() {
    this.tokenizer.resume();
    while (this.tokenizer.running && this.writeIndex < this.buffers.length) {
      this.tokenizer.write(this.buffers[this.writeIndex++]);
    }
    if (this.ended) this.tokenizer.end();
  }
  /**
     * Alias of `write`, for backwards compatibility.
     *
     * @param chunk Chunk to parse.
     * @deprecated
     */
  parseChunk(chunk) {
    this.write(chunk);
  }
  /**
     * Alias of `end`, for backwards compatibility.
     *
     * @param chunk Optional final chunk to parse.
     * @deprecated
     */
  done(chunk) {
    this.end(chunk);
  }
};
var HTMLParser2 = /* @__PURE__ */ Object.freeze({
  __proto__: null,
  Parser: Parser$2,
  get QuoteType() {
    return QuoteType;
  },
  Tokenizer: Tokenizer$1
});
var NODE_END = -1;
var ELEMENT_NODE = 1;
var ATTRIBUTE_NODE = 2;
var TEXT_NODE = 3;
var CDATA_SECTION_NODE = 4;
var COMMENT_NODE = 8;
var DOCUMENT_NODE = 9;
var DOCUMENT_TYPE_NODE = 10;
var DOCUMENT_FRAGMENT_NODE = 11;
var BLOCK_ELEMENTS = /* @__PURE__ */ new Set([
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "BODY",
  "BR",
  "BUTTON",
  "CANVAS",
  "CAPTION",
  "COL",
  "COLGROUP",
  "DD",
  "DIV",
  "DL",
  "DT",
  "EMBED",
  "FIELDSET",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "FORM",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "LI",
  "UL",
  "OL",
  "P"
]);
var SHOW_ALL = -1;
var SHOW_ELEMENT = 1;
var SHOW_TEXT = 4;
var SHOW_CDATA_SECTION = 8;
var SHOW_COMMENT = 128;
var DOCUMENT_POSITION_DISCONNECTED = 1;
var DOCUMENT_POSITION_PRECEDING = 2;
var DOCUMENT_POSITION_FOLLOWING = 4;
var DOCUMENT_POSITION_CONTAINS = 8;
var DOCUMENT_POSITION_CONTAINED_BY = 16;
var DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC = 32;
var SVG_NAMESPACE = "http://www.w3.org/2000/svg";
var { assign, create: create$1, defineProperties, entries, keys, setPrototypeOf } = Object;
var $String = String;
var getEnd = (node) => node.nodeType === ELEMENT_NODE ? node[END] : node;
var ignoreCase = ({ ownerDocument }) => ownerDocument[MIME].ignoreCase;
var knownAdjacent = (prev, next) => {
  prev[NEXT] = next;
  next[PREV] = prev;
};
var knownBoundaries = (prev, current, next) => {
  knownAdjacent(prev, current);
  knownAdjacent(getEnd(current), next);
};
var knownSegment = (prev, start, end, next) => {
  knownAdjacent(prev, start);
  knownAdjacent(getEnd(end), next);
};
var knownSiblings = (prev, current, next) => {
  knownAdjacent(prev, current);
  knownAdjacent(current, next);
};
var localCase = ({ localName, ownerDocument }) => {
  return ownerDocument[MIME].ignoreCase ? localName.toUpperCase() : localName;
};
var setAdjacent = (prev, next) => {
  if (prev) prev[NEXT] = next;
  if (next) next[PREV] = prev;
};
var htmlToFragment = (ownerDocument, html) => {
  const fragment = ownerDocument.createDocumentFragment();
  const elem = ownerDocument.createElement("");
  elem.innerHTML = html;
  const { firstChild, lastChild } = elem;
  if (firstChild) {
    knownSegment(fragment, firstChild, lastChild, fragment[END]);
    let child = firstChild;
    do {
      child.parentNode = fragment;
    } while (child !== lastChild && (child = getEnd(child)[NEXT]));
  }
  return fragment;
};
var shadowRoots = /* @__PURE__ */ new WeakMap();
var reactive = false;
var Classes = /* @__PURE__ */ new WeakMap();
var customElements = /* @__PURE__ */ new WeakMap();
var attributeChangedCallback$1 = (element, attributeName, oldValue, newValue) => {
  if (reactive && customElements.has(element) && element.attributeChangedCallback && element.constructor.observedAttributes.includes(attributeName)) {
    element.attributeChangedCallback(attributeName, oldValue, newValue);
  }
};
var createTrigger = (method, isConnected2) => (element) => {
  if (customElements.has(element)) {
    const info = customElements.get(element);
    if (info.connected !== isConnected2 && element.isConnected === isConnected2) {
      info.connected = isConnected2;
      if (method in element) element[method]();
    }
  }
};
var triggerConnected = createTrigger("connectedCallback", true);
var connectedCallback = (element) => {
  if (reactive) {
    triggerConnected(element);
    if (shadowRoots.has(element)) element = shadowRoots.get(element).shadowRoot;
    let { [NEXT]: next, [END]: end } = element;
    while (next !== end) {
      if (next.nodeType === ELEMENT_NODE) triggerConnected(next);
      next = next[NEXT];
    }
  }
};
var triggerDisconnected = createTrigger("disconnectedCallback", false);
var disconnectedCallback = (element) => {
  if (reactive) {
    triggerDisconnected(element);
    if (shadowRoots.has(element)) element = shadowRoots.get(element).shadowRoot;
    let { [NEXT]: next, [END]: end } = element;
    while (next !== end) {
      if (next.nodeType === ELEMENT_NODE) triggerDisconnected(next);
      next = next[NEXT];
    }
  }
};
var CustomElementRegistry = class {
  /**
   * @param {Document} ownerDocument
   */
  constructor(ownerDocument) {
    this.ownerDocument = ownerDocument;
    this.registry = /* @__PURE__ */ new Map();
    this.waiting = /* @__PURE__ */ new Map();
    this.active = false;
  }
  /**
   * @param {string} localName the custom element definition name
   * @param {Function} Class the custom element **Class** definition
   * @param {object?} options the optional object with an `extends` property
   */
  define(localName, Class, options = {}) {
    const { ownerDocument, registry, waiting } = this;
    if (registry.has(localName)) throw new Error("unable to redefine " + localName);
    if (Classes.has(Class)) throw new Error("unable to redefine the same class: " + Class);
    this.active = reactive = true;
    const { extends: extend } = options;
    Classes.set(Class, {
      ownerDocument,
      options: {
        is: extend ? localName : ""
      },
      localName: extend || localName
    });
    const check = extend ? (element) => {
      return element.localName === extend && element.getAttribute("is") === localName;
    } : (element) => element.localName === localName;
    registry.set(localName, {
      Class,
      check
    });
    if (waiting.has(localName)) {
      for (const resolve of waiting.get(localName)) resolve(Class);
      waiting.delete(localName);
    }
    ownerDocument.querySelectorAll(extend ? `${extend}[is="${localName}"]` : localName).forEach(this.upgrade, this);
  }
  /**
   * @param {Element} element
   */
  upgrade(element) {
    if (customElements.has(element)) return;
    const { ownerDocument, registry } = this;
    const ce = element.getAttribute("is") || element.localName;
    if (registry.has(ce)) {
      const { Class, check } = registry.get(ce);
      if (check(element)) {
        const { attributes, isConnected: isConnected2 } = element;
        for (const attr of attributes) element.removeAttributeNode(attr);
        const values = entries(element);
        for (const [key2] of values) delete element[key2];
        setPrototypeOf(element, Class.prototype);
        ownerDocument[UPGRADE] = {
          element,
          values
        };
        new Class(ownerDocument, ce);
        customElements.set(element, {
          connected: isConnected2
        });
        for (const attr of attributes) element.setAttributeNode(attr);
        if (isConnected2 && element.connectedCallback) element.connectedCallback();
      }
    }
  }
  /**
   * @param {string} localName the custom element definition name
   */
  whenDefined(localName) {
    const { registry, waiting } = this;
    return new Promise((resolve) => {
      if (registry.has(localName)) resolve(registry.get(localName).Class);
      else {
        if (!waiting.has(localName)) waiting.set(localName, []);
        waiting.get(localName).push(resolve);
      }
    });
  }
  /**
   * @param {string} localName the custom element definition name
   * @returns {Function?} the custom element **Class**, if any
   */
  get(localName) {
    const info = this.registry.get(localName);
    return info && info.Class;
  }
  /**
   * @param {Function} Class **Class** of custom element
   * @returns {string?} found tag name or null
   */
  getName(Class) {
    if (Classes.has(Class)) {
      const { localName } = Classes.get(Class);
      return localName;
    }
    return null;
  }
};
var { Parser: Parser$1 } = HTMLParser2;
var append$2 = (self, node, active) => {
  const end = self[END];
  node.parentNode = self;
  knownBoundaries(end[PREV], node, end);
  if (active && node.nodeType === ELEMENT_NODE) connectedCallback(node);
  return node;
};
var attribute = (element, end, attribute2, value, active) => {
  attribute2[VALUE] = value;
  attribute2.ownerElement = element;
  knownSiblings(end[PREV], attribute2, end);
  if (attribute2.name === "class") element.className = value;
  if (active) attributeChangedCallback$1(element, attribute2.name, null, value);
};
var parseFromString = (document, isHTML, markupLanguage) => {
  const { active, registry } = document[CUSTOM_ELEMENTS];
  let node = document;
  let ownerSVGElement = null;
  let parsingCData = false;
  const content = new Parser$1({
    // <!DOCTYPE ...>
    onprocessinginstruction(name, data) {
      if (name.toLowerCase() === "!doctype") document.doctype = data.slice(name.length).trim();
    },
    // <tagName>
    onopentag(name, attributes) {
      let create2 = true;
      if (isHTML) {
        if (ownerSVGElement) {
          node = append$2(node, document.createElementNS(SVG_NAMESPACE, name), active);
          node.ownerSVGElement = ownerSVGElement;
          create2 = false;
        } else if (name === "svg" || name === "SVG") {
          ownerSVGElement = document.createElementNS(SVG_NAMESPACE, name);
          node = append$2(node, ownerSVGElement, active);
          create2 = false;
        } else if (active) {
          const ce = name.includes("-") ? name : attributes.is || "";
          if (ce && registry.has(ce)) {
            const { Class } = registry.get(ce);
            node = append$2(node, new Class(), active);
            delete attributes.is;
            create2 = false;
          }
        }
      }
      if (create2) node = append$2(node, document.createElement(name), false);
      let end = node[END];
      for (const name2 of keys(attributes)) attribute(node, end, document.createAttribute(name2), attributes[name2], active);
    },
    // #text, #comment
    oncomment(data) {
      append$2(node, document.createComment(data), active);
    },
    ontext(text) {
      if (parsingCData) {
        append$2(node, document.createCDATASection(text), active);
      } else {
        append$2(node, document.createTextNode(text), active);
      }
    },
    // #cdata
    oncdatastart() {
      parsingCData = true;
    },
    oncdataend() {
      parsingCData = false;
    },
    // </tagName>
    onclosetag() {
      if (isHTML && node === ownerSVGElement) ownerSVGElement = null;
      node = node.parentNode;
    }
  }, {
    lowerCaseAttributeNames: false,
    decodeEntities: true,
    xmlMode: !isHTML
  });
  content.write(markupLanguage);
  content.end();
  return document;
};
var htmlClasses = /* @__PURE__ */ new Map();
var registerHTMLClass = (names, Class) => {
  for (const name of [].concat(names)) {
    htmlClasses.set(name, Class);
    htmlClasses.set(name.toUpperCase(), Class);
  }
};
var loopSegment = ({ [NEXT]: next, [END]: end }, json) => {
  while (next !== end) {
    switch (next.nodeType) {
      case ATTRIBUTE_NODE:
        attrAsJSON(next, json);
        break;
      case TEXT_NODE:
      case COMMENT_NODE:
      case CDATA_SECTION_NODE:
        characterDataAsJSON(next, json);
        break;
      case ELEMENT_NODE:
        elementAsJSON(next, json);
        next = getEnd(next);
        break;
      case DOCUMENT_TYPE_NODE:
        documentTypeAsJSON(next, json);
        break;
    }
    next = next[NEXT];
  }
  const last = json.length - 1;
  const value = json[last];
  if (typeof value === "number" && value < 0) json[last] += NODE_END;
  else json.push(NODE_END);
};
var attrAsJSON = (attr, json) => {
  json.push(ATTRIBUTE_NODE, attr.name);
  const value = attr[VALUE].trim();
  if (value) json.push(value);
};
var characterDataAsJSON = (node, json) => {
  const value = node[VALUE];
  if (value.trim()) json.push(node.nodeType, value);
};
var nonElementAsJSON = (node, json) => {
  json.push(node.nodeType);
  loopSegment(node, json);
};
var documentTypeAsJSON = ({ name, publicId, systemId }, json) => {
  json.push(DOCUMENT_TYPE_NODE, name);
  if (publicId) json.push(publicId);
  if (systemId) json.push(systemId);
};
var elementAsJSON = (element, json) => {
  json.push(ELEMENT_NODE, element.localName);
  loopSegment(element, json);
};
var createRecord = (type, target, element, addedNodes, removedNodes, attributeName, oldValue) => ({
  type,
  target,
  addedNodes,
  removedNodes,
  attributeName,
  oldValue,
  previousSibling: element?.previousSibling || null,
  nextSibling: element?.nextSibling || null
});
var queueAttribute = (observer, target, attributeName, attributeFilter, attributeOldValue, oldValue) => {
  if (!attributeFilter || attributeFilter.includes(attributeName)) {
    const { callback, records, scheduled } = observer;
    records.push(createRecord("attributes", target, null, [], [], attributeName, attributeOldValue ? oldValue : void 0));
    if (!scheduled) {
      observer.scheduled = true;
      Promise.resolve().then(() => {
        observer.scheduled = false;
        callback(records.splice(0), observer);
      });
    }
  }
};
var attributeChangedCallback = (element, attributeName, oldValue) => {
  const { ownerDocument } = element;
  const { active, observers } = ownerDocument[MUTATION_OBSERVER];
  if (active) {
    for (const observer of observers) {
      for (const [target, { childList, subtree, attributes, attributeFilter, attributeOldValue }] of observer.nodes) {
        if (childList) {
          if (subtree && (target === ownerDocument || target.contains(element)) || !subtree && target.children.includes(element)) {
            queueAttribute(observer, element, attributeName, attributeFilter, attributeOldValue, oldValue);
            break;
          }
        } else if (attributes && target === element) {
          queueAttribute(observer, element, attributeName, attributeFilter, attributeOldValue, oldValue);
          break;
        }
      }
    }
  }
};
var moCallback = (element, parentNode) => {
  const { ownerDocument } = element;
  const { active, observers } = ownerDocument[MUTATION_OBSERVER];
  if (active) {
    for (const observer of observers) {
      for (const [target, { subtree, childList, characterData }] of observer.nodes) {
        if (childList) {
          if (parentNode && (target === parentNode || /* c8 ignore next */
          subtree && target.contains(parentNode)) || !parentNode && (subtree && (target === ownerDocument || /* c8 ignore next */
          target.contains(element)) || !subtree && target[characterData ? "childNodes" : "children"].includes(element))) {
            const { callback, records, scheduled } = observer;
            records.push(createRecord("childList", target, element, parentNode ? [] : [
              element
            ], parentNode ? [
              element
            ] : []));
            if (!scheduled) {
              observer.scheduled = true;
              Promise.resolve().then(() => {
                observer.scheduled = false;
                callback(records.splice(0), observer);
              });
            }
            break;
          }
        }
      }
    }
  }
};
var MutationObserverClass = class {
  constructor(ownerDocument) {
    const observers = /* @__PURE__ */ new Set();
    this.observers = observers;
    this.active = false;
    this.class = class MutationObserver {
      constructor(callback) {
        this.callback = callback;
        this.nodes = /* @__PURE__ */ new Map();
        this.records = [];
        this.scheduled = false;
      }
      disconnect() {
        this.records.splice(0);
        this.nodes.clear();
        observers.delete(this);
        ownerDocument[MUTATION_OBSERVER].active = !!observers.size;
      }
      /**
       * @param {Element} target
       * @param {MutationObserverInit} options
       */
      observe(target, options = {
        subtree: false,
        childList: false,
        attributes: false,
        attributeFilter: null,
        attributeOldValue: false,
        characterData: false
      }) {
        if ("attributeOldValue" in options || "attributeFilter" in options) options.attributes = true;
        options.childList = !!options.childList;
        options.subtree = !!options.subtree;
        this.nodes.set(target, options);
        observers.add(this);
        ownerDocument[MUTATION_OBSERVER].active = true;
      }
      /**
       * @returns {MutationRecord[]}
       */
      takeRecords() {
        return this.records.splice(0);
      }
    };
  }
};
var emptyAttributes = /* @__PURE__ */ new Set([
  "allowfullscreen",
  "allowpaymentrequest",
  "async",
  "autofocus",
  "autoplay",
  "checked",
  "class",
  "contenteditable",
  "controls",
  "default",
  "defer",
  "disabled",
  "draggable",
  "formnovalidate",
  "hidden",
  "id",
  "ismap",
  "itemscope",
  "loop",
  "multiple",
  "muted",
  "nomodule",
  "novalidate",
  "open",
  "playsinline",
  "readonly",
  "required",
  "reversed",
  "selected",
  "style",
  "truespeed"
]);
var setAttribute = (element, attribute2) => {
  const { [VALUE]: value, name } = attribute2;
  attribute2.ownerElement = element;
  knownSiblings(element, attribute2, element[NEXT]);
  if (name === "class") element.className = value;
  attributeChangedCallback(element, name, null);
  attributeChangedCallback$1(element, name, null, value);
};
var removeAttribute = (element, attribute2) => {
  const { [VALUE]: value, name } = attribute2;
  knownAdjacent(attribute2[PREV], attribute2[NEXT]);
  attribute2.ownerElement = attribute2[PREV] = attribute2[NEXT] = null;
  if (name === "class") element[CLASS_LIST] = null;
  attributeChangedCallback(element, name, value);
  attributeChangedCallback$1(element, name, value, null);
};
var booleanAttribute = {
  get(element, name) {
    return element.hasAttribute(name);
  },
  set(element, name, value) {
    if (value) element.setAttribute(name, "");
    else element.removeAttribute(name);
  }
};
var numericAttribute = {
  get(element, name) {
    return parseFloat(element.getAttribute(name) || 0);
  },
  set(element, name, value) {
    element.setAttribute(name, value);
  }
};
var stringAttribute = {
  get(element, name) {
    return element.getAttribute(name) || "";
  },
  set(element, name, value) {
    element.setAttribute(name, value);
  }
};
var wm = /* @__PURE__ */ new WeakMap();
function dispatch(event, listener) {
  if (typeof listener === "function") listener.call(event.target, event);
  else listener.handleEvent(event);
  return event._stopImmediatePropagationFlag;
}
function invokeListeners({ currentTarget, target }) {
  const map = wm.get(currentTarget);
  if (map && map.has(this.type)) {
    const listeners = map.get(this.type);
    if (currentTarget === target) {
      this.eventPhase = this.AT_TARGET;
    } else {
      this.eventPhase = this.BUBBLING_PHASE;
    }
    this.currentTarget = currentTarget;
    this.target = target;
    for (const [listener, options] of listeners) {
      if (options && options.once) listeners.delete(listener);
      if (dispatch(this, listener)) break;
    }
    delete this.currentTarget;
    delete this.target;
    return this.cancelBubble;
  }
}
var DOMEventTarget = class {
  constructor() {
    wm.set(this, /* @__PURE__ */ new Map());
  }
  /**
   * @protected
   */
  _getParent() {
    return null;
  }
  addEventListener(type, listener, options) {
    const map = wm.get(this);
    if (!map.has(type)) map.set(type, /* @__PURE__ */ new Map());
    map.get(type).set(listener, options);
  }
  removeEventListener(type, listener) {
    const map = wm.get(this);
    if (map.has(type)) {
      const listeners = map.get(type);
      if (listeners.delete(listener) && !listeners.size) map.delete(type);
    }
  }
  dispatchEvent(event) {
    let node = this;
    event.eventPhase = event.CAPTURING_PHASE;
    while (node) {
      if (node.dispatchEvent) event._path.push({
        currentTarget: node,
        target: this
      });
      node = event.bubbles && node._getParent && node._getParent();
    }
    event._path.some(invokeListeners, event);
    event._path = [];
    event.eventPhase = event.NONE;
    return !event.defaultPrevented;
  }
};
var NodeList = class extends Array {
  item(i) {
    return i < this.length ? this[i] : null;
  }
};
var getParentNodeCount = ({ parentNode }) => {
  let count = 0;
  while (parentNode) {
    count++;
    parentNode = parentNode.parentNode;
  }
  return count;
};
var Node$1 = class Node extends DOMEventTarget {
  static get ELEMENT_NODE() {
    return ELEMENT_NODE;
  }
  static get ATTRIBUTE_NODE() {
    return ATTRIBUTE_NODE;
  }
  static get TEXT_NODE() {
    return TEXT_NODE;
  }
  static get CDATA_SECTION_NODE() {
    return CDATA_SECTION_NODE;
  }
  static get COMMENT_NODE() {
    return COMMENT_NODE;
  }
  static get DOCUMENT_NODE() {
    return DOCUMENT_NODE;
  }
  static get DOCUMENT_FRAGMENT_NODE() {
    return DOCUMENT_FRAGMENT_NODE;
  }
  static get DOCUMENT_TYPE_NODE() {
    return DOCUMENT_TYPE_NODE;
  }
  constructor(ownerDocument, localName, nodeType) {
    super();
    this.ownerDocument = ownerDocument;
    this.localName = localName;
    this.nodeType = nodeType;
    this.parentNode = null;
    this[NEXT] = null;
    this[PREV] = null;
  }
  get ELEMENT_NODE() {
    return ELEMENT_NODE;
  }
  get ATTRIBUTE_NODE() {
    return ATTRIBUTE_NODE;
  }
  get TEXT_NODE() {
    return TEXT_NODE;
  }
  get CDATA_SECTION_NODE() {
    return CDATA_SECTION_NODE;
  }
  get COMMENT_NODE() {
    return COMMENT_NODE;
  }
  get DOCUMENT_NODE() {
    return DOCUMENT_NODE;
  }
  get DOCUMENT_FRAGMENT_NODE() {
    return DOCUMENT_FRAGMENT_NODE;
  }
  get DOCUMENT_TYPE_NODE() {
    return DOCUMENT_TYPE_NODE;
  }
  get baseURI() {
    const ownerDocument = this.nodeType === DOCUMENT_NODE ? this : this.ownerDocument;
    if (ownerDocument) {
      const base = ownerDocument.querySelector("base");
      if (base) return base.getAttribute("href");
      const { location } = ownerDocument.defaultView;
      if (location) return location.href;
    }
    return null;
  }
  /* c8 ignore start */
  // mixin: node
  get isConnected() {
    return false;
  }
  get nodeName() {
    return this.localName;
  }
  get parentElement() {
    return null;
  }
  get previousSibling() {
    return null;
  }
  get previousElementSibling() {
    return null;
  }
  get nextSibling() {
    return null;
  }
  get nextElementSibling() {
    return null;
  }
  get childNodes() {
    return new NodeList();
  }
  get firstChild() {
    return null;
  }
  get lastChild() {
    return null;
  }
  // default values
  get nodeValue() {
    return null;
  }
  set nodeValue(value) {
  }
  get textContent() {
    return null;
  }
  set textContent(value) {
  }
  normalize() {
  }
  cloneNode() {
    return null;
  }
  contains() {
    return false;
  }
  /**
   * Inserts a node before a reference node as a child of this parent node.
   * @param {Node} newNode The node to be inserted.
   * @param {Node} referenceNode The node before which newNode is inserted. If this is null, then newNode is inserted at the end of node's child nodes.
   * @returns The added child
   */
  // eslint-disable-next-line no-unused-vars
  insertBefore(newNode, referenceNode) {
    return newNode;
  }
  /**
   * Adds a node to the end of the list of children of this node.
   * @param {Node} child The node to append to the given parent node.
   * @returns The appended child.
   */
  appendChild(child) {
    return child;
  }
  /**
   * Replaces a child node within this node
   * @param {Node} newChild The new node to replace oldChild.
   * @param {Node} oldChild The child to be replaced.
   * @returns The replaced Node. This is the same node as oldChild.
   */
  replaceChild(newChild, oldChild) {
    return oldChild;
  }
  /**
   * Removes a child node from the DOM.
   * @param {Node} child A Node that is the child node to be removed from the DOM.
   * @returns The removed node.
   */
  removeChild(child) {
    return child;
  }
  toString() {
    return "";
  }
  /* c8 ignore stop */
  hasChildNodes() {
    return !!this.lastChild;
  }
  isSameNode(node) {
    return this === node;
  }
  // TODO: attributes?
  compareDocumentPosition(target) {
    let result = 0;
    if (this !== target) {
      let self = getParentNodeCount(this);
      let other = getParentNodeCount(target);
      if (self < other) {
        result += DOCUMENT_POSITION_FOLLOWING;
        if (this.contains(target)) result += DOCUMENT_POSITION_CONTAINED_BY;
      } else if (other < self) {
        result += DOCUMENT_POSITION_PRECEDING;
        if (target.contains(this)) result += DOCUMENT_POSITION_CONTAINS;
      } else if (self && other) {
        const { childNodes } = this.parentNode;
        if (childNodes.indexOf(this) < childNodes.indexOf(target)) result += DOCUMENT_POSITION_FOLLOWING;
        else result += DOCUMENT_POSITION_PRECEDING;
      }
      if (!self || !other) {
        result += DOCUMENT_POSITION_IMPLEMENTATION_SPECIFIC;
        result += DOCUMENT_POSITION_DISCONNECTED;
      }
    }
    return result;
  }
  isEqualNode(node) {
    if (this === node) return true;
    if (this.nodeType === node.nodeType) {
      switch (this.nodeType) {
        case DOCUMENT_NODE:
        case DOCUMENT_FRAGMENT_NODE: {
          const aNodes = this.childNodes;
          const bNodes = node.childNodes;
          return aNodes.length === bNodes.length && aNodes.every((node2, i) => node2.isEqualNode(bNodes[i]));
        }
      }
      return this.toString() === node.toString();
    }
    return false;
  }
  /**
   * @protected
   */
  _getParent() {
    return this.parentNode;
  }
  /**
   * Calling it on an element inside a standard web page will return an HTMLDocument object representing the entire page (or <iframe>).
   * Calling it on an element inside a shadow DOM will return the associated ShadowRoot.
   * @return {ShadowRoot | HTMLDocument}
   */
  getRootNode() {
    let root = this;
    while (root.parentNode) root = root.parentNode;
    return root;
  }
};
var { replace } = "";
var ca = /[<>&\xA0]/g;
var esca = {
  "\xA0": "&#160;",
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;"
};
var pe = (m) => esca[m];
var escape = (es) => replace.call(es, ca, pe);
var QUOTE = /"/g;
var Attr$1 = class Attr extends Node$1 {
  constructor(ownerDocument, name, value = "") {
    super(ownerDocument, name, ATTRIBUTE_NODE);
    this.ownerElement = null;
    this.name = $String(name);
    this[VALUE] = $String(value);
    this[CHANGED] = false;
  }
  get value() {
    return this[VALUE];
  }
  set value(newValue) {
    const { [VALUE]: oldValue, name, ownerElement } = this;
    this[VALUE] = $String(newValue);
    this[CHANGED] = true;
    if (ownerElement) {
      attributeChangedCallback(ownerElement, name, oldValue);
      attributeChangedCallback$1(ownerElement, name, oldValue, this[VALUE]);
    }
  }
  cloneNode() {
    const { ownerDocument, name, [VALUE]: value } = this;
    return new Attr(ownerDocument, name, value);
  }
  toString() {
    const { name, [VALUE]: value } = this;
    if (emptyAttributes.has(name) && !value) {
      return ignoreCase(this) ? name : `${name}=""`;
    }
    const escapedValue = (ignoreCase(this) ? value : escape(value)).replace(QUOTE, "&quot;");
    return `${name}="${escapedValue}"`;
  }
  toJSON() {
    const json = [];
    attrAsJSON(this, json);
    return json;
  }
};
var isConnected = ({ ownerDocument, parentNode }) => {
  while (parentNode) {
    if (parentNode === ownerDocument) return true;
    parentNode = parentNode.parentNode || parentNode.host;
  }
  return false;
};
var parentElement = ({ parentNode }) => {
  if (parentNode) {
    switch (parentNode.nodeType) {
      case DOCUMENT_NODE:
      case DOCUMENT_FRAGMENT_NODE:
        return null;
    }
  }
  return parentNode;
};
var previousSibling = ({ [PREV]: prev }) => {
  switch (prev ? prev.nodeType : 0) {
    case NODE_END:
      return prev[START];
    case TEXT_NODE:
    case COMMENT_NODE:
    case CDATA_SECTION_NODE:
      return prev;
  }
  return null;
};
var nextSibling = (node) => {
  const next = getEnd(node)[NEXT];
  return next && (next.nodeType === NODE_END ? null : next);
};
var nextElementSibling$1 = (node) => {
  let next = nextSibling(node);
  while (next && next.nodeType !== ELEMENT_NODE) next = nextSibling(next);
  return next;
};
var previousElementSibling = (node) => {
  let prev = previousSibling(node);
  while (prev && prev.nodeType !== ELEMENT_NODE) prev = previousSibling(prev);
  return prev;
};
var asFragment = (ownerDocument, nodes) => {
  const fragment = ownerDocument.createDocumentFragment();
  fragment.append(...nodes);
  return fragment;
};
var before = (node, nodes) => {
  const { ownerDocument, parentNode } = node;
  if (parentNode) parentNode.insertBefore(asFragment(ownerDocument, nodes), node);
};
var after = (node, nodes) => {
  const { ownerDocument, parentNode } = node;
  if (parentNode) parentNode.insertBefore(asFragment(ownerDocument, nodes), getEnd(node)[NEXT]);
};
var replaceWith = (node, nodes) => {
  const { ownerDocument, parentNode } = node;
  if (parentNode) {
    if (nodes.includes(node)) replaceWith(node, [
      node = node.cloneNode()
    ]);
    parentNode.insertBefore(asFragment(ownerDocument, nodes), node);
    node.remove();
  }
};
var remove = (prev, current, next) => {
  const { parentNode, nodeType } = current;
  if (prev || next) {
    setAdjacent(prev, next);
    current[PREV] = null;
    getEnd(current)[NEXT] = null;
  }
  if (parentNode) {
    current.parentNode = null;
    moCallback(current, parentNode);
    if (nodeType === ELEMENT_NODE) disconnectedCallback(current);
  }
};
var CharacterData$1 = class CharacterData extends Node$1 {
  constructor(ownerDocument, localName, nodeType, data) {
    super(ownerDocument, localName, nodeType);
    this[VALUE] = $String(data);
  }
  // <Mixins>
  get isConnected() {
    return isConnected(this);
  }
  get parentElement() {
    return parentElement(this);
  }
  get previousSibling() {
    return previousSibling(this);
  }
  get nextSibling() {
    return nextSibling(this);
  }
  get previousElementSibling() {
    return previousElementSibling(this);
  }
  get nextElementSibling() {
    return nextElementSibling$1(this);
  }
  before(...nodes) {
    before(this, nodes);
  }
  after(...nodes) {
    after(this, nodes);
  }
  replaceWith(...nodes) {
    replaceWith(this, nodes);
  }
  remove() {
    remove(this[PREV], this, this[NEXT]);
  }
  // </Mixins>
  // CharacterData only
  /* c8 ignore start */
  get data() {
    return this[VALUE];
  }
  set data(value) {
    this[VALUE] = $String(value);
    moCallback(this, this.parentNode);
  }
  get nodeValue() {
    return this.data;
  }
  set nodeValue(value) {
    this.data = value;
  }
  get textContent() {
    return this.data;
  }
  set textContent(value) {
    this.data = value;
  }
  get length() {
    return this.data.length;
  }
  substringData(offset, count) {
    return this.data.substr(offset, count);
  }
  appendData(data) {
    this.data += data;
  }
  insertData(offset, data) {
    const { data: t } = this;
    this.data = t.slice(0, offset) + data + t.slice(offset);
  }
  deleteData(offset, count) {
    const { data: t } = this;
    this.data = t.slice(0, offset) + t.slice(offset + count);
  }
  replaceData(offset, count, data) {
    const { data: t } = this;
    this.data = t.slice(0, offset) + data + t.slice(offset + count);
  }
  /* c8 ignore stop */
  toJSON() {
    const json = [];
    characterDataAsJSON(this, json);
    return json;
  }
};
var CDATASection$1 = class CDATASection extends CharacterData$1 {
  constructor(ownerDocument, data = "") {
    super(ownerDocument, "#cdatasection", CDATA_SECTION_NODE, data);
  }
  cloneNode() {
    const { ownerDocument, [VALUE]: data } = this;
    return new CDATASection(ownerDocument, data);
  }
  toString() {
    return `<![CDATA[${this[VALUE]}]]>`;
  }
};
var Comment$2 = class Comment extends CharacterData$1 {
  constructor(ownerDocument, data = "") {
    super(ownerDocument, "#comment", COMMENT_NODE, data);
  }
  cloneNode() {
    const { ownerDocument, [VALUE]: data } = this;
    return new Comment(ownerDocument, data);
  }
  toString() {
    return `<!--${this[VALUE]}-->`;
  }
};
function trueFunc() {
  return true;
}
function falseFunc() {
  return false;
}
var SelectorType;
(function(SelectorType2) {
  SelectorType2["Attribute"] = "attribute";
  SelectorType2["Pseudo"] = "pseudo";
  SelectorType2["PseudoElement"] = "pseudo-element";
  SelectorType2["Tag"] = "tag";
  SelectorType2["Universal"] = "universal";
  SelectorType2["Adjacent"] = "adjacent";
  SelectorType2["Child"] = "child";
  SelectorType2["Descendant"] = "descendant";
  SelectorType2["Parent"] = "parent";
  SelectorType2["Sibling"] = "sibling";
  SelectorType2["ColumnCombinator"] = "column-combinator";
})(SelectorType || (SelectorType = {}));
var AttributeAction;
(function(AttributeAction2) {
  AttributeAction2["Any"] = "any";
  AttributeAction2["Element"] = "element";
  AttributeAction2["End"] = "end";
  AttributeAction2["Equals"] = "equals";
  AttributeAction2["Exists"] = "exists";
  AttributeAction2["Hyphen"] = "hyphen";
  AttributeAction2["Not"] = "not";
  AttributeAction2["Start"] = "start";
})(AttributeAction || (AttributeAction = {}));
var reName = /^[^#\\]?(?:\\(?:[\da-f]{1,6}\s?|.)|[\w\u00B0-\uFFFF-])+/;
var reEscape = /\\([\da-f]{1,6}\s?|(\s)|.)/gi;
var CharCode;
(function(CharCode2) {
  CharCode2[CharCode2["LeftParenthesis"] = 40] = "LeftParenthesis";
  CharCode2[CharCode2["RightParenthesis"] = 41] = "RightParenthesis";
  CharCode2[CharCode2["LeftSquareBracket"] = 91] = "LeftSquareBracket";
  CharCode2[CharCode2["RightSquareBracket"] = 93] = "RightSquareBracket";
  CharCode2[CharCode2["Comma"] = 44] = "Comma";
  CharCode2[CharCode2["Period"] = 46] = "Period";
  CharCode2[CharCode2["Colon"] = 58] = "Colon";
  CharCode2[CharCode2["SingleQuote"] = 39] = "SingleQuote";
  CharCode2[CharCode2["DoubleQuote"] = 34] = "DoubleQuote";
  CharCode2[CharCode2["Plus"] = 43] = "Plus";
  CharCode2[CharCode2["Tilde"] = 126] = "Tilde";
  CharCode2[CharCode2["QuestionMark"] = 63] = "QuestionMark";
  CharCode2[CharCode2["ExclamationMark"] = 33] = "ExclamationMark";
  CharCode2[CharCode2["Slash"] = 47] = "Slash";
  CharCode2[CharCode2["Equal"] = 61] = "Equal";
  CharCode2[CharCode2["Dollar"] = 36] = "Dollar";
  CharCode2[CharCode2["Pipe"] = 124] = "Pipe";
  CharCode2[CharCode2["Circumflex"] = 94] = "Circumflex";
  CharCode2[CharCode2["Asterisk"] = 42] = "Asterisk";
  CharCode2[CharCode2["GreaterThan"] = 62] = "GreaterThan";
  CharCode2[CharCode2["LessThan"] = 60] = "LessThan";
  CharCode2[CharCode2["Hash"] = 35] = "Hash";
  CharCode2[CharCode2["LowerI"] = 105] = "LowerI";
  CharCode2[CharCode2["LowerS"] = 115] = "LowerS";
  CharCode2[CharCode2["BackSlash"] = 92] = "BackSlash";
  CharCode2[CharCode2["Space"] = 32] = "Space";
  CharCode2[CharCode2["Tab"] = 9] = "Tab";
  CharCode2[CharCode2["NewLine"] = 10] = "NewLine";
  CharCode2[CharCode2["FormFeed"] = 12] = "FormFeed";
  CharCode2[CharCode2["CarriageReturn"] = 13] = "CarriageReturn";
})(CharCode || (CharCode = {}));
var actionTypes = /* @__PURE__ */ new Map([
  [
    CharCode.Tilde,
    AttributeAction.Element
  ],
  [
    CharCode.Circumflex,
    AttributeAction.Start
  ],
  [
    CharCode.Dollar,
    AttributeAction.End
  ],
  [
    CharCode.Asterisk,
    AttributeAction.Any
  ],
  [
    CharCode.ExclamationMark,
    AttributeAction.Not
  ],
  [
    CharCode.Pipe,
    AttributeAction.Hyphen
  ]
]);
var unpackPseudos = /* @__PURE__ */ new Set([
  "has",
  "not",
  "matches",
  "is",
  "where",
  "host",
  "host-context"
]);
var pseudosToPseudoElements = /* @__PURE__ */ new Set([
  "before",
  "after",
  "first-line",
  "first-letter"
]);
function isTraversal$1(selector) {
  switch (selector.type) {
    case SelectorType.Adjacent:
    case SelectorType.Child:
    case SelectorType.Descendant:
    case SelectorType.Parent:
    case SelectorType.Sibling:
    case SelectorType.ColumnCombinator: {
      return true;
    }
    case SelectorType.Attribute:
    case SelectorType.Pseudo:
    case SelectorType.PseudoElement:
    case SelectorType.Tag:
    case SelectorType.Universal: {
      return false;
    }
  }
}
var stripQuotesFromPseudos = /* @__PURE__ */ new Set([
  "contains",
  "icontains"
]);
function funescape(_, escaped, escapedWhitespace) {
  const high = Number.parseInt(escaped, 16) - 65536;
  return Number.isNaN(high) || escapedWhitespace ? escaped : high < 0 ? String.fromCharCode(high + 65536) : String.fromCharCode(high >> 10 | 55296, high & 1023 | 56320);
}
function unescapeCSS(cssString) {
  return cssString.replace(reEscape, funescape);
}
function isQuote(c) {
  return c === CharCode.SingleQuote || c === CharCode.DoubleQuote;
}
function isWhitespace(c) {
  return c === CharCode.Space || c === CharCode.Tab || c === CharCode.NewLine || c === CharCode.FormFeed || c === CharCode.CarriageReturn;
}
function parse$3(selector) {
  const subselects2 = [];
  const endIndex = parseSelector(subselects2, `${selector}`, 0);
  if (endIndex < selector.length) {
    throw new Error(`Unmatched selector: ${selector.slice(endIndex)}`);
  }
  return subselects2;
}
function parseSelector(subselects2, selector, selectorIndex) {
  let tokens = [];
  function getName2(offset) {
    const match = selector.slice(selectorIndex + offset).match(reName);
    if (!match) {
      throw new Error(`Expected name, found ${selector.slice(selectorIndex)}`);
    }
    const [name] = match;
    selectorIndex += offset + name.length;
    return unescapeCSS(name);
  }
  function stripWhitespace(offset) {
    selectorIndex += offset;
    while (selectorIndex < selector.length && isWhitespace(selector.charCodeAt(selectorIndex))) {
      selectorIndex++;
    }
  }
  function readValueWithParenthesis() {
    selectorIndex += 1;
    const start = selectorIndex;
    for (let counter = 1; selectorIndex < selector.length; selectorIndex++) {
      switch (selector.charCodeAt(selectorIndex)) {
        case CharCode.BackSlash: {
          selectorIndex += 1;
          break;
        }
        case CharCode.LeftParenthesis: {
          counter += 1;
          break;
        }
        case CharCode.RightParenthesis: {
          counter -= 1;
          if (counter === 0) {
            return unescapeCSS(selector.slice(start, selectorIndex++));
          }
          break;
        }
      }
    }
    throw new Error("Parenthesis not matched");
  }
  function ensureNotTraversal() {
    if (tokens.length > 0 && isTraversal$1(tokens[tokens.length - 1])) {
      throw new Error("Did not expect successive traversals.");
    }
  }
  function addTraversal(type) {
    if (tokens.length > 0 && tokens[tokens.length - 1].type === SelectorType.Descendant) {
      tokens[tokens.length - 1].type = type;
      return;
    }
    ensureNotTraversal();
    tokens.push({
      type
    });
  }
  function addSpecialAttribute(name, action) {
    tokens.push({
      type: SelectorType.Attribute,
      name,
      action,
      value: getName2(1),
      namespace: null,
      ignoreCase: "quirks"
    });
  }
  function finalizeSubselector() {
    if (tokens.length > 0 && tokens[tokens.length - 1].type === SelectorType.Descendant) {
      tokens.pop();
    }
    if (tokens.length === 0) {
      throw new Error("Empty sub-selector");
    }
    subselects2.push(tokens);
  }
  stripWhitespace(0);
  if (selector.length === selectorIndex) {
    return selectorIndex;
  }
  loop: while (selectorIndex < selector.length) {
    const firstChar = selector.charCodeAt(selectorIndex);
    switch (firstChar) {
      // Whitespace
      case CharCode.Space:
      case CharCode.Tab:
      case CharCode.NewLine:
      case CharCode.FormFeed:
      case CharCode.CarriageReturn: {
        if (tokens.length === 0 || tokens[0].type !== SelectorType.Descendant) {
          ensureNotTraversal();
          tokens.push({
            type: SelectorType.Descendant
          });
        }
        stripWhitespace(1);
        break;
      }
      // Traversals
      case CharCode.GreaterThan: {
        addTraversal(SelectorType.Child);
        stripWhitespace(1);
        break;
      }
      case CharCode.LessThan: {
        addTraversal(SelectorType.Parent);
        stripWhitespace(1);
        break;
      }
      case CharCode.Tilde: {
        addTraversal(SelectorType.Sibling);
        stripWhitespace(1);
        break;
      }
      case CharCode.Plus: {
        addTraversal(SelectorType.Adjacent);
        stripWhitespace(1);
        break;
      }
      // Special attribute selectors: .class, #id
      case CharCode.Period: {
        addSpecialAttribute("class", AttributeAction.Element);
        break;
      }
      case CharCode.Hash: {
        addSpecialAttribute("id", AttributeAction.Equals);
        break;
      }
      case CharCode.LeftSquareBracket: {
        stripWhitespace(1);
        let name;
        let namespace = null;
        if (selector.charCodeAt(selectorIndex) === CharCode.Pipe) {
          name = getName2(1);
        } else if (selector.startsWith("*|", selectorIndex)) {
          namespace = "*";
          name = getName2(2);
        } else {
          name = getName2(0);
          if (selector.charCodeAt(selectorIndex) === CharCode.Pipe && selector.charCodeAt(selectorIndex + 1) !== CharCode.Equal) {
            namespace = name;
            name = getName2(1);
          }
        }
        stripWhitespace(0);
        let action = AttributeAction.Exists;
        const possibleAction = actionTypes.get(selector.charCodeAt(selectorIndex));
        if (possibleAction) {
          action = possibleAction;
          if (selector.charCodeAt(selectorIndex + 1) !== CharCode.Equal) {
            throw new Error("Expected `=`");
          }
          stripWhitespace(2);
        } else if (selector.charCodeAt(selectorIndex) === CharCode.Equal) {
          action = AttributeAction.Equals;
          stripWhitespace(1);
        }
        let value = "";
        let ignoreCase2 = null;
        if (action !== "exists") {
          if (isQuote(selector.charCodeAt(selectorIndex))) {
            const quote2 = selector.charCodeAt(selectorIndex);
            selectorIndex += 1;
            const sectionStart = selectorIndex;
            while (selectorIndex < selector.length && selector.charCodeAt(selectorIndex) !== quote2) {
              selectorIndex += // Skip next character if it is escaped
              selector.charCodeAt(selectorIndex) === CharCode.BackSlash ? 2 : 1;
            }
            if (selector.charCodeAt(selectorIndex) !== quote2) {
              throw new Error("Attribute value didn't end");
            }
            value = unescapeCSS(selector.slice(sectionStart, selectorIndex));
            selectorIndex += 1;
          } else {
            const valueStart = selectorIndex;
            while (selectorIndex < selector.length && !isWhitespace(selector.charCodeAt(selectorIndex)) && selector.charCodeAt(selectorIndex) !== CharCode.RightSquareBracket) {
              selectorIndex += // Skip next character if it is escaped
              selector.charCodeAt(selectorIndex) === CharCode.BackSlash ? 2 : 1;
            }
            value = unescapeCSS(selector.slice(valueStart, selectorIndex));
          }
          stripWhitespace(0);
          switch (selector.charCodeAt(selectorIndex) | 32) {
            // If the forceIgnore flag is set (either `i` or `s`), use that value
            case CharCode.LowerI: {
              ignoreCase2 = true;
              stripWhitespace(1);
              break;
            }
            case CharCode.LowerS: {
              ignoreCase2 = false;
              stripWhitespace(1);
              break;
            }
          }
        }
        if (selector.charCodeAt(selectorIndex) !== CharCode.RightSquareBracket) {
          throw new Error("Attribute selector didn't terminate");
        }
        selectorIndex += 1;
        const attributeSelector = {
          type: SelectorType.Attribute,
          name,
          action,
          value,
          namespace,
          ignoreCase: ignoreCase2
        };
        tokens.push(attributeSelector);
        break;
      }
      case CharCode.Colon: {
        if (selector.charCodeAt(selectorIndex + 1) === CharCode.Colon) {
          tokens.push({
            type: SelectorType.PseudoElement,
            name: getName2(2).toLowerCase(),
            data: selector.charCodeAt(selectorIndex) === CharCode.LeftParenthesis ? readValueWithParenthesis() : null
          });
          break;
        }
        const name = getName2(1).toLowerCase();
        if (pseudosToPseudoElements.has(name)) {
          tokens.push({
            type: SelectorType.PseudoElement,
            name,
            data: null
          });
          break;
        }
        let data = null;
        if (selector.charCodeAt(selectorIndex) === CharCode.LeftParenthesis) {
          if (unpackPseudos.has(name)) {
            if (isQuote(selector.charCodeAt(selectorIndex + 1))) {
              throw new Error(`Pseudo-selector ${name} cannot be quoted`);
            }
            data = [];
            selectorIndex = parseSelector(data, selector, selectorIndex + 1);
            if (selector.charCodeAt(selectorIndex) !== CharCode.RightParenthesis) {
              throw new Error(`Missing closing parenthesis in :${name} (${selector})`);
            }
            selectorIndex += 1;
          } else {
            data = readValueWithParenthesis();
            if (stripQuotesFromPseudos.has(name)) {
              const quot = data.charCodeAt(0);
              if (quot === data.charCodeAt(data.length - 1) && isQuote(quot)) {
                data = data.slice(1, -1);
              }
            }
            data = unescapeCSS(data);
          }
        }
        tokens.push({
          type: SelectorType.Pseudo,
          name,
          data
        });
        break;
      }
      case CharCode.Comma: {
        finalizeSubselector();
        tokens = [];
        stripWhitespace(1);
        break;
      }
      default: {
        if (selector.startsWith("/*", selectorIndex)) {
          const endIndex = selector.indexOf("*/", selectorIndex + 2);
          if (endIndex === -1) {
            throw new Error("Comment was not terminated");
          }
          selectorIndex = endIndex + 2;
          if (tokens.length === 0) {
            stripWhitespace(0);
          }
          break;
        }
        let namespace = null;
        let name;
        if (firstChar === CharCode.Asterisk) {
          selectorIndex += 1;
          name = "*";
        } else if (firstChar === CharCode.Pipe) {
          name = "";
          if (selector.charCodeAt(selectorIndex + 1) === CharCode.Pipe) {
            addTraversal(SelectorType.ColumnCombinator);
            stripWhitespace(2);
            break;
          }
        } else if (reName.test(selector.slice(selectorIndex))) {
          name = getName2(0);
        } else {
          break loop;
        }
        if (selector.charCodeAt(selectorIndex) === CharCode.Pipe && selector.charCodeAt(selectorIndex + 1) !== CharCode.Pipe) {
          namespace = name;
          if (selector.charCodeAt(selectorIndex + 1) === CharCode.Asterisk) {
            name = "*";
            selectorIndex += 2;
          } else {
            name = getName2(1);
          }
        }
        tokens.push(name === "*" ? {
          type: SelectorType.Universal,
          namespace
        } : {
          type: SelectorType.Tag,
          name,
          namespace
        });
      }
    }
  }
  finalizeSubselector();
  return selectorIndex;
}
var ElementType;
(function(ElementType2) {
  ElementType2["Root"] = "root";
  ElementType2["Text"] = "text";
  ElementType2["Directive"] = "directive";
  ElementType2["Comment"] = "comment";
  ElementType2["Script"] = "script";
  ElementType2["Style"] = "style";
  ElementType2["Tag"] = "tag";
  ElementType2["CDATA"] = "cdata";
  ElementType2["Doctype"] = "doctype";
})(ElementType || (ElementType = {}));
function isTag$2(element) {
  return element.type === ElementType.Tag || element.type === ElementType.Script || element.type === ElementType.Style;
}
var Root = ElementType.Root;
var Text$2 = ElementType.Text;
var Directive = ElementType.Directive;
var Comment$1 = ElementType.Comment;
var Script = ElementType.Script;
var Style = ElementType.Style;
var Tag = ElementType.Tag;
var CDATA = ElementType.CDATA;
ElementType.Doctype;
function isTag$1(node) {
  return isTag$2(node);
}
function isCDATA(node) {
  return node.type === ElementType.CDATA;
}
function isText(node) {
  return node.type === ElementType.Text;
}
function isComment(node) {
  return node.type === ElementType.Comment;
}
function hasChildren(node) {
  return Object.hasOwn(node, "children");
}
function filter(test, node, recurse = true, limit = Number.POSITIVE_INFINITY) {
  return find(test, Array.isArray(node) ? node : [
    node
  ], recurse, limit);
}
function find(test, nodes, recurse, limit) {
  const result = [];
  const nodeStack = [
    Array.isArray(nodes) ? nodes : [
      nodes
    ]
  ];
  const indexStack = [
    0
  ];
  for (; ; ) {
    if (indexStack[0] >= nodeStack[0].length) {
      if (indexStack.length === 1) {
        return result;
      }
      nodeStack.shift();
      indexStack.shift();
      continue;
    }
    const element = nodeStack[0][indexStack[0]++];
    if (test(element)) {
      result.push(element);
      if (--limit <= 0) return result;
    }
    if (recurse && hasChildren(element) && element.children.length > 0) {
      indexStack.unshift(0);
      nodeStack.unshift(element.children);
    }
  }
}
function findOne$2(test, nodes, recurse = true) {
  const searchedNodes = Array.isArray(nodes) ? nodes : [
    nodes
  ];
  for (const node of searchedNodes) {
    if (isTag$1(node) && test(node)) {
      return node;
    }
    if (recurse && hasChildren(node) && node.children.length > 0) {
      const found = findOne$2(test, node.children, true);
      if (found) return found;
    }
  }
  return null;
}
function existsOne$1(test, nodes) {
  return (Array.isArray(nodes) ? nodes : [
    nodes
  ]).some((node) => isTag$1(node) && test(node) || hasChildren(node) && existsOne$1(test, node.children));
}
function findAll$1(test, nodes) {
  const result = [];
  const nodeStack = [
    Array.isArray(nodes) ? nodes : [
      nodes
    ]
  ];
  const indexStack = [
    0
  ];
  for (; ; ) {
    if (indexStack[0] >= nodeStack[0].length) {
      if (nodeStack.length === 1) {
        return result;
      }
      nodeStack.shift();
      indexStack.shift();
      continue;
    }
    const element = nodeStack[0][indexStack[0]++];
    if (isTag$1(element) && test(element)) result.push(element);
    if (hasChildren(element) && element.children.length > 0) {
      indexStack.unshift(0);
      nodeStack.unshift(element.children);
    }
  }
}
var Checks = {
  tag_name(name) {
    if (typeof name === "function") {
      return (element) => isTag$1(element) && name(element.name);
    }
    if (name === "*") {
      return isTag$1;
    }
    return (element) => isTag$1(element) && element.name === name;
  },
  tag_type(type) {
    if (typeof type === "function") {
      return (element) => type(element.type);
    }
    return (element) => element.type === type;
  },
  tag_contains(data) {
    if (typeof data === "function") {
      return (element) => isText(element) && data(element.data);
    }
    return (element) => isText(element) && element.data === data;
  }
};
function getAttribCheck(attrib, value) {
  if (typeof value === "function") {
    return (element) => isTag$1(element) && value(element.attribs[attrib]);
  }
  return (element) => isTag$1(element) && element.attribs[attrib] === value;
}
function combineFuncs(a, b) {
  return (element) => a(element) || b(element);
}
function compileTest(options) {
  const funcs = Object.keys(options).map((key2) => {
    const value = options[key2];
    return Object.hasOwn(Checks, key2) ? Checks[key2](value) : getAttribCheck(key2, value);
  });
  return funcs.length === 0 ? null : funcs.reduce(combineFuncs);
}
function testElement(options, node) {
  const test = compileTest(options);
  return test ? test(node) : true;
}
function getElements(options, nodes, recurse, limit = Number.POSITIVE_INFINITY) {
  const test = compileTest(options);
  return test ? filter(test, nodes, recurse, limit) : [];
}
function getElementById(id, nodes, recurse = true) {
  if (!Array.isArray(nodes)) nodes = [
    nodes
  ];
  return findOne$2(getAttribCheck("id", id), nodes, recurse);
}
function getElementsByTagName(tagName2, nodes, recurse = true, limit = Number.POSITIVE_INFINITY) {
  return filter(Checks["tag_name"](tagName2), nodes, recurse, limit);
}
function getElementsByClassName(className, nodes, recurse = true, limit = Number.POSITIVE_INFINITY) {
  return filter(getAttribCheck("class", className), nodes, recurse, limit);
}
function getElementsByTagType(type, nodes, recurse = true, limit = Number.POSITIVE_INFINITY) {
  return filter(Checks["tag_type"](type), nodes, recurse, limit);
}
function getEscape(char) {
  return char === 34 ? "&quot;" : char === 38 ? "&amp;" : char === 39 ? "&apos;" : char === 60 ? "&lt;" : char === 62 ? "&gt;" : "&nbsp;";
}
var XML_BITSET_VALUE = 1342177476;
var xmlEncodeRegex = /["&'<>\u0080-\uFFFF]/g;
function isXmlEscapable(code) {
  return code >= 128 || code >= 32 && code < 64 && (XML_BITSET_VALUE >>> code & 1) === 1;
}
function encodeXML(input) {
  const { length } = input;
  let out;
  let last = 0;
  let index = 0;
  while (index < length) {
    const char = input.charCodeAt(index);
    if (!isXmlEscapable(char)) {
      const bound = Math.min(index + 32, length);
      let next = index + 1;
      while (next < bound && !isXmlEscapable(input.charCodeAt(next))) {
        next++;
      }
      if (next < bound) {
        index = next;
        continue;
      }
      if (next >= length) break;
      xmlEncodeRegex.lastIndex = next;
      if (!xmlEncodeRegex.test(input)) break;
      index = xmlEncodeRegex.lastIndex - 1;
      continue;
    }
    if (out === void 0) out = input.substring(0, index);
    else if (last !== index) out += input.substring(last, index);
    if (char < 64) {
      out += getEscape(char);
      last = index += 1;
      continue;
    }
    const cp = input.codePointAt(index);
    out += `&#x${cp.toString(16)};`;
    if (cp !== char) index++;
    last = index += 1;
  }
  if (out === void 0) return input;
  if (last < length) out += input.substr(last);
  return out;
}
function escapeWithRegex(re, data) {
  re.lastIndex = 0;
  if (!re.test(data)) return data;
  let out = "";
  let last = 0;
  do {
    const index = re.lastIndex - 1;
    if (last !== index) out += data.substring(last, index);
    const char = data.charCodeAt(index);
    out += getEscape(char);
    last = index + 1;
  } while (re.test(data));
  return out + data.substring(last);
}
var attributeEscapeRegex = /["&\u{A0}]/gu;
function escapeAttribute(data) {
  return escapeWithRegex(attributeEscapeRegex, data);
}
var textEscapeRegex = /[&<>\u{A0}]/gu;
function escapeText(data) {
  return escapeWithRegex(textEscapeRegex, data);
}
var elementNames = new Map("altGlyph altGlyphDef altGlyphItem animateColor animateMotion animateTransform clipPath feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence foreignObject glyphRef linearGradient radialGradient textPath".split(" ").map((name) => [
  name.toLowerCase(),
  name
]));
var attributeNames = new Map("definitionURL attributeName attributeType baseFrequency baseProfile calcMode clipPathUnits diffuseConstant edgeMode filterUnits glyphRef gradientTransform gradientUnits kernelMatrix kernelUnitLength keyPoints keySplines keyTimes lengthAdjust limitingConeAngle markerHeight markerUnits markerWidth maskContentUnits maskUnits numOctaves pathLength patternContentUnits patternTransform patternUnits pointsAtX pointsAtY pointsAtZ preserveAlpha preserveAspectRatio primitiveUnits refX refY repeatCount repeatDur requiredExtensions requiredFeatures specularConstant specularExponent spreadMethod startOffset stdDeviation stitchTiles surfaceScale systemLanguage tableValues targetX targetY textLength viewBox viewTarget xChannelSelector yChannelSelector zoomAndPan".split(" ").map((name) => [
  name.toLowerCase(),
  name
]));
var unencodedElements = new Set("style script xmp iframe noembed noframes plaintext noscript".split(" "));
var voidElements$1 = new Set("area base basefont br col command embed frame hr img input isindex keygen link meta param source track wbr".split(" "));
var foreignElements = /* @__PURE__ */ new Set([
  "svg",
  "math"
]);
var foreignModeIntegrationPoints = new Set("mi mo mn ms mtext annotation-xml foreignObject desc title".split(" "));
function render(node, options = {}) {
  const nodes = "length" in node ? node : [
    node
  ];
  const xmlMode = options.xmlMode ?? false;
  let output = "";
  for (let index = 0; index < nodes.length; index++) {
    output += renderNode(nodes[index], options, xmlMode);
  }
  return output;
}
function renderChildren(children, options, xmlMode) {
  let output = "";
  for (let index = 0; index < children.length; index++) {
    output += renderNode(children[index], options, xmlMode);
  }
  return output;
}
function renderNode(node, options, xmlMode) {
  switch (node.type) {
    case Root: {
      return renderChildren(node.children, options, xmlMode);
    }
    case Directive: {
      return `<${node.data}>`;
    }
    case Comment$1: {
      return `<!--${node.data}-->`;
    }
    case CDATA: {
      return `<![CDATA[${node.children[0].data}]]>`;
    }
    case Script:
    case Style:
    case Tag: {
      return renderTag(node, options, xmlMode);
    }
    case Text$2: {
      const element = node;
      const data = element.data || "";
      if ((options.encodeEntities ?? options.decodeEntities) !== false && !(!xmlMode && element.parent && unencodedElements.has(element.parent.name))) {
        return xmlMode || options.encodeEntities !== "utf8" ? encodeXML(data) : escapeText(data);
      }
      return data;
    }
  }
}
function renderTag(element, options, xmlMode) {
  if (xmlMode === "foreign") {
    element.name = elementNames.get(element.name) ?? element.name;
    if (element.parent && foreignModeIntegrationPoints.has(element.parent.name)) {
      xmlMode = false;
    }
  }
  if (!xmlMode && foreignElements.has(element.name)) {
    xmlMode = "foreign";
  }
  const { name, children } = element;
  const isVoid2 = !xmlMode && voidElements$1.has(name);
  let tag = `<${name}${formatAttributes(element.attribs, options, xmlMode)}`;
  if (children.length === 0 && (xmlMode ? options.selfClosingTags !== false : options.selfClosingTags && isVoid2)) {
    tag += xmlMode ? "/>" : " />";
  } else {
    tag += ">";
    if (children.length > 0) {
      tag += renderChildren(children, options, xmlMode);
    }
    if (!isVoid2) {
      tag += `</${name}>`;
    }
  }
  return tag;
}
function replaceQuotes(value) {
  return value.replaceAll('"', "&quot;");
}
function formatAttributes(attributes, options, xmlMode) {
  if (!attributes) return "";
  const encode = (options.encodeEntities ?? options.decodeEntities) === false ? replaceQuotes : xmlMode || options.encodeEntities !== "utf8" ? encodeXML : escapeAttribute;
  const isForeign = xmlMode === "foreign";
  const showEmpty = !!(options.emptyAttrs ?? xmlMode);
  let result = "";
  for (const key2 in attributes) {
    if (!Object.hasOwn(attributes, key2)) continue;
    const value = attributes[key2];
    const k = isForeign ? attributeNames.get(key2) ?? key2 : key2;
    result += !showEmpty && (value == null || value === "") ? ` ${k}` : ` ${k}="${encode(value == null ? "" : String(value))}"`;
  }
  return result;
}
function getOuterHTML(node, options) {
  return render(node, options);
}
function getInnerHTML(node, options) {
  return hasChildren(node) ? node.children.map((node2) => getOuterHTML(node2, options)).join("") : "";
}
function getText$1(node) {
  if (Array.isArray(node)) return node.map(getText$1).join("");
  if (isTag$1(node)) return node.name === "br" ? "\n" : getText$1(node.children);
  if (isCDATA(node)) return getText$1(node.children);
  if (isText(node)) return node.data;
  return "";
}
function textContent(node) {
  if (Array.isArray(node)) return node.map(textContent).join("");
  if (hasChildren(node) && !isComment(node)) {
    return textContent(node.children);
  }
  if (isText(node)) return node.data;
  return "";
}
function innerText(node) {
  if (Array.isArray(node)) return node.map(innerText).join("");
  if (hasChildren(node) && (node.type === ElementType.Tag || isCDATA(node))) {
    return innerText(node.children);
  }
  if (isText(node)) return node.data;
  return "";
}
function getFeed(document) {
  const feedRoot = getOneElement(isValidFeed, document);
  return feedRoot ? feedRoot.name === "feed" ? getAtomFeed(feedRoot) : getRssFeed(feedRoot) : null;
}
function getAtomFeed(feedRoot) {
  const childs = feedRoot.children;
  const feed = {
    type: "atom",
    items: getElementsByTagName("entry", childs).map((item) => {
      const { children } = item;
      const entry = {
        media: getMediaElements(children)
      };
      addConditionally(entry, "id", "id", children);
      addConditionally(entry, "title", "title", children);
      const href2 = getOneElement("link", children)?.attribs["href"];
      if (href2) {
        entry.link = href2;
      }
      const description = fetch("summary", children) || fetch("content", children);
      if (description) {
        entry.description = description;
      }
      const pubDate = fetch("updated", children);
      if (pubDate) {
        entry.pubDate = new Date(pubDate);
      }
      return entry;
    })
  };
  addConditionally(feed, "id", "id", childs);
  addConditionally(feed, "title", "title", childs);
  const href = getOneElement("link", childs)?.attribs["href"];
  if (href) {
    feed.link = href;
  }
  addConditionally(feed, "description", "subtitle", childs);
  const updated = fetch("updated", childs);
  if (updated) {
    feed.updated = new Date(updated);
  }
  addConditionally(feed, "author", "email", childs, true);
  return feed;
}
function getRssFeed(feedRoot) {
  const childs = getOneElement("channel", feedRoot.children)?.children ?? [];
  const feed = {
    type: feedRoot.name.substr(0, 3),
    id: "",
    items: getElementsByTagName("item", feedRoot.children).map((item) => {
      const { children } = item;
      const entry = {
        media: getMediaElements(children)
      };
      addConditionally(entry, "id", "guid", children);
      addConditionally(entry, "title", "title", children);
      addConditionally(entry, "link", "link", children);
      addConditionally(entry, "description", "description", children);
      const pubDate = fetch("pubDate", children) || fetch("dc:date", children);
      if (pubDate) entry.pubDate = new Date(pubDate);
      return entry;
    })
  };
  addConditionally(feed, "title", "title", childs);
  addConditionally(feed, "link", "link", childs);
  addConditionally(feed, "description", "description", childs);
  const updated = fetch("lastBuildDate", childs);
  if (updated) {
    feed.updated = new Date(updated);
  }
  addConditionally(feed, "author", "managingEditor", childs, true);
  return feed;
}
var MEDIA_KEYS_STRING = [
  "url",
  "type",
  "lang"
];
var MEDIA_KEYS_INT = [
  "fileSize",
  "bitrate",
  "framerate",
  "samplingrate",
  "channels",
  "duration",
  "height",
  "width"
];
function getMediaElements(where) {
  return getElementsByTagName("media:content", where).map((element) => {
    const { attribs } = element;
    const media = {
      medium: attribs["medium"],
      isDefault: !!attribs["isDefault"]
    };
    for (const attrib of MEDIA_KEYS_STRING) {
      if (attribs[attrib]) {
        media[attrib] = attribs[attrib];
      }
    }
    for (const attrib of MEDIA_KEYS_INT) {
      if (attribs[attrib]) {
        media[attrib] = Number.parseInt(attribs[attrib], 10);
      }
    }
    if (attribs["expression"]) {
      media.expression = attribs["expression"];
    }
    return media;
  });
}
function getOneElement(tagName2, node) {
  return getElementsByTagName(tagName2, node, true, 1)[0];
}
function fetch(tagName2, where, recurse = false) {
  return textContent(getElementsByTagName(tagName2, where, recurse, 1)).trim();
}
function addConditionally(object, property, tagName2, where, recurse = false) {
  const value = fetch(tagName2, where, recurse);
  if (value) object[property] = value;
}
function isValidFeed(value) {
  return value === "rss" || value === "feed" || value === "rdf:RDF";
}
function removeSubsets$1(nodes) {
  let index = nodes.length;
  while (--index >= 0) {
    const node = nodes[index];
    if (index > 0 && nodes.lastIndexOf(node, index - 1) >= 0) {
      nodes.splice(index, 1);
      continue;
    }
    for (let ancestor = node.parent; ancestor; ancestor = ancestor.parent) {
      if (nodes.includes(ancestor)) {
        nodes.splice(index, 1);
        break;
      }
    }
  }
  return nodes;
}
var DocumentPosition;
(function(DocumentPosition2) {
  DocumentPosition2[DocumentPosition2["DISCONNECTED"] = 1] = "DISCONNECTED";
  DocumentPosition2[DocumentPosition2["PRECEDING"] = 2] = "PRECEDING";
  DocumentPosition2[DocumentPosition2["FOLLOWING"] = 4] = "FOLLOWING";
  DocumentPosition2[DocumentPosition2["CONTAINS"] = 8] = "CONTAINS";
  DocumentPosition2[DocumentPosition2["CONTAINED_BY"] = 16] = "CONTAINED_BY";
})(DocumentPosition || (DocumentPosition = {}));
function compareDocumentPosition(nodeA, nodeB) {
  const aParents = [];
  const bParents = [];
  if (nodeA === nodeB) {
    return 0;
  }
  let current = hasChildren(nodeA) ? nodeA : nodeA.parent;
  while (current) {
    aParents.unshift(current);
    current = current.parent;
  }
  current = hasChildren(nodeB) ? nodeB : nodeB.parent;
  while (current) {
    bParents.unshift(current);
    current = current.parent;
  }
  const maxIndex = Math.min(aParents.length, bParents.length);
  let index = 0;
  while (index < maxIndex && aParents[index] === bParents[index]) {
    index++;
  }
  if (index === 0) {
    return DocumentPosition.DISCONNECTED;
  }
  const sharedParent = aParents[index - 1];
  const siblings = sharedParent.children;
  const aSibling = aParents[index];
  const bSibling = bParents[index];
  if (siblings.indexOf(aSibling) > siblings.indexOf(bSibling)) {
    if (sharedParent === nodeB) {
      return DocumentPosition.FOLLOWING | DocumentPosition.CONTAINED_BY;
    }
    return DocumentPosition.FOLLOWING;
  }
  if (sharedParent === nodeA) {
    return DocumentPosition.PRECEDING | DocumentPosition.CONTAINS;
  }
  return DocumentPosition.PRECEDING;
}
function uniqueSort(nodes) {
  nodes = nodes.filter((node, index, array) => !array.includes(node, index + 1));
  nodes.sort((a, b) => {
    const relative = compareDocumentPosition(a, b);
    if (relative & DocumentPosition.PRECEDING) {
      return -1;
    }
    if (relative & DocumentPosition.FOLLOWING) {
      return 1;
    }
    return 0;
  });
  return nodes;
}
function removeElement(element) {
  if (element.prev) element.prev.next = element.next;
  if (element.next) element.next.prev = element.prev;
  if (element.parent) {
    const childs = element.parent.children;
    const childsIndex = childs.lastIndexOf(element);
    if (childsIndex !== -1) {
      childs.splice(childsIndex, 1);
    }
  }
  element.next = null;
  element.prev = null;
  element.parent = null;
}
function replaceElement(element, replacement) {
  replacement.prev = element.prev;
  if (replacement.prev) {
    replacement.prev.next = replacement;
  }
  replacement.next = element.next;
  if (replacement.next) {
    replacement.next.prev = replacement;
  }
  replacement.parent = element.parent;
  if (replacement.parent) {
    const { children } = replacement.parent;
    const elementIndex = children.lastIndexOf(element);
    if (elementIndex === -1) {
      return;
    }
    children[elementIndex] = replacement;
    element.parent = null;
  }
}
function appendChild(parent, child) {
  removeElement(child);
  child.next = null;
  child.parent = parent;
  if (parent.children.push(child) > 1) {
    const sibling = parent.children[parent.children.length - 2];
    sibling.next = child;
    child.prev = sibling;
  } else {
    child.prev = null;
  }
}
function append$1(element, next) {
  removeElement(next);
  const { parent } = element;
  const currentNext = element.next;
  next.next = currentNext;
  next.prev = element;
  element.next = next;
  next.parent = parent;
  if (currentNext) {
    currentNext.prev = next;
    if (parent) {
      const childs = parent.children;
      childs.splice(childs.lastIndexOf(currentNext), 0, next);
    }
  } else if (parent) {
    parent.children.push(next);
  }
}
function prependChild(parent, child) {
  removeElement(child);
  child.parent = parent;
  child.prev = null;
  if (parent.children.unshift(child) === 1) {
    child.next = null;
  } else {
    const sibling = parent.children[1];
    sibling.prev = child;
    child.next = sibling;
  }
}
function prepend(element, previous) {
  removeElement(previous);
  const { parent } = element;
  if (parent) {
    const childs = parent.children;
    childs.splice(childs.indexOf(element), 0, previous);
  }
  if (element.prev) {
    element.prev.next = previous;
  }
  previous.parent = parent;
  previous.prev = element.prev;
  previous.next = element;
  element.prev = previous;
}
function getChildren$1(element) {
  return hasChildren(element) ? element.children : [];
}
function getParent$1(element) {
  return element.parent || null;
}
function getSiblings$1(element) {
  const parent = getParent$1(element);
  if (parent != null) return getChildren$1(parent);
  const siblings = [
    element
  ];
  let { prev, next } = element;
  while (prev != null) {
    siblings.unshift(prev);
    ({ prev } = prev);
  }
  while (next != null) {
    siblings.push(next);
    ({ next } = next);
  }
  return siblings;
}
function getAttributeValue$1(element, name) {
  const { attribs } = element;
  return attribs?.[name];
}
function hasAttrib$1(element, name) {
  const { attribs } = element;
  return attribs != null && Object.hasOwn(attribs, name) && attribs[name] != null;
}
function getName$1(element) {
  return element.name;
}
function nextElementSibling(element) {
  let { next } = element;
  while (next !== null && !isTag$1(next)) ({ next } = next);
  return next;
}
function prevElementSibling(element) {
  let { prev } = element;
  while (prev !== null && !isTag$1(prev)) ({ prev } = prev);
  return prev;
}
var DomUtils = /* @__PURE__ */ Object.freeze({
  __proto__: null,
  get DocumentPosition() {
    return DocumentPosition;
  },
  append: append$1,
  appendChild,
  compareDocumentPosition,
  existsOne: existsOne$1,
  filter,
  find,
  findAll: findAll$1,
  findOne: findOne$2,
  getAttributeValue: getAttributeValue$1,
  getChildren: getChildren$1,
  getElementById,
  getElements,
  getElementsByClassName,
  getElementsByTagName,
  getElementsByTagType,
  getFeed,
  getInnerHTML,
  getName: getName$1,
  getOuterHTML,
  getParent: getParent$1,
  getSiblings: getSiblings$1,
  getText: getText$1,
  hasAttrib: hasAttrib$1,
  innerText,
  nextElementSibling,
  prepend,
  prependChild,
  prevElementSibling,
  removeElement,
  removeSubsets: removeSubsets$1,
  replaceElement,
  testElement,
  textContent,
  uniqueSort
});
var reChars = /[-[\]{}()*+?.,\\^$|#\s]/g;
var whitespaceRe = /\s/;
function escapeRegex(value) {
  return value.replace(reChars, "\\$&");
}
var caseInsensitiveAttributes = /* @__PURE__ */ new Set([
  "accept",
  "accept-charset",
  "align",
  "alink",
  "axis",
  "bgcolor",
  "charset",
  "checked",
  "clear",
  "codetype",
  "color",
  "compact",
  "declare",
  "defer",
  "dir",
  "direction",
  "disabled",
  "enctype",
  "face",
  "frame",
  "hreflang",
  "http-equiv",
  "lang",
  "language",
  "link",
  "media",
  "method",
  "multiple",
  "nohref",
  "noresize",
  "noshade",
  "nowrap",
  "readonly",
  "rel",
  "rev",
  "rules",
  "scope",
  "scrolling",
  "selected",
  "shape",
  "target",
  "text",
  "type",
  "valign",
  "valuetype",
  "vlink"
]);
function shouldIgnoreCase(selector, options) {
  return typeof selector.ignoreCase === "boolean" ? selector.ignoreCase : selector.ignoreCase === "quirks" ? !!options.quirksMode : !options.xmlMode && caseInsensitiveAttributes.has(selector.name);
}
var attributeRules = {
  equals(next, data, options) {
    const { adapter: adapter2 } = options;
    const { name } = data;
    let { value } = data;
    if (shouldIgnoreCase(data, options)) {
      value = value.toLowerCase();
      return (element) => {
        const attribute2 = adapter2.getAttributeValue(element, name);
        return attribute2 != null && attribute2.length === value.length && attribute2.toLowerCase() === value && next(element);
      };
    }
    return (element) => adapter2.getAttributeValue(element, name) === value && next(element);
  },
  hyphen(next, data, options) {
    const { adapter: adapter2 } = options;
    const { name } = data;
    let { value } = data;
    const { length } = value;
    if (shouldIgnoreCase(data, options)) {
      value = value.toLowerCase();
      return function hyphenIC(element) {
        const attribute2 = adapter2.getAttributeValue(element, name);
        return attribute2 != null && (attribute2.length === length || attribute2.charAt(length) === "-") && attribute2.substr(0, length).toLowerCase() === value && next(element);
      };
    }
    return function hyphen(element) {
      const attribute2 = adapter2.getAttributeValue(element, name);
      return attribute2 != null && (attribute2.length === length || attribute2.charAt(length) === "-") && attribute2.substr(0, length) === value && next(element);
    };
  },
  element(next, data, options) {
    const { adapter: adapter2 } = options;
    const { name, value } = data;
    if (whitespaceRe.test(value)) {
      return falseFunc;
    }
    const regex = new RegExp(`(?:^|\\s)${escapeRegex(value)}(?:$|\\s)`, shouldIgnoreCase(data, options) ? "i" : "");
    return function element(node) {
      const attribute2 = adapter2.getAttributeValue(node, name);
      return attribute2 != null && attribute2.length >= value.length && regex.test(attribute2) && next(node);
    };
  },
  exists(next, { name }, { adapter: adapter2 }) {
    return (element) => adapter2.hasAttrib(element, name) && next(element);
  },
  start(next, data, options) {
    const { adapter: adapter2 } = options;
    const { name } = data;
    let { value } = data;
    const { length } = value;
    if (length === 0) {
      return falseFunc;
    }
    if (shouldIgnoreCase(data, options)) {
      value = value.toLowerCase();
      return (element) => {
        const attribute2 = adapter2.getAttributeValue(element, name);
        return attribute2 != null && attribute2.length >= length && attribute2.substr(0, length).toLowerCase() === value && next(element);
      };
    }
    return (element) => !!adapter2.getAttributeValue(element, name)?.startsWith(value) && next(element);
  },
  end(next, data, options) {
    const { adapter: adapter2 } = options;
    const { name } = data;
    let { value } = data;
    const length = -value.length;
    if (length === 0) {
      return falseFunc;
    }
    if (shouldIgnoreCase(data, options)) {
      value = value.toLowerCase();
      return (element) => adapter2.getAttributeValue(element, name)?.substr(length).toLowerCase() === value && next(element);
    }
    return (element) => !!adapter2.getAttributeValue(element, name)?.endsWith(value) && next(element);
  },
  any(next, data, options) {
    const { adapter: adapter2 } = options;
    const { name, value } = data;
    if (value === "") {
      return falseFunc;
    }
    if (shouldIgnoreCase(data, options)) {
      const regex = new RegExp(escapeRegex(value), "i");
      return function anyIC(element) {
        const attribute2 = adapter2.getAttributeValue(element, name);
        return attribute2 != null && attribute2.length >= value.length && regex.test(attribute2) && next(element);
      };
    }
    return (element) => !!adapter2.getAttributeValue(element, name)?.includes(value) && next(element);
  },
  not(next, data, options) {
    const { adapter: adapter2 } = options;
    const { name } = data;
    let { value } = data;
    if (value === "") {
      return (element) => !!adapter2.getAttributeValue(element, name) && next(element);
    }
    if (shouldIgnoreCase(data, options)) {
      value = value.toLowerCase();
      return (element) => {
        const attribute2 = adapter2.getAttributeValue(element, name);
        return (attribute2 == null || attribute2.length !== value.length || attribute2.toLowerCase() !== value) && next(element);
      };
    }
    return (element) => adapter2.getAttributeValue(element, name) !== value && next(element);
  }
};
function findOne$1(query2, nodes, options) {
  const { adapter: adapter2, xmlMode = false } = options;
  const nodeStack = [
    nodes
  ];
  const indexStack = [
    0
  ];
  for (; ; ) {
    if (indexStack[0] >= nodeStack[0].length) {
      if (nodeStack.length === 1) {
        return null;
      }
      nodeStack.shift();
      indexStack.shift();
      continue;
    }
    const element = nodeStack[0][indexStack[0]++];
    if (!adapter2.isTag(element)) {
      continue;
    }
    if (query2(element)) {
      return element;
    }
    if (xmlMode || adapter2.getName(element) !== "template") {
      const children = adapter2.getChildren(element);
      if (children.length > 0) {
        nodeStack.unshift(children);
        indexStack.unshift(0);
      }
    }
  }
}
function getNextSiblings(element, adapter2) {
  const siblings = adapter2.getSiblings(element);
  if (siblings.length <= 1) {
    return [];
  }
  const elementIndex = siblings.indexOf(element);
  if (elementIndex === -1 || elementIndex === siblings.length - 1) {
    return [];
  }
  return siblings.slice(elementIndex + 1).filter(adapter2.isTag);
}
function getElementParent(node, adapter2) {
  const parent = adapter2.getParent(node);
  return parent != null && adapter2.isTag(parent) ? parent : null;
}
var textControl = "input:is([type=text i],[type=search i],[type=url i],[type=tel i],[type=email i],[type=password i],[type=date i],[type=month i],[type=week i],[type=time i],[type=datetime-local i],[type=number i])";
var aliases = {
  // Links
  "any-link": ":is(a, area, link)[href]",
  link: ":any-link:not(:visited)",
  // Forms
  // https://html.spec.whatwg.org/multipage/scripting.html#disabled-elements
  disabled: `:is(
        :is(button, input, select, textarea, optgroup, option)[disabled],
        optgroup[disabled] > option,
        fieldset[disabled]:not(fieldset[disabled] legend:first-of-type *)
    )`,
  enabled: ":is(button, input, select, textarea, optgroup, option, fieldset):not(:disabled)",
  checked: ":is(:is(input[type=radio], input[type=checkbox])[checked], :selected)",
  required: ":is(input, select, textarea)[required]",
  optional: ":is(input, select, textarea):not([required])",
  "read-only": `[readonly]:is(textarea, ${textControl})`,
  "read-write": `:not([readonly]):is(textarea, ${textControl})`,
  // JQuery extensions
  /**
     * `:selected` matches option elements that have the `selected` attribute,
     * or are the first option element in a select element that does not have
     * the `multiple` attribute and does not have any option elements with the
     * `selected` attribute.
     * @see https://html.spec.whatwg.org/multipage/form-elements.html#concept-option-selectedness
     */
  selected: "option:is([selected], select:not([multiple]):not(:has(> option[selected])) > :first-of-type)",
  checkbox: "[type=checkbox]",
  file: "[type=file]",
  password: "[type=password]",
  radio: "[type=radio]",
  reset: "[type=reset]",
  image: "[type=image]",
  submit: "[type=submit]",
  parent: ":not(:empty)",
  header: ":is(h1, h2, h3, h4, h5, h6)",
  button: ":is(button, input[type=button])",
  input: ":is(input, textarea, select, button)",
  text: "input:is(:not([type!='']), [type=text])"
};
function compile$1(parsed) {
  const a = parsed[0];
  const b = parsed[1] - 1;
  if (b < 0 && a <= 0) return falseFunc;
  if (a === -1) return (index) => index <= b;
  if (a === 0) return (index) => index === b;
  if (a === 1) return b < 0 ? trueFunc : (index) => index >= b;
  const absA = Math.abs(a);
  const bModulo = (b % absA + absA) % absA;
  return a > 1 ? (index) => index >= b && index % absA === bModulo : (index) => index <= b && index % absA === bModulo;
}
var whitespace = /* @__PURE__ */ new Set([
  9,
  10,
  12,
  13,
  32
]);
var ZERO = "0".charCodeAt(0);
var NINE = "9".charCodeAt(0);
function parse$2(formula) {
  formula = formula.trim().toLowerCase();
  switch (formula) {
    case "even": {
      return [
        2,
        0
      ];
    }
    case "odd": {
      return [
        2,
        1
      ];
    }
  }
  let index = 0;
  let a = 0;
  let sign = readSign();
  let number = readNumber();
  if (index < formula.length && formula.charAt(index) === "n") {
    index++;
    a = sign * (number ?? 1);
    skipWhitespace();
    if (index < formula.length) {
      sign = readSign();
      skipWhitespace();
      number = readNumber();
    } else {
      sign = number = 0;
    }
  }
  if (number === null || index < formula.length) {
    throw new Error(`n-th rule couldn't be parsed ('${formula}')`);
  }
  return [
    a,
    sign * number
  ];
  function readSign() {
    switch (formula.charAt(index)) {
      case "-": {
        index++;
        return -1;
      }
      case "+": {
        index++;
        break;
      }
    }
    return 1;
  }
  function readNumber() {
    const start = index;
    let value = 0;
    while (index < formula.length && formula.charCodeAt(index) >= ZERO && formula.charCodeAt(index) <= NINE) {
      value = value * 10 + (formula.charCodeAt(index) - ZERO);
      index++;
    }
    return index === start ? null : value;
  }
  function skipWhitespace() {
    while (index < formula.length && whitespace.has(formula.charCodeAt(index))) {
      index++;
    }
  }
}
function nthCheck(formula) {
  return compile$1(parse$2(formula));
}
function cacheParentResults(next, { adapter: adapter2, cacheResults }, matches2) {
  if (cacheResults === false || typeof WeakMap === "undefined") {
    return (element) => next(element) && matches2(element);
  }
  const resultCache = /* @__PURE__ */ new WeakMap();
  function addResultToCache(element) {
    const result = matches2(element);
    resultCache.set(element, result);
    return result;
  }
  return function cachedMatcher(element) {
    if (!next(element)) {
      return false;
    }
    if (resultCache.has(element)) {
      return resultCache.get(element) ?? false;
    }
    let node = element;
    do {
      const parent = getElementParent(node, adapter2);
      if (parent === null) {
        return addResultToCache(element);
      }
      node = parent;
    } while (!resultCache.has(node));
    return resultCache.get(node) ? addResultToCache(element) : false;
  };
}
function copyOptions(options) {
  const { context: _, rootFunc: __, ...copied } = options;
  return copied;
}
function extendedFilter(tag, range) {
  if (range[0] !== "*" && range[0] !== tag[0]) return false;
  let tagIndex = 1;
  for (let rangeIndex = 1; rangeIndex < range.length; rangeIndex++) {
    if (range[rangeIndex] === "*") continue;
    while (tagIndex < tag.length && tag[tagIndex] !== range[rangeIndex]) {
      if (tag[tagIndex++].length <= 1) return false;
    }
    if (tagIndex >= tag.length) return false;
    tagIndex++;
  }
  return true;
}
var nthOfRegex = /^(.+?)\s+of\s+(.+)$/is;
function compileNth(reverse, ofType) {
  return function nth(next, rule, options, context, compileToken2) {
    const { adapter: adapter2, equals } = options;
    const ofMatch = ofType ? null : rule.match(nthOfRegex);
    const nthCheck$1 = nthCheck(ofMatch ? ofMatch[1].trim() : rule);
    if (nthCheck$1 === falseFunc) return falseFunc;
    const ofSelector = ofMatch && compileToken2 ? compileToken2(parse$3(ofMatch[2].trim()), copyOptions(options), context) : void 0;
    if (ofSelector === falseFunc) return falseFunc;
    if (nthCheck$1 === trueFunc && !ofSelector) {
      return (element) => getElementParent(element, adapter2) !== null && next(element);
    }
    const shouldCount = ofSelector ? (_element, sibling) => ofSelector(sibling) : ofType ? (element, sibling) => adapter2.getName(sibling) === adapter2.getName(element) : trueFunc;
    if (reverse) {
      return function nthLast(element) {
        if (ofSelector && !ofSelector(element)) return false;
        const siblings = adapter2.getSiblings(element);
        let pos = 0;
        for (let index = siblings.length - 1; index >= 0; index--) {
          const sibling = siblings[index];
          if (equals(element, sibling)) break;
          if (adapter2.isTag(sibling) && shouldCount(element, sibling)) pos++;
        }
        return nthCheck$1(pos) && next(element);
      };
    }
    return function nth2(element) {
      if (ofSelector && !ofSelector(element)) return false;
      const siblings = adapter2.getSiblings(element);
      let pos = 0;
      for (const sibling of siblings) {
        if (equals(element, sibling)) break;
        if (adapter2.isTag(sibling) && shouldCount(element, sibling)) pos++;
      }
      return nthCheck$1(pos) && next(element);
    };
  };
}
var filters = {
  contains(next, text, options) {
    const { getText: getText2 } = options.adapter;
    return cacheParentResults(next, options, (element) => getText2(element).includes(text));
  },
  icontains(next, text, options) {
    const itext = text.toLowerCase();
    const { getText: getText2 } = options.adapter;
    return cacheParentResults(next, options, (element) => getText2(element).toLowerCase().includes(itext));
  },
  // Location specific methods
  "nth-child": compileNth(false, false),
  "nth-last-child": compileNth(true, false),
  "nth-of-type": compileNth(false, true),
  "nth-last-of-type": compileNth(true, true),
  // TODO determine the actual root element
  root(next, _rule, { adapter: adapter2 }) {
    return (element) => getElementParent(element, adapter2) === null && next(element);
  },
  scope(next, rule, options, context) {
    const { equals } = options;
    if (!context || context.length === 0) {
      return filters["root"](next, rule, options);
    }
    if (context.length === 1) {
      return (element) => equals(context[0], element) && next(element);
    }
    return (element) => context.includes(element) && next(element);
  },
  lang(next, code, { adapter: adapter2 }) {
    const ranges = code.split(",").map((r) => r.trim()).filter((r) => r.length > 0).map((r) => r.replace(/^['"]|['"]$/g, "").toLowerCase().split("-"));
    return function lang(element) {
      let node = element;
      while (node != null) {
        const value = adapter2.getAttributeValue(node, "xml:lang") ?? adapter2.getAttributeValue(node, "lang");
        if (value != null) {
          if (!value) {
            return ranges.some((r) => r[0] === "") && next(element);
          }
          const tag = value.toLowerCase().split("-");
          return ranges.some((r) => extendedFilter(tag, r)) && next(element);
        }
        const parent = adapter2.getParent(node);
        node = parent != null && adapter2.isTag(parent) ? parent : null;
      }
      return ranges.some((r) => r[0] === "") && next(element);
    };
  },
  hover: dynamicStatePseudo("isHovered"),
  visited: dynamicStatePseudo("isVisited"),
  active: dynamicStatePseudo("isActive")
};
function dynamicStatePseudo(name) {
  return function dynamicPseudo(next, _rule, { adapter: adapter2 }) {
    const filterFunction = adapter2[name];
    if (typeof filterFunction !== "function") {
      return falseFunc;
    }
    return function active(element) {
      return filterFunction(element) && next(element);
    };
  };
}
var isDocumentWhiteSpace = /^[ \t\r\n]*$/;
var pseudos = {
  empty(element, { adapter: adapter2 }) {
    const children = adapter2.getChildren(element);
    return (
      // First, make sure the tag does not have any element children.
      children.every((element2) => !adapter2.isTag(element2)) && // Then, check that the text content is only whitespace.
      children.every((element2) => (
        // FIXME: `getText` call is potentially expensive.
        isDocumentWhiteSpace.test(adapter2.getText(element2))
      ))
    );
  },
  "first-child"(element, { adapter: adapter2, equals }) {
    if (adapter2.prevElementSibling) {
      return adapter2.prevElementSibling(element) == null;
    }
    const firstChild = adapter2.getSiblings(element).find((sibling) => adapter2.isTag(sibling));
    return firstChild != null && equals(element, firstChild);
  },
  "last-child"(element, { adapter: adapter2, equals }) {
    const siblings = adapter2.getSiblings(element);
    for (let index = siblings.length - 1; index >= 0; index--) {
      if (equals(element, siblings[index])) {
        return true;
      }
      if (adapter2.isTag(siblings[index])) {
        break;
      }
    }
    return false;
  },
  "first-of-type"(element, { adapter: adapter2, equals }) {
    const siblings = adapter2.getSiblings(element);
    const elementName = adapter2.getName(element);
    for (const currentSibling of siblings) {
      if (equals(element, currentSibling)) {
        return true;
      }
      if (adapter2.isTag(currentSibling) && adapter2.getName(currentSibling) === elementName) {
        break;
      }
    }
    return false;
  },
  "last-of-type"(element, { adapter: adapter2, equals }) {
    const siblings = adapter2.getSiblings(element);
    const elementName = adapter2.getName(element);
    for (let index = siblings.length - 1; index >= 0; index--) {
      const currentSibling = siblings[index];
      if (equals(element, currentSibling)) {
        return true;
      }
      if (adapter2.isTag(currentSibling) && adapter2.getName(currentSibling) === elementName) {
        break;
      }
    }
    return false;
  },
  "only-of-type"(element, { adapter: adapter2, equals }) {
    const elementName = adapter2.getName(element);
    return adapter2.getSiblings(element).every((sibling) => equals(element, sibling) || !adapter2.isTag(sibling) || adapter2.getName(sibling) !== elementName);
  },
  "only-child"(element, { adapter: adapter2, equals }) {
    return adapter2.getSiblings(element).every((sibling) => equals(element, sibling) || !adapter2.isTag(sibling));
  }
};
function verifyPseudoArguments(pseudoClassCondition, name, subselect, argumentIndex) {
  if (subselect === null) {
    if (pseudoClassCondition.length > argumentIndex) {
      throw new Error(`Pseudo-class :${name} requires an argument`);
    }
  } else if (pseudoClassCondition.length === argumentIndex) {
    throw new Error(`Pseudo-class :${name} doesn't have any arguments`);
  }
}
function isTraversal(token) {
  return token.type === "_flexibleDescendant" || isTraversal$1(token);
}
function sortRules(array) {
  const ratings = array.map(getQuality);
  for (let index = 1; index < array.length; index++) {
    const procNew = ratings[index];
    if (procNew < 0) {
      continue;
    }
    for (let currentIndex = index; currentIndex > 0 && procNew < ratings[currentIndex - 1]; currentIndex--) {
      const token = array[currentIndex];
      array[currentIndex] = array[currentIndex - 1];
      array[currentIndex - 1] = token;
      ratings[currentIndex] = ratings[currentIndex - 1];
      ratings[currentIndex - 1] = procNew;
    }
  }
}
function getAttributeQuality(token) {
  switch (token.action) {
    case AttributeAction.Exists: {
      return 10;
    }
    case AttributeAction.Equals: {
      return token.name === "id" ? 9 : 8;
    }
    case AttributeAction.Not: {
      return 7;
    }
    case AttributeAction.Start: {
      return 6;
    }
    case AttributeAction.End: {
      return 6;
    }
    case AttributeAction.Any: {
      return 5;
    }
    case AttributeAction.Hyphen: {
      return 4;
    }
    case AttributeAction.Element: {
      return 3;
    }
  }
}
function getQuality(token) {
  switch (token.type) {
    case SelectorType.Universal: {
      return 50;
    }
    case SelectorType.Tag: {
      return 30;
    }
    case SelectorType.Attribute: {
      return Math.floor(getAttributeQuality(token) / // `ignoreCase` adds some overhead, half the result if applicable.
      (token.ignoreCase ? 2 : 1));
    }
    case SelectorType.Pseudo: {
      return token.data ? token.name === "has" || token.name === "contains" || token.name === "icontains" ? 0 : Array.isArray(token.data) ? Math.max(
        // If we have traversals, try to avoid executing this selector
        0,
        Math.min(...token.data.map((d) => Math.min(...d.map(getQuality))))
      ) : 2 : 3;
    }
    default: {
      return -1;
    }
  }
}
function includesScopePseudo(t) {
  return t.type === SelectorType.Pseudo && (t.name === "scope" || Array.isArray(t.data) && t.data.some((data) => data.some(includesScopePseudo)));
}
var PLACEHOLDER_ELEMENT = {};
function hasDependsOnCurrentElement(selector) {
  return selector.some((sel) => sel.length > 0 && (isTraversal(sel[0]) || sel.some(includesScopePseudo)));
}
var is$1 = (next, token, options, context, compileToken2) => {
  const compiledToken = compileToken2(token, copyOptions(options), context);
  return compiledToken === trueFunc ? next : compiledToken === falseFunc ? falseFunc : (element) => compiledToken(element) && next(element);
};
var subselects = {
  is: is$1,
  /**
     * `:matches` and `:where` are aliases for `:is`.
     */
  matches: is$1,
  where: is$1,
  not(next, token, options, context, compileToken2) {
    const compiledToken = compileToken2(token, copyOptions(options), context);
    return compiledToken === falseFunc ? next : compiledToken === trueFunc ? falseFunc : (element) => !compiledToken(element) && next(element);
  },
  has(next, subselect, options, _context, compileToken2) {
    const { adapter: adapter2 } = options;
    const copiedOptions = copyOptions(options);
    copiedOptions.relativeSelector = true;
    const context = subselect.some((s) => s.some(isTraversal)) ? [
      PLACEHOLDER_ELEMENT
    ] : void 0;
    const skipCache = hasDependsOnCurrentElement(subselect);
    const compiled = compileToken2(subselect, copiedOptions, context);
    if (compiled === falseFunc) {
      return falseFunc;
    }
    if (context && compiled !== trueFunc) {
      return skipCache ? (element) => {
        if (!next(element)) {
          return false;
        }
        context[0] = element;
        const childs = adapter2.getChildren(element);
        return findOne$1(compiled, compiled.shouldTestNextSiblings ? [
          ...childs,
          ...getNextSiblings(element, adapter2)
        ] : childs, options) !== null;
      } : cacheParentResults(next, options, (element) => {
        context[0] = element;
        return findOne$1(compiled, adapter2.getChildren(element), options) !== null;
      });
    }
    const hasOne = (element) => findOne$1(compiled, adapter2.getChildren(element), options) !== null;
    return skipCache ? (element) => next(element) && hasOne(element) : cacheParentResults(next, options, hasOne);
  }
};
function compilePseudoSelector(next, selector, options, context, compileToken2) {
  const { name, data } = selector;
  if (Array.isArray(data)) {
    if (!(name in subselects)) {
      throw new Error(`Unknown pseudo-class :${name}(${data})`);
    }
    return subselects[name](next, data, options, context, compileToken2);
  }
  const userPseudo = options.pseudos?.[name];
  const stringPseudo = typeof userPseudo === "string" ? userPseudo : aliases[name];
  if (typeof stringPseudo === "string") {
    if (data != null) {
      throw new Error(`Pseudo ${name} doesn't have any arguments`);
    }
    const alias = parse$3(stringPseudo);
    return subselects["is"](next, alias, options, context, compileToken2);
  }
  if (typeof userPseudo === "function") {
    verifyPseudoArguments(userPseudo, name, data, 1);
    return (element) => userPseudo(element, data) && next(element);
  }
  if (name in filters) {
    return filters[name](next, data, options, context, compileToken2);
  }
  if (name in pseudos) {
    const pseudo = pseudos[name];
    verifyPseudoArguments(pseudo, name, data, 2);
    return (element) => pseudo(element, options, data) && next(element);
  }
  throw new Error(`Unknown pseudo-class :${name}`);
}
function compileGeneralSelector(next, selector, options, context, compileToken2, hasExpensiveSubselector) {
  const { adapter: adapter2, equals, cacheResults } = options;
  switch (selector.type) {
    case SelectorType.PseudoElement: {
      throw new Error("Pseudo-elements are not supported by css-select");
    }
    case SelectorType.ColumnCombinator: {
      throw new Error("Column combinators are not yet supported by css-select");
    }
    case SelectorType.Attribute: {
      if (selector.namespace != null) {
        throw new Error("Namespaced attributes are not yet supported by css-select");
      }
      if (!options.xmlMode || options.lowerCaseAttributeNames) {
        selector.name = selector.name.toLowerCase();
      }
      return attributeRules[selector.action](next, selector, options);
    }
    case SelectorType.Pseudo: {
      return compilePseudoSelector(next, selector, options, context, compileToken2);
    }
    // Tags
    case SelectorType.Tag: {
      if (selector.namespace != null) {
        throw new Error("Namespaced tag names are not yet supported by css-select");
      }
      let { name } = selector;
      if (!options.xmlMode || options.lowerCaseTags) {
        name = name.toLowerCase();
      }
      return function tag(element) {
        return adapter2.getName(element) === name && next(element);
      };
    }
    // Traversal
    case SelectorType.Descendant: {
      if (!hasExpensiveSubselector || cacheResults === false || typeof WeakMap === "undefined") {
        return function descendant(element) {
          let current = element;
          while (current = getElementParent(current, adapter2)) {
            if (next(current)) {
              return true;
            }
          }
          return false;
        };
      }
      const resultCache = /* @__PURE__ */ new WeakMap();
      return function cachedDescendant(element) {
        let current = element;
        let result;
        while (current = getElementParent(current, adapter2)) {
          const cached = resultCache.get(current);
          if (cached === void 0) {
            result ??= {
              matches: false
            };
            result.matches = next(current);
            resultCache.set(current, result);
            if (result.matches) {
              return true;
            }
          } else {
            if (result) {
              result.matches = cached.matches;
            }
            return cached.matches;
          }
        }
        return false;
      };
    }
    case "_flexibleDescendant": {
      return function flexibleDescendant(element) {
        let current = element;
        do {
          if (next(current)) {
            return true;
          }
          current = getElementParent(current, adapter2);
        } while (current);
        return false;
      };
    }
    case SelectorType.Parent: {
      return function parent(element) {
        return adapter2.getChildren(element).some((element2) => adapter2.isTag(element2) && next(element2));
      };
    }
    case SelectorType.Child: {
      return function child(element) {
        const parent = getElementParent(element, adapter2);
        return parent !== null && next(parent);
      };
    }
    case SelectorType.Sibling: {
      return function sibling(element) {
        const siblings = adapter2.getSiblings(element);
        for (const currentSibling of siblings) {
          if (equals(element, currentSibling)) {
            break;
          }
          if (adapter2.isTag(currentSibling) && next(currentSibling)) {
            return true;
          }
        }
        return false;
      };
    }
    case SelectorType.Adjacent: {
      if (adapter2.prevElementSibling) {
        return function adjacent(element) {
          const previous = adapter2.prevElementSibling(element);
          return previous != null && next(previous);
        };
      }
      return function adjacent(element) {
        const siblings = adapter2.getSiblings(element);
        let lastElement;
        for (const currentSibling of siblings) {
          if (equals(element, currentSibling)) {
            break;
          }
          if (adapter2.isTag(currentSibling)) {
            lastElement = currentSibling;
          }
        }
        return !!lastElement && next(lastElement);
      };
    }
    case SelectorType.Universal: {
      if (selector.namespace != null && selector.namespace !== "*") {
        throw new Error("Namespaced universal selectors are not yet supported by css-select");
      }
      return next;
    }
  }
}
var DESCENDANT_TOKEN = {
  type: SelectorType.Descendant
};
var FLEXIBLE_DESCENDANT_TOKEN = {
  type: "_flexibleDescendant"
};
var SCOPE_TOKEN = {
  type: SelectorType.Pseudo,
  name: "scope",
  data: null
};
function absolutize(token, { adapter: adapter2 }, context) {
  const hasContext = !!context?.every((element) => element === PLACEHOLDER_ELEMENT || adapter2.isTag(element) && getElementParent(element, adapter2) !== null);
  for (const t of token) {
    if (t.length > 0 && isTraversal(t[0]) && t[0].type !== SelectorType.Descendant) ;
    else if (hasContext && !t.some(includesScopePseudo)) {
      t.unshift(DESCENDANT_TOKEN);
    } else {
      continue;
    }
    t.unshift(SCOPE_TOKEN);
  }
}
function compileToken(token, options, compilationContext) {
  for (const rules of token) {
    sortRules(rules);
  }
  const { context = compilationContext, rootFunc: rootFunction = trueFunc } = options;
  const isArrayContext = Array.isArray(context);
  const finalContext = context && (Array.isArray(context) ? context : [
    context
  ]);
  if (options.relativeSelector !== false) {
    absolutize(token, options, finalContext);
  } else if (token.some((t) => t.length > 0 && isTraversal(t[0]))) {
    throw new Error("Relative selectors are not allowed when the `relativeSelector` option is disabled");
  }
  let shouldTestNextSiblings = false;
  let query2 = falseFunc;
  combineLoop: for (const rules of token) {
    if (rules.length >= 2) {
      const [first, second] = rules;
      if (first.type !== SelectorType.Pseudo || first.name !== "scope") ;
      else if (isArrayContext && second.type === SelectorType.Descendant) {
        rules[1] = FLEXIBLE_DESCENDANT_TOKEN;
      } else if (second.type === SelectorType.Adjacent || second.type === SelectorType.Sibling) {
        shouldTestNextSiblings = true;
      }
    }
    let next = rootFunction;
    let hasExpensiveSubselector = false;
    for (const rule of rules) {
      next = compileGeneralSelector(next, rule, options, finalContext, compileToken, hasExpensiveSubselector);
      const quality = getQuality(rule);
      if (quality === 0) {
        hasExpensiveSubselector = true;
      }
      if (next === falseFunc) {
        continue combineLoop;
      }
    }
    if (next === rootFunction) {
      return rootFunction;
    }
    query2 = query2 === falseFunc ? next : or(query2, next);
  }
  query2.shouldTestNextSiblings = shouldTestNextSiblings;
  return query2;
}
function or(a, b) {
  return (element) => a(element) || b(element);
}
var defaultEquals = (a, b) => a === b;
var defaultOptions = {
  adapter: {
    ...DomUtils,
    isTag: isTag$1
  },
  equals: defaultEquals
};
function convertOptionFormats(options) {
  const finalOptions = options ?? defaultOptions;
  finalOptions.adapter ??= defaultOptions.adapter;
  finalOptions.equals ??= finalOptions.adapter?.equals ?? defaultEquals;
  return finalOptions;
}
function compile(selector, options, context) {
  const convertedOptions = convertOptionFormats(options);
  const next = _compileUnsafe(selector, convertedOptions, context);
  return next === falseFunc ? falseFunc : (element) => convertedOptions.adapter.isTag(element) && next(element);
}
function _compileUnsafe(selector, options, context) {
  return compileToken(typeof selector === "string" ? parse$3(selector) : selector, convertOptionFormats(options), context);
}
function is(element, query2, options) {
  return (typeof query2 === "function" ? query2 : compile(query2, options))(element);
}
var { isArray } = Array;
var isTag = ({ nodeType }) => nodeType === ELEMENT_NODE;
var existsOne = (test, elements) => elements.some((element) => isTag(element) && (test(element) || existsOne(test, getChildren(element))));
var getAttributeValue = (element, name) => name === "class" ? element.getAttributeNode("class")?.value ?? null : element.getAttribute(name);
var getChildren = ({ childNodes }) => childNodes;
var getName = (element) => {
  const { localName } = element;
  return ignoreCase(element) ? localName.toLowerCase() : localName;
};
var getParent = ({ parentNode }) => parentNode;
var getSiblings = (element) => {
  const { parentNode } = element;
  return parentNode ? getChildren(parentNode) : element;
};
var getText = (node) => {
  if (isArray(node)) return node.map(getText).join("");
  if (isTag(node)) return getText(getChildren(node));
  if (node.nodeType === TEXT_NODE) return node.data;
  return "";
};
var hasAttrib = (element, name) => element.hasAttribute(name);
var removeSubsets = (nodes) => {
  let { length } = nodes;
  while (length--) {
    const node = nodes[length];
    if (length && -1 < nodes.lastIndexOf(node, length - 1)) {
      nodes.splice(length, 1);
      continue;
    }
    for (let { parentNode } = node; parentNode; parentNode = parentNode.parentNode) {
      if (nodes.includes(parentNode)) {
        nodes.splice(length, 1);
        break;
      }
    }
  }
  return nodes;
};
var findAll = (test, nodes) => {
  const matches2 = [];
  for (const node of nodes) {
    if (isTag(node)) {
      if (test(node)) matches2.push(node);
      matches2.push(...findAll(test, getChildren(node)));
    }
  }
  return matches2;
};
var findOne = (test, nodes) => {
  for (let node of nodes) if (test(node) || (node = findOne(test, getChildren(node)))) return node;
  return null;
};
var adapter = {
  isTag,
  existsOne,
  getAttributeValue,
  getChildren,
  getName,
  getParent,
  getSiblings,
  getText,
  hasAttrib,
  removeSubsets,
  findAll,
  findOne
};
var prepareMatch = (element, selectors) => compile(selectors, {
  context: selectors.includes(":scope") ? element : void 0,
  xmlMode: !ignoreCase(element),
  adapter
});
var matches = (element, selectors) => is(element, selectors, {
  strict: true,
  context: selectors.includes(":scope") ? element : void 0,
  xmlMode: !ignoreCase(element),
  adapter
});
var Text$1 = class Text extends CharacterData$1 {
  constructor(ownerDocument, data = "") {
    super(ownerDocument, "#text", TEXT_NODE, data);
  }
  get wholeText() {
    const text = [];
    let { previousSibling: previousSibling2, nextSibling: nextSibling2 } = this;
    while (previousSibling2) {
      if (previousSibling2.nodeType === TEXT_NODE) text.unshift(previousSibling2[VALUE]);
      else break;
      previousSibling2 = previousSibling2.previousSibling;
    }
    text.push(this[VALUE]);
    while (nextSibling2) {
      if (nextSibling2.nodeType === TEXT_NODE) text.push(nextSibling2[VALUE]);
      else break;
      nextSibling2 = nextSibling2.nextSibling;
    }
    return text.join("");
  }
  cloneNode() {
    const { ownerDocument, [VALUE]: data } = this;
    return new Text(ownerDocument, data);
  }
  toString() {
    return escape(this[VALUE]);
  }
};
var isNode = (node) => node instanceof Node$1;
var insert = (parentNode, child, nodes) => {
  const { ownerDocument } = parentNode;
  for (const node of nodes) parentNode.insertBefore(isNode(node) ? node : new Text$1(ownerDocument, node), child);
};
var ParentNode = class extends Node$1 {
  constructor(ownerDocument, localName, nodeType) {
    super(ownerDocument, localName, nodeType);
    this[PRIVATE] = null;
    this[NEXT] = this[END] = {
      [NEXT]: null,
      [PREV]: this,
      [START]: this,
      nodeType: NODE_END,
      ownerDocument: this.ownerDocument,
      parentNode: null
    };
  }
  get childNodes() {
    const childNodes = new NodeList();
    let { firstChild } = this;
    while (firstChild) {
      childNodes.push(firstChild);
      firstChild = nextSibling(firstChild);
    }
    return childNodes;
  }
  get children() {
    const children = new NodeList();
    let { firstElementChild } = this;
    while (firstElementChild) {
      children.push(firstElementChild);
      firstElementChild = nextElementSibling$1(firstElementChild);
    }
    return children;
  }
  /**
   * @returns {NodeStruct | null}
   */
  get firstChild() {
    let { [NEXT]: next, [END]: end } = this;
    while (next.nodeType === ATTRIBUTE_NODE) next = next[NEXT];
    return next === end ? null : next;
  }
  /**
   * @returns {NodeStruct | null}
   */
  get firstElementChild() {
    let { firstChild } = this;
    while (firstChild) {
      if (firstChild.nodeType === ELEMENT_NODE) return firstChild;
      firstChild = nextSibling(firstChild);
    }
    return null;
  }
  get lastChild() {
    const prev = this[END][PREV];
    switch (prev.nodeType) {
      case NODE_END:
        return prev[START];
      case ATTRIBUTE_NODE:
        return null;
    }
    return prev === this ? null : prev;
  }
  get lastElementChild() {
    let { lastChild } = this;
    while (lastChild) {
      if (lastChild.nodeType === ELEMENT_NODE) return lastChild;
      lastChild = previousSibling(lastChild);
    }
    return null;
  }
  get childElementCount() {
    return this.children.length;
  }
  prepend(...nodes) {
    insert(this, this.firstChild, nodes);
  }
  append(...nodes) {
    insert(this, this[END], nodes);
  }
  replaceChildren(...nodes) {
    let { [NEXT]: next, [END]: end } = this;
    while (next !== end && next.nodeType === ATTRIBUTE_NODE) next = next[NEXT];
    while (next !== end) {
      const after2 = getEnd(next)[NEXT];
      next.remove();
      next = after2;
    }
    if (nodes.length) insert(this, end, nodes);
  }
  getElementsByClassName(className) {
    const elements = new NodeList();
    let { [NEXT]: next, [END]: end } = this;
    while (next !== end) {
      if (next.nodeType === ELEMENT_NODE && next.hasAttribute("class") && next.classList.has(className)) elements.push(next);
      next = next[NEXT];
    }
    return elements;
  }
  getElementsByTagName(tagName2) {
    const elements = new NodeList();
    let { [NEXT]: next, [END]: end } = this;
    while (next !== end) {
      if (next.nodeType === ELEMENT_NODE && (next.localName === tagName2 || localCase(next) === tagName2)) elements.push(next);
      next = next[NEXT];
    }
    return elements;
  }
  querySelector(selectors) {
    const matches2 = prepareMatch(this, selectors);
    let { [NEXT]: next, [END]: end } = this;
    while (next !== end) {
      if (next.nodeType === ELEMENT_NODE && matches2(next)) return next;
      next = next.nodeType === ELEMENT_NODE && next.localName === "template" ? next[END] : next[NEXT];
    }
    return null;
  }
  querySelectorAll(selectors) {
    const matches2 = prepareMatch(this, selectors);
    const elements = new NodeList();
    let { [NEXT]: next, [END]: end } = this;
    while (next !== end) {
      if (next.nodeType === ELEMENT_NODE && matches2(next)) elements.push(next);
      next = next.nodeType === ELEMENT_NODE && next.localName === "template" ? next[END] : next[NEXT];
    }
    return elements;
  }
  appendChild(node) {
    return this.insertBefore(node, this[END]);
  }
  contains(node) {
    let parentNode = node;
    while (parentNode && parentNode !== this) parentNode = parentNode.parentNode;
    return parentNode === this;
  }
  insertBefore(node, before2 = null) {
    if (node === before2) return node;
    if (node === this) throw new Error("unable to append a node to itself");
    const next = before2 || this[END];
    switch (node.nodeType) {
      case ELEMENT_NODE:
        node.remove();
        node.parentNode = this;
        knownBoundaries(next[PREV], node, next);
        moCallback(node, null);
        connectedCallback(node);
        break;
      case DOCUMENT_FRAGMENT_NODE: {
        let { [PRIVATE]: parentNode, firstChild, lastChild } = node;
        if (firstChild) {
          knownSegment(next[PREV], firstChild, lastChild, next);
          knownAdjacent(node, node[END]);
          if (parentNode) parentNode.replaceChildren();
          do {
            firstChild.parentNode = this;
            moCallback(firstChild, null);
            if (firstChild.nodeType === ELEMENT_NODE) connectedCallback(firstChild);
          } while (firstChild !== lastChild && (firstChild = nextSibling(firstChild)));
        }
        break;
      }
      case TEXT_NODE:
      case COMMENT_NODE:
      case CDATA_SECTION_NODE:
        node.remove();
      /* eslint no-fallthrough:0 */
      // this covers DOCUMENT_TYPE_NODE too
      default:
        node.parentNode = this;
        knownSiblings(next[PREV], node, next);
        moCallback(node, null);
        break;
    }
    return node;
  }
  normalize() {
    let { [NEXT]: next, [END]: end } = this;
    while (next !== end) {
      const { [NEXT]: $next, [PREV]: $prev, nodeType } = next;
      if (nodeType === TEXT_NODE) {
        if (!next[VALUE]) next.remove();
        else if ($prev && $prev.nodeType === TEXT_NODE) {
          $prev.textContent += next.textContent;
          next.remove();
        }
      }
      next = $next;
    }
  }
  removeChild(node) {
    if (node.parentNode !== this) throw new Error("node is not a child");
    node.remove();
    return node;
  }
  replaceChild(node, replaced) {
    const next = getEnd(replaced)[NEXT];
    replaced.remove();
    this.insertBefore(node, next);
    return replaced;
  }
};
var NonElementParentNode = class extends ParentNode {
  getElementById(id) {
    let { [NEXT]: next, [END]: end } = this;
    while (next !== end) {
      if (next.nodeType === ELEMENT_NODE && next.id === id) return next;
      next = next[NEXT];
    }
    return null;
  }
  cloneNode(deep) {
    const { ownerDocument, constructor } = this;
    const nonEPN = new constructor(ownerDocument);
    if (deep) {
      const { [END]: end } = nonEPN;
      for (const node of this.childNodes) nonEPN.insertBefore(node.cloneNode(deep), end);
    }
    return nonEPN;
  }
  toString() {
    const { childNodes, localName } = this;
    return `<${localName}>${childNodes.join("")}</${localName}>`;
  }
  toJSON() {
    const json = [];
    nonElementAsJSON(this, json);
    return json;
  }
};
var DocumentFragment$1 = class DocumentFragment extends NonElementParentNode {
  constructor(ownerDocument) {
    super(ownerDocument, "#document-fragment", DOCUMENT_FRAGMENT_NODE);
  }
};
var DocumentType$1 = class DocumentType extends Node$1 {
  constructor(ownerDocument, name, publicId = "", systemId = "") {
    super(ownerDocument, "#document-type", DOCUMENT_TYPE_NODE);
    this.name = name;
    this.publicId = publicId;
    this.systemId = systemId;
  }
  cloneNode() {
    const { ownerDocument, name, publicId, systemId } = this;
    return new DocumentType(ownerDocument, name, publicId, systemId);
  }
  toString() {
    const { name, publicId, systemId } = this;
    const hasPublic = 0 < publicId.length;
    const str = [
      name
    ];
    if (hasPublic) str.push("PUBLIC", `"${publicId}"`);
    if (systemId.length) {
      if (!hasPublic) str.push("SYSTEM");
      str.push(`"${systemId}"`);
    }
    return `<!DOCTYPE ${str.join(" ")}>`;
  }
  toJSON() {
    const json = [];
    documentTypeAsJSON(this, json);
    return json;
  }
};
var getInnerHtml = (node) => node.childNodes.join("");
var setInnerHtml = (node, html) => {
  const { ownerDocument } = node;
  const { constructor } = ownerDocument;
  const document = new constructor();
  document[CUSTOM_ELEMENTS] = ownerDocument[CUSTOM_ELEMENTS];
  const { childNodes } = parseFromString(document, ignoreCase(node), html);
  node.replaceChildren(...childNodes.map(setOwnerDocument, ownerDocument));
};
function setOwnerDocument(node) {
  node.ownerDocument = this;
  switch (node.nodeType) {
    case ELEMENT_NODE:
    case DOCUMENT_FRAGMENT_NODE:
      node.childNodes.forEach(setOwnerDocument, this);
      break;
  }
  return node;
}
var uhyphen = (camel) => camel.replace(/(([A-Z0-9])([A-Z0-9][a-z]))|(([a-z0-9]+)([A-Z]))/g, "$2$5-$3$6").toLowerCase();
var refs$1 = /* @__PURE__ */ new WeakMap();
var key = (name) => `data-${uhyphen(name)}`;
var prop = (name) => name.slice(5).replace(/-([a-z])/g, (_, $1) => $1.toUpperCase());
var handler$2 = {
  get(dataset, name) {
    if (name in dataset) return refs$1.get(dataset).getAttribute(key(name));
  },
  set(dataset, name, value) {
    dataset[name] = value;
    refs$1.get(dataset).setAttribute(key(name), value);
    return true;
  },
  deleteProperty(dataset, name) {
    if (name in dataset) refs$1.get(dataset).removeAttribute(key(name));
    return delete dataset[name];
  }
};
var DOMStringMap = class {
  /**
   * @param {Element} ref
   */
  constructor(ref) {
    for (const { name, value } of ref.attributes) {
      if (/^data-/.test(name)) this[prop(name)] = value;
    }
    refs$1.set(this, ref);
    return new Proxy(this, handler$2);
  }
};
setPrototypeOf(DOMStringMap.prototype, null);
var { add } = Set.prototype;
var addTokens = (self, tokens) => {
  for (const token of tokens) {
    if (token) add.call(self, token);
  }
};
var update = ({ [OWNER_ELEMENT]: ownerElement, value }) => {
  const attribute2 = ownerElement.getAttributeNode("class");
  if (attribute2) attribute2.value = value;
  else setAttribute(ownerElement, new Attr$1(ownerElement.ownerDocument, "class", value));
};
var DOMTokenList = class extends Set {
  constructor(ownerElement) {
    super();
    this[OWNER_ELEMENT] = ownerElement;
    const attribute2 = ownerElement.getAttributeNode("class");
    if (attribute2) addTokens(this, attribute2.value.split(/\s+/));
  }
  get length() {
    return this.size;
  }
  get value() {
    return [
      ...this
    ].join(" ");
  }
  /**
   * @param  {...string} tokens
   */
  add(...tokens) {
    addTokens(this, tokens);
    update(this);
  }
  /**
   * @param {string} token
   */
  contains(token) {
    return this.has(token);
  }
  /**
   * @param  {...string} tokens
   */
  remove(...tokens) {
    for (const token of tokens) this.delete(token);
    update(this);
  }
  /**
   * @param {string} token
   * @param {boolean?} force
   */
  toggle(token, force) {
    if (this.has(token)) {
      if (force) return true;
      this.delete(token);
      update(this);
    } else if (force || arguments.length === 1) {
      super.add(token);
      update(this);
      return true;
    }
    return false;
  }
  /**
   * @param {string} token
   * @param {string} newToken
   */
  replace(token, newToken) {
    if (this.has(token)) {
      this.delete(token);
      super.add(newToken);
      update(this);
      return true;
    }
    return false;
  }
  /**
   * @param {string} token
   */
  supports() {
    return true;
  }
};
var refs = /* @__PURE__ */ new WeakMap();
var getKeys = (style) => [
  ...style.keys()
].filter((key2) => key2 !== PRIVATE);
var updateKeys = (style) => {
  const attr = refs.get(style).getAttributeNode("style");
  if (!attr || attr[CHANGED] || style.get(PRIVATE) !== attr) {
    style.clear();
    if (attr) {
      style.set(PRIVATE, attr);
      for (const rule of attr[VALUE].split(/\s*;\s*/)) {
        let [key2, ...rest] = rule.split(":");
        if (rest.length > 0) {
          key2 = key2.trim();
          const value = rest.join(":").trim();
          if (key2 && value) style.set(key2, value);
        }
      }
    }
  }
  return attr;
};
var handler$1 = {
  get(style, name) {
    if (name in prototype) return style[name];
    updateKeys(style);
    if (name === "length") return getKeys(style).length;
    if (/^\d+$/.test(name)) return getKeys(style)[name];
    return style.get(uhyphen(name)) ?? "";
  },
  set(style, name, value) {
    if (name === "cssText") style[name] = value;
    else {
      let attr = updateKeys(style);
      if (value == null) style.delete(uhyphen(name));
      else style.set(uhyphen(name), value);
      if (!attr) {
        const element = refs.get(style);
        attr = element.ownerDocument.createAttribute("style");
        element.setAttributeNode(attr);
        style.set(PRIVATE, attr);
      }
      attr[CHANGED] = false;
      attr[VALUE] = style.toString();
    }
    return true;
  }
};
var CSSStyleDeclaration$1 = class CSSStyleDeclaration extends Map {
  constructor(element) {
    super();
    refs.set(this, element);
    return new Proxy(this, handler$1);
  }
  get cssText() {
    return this.toString();
  }
  set cssText(value) {
    refs.get(this).setAttribute("style", value);
  }
  getPropertyValue(name) {
    const self = this[PRIVATE];
    return handler$1.get(self, name);
  }
  setProperty(name, value) {
    const self = this[PRIVATE];
    handler$1.set(self, name, value);
  }
  removeProperty(name) {
    const self = this[PRIVATE];
    handler$1.set(self, name, null);
  }
  [Symbol.iterator]() {
    const self = this[PRIVATE];
    updateKeys(self);
    const keys2 = getKeys(self);
    const { length } = keys2;
    let i = 0;
    return {
      next() {
        const done = i === length;
        return {
          done,
          value: done ? null : keys2[i++]
        };
      }
    };
  }
  get [PRIVATE]() {
    return this;
  }
  toString() {
    const self = this[PRIVATE];
    updateKeys(self);
    const cssText = [];
    self.forEach(push, cssText);
    return cssText.join(";");
  }
};
var { prototype } = CSSStyleDeclaration$1;
function push(value, key2) {
  if (key2 !== PRIVATE) this.push(`${key2}:${value}`);
}
var BUBBLING_PHASE = 3;
var AT_TARGET = 2;
var CAPTURING_PHASE = 1;
var NONE = 0;
function getCurrentTarget(ev) {
  return ev.currentTarget;
}
var GlobalEvent = class {
  static get BUBBLING_PHASE() {
    return BUBBLING_PHASE;
  }
  static get AT_TARGET() {
    return AT_TARGET;
  }
  static get CAPTURING_PHASE() {
    return CAPTURING_PHASE;
  }
  static get NONE() {
    return NONE;
  }
  constructor(type, eventInitDict = {}) {
    this.type = type;
    this.bubbles = !!eventInitDict.bubbles;
    this.cancelBubble = false;
    this._stopImmediatePropagationFlag = false;
    this.cancelable = !!eventInitDict.cancelable;
    this.eventPhase = this.NONE;
    this.timeStamp = Date.now();
    this.defaultPrevented = false;
    this.originalTarget = null;
    this.returnValue = null;
    this.srcElement = null;
    this.target = null;
    this._path = [];
  }
  get BUBBLING_PHASE() {
    return BUBBLING_PHASE;
  }
  get AT_TARGET() {
    return AT_TARGET;
  }
  get CAPTURING_PHASE() {
    return CAPTURING_PHASE;
  }
  get NONE() {
    return NONE;
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
  // simplified implementation, should be https://dom.spec.whatwg.org/#dom-event-composedpath
  composedPath() {
    return this._path.map(getCurrentTarget);
  }
  stopPropagation() {
    this.cancelBubble = true;
  }
  stopImmediatePropagation() {
    this.stopPropagation();
    this._stopImmediatePropagationFlag = true;
  }
};
var NamedNodeMap = class extends Array {
  constructor(ownerElement) {
    super();
    this.ownerElement = ownerElement;
  }
  getNamedItem(name) {
    return this.ownerElement.getAttributeNode(name);
  }
  setNamedItem(attr) {
    this.ownerElement.setAttributeNode(attr);
    this.unshift(attr);
  }
  removeNamedItem(name) {
    const item = this.getNamedItem(name);
    this.ownerElement.removeAttribute(name);
    this.splice(this.indexOf(item), 1);
  }
  item(index) {
    return index < this.length ? this[index] : null;
  }
  /* c8 ignore start */
  getNamedItemNS(_, name) {
    return this.getNamedItem(name);
  }
  setNamedItemNS(_, attr) {
    return this.setNamedItem(attr);
  }
  removeNamedItemNS(_, name) {
    return this.removeNamedItem(name);
  }
};
var ShadowRoot$1 = class ShadowRoot extends NonElementParentNode {
  constructor(host) {
    super(host.ownerDocument, "#shadow-root", DOCUMENT_FRAGMENT_NODE);
    this.host = host;
  }
  get innerHTML() {
    return getInnerHtml(this);
  }
  set innerHTML(html) {
    setInnerHtml(this, html);
  }
};
var attributesHandler = {
  get(target, key2) {
    return key2 in target ? target[key2] : target.find(({ name }) => name === key2);
  }
};
var create = (ownerDocument, element, localName) => {
  if ("ownerSVGElement" in element) {
    const svg = ownerDocument.createElementNS(SVG_NAMESPACE, localName);
    svg.ownerSVGElement = element.ownerSVGElement;
    return svg;
  }
  return ownerDocument.createElement(localName);
};
var isVoid = ({ localName, ownerDocument }) => {
  return ownerDocument[MIME].voidElements.test(localName);
};
var Element$1 = class Element extends ParentNode {
  constructor(ownerDocument, localName) {
    super(ownerDocument, localName, ELEMENT_NODE);
    this[CLASS_LIST] = null;
    this[DATASET] = null;
    this[STYLE] = null;
  }
  // <Mixins>
  get isConnected() {
    return isConnected(this);
  }
  get parentElement() {
    return parentElement(this);
  }
  get previousSibling() {
    return previousSibling(this);
  }
  get nextSibling() {
    return nextSibling(this);
  }
  get namespaceURI() {
    return "http://www.w3.org/1999/xhtml";
  }
  get previousElementSibling() {
    return previousElementSibling(this);
  }
  get nextElementSibling() {
    return nextElementSibling$1(this);
  }
  before(...nodes) {
    before(this, nodes);
  }
  after(...nodes) {
    after(this, nodes);
  }
  replaceWith(...nodes) {
    replaceWith(this, nodes);
  }
  remove() {
    remove(this[PREV], this, this[END][NEXT]);
  }
  // </Mixins>
  // <specialGetters>
  get id() {
    return stringAttribute.get(this, "id");
  }
  set id(value) {
    stringAttribute.set(this, "id", value);
  }
  get className() {
    return this.classList.value;
  }
  set className(value) {
    const { classList } = this;
    classList.clear();
    classList.add(...$String(value).split(/\s+/));
  }
  get nodeName() {
    return localCase(this);
  }
  get tagName() {
    return localCase(this);
  }
  get classList() {
    return this[CLASS_LIST] || (this[CLASS_LIST] = new DOMTokenList(this));
  }
  get dataset() {
    return this[DATASET] || (this[DATASET] = new DOMStringMap(this));
  }
  getBoundingClientRect() {
    return {
      x: 0,
      y: 0,
      bottom: 0,
      height: 0,
      left: 0,
      right: 0,
      top: 0,
      width: 0
    };
  }
  get nonce() {
    return stringAttribute.get(this, "nonce");
  }
  set nonce(value) {
    stringAttribute.set(this, "nonce", value);
  }
  get style() {
    return this[STYLE] || (this[STYLE] = new CSSStyleDeclaration$1(this));
  }
  get tabIndex() {
    return numericAttribute.get(this, "tabindex") || -1;
  }
  set tabIndex(value) {
    numericAttribute.set(this, "tabindex", value);
  }
  get slot() {
    return stringAttribute.get(this, "slot");
  }
  set slot(value) {
    stringAttribute.set(this, "slot", value);
  }
  // </specialGetters>
  // <contentRelated>
  get innerText() {
    const text = [];
    let { [NEXT]: next, [END]: end } = this;
    while (next !== end) {
      if (next.nodeType === TEXT_NODE) {
        text.push(next.textContent.replace(/\s+/g, " "));
      } else if (text.length && next[NEXT] != end && BLOCK_ELEMENTS.has(next.tagName)) {
        text.push("\n");
      }
      next = next[NEXT];
    }
    return text.join("");
  }
  /**
   * @returns {String}
   */
  get textContent() {
    const text = [];
    let { [NEXT]: next, [END]: end } = this;
    while (next !== end) {
      const nodeType = next.nodeType;
      if (nodeType === TEXT_NODE || nodeType === CDATA_SECTION_NODE) text.push(next.textContent);
      next = next[NEXT];
    }
    return text.join("");
  }
  set textContent(text) {
    this.replaceChildren();
    if (text != null && text !== "") this.appendChild(new Text$1(this.ownerDocument, text));
  }
  get innerHTML() {
    return getInnerHtml(this);
  }
  set innerHTML(html) {
    setInnerHtml(this, html);
  }
  get outerHTML() {
    return this.toString();
  }
  set outerHTML(html) {
    const template = this.ownerDocument.createElement("");
    template.innerHTML = html;
    this.replaceWith(...template.childNodes);
  }
  // </contentRelated>
  // <attributes>
  get attributes() {
    const attributes = new NamedNodeMap(this);
    let next = this[NEXT];
    while (next.nodeType === ATTRIBUTE_NODE) {
      attributes.push(next);
      next = next[NEXT];
    }
    return new Proxy(attributes, attributesHandler);
  }
  focus() {
    this.dispatchEvent(new GlobalEvent("focus"));
  }
  getAttribute(name) {
    if (name === "class") return this.className;
    const attribute2 = this.getAttributeNode(name);
    return attribute2 && (ignoreCase(this) ? attribute2.value : escape(attribute2.value));
  }
  getAttributeNode(name) {
    let next = this[NEXT];
    while (next.nodeType === ATTRIBUTE_NODE) {
      if (next.name === name) return next;
      next = next[NEXT];
    }
    return null;
  }
  getAttributeNames() {
    const attributes = new NodeList();
    let next = this[NEXT];
    while (next.nodeType === ATTRIBUTE_NODE) {
      attributes.push(next.name);
      next = next[NEXT];
    }
    return attributes;
  }
  hasAttribute(name) {
    return !!this.getAttributeNode(name);
  }
  hasAttributes() {
    return this[NEXT].nodeType === ATTRIBUTE_NODE;
  }
  removeAttribute(name) {
    if (name === "class" && this[CLASS_LIST]) this[CLASS_LIST].clear();
    let next = this[NEXT];
    while (next.nodeType === ATTRIBUTE_NODE) {
      if (next.name === name) {
        removeAttribute(this, next);
        return;
      }
      next = next[NEXT];
    }
  }
  removeAttributeNode(attribute2) {
    let next = this[NEXT];
    while (next.nodeType === ATTRIBUTE_NODE) {
      if (next === attribute2) {
        removeAttribute(this, next);
        return;
      }
      next = next[NEXT];
    }
  }
  setAttribute(name, value) {
    if (name === "class") this.className = value;
    else {
      const attribute2 = this.getAttributeNode(name);
      if (attribute2) attribute2.value = value;
      else setAttribute(this, new Attr$1(this.ownerDocument, name, value));
    }
  }
  setAttributeNode(attribute2) {
    const { name } = attribute2;
    const previously = this.getAttributeNode(name);
    if (previously !== attribute2) {
      if (previously) this.removeAttributeNode(previously);
      const { ownerElement } = attribute2;
      if (ownerElement) ownerElement.removeAttributeNode(attribute2);
      setAttribute(this, attribute2);
    }
    return previously;
  }
  toggleAttribute(name, force) {
    if (this.hasAttribute(name)) {
      if (!force) {
        this.removeAttribute(name);
        return false;
      }
      return true;
    } else if (force || arguments.length === 1) {
      this.setAttribute(name, "");
      return true;
    }
    return false;
  }
  // </attributes>
  // <ShadowDOM>
  get shadowRoot() {
    if (shadowRoots.has(this)) {
      const { mode, shadowRoot } = shadowRoots.get(this);
      if (mode === "open") return shadowRoot;
    }
    return null;
  }
  attachShadow(init) {
    if (shadowRoots.has(this)) throw new Error("operation not supported");
    const shadowRoot = new ShadowRoot$1(this);
    shadowRoots.set(this, {
      mode: init.mode,
      shadowRoot
    });
    return shadowRoot;
  }
  // </ShadowDOM>
  // <selectors>
  matches(selectors) {
    return matches(this, selectors);
  }
  closest(selectors) {
    let parentElement2 = this;
    const matches2 = prepareMatch(parentElement2, selectors);
    while (parentElement2 && !matches2(parentElement2)) parentElement2 = parentElement2.parentElement;
    return parentElement2;
  }
  // </selectors>
  // <insertAdjacent>
  insertAdjacentElement(position, element) {
    const { parentElement: parentElement2 } = this;
    switch (position) {
      case "beforebegin":
        if (parentElement2) {
          parentElement2.insertBefore(element, this);
          break;
        }
        return null;
      case "afterbegin":
        this.insertBefore(element, this.firstChild);
        break;
      case "beforeend":
        this.insertBefore(element, null);
        break;
      case "afterend":
        if (parentElement2) {
          parentElement2.insertBefore(element, this.nextSibling);
          break;
        }
        return null;
    }
    return element;
  }
  insertAdjacentHTML(position, html) {
    this.insertAdjacentElement(position, htmlToFragment(this.ownerDocument, html));
  }
  insertAdjacentText(position, text) {
    const node = this.ownerDocument.createTextNode(text);
    this.insertAdjacentElement(position, node);
  }
  // </insertAdjacent>
  cloneNode(deep = false) {
    const { ownerDocument, localName } = this;
    const addNext = (next2) => {
      next2.parentNode = parentNode;
      knownAdjacent($next, next2);
      $next = next2;
    };
    const clone = create(ownerDocument, this, localName);
    let parentNode = clone, $next = clone;
    let { [NEXT]: next, [END]: prev } = this;
    while (next !== prev && (deep || next.nodeType === ATTRIBUTE_NODE)) {
      switch (next.nodeType) {
        case NODE_END:
          knownAdjacent($next, parentNode[END]);
          $next = parentNode[END];
          parentNode = parentNode.parentNode;
          break;
        case ELEMENT_NODE: {
          const node = create(ownerDocument, next, next.localName);
          addNext(node);
          parentNode = node;
          break;
        }
        case ATTRIBUTE_NODE: {
          const attr = next.cloneNode(deep);
          attr.ownerElement = parentNode;
          addNext(attr);
          break;
        }
        case TEXT_NODE:
        case COMMENT_NODE:
        case CDATA_SECTION_NODE:
          addNext(next.cloneNode(deep));
          break;
      }
      next = next[NEXT];
    }
    knownAdjacent($next, clone[END]);
    return clone;
  }
  // <custom>
  toString() {
    const out = [];
    const { [END]: end } = this;
    let next = {
      [NEXT]: this
    };
    let isOpened = false;
    do {
      next = next[NEXT];
      switch (next.nodeType) {
        case ATTRIBUTE_NODE: {
          const attr = " " + next;
          switch (attr) {
            case " id":
            case " class":
            case " style":
              break;
            default:
              out.push(attr);
          }
          break;
        }
        case NODE_END: {
          const start = next[START];
          if (isOpened) {
            if ("ownerSVGElement" in start) out.push(" />");
            else if (isVoid(start)) out.push(ignoreCase(start) ? ">" : " />");
            else out.push(`></${start.localName}>`);
            isOpened = false;
          } else out.push(`</${start.localName}>`);
          break;
        }
        case ELEMENT_NODE:
          if (isOpened) out.push(">");
          if (next.toString !== this.toString) {
            out.push(next.toString());
            next = next[END];
            isOpened = false;
          } else {
            out.push(`<${next.localName}`);
            isOpened = true;
          }
          break;
        case TEXT_NODE:
        case COMMENT_NODE:
        case CDATA_SECTION_NODE:
          out.push((isOpened ? ">" : "") + next);
          isOpened = false;
          break;
      }
    } while (next !== end);
    return out.join("");
  }
  toJSON() {
    const json = [];
    elementAsJSON(this, json);
    return json;
  }
  // </custom>
  /* c8 ignore start */
  getAttributeNS(_, name) {
    return this.getAttribute(name);
  }
  getElementsByTagNameNS(_, name) {
    return this.getElementsByTagName(name);
  }
  hasAttributeNS(_, name) {
    return this.hasAttribute(name);
  }
  removeAttributeNS(_, name) {
    this.removeAttribute(name);
  }
  setAttributeNS(_, name, value) {
    this.setAttribute(name, value);
  }
  setAttributeNodeNS(attr) {
    return this.setAttributeNode(attr);
  }
};
var classNames = /* @__PURE__ */ new WeakMap();
var handler = {
  get(target, name) {
    return target[name];
  },
  set(target, name, value) {
    target[name] = value;
    return true;
  }
};
var SVGElement$1 = class SVGElement extends Element$1 {
  constructor(ownerDocument, localName, ownerSVGElement = null) {
    super(ownerDocument, localName);
    this.ownerSVGElement = ownerSVGElement;
  }
  get className() {
    if (!classNames.has(this)) classNames.set(this, new Proxy({
      baseVal: "",
      animVal: ""
    }, handler));
    return classNames.get(this);
  }
  /* c8 ignore start */
  set className(value) {
    const { classList } = this;
    classList.clear();
    classList.add(...$String(value).split(/\s+/));
  }
  /* c8 ignore stop */
  get namespaceURI() {
    return "http://www.w3.org/2000/svg";
  }
  getAttribute(name) {
    return name === "class" ? [
      ...this.classList
    ].join(" ") : super.getAttribute(name);
  }
  setAttribute(name, value) {
    if (name === "class") this.className = value;
    else if (name === "style") {
      const { className } = this;
      className.baseVal = className.animVal = value;
    }
    super.setAttribute(name, value);
  }
};
var illegalConstructor = () => {
  throw new TypeError("Illegal constructor");
};
function Attr2() {
  illegalConstructor();
}
setPrototypeOf(Attr2, Attr$1);
Attr2.prototype = Attr$1.prototype;
function CDATASection2() {
  illegalConstructor();
}
setPrototypeOf(CDATASection2, CDATASection$1);
CDATASection2.prototype = CDATASection$1.prototype;
function CharacterData2() {
  illegalConstructor();
}
setPrototypeOf(CharacterData2, CharacterData$1);
CharacterData2.prototype = CharacterData$1.prototype;
function Comment2() {
  illegalConstructor();
}
setPrototypeOf(Comment2, Comment$2);
Comment2.prototype = Comment$2.prototype;
function DocumentFragment2() {
  illegalConstructor();
}
setPrototypeOf(DocumentFragment2, DocumentFragment$1);
DocumentFragment2.prototype = DocumentFragment$1.prototype;
function DocumentType2() {
  illegalConstructor();
}
setPrototypeOf(DocumentType2, DocumentType$1);
DocumentType2.prototype = DocumentType$1.prototype;
function Element2() {
  illegalConstructor();
}
setPrototypeOf(Element2, Element$1);
Element2.prototype = Element$1.prototype;
function Node2() {
  illegalConstructor();
}
setPrototypeOf(Node2, Node$1);
Node2.prototype = Node$1.prototype;
function ShadowRoot2() {
  illegalConstructor();
}
setPrototypeOf(ShadowRoot2, ShadowRoot$1);
ShadowRoot2.prototype = ShadowRoot$1.prototype;
function Text2() {
  illegalConstructor();
}
setPrototypeOf(Text2, Text$1);
Text2.prototype = Text$1.prototype;
function SVGElement2() {
  illegalConstructor();
}
setPrototypeOf(SVGElement2, SVGElement$1);
SVGElement2.prototype = SVGElement$1.prototype;
var Facades = {
  Attr: Attr2,
  CDATASection: CDATASection2,
  CharacterData: CharacterData2,
  Comment: Comment2,
  DocumentFragment: DocumentFragment2,
  DocumentType: DocumentType2,
  Element: Element2,
  Node: Node2,
  ShadowRoot: ShadowRoot2,
  Text: Text2,
  SVGElement: SVGElement2
};
var Level0 = /* @__PURE__ */ new WeakMap();
var level0 = {
  get(element, name) {
    return Level0.has(element) && Level0.get(element)[name] || null;
  },
  set(element, name, value) {
    if (!Level0.has(element)) Level0.set(element, {});
    const handlers = Level0.get(element);
    const type = name.slice(2);
    if (handlers[name]) element.removeEventListener(type, handlers[name], false);
    if (handlers[name] = value) element.addEventListener(type, value, false);
  }
};
var HTMLElement = class extends Element$1 {
  static get observedAttributes() {
    return [];
  }
  constructor(ownerDocument = null, localName = "") {
    super(ownerDocument, localName);
    const ownerLess = !ownerDocument;
    let options;
    if (ownerLess) {
      const { constructor: Class } = this;
      if (!Classes.has(Class)) throw new Error("unable to initialize this Custom Element");
      ({ ownerDocument, localName, options } = Classes.get(Class));
    }
    if (ownerDocument[UPGRADE]) {
      const { element, values } = ownerDocument[UPGRADE];
      ownerDocument[UPGRADE] = null;
      for (const [key2, value] of values) element[key2] = value;
      return element;
    }
    if (ownerLess) {
      this.ownerDocument = this[END].ownerDocument = ownerDocument;
      this.localName = localName;
      customElements.set(this, {
        connected: false
      });
      if (options.is) this.setAttribute("is", options.is);
    }
  }
  /* c8 ignore start */
  /* TODO: what about these?
  offsetHeight
  offsetLeft
  offsetParent
  offsetTop
  offsetWidth
  */
  blur() {
    this.dispatchEvent(new GlobalEvent("blur"));
  }
  click() {
    const clickEvent = new GlobalEvent("click", {
      bubbles: true,
      cancelable: true
    });
    clickEvent.button = 0;
    this.dispatchEvent(clickEvent);
  }
  // Boolean getters
  get accessKeyLabel() {
    const { accessKey } = this;
    return accessKey && `Alt+Shift+${accessKey}`;
  }
  get isContentEditable() {
    return this.hasAttribute("contenteditable");
  }
  // Boolean Accessors
  get contentEditable() {
    return booleanAttribute.get(this, "contenteditable");
  }
  set contentEditable(value) {
    booleanAttribute.set(this, "contenteditable", value);
  }
  get draggable() {
    return booleanAttribute.get(this, "draggable");
  }
  set draggable(value) {
    booleanAttribute.set(this, "draggable", value);
  }
  get hidden() {
    return booleanAttribute.get(this, "hidden");
  }
  set hidden(value) {
    booleanAttribute.set(this, "hidden", value);
  }
  get spellcheck() {
    return booleanAttribute.get(this, "spellcheck");
  }
  set spellcheck(value) {
    booleanAttribute.set(this, "spellcheck", value);
  }
  // String Accessors
  get accessKey() {
    return stringAttribute.get(this, "accesskey");
  }
  set accessKey(value) {
    stringAttribute.set(this, "accesskey", value);
  }
  get dir() {
    return stringAttribute.get(this, "dir");
  }
  set dir(value) {
    stringAttribute.set(this, "dir", value);
  }
  get lang() {
    return stringAttribute.get(this, "lang");
  }
  set lang(value) {
    stringAttribute.set(this, "lang", value);
  }
  get title() {
    return stringAttribute.get(this, "title");
  }
  set title(value) {
    stringAttribute.set(this, "title", value);
  }
  // DOM Level 0
  get onabort() {
    return level0.get(this, "onabort");
  }
  set onabort(value) {
    level0.set(this, "onabort", value);
  }
  get onblur() {
    return level0.get(this, "onblur");
  }
  set onblur(value) {
    level0.set(this, "onblur", value);
  }
  get oncancel() {
    return level0.get(this, "oncancel");
  }
  set oncancel(value) {
    level0.set(this, "oncancel", value);
  }
  get oncanplay() {
    return level0.get(this, "oncanplay");
  }
  set oncanplay(value) {
    level0.set(this, "oncanplay", value);
  }
  get oncanplaythrough() {
    return level0.get(this, "oncanplaythrough");
  }
  set oncanplaythrough(value) {
    level0.set(this, "oncanplaythrough", value);
  }
  get onchange() {
    return level0.get(this, "onchange");
  }
  set onchange(value) {
    level0.set(this, "onchange", value);
  }
  get onclick() {
    return level0.get(this, "onclick");
  }
  set onclick(value) {
    level0.set(this, "onclick", value);
  }
  get onclose() {
    return level0.get(this, "onclose");
  }
  set onclose(value) {
    level0.set(this, "onclose", value);
  }
  get oncontextmenu() {
    return level0.get(this, "oncontextmenu");
  }
  set oncontextmenu(value) {
    level0.set(this, "oncontextmenu", value);
  }
  get oncuechange() {
    return level0.get(this, "oncuechange");
  }
  set oncuechange(value) {
    level0.set(this, "oncuechange", value);
  }
  get ondblclick() {
    return level0.get(this, "ondblclick");
  }
  set ondblclick(value) {
    level0.set(this, "ondblclick", value);
  }
  get ondrag() {
    return level0.get(this, "ondrag");
  }
  set ondrag(value) {
    level0.set(this, "ondrag", value);
  }
  get ondragend() {
    return level0.get(this, "ondragend");
  }
  set ondragend(value) {
    level0.set(this, "ondragend", value);
  }
  get ondragenter() {
    return level0.get(this, "ondragenter");
  }
  set ondragenter(value) {
    level0.set(this, "ondragenter", value);
  }
  get ondragleave() {
    return level0.get(this, "ondragleave");
  }
  set ondragleave(value) {
    level0.set(this, "ondragleave", value);
  }
  get ondragover() {
    return level0.get(this, "ondragover");
  }
  set ondragover(value) {
    level0.set(this, "ondragover", value);
  }
  get ondragstart() {
    return level0.get(this, "ondragstart");
  }
  set ondragstart(value) {
    level0.set(this, "ondragstart", value);
  }
  get ondrop() {
    return level0.get(this, "ondrop");
  }
  set ondrop(value) {
    level0.set(this, "ondrop", value);
  }
  get ondurationchange() {
    return level0.get(this, "ondurationchange");
  }
  set ondurationchange(value) {
    level0.set(this, "ondurationchange", value);
  }
  get onemptied() {
    return level0.get(this, "onemptied");
  }
  set onemptied(value) {
    level0.set(this, "onemptied", value);
  }
  get onended() {
    return level0.get(this, "onended");
  }
  set onended(value) {
    level0.set(this, "onended", value);
  }
  get onerror() {
    return level0.get(this, "onerror");
  }
  set onerror(value) {
    level0.set(this, "onerror", value);
  }
  get onfocus() {
    return level0.get(this, "onfocus");
  }
  set onfocus(value) {
    level0.set(this, "onfocus", value);
  }
  get oninput() {
    return level0.get(this, "oninput");
  }
  set oninput(value) {
    level0.set(this, "oninput", value);
  }
  get oninvalid() {
    return level0.get(this, "oninvalid");
  }
  set oninvalid(value) {
    level0.set(this, "oninvalid", value);
  }
  get onkeydown() {
    return level0.get(this, "onkeydown");
  }
  set onkeydown(value) {
    level0.set(this, "onkeydown", value);
  }
  get onkeypress() {
    return level0.get(this, "onkeypress");
  }
  set onkeypress(value) {
    level0.set(this, "onkeypress", value);
  }
  get onkeyup() {
    return level0.get(this, "onkeyup");
  }
  set onkeyup(value) {
    level0.set(this, "onkeyup", value);
  }
  get onload() {
    return level0.get(this, "onload");
  }
  set onload(value) {
    level0.set(this, "onload", value);
  }
  get onloadeddata() {
    return level0.get(this, "onloadeddata");
  }
  set onloadeddata(value) {
    level0.set(this, "onloadeddata", value);
  }
  get onloadedmetadata() {
    return level0.get(this, "onloadedmetadata");
  }
  set onloadedmetadata(value) {
    level0.set(this, "onloadedmetadata", value);
  }
  get onloadstart() {
    return level0.get(this, "onloadstart");
  }
  set onloadstart(value) {
    level0.set(this, "onloadstart", value);
  }
  get onmousedown() {
    return level0.get(this, "onmousedown");
  }
  set onmousedown(value) {
    level0.set(this, "onmousedown", value);
  }
  get onmouseenter() {
    return level0.get(this, "onmouseenter");
  }
  set onmouseenter(value) {
    level0.set(this, "onmouseenter", value);
  }
  get onmouseleave() {
    return level0.get(this, "onmouseleave");
  }
  set onmouseleave(value) {
    level0.set(this, "onmouseleave", value);
  }
  get onmousemove() {
    return level0.get(this, "onmousemove");
  }
  set onmousemove(value) {
    level0.set(this, "onmousemove", value);
  }
  get onmouseout() {
    return level0.get(this, "onmouseout");
  }
  set onmouseout(value) {
    level0.set(this, "onmouseout", value);
  }
  get onmouseover() {
    return level0.get(this, "onmouseover");
  }
  set onmouseover(value) {
    level0.set(this, "onmouseover", value);
  }
  get onmouseup() {
    return level0.get(this, "onmouseup");
  }
  set onmouseup(value) {
    level0.set(this, "onmouseup", value);
  }
  get onmousewheel() {
    return level0.get(this, "onmousewheel");
  }
  set onmousewheel(value) {
    level0.set(this, "onmousewheel", value);
  }
  get onpause() {
    return level0.get(this, "onpause");
  }
  set onpause(value) {
    level0.set(this, "onpause", value);
  }
  get onplay() {
    return level0.get(this, "onplay");
  }
  set onplay(value) {
    level0.set(this, "onplay", value);
  }
  get onplaying() {
    return level0.get(this, "onplaying");
  }
  set onplaying(value) {
    level0.set(this, "onplaying", value);
  }
  get onprogress() {
    return level0.get(this, "onprogress");
  }
  set onprogress(value) {
    level0.set(this, "onprogress", value);
  }
  get onratechange() {
    return level0.get(this, "onratechange");
  }
  set onratechange(value) {
    level0.set(this, "onratechange", value);
  }
  get onreset() {
    return level0.get(this, "onreset");
  }
  set onreset(value) {
    level0.set(this, "onreset", value);
  }
  get onresize() {
    return level0.get(this, "onresize");
  }
  set onresize(value) {
    level0.set(this, "onresize", value);
  }
  get onscroll() {
    return level0.get(this, "onscroll");
  }
  set onscroll(value) {
    level0.set(this, "onscroll", value);
  }
  get onseeked() {
    return level0.get(this, "onseeked");
  }
  set onseeked(value) {
    level0.set(this, "onseeked", value);
  }
  get onseeking() {
    return level0.get(this, "onseeking");
  }
  set onseeking(value) {
    level0.set(this, "onseeking", value);
  }
  get onselect() {
    return level0.get(this, "onselect");
  }
  set onselect(value) {
    level0.set(this, "onselect", value);
  }
  get onshow() {
    return level0.get(this, "onshow");
  }
  set onshow(value) {
    level0.set(this, "onshow", value);
  }
  get onstalled() {
    return level0.get(this, "onstalled");
  }
  set onstalled(value) {
    level0.set(this, "onstalled", value);
  }
  get onsubmit() {
    return level0.get(this, "onsubmit");
  }
  set onsubmit(value) {
    level0.set(this, "onsubmit", value);
  }
  get onsuspend() {
    return level0.get(this, "onsuspend");
  }
  set onsuspend(value) {
    level0.set(this, "onsuspend", value);
  }
  get ontimeupdate() {
    return level0.get(this, "ontimeupdate");
  }
  set ontimeupdate(value) {
    level0.set(this, "ontimeupdate", value);
  }
  get ontoggle() {
    return level0.get(this, "ontoggle");
  }
  set ontoggle(value) {
    level0.set(this, "ontoggle", value);
  }
  get onvolumechange() {
    return level0.get(this, "onvolumechange");
  }
  set onvolumechange(value) {
    level0.set(this, "onvolumechange", value);
  }
  get onwaiting() {
    return level0.get(this, "onwaiting");
  }
  set onwaiting(value) {
    level0.set(this, "onwaiting", value);
  }
  get onauxclick() {
    return level0.get(this, "onauxclick");
  }
  set onauxclick(value) {
    level0.set(this, "onauxclick", value);
  }
  get ongotpointercapture() {
    return level0.get(this, "ongotpointercapture");
  }
  set ongotpointercapture(value) {
    level0.set(this, "ongotpointercapture", value);
  }
  get onlostpointercapture() {
    return level0.get(this, "onlostpointercapture");
  }
  set onlostpointercapture(value) {
    level0.set(this, "onlostpointercapture", value);
  }
  get onpointercancel() {
    return level0.get(this, "onpointercancel");
  }
  set onpointercancel(value) {
    level0.set(this, "onpointercancel", value);
  }
  get onpointerdown() {
    return level0.get(this, "onpointerdown");
  }
  set onpointerdown(value) {
    level0.set(this, "onpointerdown", value);
  }
  get onpointerenter() {
    return level0.get(this, "onpointerenter");
  }
  set onpointerenter(value) {
    level0.set(this, "onpointerenter", value);
  }
  get onpointerleave() {
    return level0.get(this, "onpointerleave");
  }
  set onpointerleave(value) {
    level0.set(this, "onpointerleave", value);
  }
  get onpointermove() {
    return level0.get(this, "onpointermove");
  }
  set onpointermove(value) {
    level0.set(this, "onpointermove", value);
  }
  get onpointerout() {
    return level0.get(this, "onpointerout");
  }
  set onpointerout(value) {
    level0.set(this, "onpointerout", value);
  }
  get onpointerover() {
    return level0.get(this, "onpointerover");
  }
  set onpointerover(value) {
    level0.set(this, "onpointerover", value);
  }
  get onpointerup() {
    return level0.get(this, "onpointerup");
  }
  set onpointerup(value) {
    level0.set(this, "onpointerup", value);
  }
};
var tagName$h = "template";
var HTMLTemplateElement = class extends HTMLElement {
  constructor(ownerDocument) {
    super(ownerDocument, tagName$h);
    const content = this.ownerDocument.createDocumentFragment();
    (this[CONTENT] = content)[PRIVATE] = this;
  }
  get content() {
    if (this.hasChildNodes() && !this[CONTENT].hasChildNodes()) {
      for (const node of this.childNodes) this[CONTENT].appendChild(node.cloneNode(true));
    }
    return this[CONTENT];
  }
};
registerHTMLClass(tagName$h, HTMLTemplateElement);
var HTMLHtmlElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "html") {
    super(ownerDocument, localName);
  }
};
var { toString } = HTMLElement.prototype;
var TextElement = class extends HTMLElement {
  get innerHTML() {
    return this.textContent;
  }
  set innerHTML(html) {
    this.textContent = html;
  }
  toString() {
    const outerHTML = toString.call(this.cloneNode());
    return outerHTML.replace("><", () => `>${this.textContent}<`);
  }
};
var tagName$g = "script";
var HTMLScriptElement = class extends TextElement {
  constructor(ownerDocument, localName = tagName$g) {
    super(ownerDocument, localName);
  }
  get type() {
    return stringAttribute.get(this, "type");
  }
  set type(value) {
    stringAttribute.set(this, "type", value);
  }
  get src() {
    return stringAttribute.get(this, "src");
  }
  set src(value) {
    stringAttribute.set(this, "src", value);
  }
  get defer() {
    return booleanAttribute.get(this, "defer");
  }
  set defer(value) {
    booleanAttribute.set(this, "defer", value);
  }
  get crossOrigin() {
    return stringAttribute.get(this, "crossorigin");
  }
  set crossOrigin(value) {
    stringAttribute.set(this, "crossorigin", value);
  }
  get nomodule() {
    return booleanAttribute.get(this, "nomodule");
  }
  set nomodule(value) {
    booleanAttribute.set(this, "nomodule", value);
  }
  get referrerPolicy() {
    return stringAttribute.get(this, "referrerpolicy");
  }
  set referrerPolicy(value) {
    stringAttribute.set(this, "referrerpolicy", value);
  }
  get nonce() {
    return stringAttribute.get(this, "nonce");
  }
  set nonce(value) {
    stringAttribute.set(this, "nonce", value);
  }
  get async() {
    return booleanAttribute.get(this, "async");
  }
  set async(value) {
    booleanAttribute.set(this, "async", value);
  }
  get text() {
    return this.textContent;
  }
  set text(content) {
    this.textContent = content;
  }
};
registerHTMLClass(tagName$g, HTMLScriptElement);
var HTMLFrameElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "frame") {
    super(ownerDocument, localName);
  }
};
var tagName$f = "iframe";
var HTMLIFrameElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName$f) {
    super(ownerDocument, localName);
  }
  /* c8 ignore start */
  get src() {
    return stringAttribute.get(this, "src");
  }
  set src(value) {
    stringAttribute.set(this, "src", value);
  }
  get srcdoc() {
    return stringAttribute.get(this, "srcdoc");
  }
  set srcdoc(value) {
    stringAttribute.set(this, "srcdoc", value);
  }
  get name() {
    return stringAttribute.get(this, "name");
  }
  set name(value) {
    stringAttribute.set(this, "name", value);
  }
  get allow() {
    return stringAttribute.get(this, "allow");
  }
  set allow(value) {
    stringAttribute.set(this, "allow", value);
  }
  get allowFullscreen() {
    return booleanAttribute.get(this, "allowfullscreen");
  }
  set allowFullscreen(value) {
    booleanAttribute.set(this, "allowfullscreen", value);
  }
  get referrerPolicy() {
    return stringAttribute.get(this, "referrerpolicy");
  }
  set referrerPolicy(value) {
    stringAttribute.set(this, "referrerpolicy", value);
  }
  get loading() {
    return stringAttribute.get(this, "loading");
  }
  set loading(value) {
    stringAttribute.set(this, "loading", value);
  }
};
registerHTMLClass(tagName$f, HTMLIFrameElement);
var HTMLObjectElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "object") {
    super(ownerDocument, localName);
  }
};
var HTMLHeadElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "head") {
    super(ownerDocument, localName);
  }
};
var HTMLBodyElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "body") {
    super(ownerDocument, localName);
  }
};
var SUPPORTED_PROPERTIES = /* @__PURE__ */ new Set("-webkit-align-content,-webkit-align-items,-webkit-align-self,-webkit-animation,-webkit-animation-delay,-webkit-animation-direction,-webkit-animation-duration,-webkit-animation-fill-mode,-webkit-animation-iteration-count,-webkit-animation-name,-webkit-animation-play-state,-webkit-animation-timing-function,-webkit-appearance,-webkit-backface-visibility,-webkit-background-clip,-webkit-background-origin,-webkit-background-size,-webkit-border-bottom-left-radius,-webkit-border-bottom-right-radius,-webkit-border-radius,-webkit-border-top-left-radius,-webkit-border-top-right-radius,-webkit-box-align,-webkit-box-flex,-webkit-box-ordinal-group,-webkit-box-orient,-webkit-box-pack,-webkit-box-shadow,-webkit-box-sizing,-webkit-filter,-webkit-flex,-webkit-flex-basis,-webkit-flex-direction,-webkit-flex-flow,-webkit-flex-grow,-webkit-flex-shrink,-webkit-flex-wrap,-webkit-justify-content,-webkit-line-clamp,-webkit-mask,-webkit-mask-box-image,-webkit-mask-box-image-outset,-webkit-mask-box-image-repeat,-webkit-mask-box-image-slice,-webkit-mask-box-image-source,-webkit-mask-box-image-width,-webkit-mask-clip,-webkit-mask-composite,-webkit-mask-image,-webkit-mask-origin,-webkit-mask-position,-webkit-mask-repeat,-webkit-mask-size,-webkit-order,-webkit-perspective,-webkit-perspective-origin,-webkit-text-fill-color,-webkit-text-size-adjust,-webkit-text-stroke,-webkit-text-stroke-color,-webkit-text-stroke-width,-webkit-transform,-webkit-transform-origin,-webkit-transform-style,-webkit-transition,-webkit-transition-delay,-webkit-transition-duration,-webkit-transition-property,-webkit-transition-timing-function,-webkit-user-select,accent-color,align-content,align-items,align-self,alignment-baseline,all,anchor-name,anchor-scope,animation,animation-composition,animation-delay,animation-delay-end,animation-delay-start,animation-direction,animation-duration,animation-fill-mode,animation-iteration-count,animation-name,animation-play-state,animation-range,animation-range-center,animation-range-end,animation-range-start,animation-timeline,animation-timing-function,animation-trigger,appearance,aspect-ratio,backdrop-filter,backface-visibility,background,background-attachment,background-blend-mode,background-clip,background-color,background-image,background-origin,background-position,background-position-block,background-position-inline,background-position-x,background-position-y,background-repeat,background-repeat-block,background-repeat-inline,background-repeat-x,background-repeat-y,background-size,background-tbd,baseline-shift,baseline-source,block-ellipsis,block-size,block-step,block-step-align,block-step-insert,block-step-round,block-step-size,bookmark-label,bookmark-level,bookmark-state,border,border-block,border-block-clip,border-block-color,border-block-end,border-block-end-clip,border-block-end-color,border-block-end-radius,border-block-end-style,border-block-end-width,border-block-start,border-block-start-clip,border-block-start-color,border-block-start-radius,border-block-start-style,border-block-start-width,border-block-style,border-block-width,border-bottom,border-bottom-clip,border-bottom-color,border-bottom-left-radius,border-bottom-radius,border-bottom-right-radius,border-bottom-style,border-bottom-width,border-boundary,border-clip,border-collapse,border-color,border-end-end-radius,border-end-start-radius,border-image,border-image-outset,border-image-repeat,border-image-slice,border-image-source,border-image-width,border-inline,border-inline-clip,border-inline-color,border-inline-end,border-inline-end-clip,border-inline-end-color,border-inline-end-radius,border-inline-end-style,border-inline-end-width,border-inline-start,border-inline-start-clip,border-inline-start-color,border-inline-start-radius,border-inline-start-style,border-inline-start-width,border-inline-style,border-inline-width,border-left,border-left-clip,border-left-color,border-left-radius,border-left-style,border-left-width,border-limit,border-radius,border-right,border-right-clip,border-right-color,border-right-radius,border-right-style,border-right-width,border-shape,border-spacing,border-start-end-radius,border-start-start-radius,border-style,border-top,border-top-clip,border-top-color,border-top-left-radius,border-top-radius,border-top-right-radius,border-top-style,border-top-width,border-width,bottom,box-decoration-break,box-shadow,box-shadow-blur,box-shadow-color,box-shadow-offset,box-shadow-position,box-shadow-spread,box-sizing,box-snap,break-after,break-before,break-inside,caption-side,caret,caret-animation,caret-color,caret-shape,clear,clip,clip-path,clip-rule,color,color-adjust,color-interpolation,color-interpolation-filters,color-scheme,column-count,column-fill,column-gap,column-height,column-rule,column-rule-break,column-rule-color,column-rule-inset,column-rule-inset-cap,column-rule-inset-cap-end,column-rule-inset-cap-start,column-rule-inset-end,column-rule-inset-junction,column-rule-inset-junction-end,column-rule-inset-junction-start,column-rule-inset-start,column-rule-style,column-rule-visibility-items,column-rule-width,column-span,column-width,column-wrap,columns,contain,contain-intrinsic-block-size,contain-intrinsic-height,contain-intrinsic-inline-size,contain-intrinsic-size,contain-intrinsic-width,container,container-name,container-type,content,content-visibility,continue,copy-into,corner,corner-block-end,corner-block-end-shape,corner-block-start,corner-block-start-shape,corner-bottom,corner-bottom-left,corner-bottom-left-shape,corner-bottom-right,corner-bottom-right-shape,corner-bottom-shape,corner-end-end,corner-end-end-shape,corner-end-start,corner-end-start-shape,corner-inline-end,corner-inline-end-shape,corner-inline-start,corner-inline-start-shape,corner-left,corner-left-shape,corner-right,corner-right-shape,corner-shape,corner-start-end,corner-start-end-shape,corner-start-start,corner-start-start-shape,corner-top,corner-top-left,corner-top-left-shape,corner-top-right,corner-top-right-shape,corner-top-shape,counter-increment,counter-reset,counter-set,cue,cue-after,cue-before,cursor,cx,cy,d,direction,display,dominant-baseline,dynamic-range-limit,empty-cells,event-trigger,event-trigger-name,event-trigger-source,field-sizing,fill,fill-break,fill-color,fill-image,fill-opacity,fill-origin,fill-position,fill-repeat,fill-rule,fill-size,filter,fit-tolerance,flex,flex-basis,flex-direction,flex-flow,flex-grow,flex-line-count,flex-shrink,flex-wrap,float,float-defer,float-offset,float-reference,flood-color,flood-opacity,flow-from,flow-into,font,font-family,font-feature-settings,font-kerning,font-language-override,font-optical-sizing,font-palette,font-presentation,font-size,font-size-adjust,font-stretch,font-style,font-synthesis,font-synthesis-position,font-synthesis-small-caps,font-synthesis-style,font-synthesis-weight,font-variant,font-variant-alternates,font-variant-caps,font-variant-east-asian,font-variant-emoji,font-variant-ligatures,font-variant-numeric,font-variant-position,font-variation-settings,font-weight,font-width,footnote-display,footnote-policy,forced-color-adjust,frame-sizing,gap,glyph-orientation-vertical,grid,grid-area,grid-auto-columns,grid-auto-flow,grid-auto-rows,grid-column,grid-column-end,grid-column-gap,grid-column-start,grid-gap,grid-row,grid-row-end,grid-row-gap,grid-row-start,grid-template,grid-template-areas,grid-template-columns,grid-template-rows,hanging-punctuation,height,hyphenate-character,hyphenate-limit-chars,hyphenate-limit-last,hyphenate-limit-lines,hyphenate-limit-zone,hyphens,image-animation,image-orientation,image-rendering,image-resolution,initial-letter,initial-letter-align,initial-letter-wrap,inline-size,inline-sizing,input-security,inset,inset-block,inset-block-end,inset-block-start,inset-inline,inset-inline-end,inset-inline-start,interactivity,interest-delay,interest-delay-end,interest-delay-start,interpolate-size,isolation,justify-content,justify-items,justify-self,left,letter-spacing,lighting-color,line-break,line-clamp,line-fit-edge,line-grid,line-height,line-height-step,line-padding,line-snap,link-parameters,list-style,list-style-image,list-style-position,list-style-type,margin,margin-block,margin-block-end,margin-block-start,margin-bottom,margin-break,margin-inline,margin-inline-end,margin-inline-start,margin-left,margin-right,margin-top,margin-trim,marker,marker-end,marker-mid,marker-side,marker-start,mask,mask-border,mask-border-mode,mask-border-outset,mask-border-repeat,mask-border-slice,mask-border-source,mask-border-width,mask-clip,mask-composite,mask-image,mask-mode,mask-origin,mask-position,mask-repeat,mask-size,mask-type,math-depth,math-shift,math-style,max-block-size,max-height,max-inline-size,max-lines,max-size,max-width,min-block-size,min-height,min-inline-size,min-intrinsic-sizing,min-size,min-width,mix-blend-mode,nav-down,nav-left,nav-right,nav-up,object-fit,object-position,object-view-box,offset,offset-anchor,offset-distance,offset-path,offset-position,offset-rotate,opacity,order,orphans,outline,outline-color,outline-offset,outline-style,outline-width,overflow,overflow-anchor,overflow-block,overflow-clip-margin,overflow-clip-margin-block,overflow-clip-margin-block-end,overflow-clip-margin-block-start,overflow-clip-margin-bottom,overflow-clip-margin-inline,overflow-clip-margin-inline-end,overflow-clip-margin-inline-start,overflow-clip-margin-left,overflow-clip-margin-right,overflow-clip-margin-top,overflow-inline,overflow-wrap,overflow-x,overflow-y,overlay,overscroll-behavior,overscroll-behavior-block,overscroll-behavior-inline,overscroll-behavior-x,overscroll-behavior-y,padding,padding-block,padding-block-end,padding-block-start,padding-bottom,padding-inline,padding-inline-end,padding-inline-start,padding-left,padding-right,padding-top,page,page-break-after,page-break-before,page-break-inside,paint-order,path-length,pause,pause-after,pause-before,perspective,perspective-origin,place-content,place-items,place-self,pointer-events,pointer-timeline,pointer-timeline-axis,pointer-timeline-name,position,position-anchor,position-area,position-try,position-try-fallbacks,position-try-order,position-visibility,print-color-adjust,quotes,r,reading-flow,reading-order,region-fragment,resize,rest,rest-after,rest-before,right,rotate,row-gap,row-rule,row-rule-break,row-rule-color,row-rule-inset,row-rule-inset-cap,row-rule-inset-cap-end,row-rule-inset-cap-start,row-rule-inset-end,row-rule-inset-junction,row-rule-inset-junction-end,row-rule-inset-junction-start,row-rule-inset-start,row-rule-style,row-rule-visibility-items,row-rule-width,ruby-align,ruby-merge,ruby-overhang,ruby-position,rule,rule-break,rule-color,rule-inset,rule-inset-cap,rule-inset-end,rule-inset-junction,rule-inset-start,rule-overlap,rule-style,rule-visibility-items,rule-width,rx,ry,scale,scroll-axis-lock,scroll-behavior,scroll-initial-target,scroll-margin,scroll-margin-block,scroll-margin-block-end,scroll-margin-block-start,scroll-margin-bottom,scroll-margin-inline,scroll-margin-inline-end,scroll-margin-inline-start,scroll-margin-left,scroll-margin-right,scroll-margin-top,scroll-marker-group,scroll-padding,scroll-padding-block,scroll-padding-block-end,scroll-padding-block-start,scroll-padding-bottom,scroll-padding-inline,scroll-padding-inline-end,scroll-padding-inline-start,scroll-padding-left,scroll-padding-right,scroll-padding-top,scroll-snap-align,scroll-snap-stop,scroll-snap-type,scroll-target-group,scroll-timeline,scroll-timeline-axis,scroll-timeline-name,scrollbar-color,scrollbar-gutter,scrollbar-width,shape-image-threshold,shape-inside,shape-margin,shape-outside,shape-padding,shape-rendering,size,slider-orientation,spatial-navigation-action,spatial-navigation-contain,spatial-navigation-function,speak,speak-as,stop-color,stop-opacity,string-set,stroke,stroke-align,stroke-alignment,stroke-break,stroke-color,stroke-dash-corner,stroke-dash-justify,stroke-dashadjust,stroke-dasharray,stroke-dashcorner,stroke-dashoffset,stroke-image,stroke-linecap,stroke-linejoin,stroke-miterlimit,stroke-opacity,stroke-origin,stroke-position,stroke-repeat,stroke-size,stroke-width,tab-size,table-layout,text-align,text-align-all,text-align-last,text-anchor,text-autospace,text-box,text-box-edge,text-box-trim,text-combine-upright,text-decoration,text-decoration-color,text-decoration-inset,text-decoration-line,text-decoration-skip,text-decoration-skip-box,text-decoration-skip-ink,text-decoration-skip-self,text-decoration-skip-spaces,text-decoration-style,text-decoration-thickness,text-emphasis,text-emphasis-color,text-emphasis-position,text-emphasis-skip,text-emphasis-style,text-fit,text-group-align,text-indent,text-justify,text-orientation,text-overflow,text-rendering,text-shadow,text-size-adjust,text-spacing,text-spacing-trim,text-transform,text-underline-offset,text-underline-position,text-wrap,text-wrap-mode,text-wrap-style,timeline-scope,timeline-trigger,timeline-trigger-activation-range,timeline-trigger-activation-range-end,timeline-trigger-activation-range-start,timeline-trigger-active-range,timeline-trigger-active-range-end,timeline-trigger-active-range-start,timeline-trigger-name,timeline-trigger-range,timeline-trigger-source,top,touch-action,transform,transform-box,transform-origin,transform-style,transition,transition-behavior,transition-delay,transition-duration,transition-property,transition-timing-function,translate,trigger-scope,unicode-bidi,user-select,vector-effect,vertical-align,view-timeline,view-timeline-axis,view-timeline-inset,view-timeline-name,view-transition-class,view-transition-group,view-transition-name,view-transition-scope,visibility,voice-balance,voice-duration,voice-family,voice-pitch,voice-range,voice-rate,voice-stress,voice-volume,white-space,white-space-collapse,white-space-trim,widows,width,will-change,window-drag,word-break,word-space-transform,word-spacing,word-wrap,wrap-after,wrap-before,wrap-flow,wrap-inside,wrap-through,writing-mode,x,y,z-index,zoom".split(","));
var CUSTOM_IDENT_PROPERTIES = /* @__PURE__ */ new Set("-webkit-animation,-webkit-animation-name,-webkit-transition,-webkit-transition-property,animation,animation-name,color-scheme,container,container-name,copy-into,counter-increment,counter-reset,counter-set,flow-from,flow-into,font,font-family,grid,grid-area,grid-column,grid-column-end,grid-column-start,grid-row,grid-row-end,grid-row-start,grid-template,grid-template-columns,grid-template-rows,list-style,list-style-type,page,string-set,transition,transition-property,view-transition-class,view-transition-group,view-transition-name,will-change".split(","));
var FONT_FACE_DESCRIPTORS = /* @__PURE__ */ new Set("ascent-override,descent-override,font-display,font-family,font-feature-settings,font-language-override,font-named-instance,font-size,font-stretch,font-style,font-variant,font-variation-settings,font-weight,font-width,line-gap-override,size-adjust,src,subscript-position-override,subscript-size-override,superscript-position-override,superscript-size-override,unicode-range".split(","));
var PAGE_ALLOWED_PROPERTIES = /* @__PURE__ */ new Set("bleed,break-after,break-before,break-inside,counter-increment,counter-reset,counter-set,margin,margin-block,margin-block-end,margin-block-start,margin-bottom,margin-inline,margin-inline-end,margin-inline-start,margin-left,margin-right,margin-top,marks,orphans,page,page-break-after,page-break-before,page-break-inside,page-margin-safety,page-orientation,quotes,size,widows".split(","));
var PAGE_DESCRIPTOR_PROPERTIES = [
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "size",
  "page-orientation",
  "marks",
  "bleed"
];
var POSITION_TRY_ALLOWED_PROPERTIES = /* @__PURE__ */ new Set("align-self,block-size,bottom,height,inline-size,inset,inset-area,inset-block,inset-block-end,inset-block-start,inset-inline,inset-inline-end,inset-inline-start,justify-self,left,margin,margin-block,margin-block-end,margin-block-start,margin-bottom,margin-inline,margin-inline-end,margin-inline-start,margin-left,margin-right,margin-top,max-block-size,max-height,max-inline-size,max-width,min-block-size,min-height,min-inline-size,min-width,place-self,position-anchor,position-area,right,top,width".split(","));
var COUNTER_STYLE_PROP_BY_DESCRIPTOR = /* @__PURE__ */ new Map([
  [
    "additive-symbols",
    "additiveSymbols"
  ],
  [
    "fallback",
    "fallback"
  ],
  [
    "negative",
    "negative"
  ],
  [
    "pad",
    "pad"
  ],
  [
    "prefix",
    "prefix"
  ],
  [
    "range",
    "range"
  ],
  [
    "speak-as",
    "speakAs"
  ],
  [
    "suffix",
    "suffix"
  ],
  [
    "symbols",
    "symbols"
  ],
  [
    "system",
    "system"
  ]
]);
var FONT_FEATURE_VALUE_MAP_DEFS = [
  [
    "annotation",
    "annotation"
  ],
  [
    "ornaments",
    "ornaments"
  ],
  [
    "stylistic",
    "stylistic"
  ],
  [
    "swash",
    "swash"
  ],
  [
    "character-variant",
    "characterVariant"
  ],
  [
    "styleset",
    "styleset"
  ],
  [
    "historical-forms",
    "historicalForms"
  ]
];
var FONT_FEATURE_VALUE_BLOCKS = {
  "annotation": "annotation",
  "ornaments": "ornaments",
  "stylistic": "stylistic",
  "swash": "swash",
  "character-variant": "characterVariant",
  "charactervariant": "characterVariant",
  "styleset": "styleset",
  "historical-forms": "historicalForms",
  "historicalforms": "historicalForms"
};
var MARGIN_RULE_NAMES = /* @__PURE__ */ new Set("bottom-center,bottom-left,bottom-left-corner,bottom-right,bottom-right-corner,left-bottom,left-middle,left-top,right-bottom,right-middle,right-top,top-center,top-left,top-left-corner,top-right,top-right-corner".split(","));
var GENERIC_FONT_FAMILIES = /* @__PURE__ */ new Set("cursive,emoji,fangsong,fantasy,math,monospace,sans-serif,serif,system-ui,ui-monospace,ui-rounded,ui-sans-serif,ui-serif".split(","));
var FONT_VARIANT_LIGATURES_KEYWORDS = /* @__PURE__ */ new Set("common-ligatures,no-common-ligatures,discretionary-ligatures,no-discretionary-ligatures,historical-ligatures,no-historical-ligatures,contextual,no-contextual".split(","));
var FONT_VARIANT_CAPS_KEYWORDS = /* @__PURE__ */ new Set("small-caps,all-small-caps,petite-caps,all-petite-caps,unicase,titling-caps".split(","));
var FONT_VARIANT_NUMERIC_KEYWORDS = /* @__PURE__ */ new Set("lining-nums,oldstyle-nums,proportional-nums,tabular-nums,diagonal-fractions,stacked-fractions,ordinal,slashed-zero".split(","));
var FONT_VARIANT_EAST_ASIAN_KEYWORDS = /* @__PURE__ */ new Set("jis78,jis83,jis90,jis04,simplified,traditional,full-width,proportional-width,ruby".split(","));
var FONT_VARIANT_POSITION_KEYWORDS = /* @__PURE__ */ new Set("sub,super".split(","));
var FONT_VARIANT_EMOJI_KEYWORDS = /* @__PURE__ */ new Set("text,emoji,unicode".split(","));
var FONT_VARIANT_ALTERNATES_FUNCTIONS = /* @__PURE__ */ new Set("stylistic,styleset,character-variant,swash,ornaments,annotation".split(","));
var SYSTEM_FONT_KEYWORDS = /* @__PURE__ */ new Set("initial,inherit,unset,revert,revert-layer,default,caption,icon,menu,message-box,small-caption,status-bar".split(","));
var FONT_STRETCH_KEYWORDS = /* @__PURE__ */ new Set("ultra-condensed,extra-condensed,condensed,semi-condensed,semi-expanded,expanded,extra-expanded,ultra-expanded".split(","));
var FONT_SIZE_KEYWORDS = /* @__PURE__ */ new Set("xx-small,x-small,small,medium,large,x-large,xx-large,xxx-large,smaller,larger".split(","));
var FLEX_BASIS_KEYWORDS = /* @__PURE__ */ new Set("auto,content,max-content,min-content,fit-content".split(","));
function hideInternalFields(instance) {
  for (const key2 of Object.getOwnPropertyNames(instance)) if (key2.startsWith("_")) Object.defineProperty(instance, key2, {
    enumerable: false
  });
}
var appliedCtors = /* @__PURE__ */ new WeakSet();
function applyWebIDLInterface(ctor, options = {}) {
  const proto = ctor.prototype;
  if (!proto) return;
  if (appliedCtors.has(ctor)) return;
  appliedCtors.add(ctor);
  const brandCheck = options.brandCheck ?? true;
  const arityCheck = options.arityCheck ?? true;
  const interfaceName = options.interfaceName || ctor.name;
  const excludeSet = new Set(options.exclude || []);
  const rejectSet = new Set(options.rejectOperations || []);
  Object.defineProperty(ctor, "length", {
    value: 0,
    writable: false,
    enumerable: false,
    configurable: true
  });
  Object.defineProperty(proto, Symbol.toStringTag, {
    value: interfaceName,
    writable: false,
    enumerable: false,
    configurable: true
  });
  const names = Object.getOwnPropertyNames(proto);
  for (const name of names) {
    if (name === "constructor" || name.startsWith("_") || excludeSet.has(name)) continue;
    const desc = Object.getOwnPropertyDescriptor(proto, name);
    if (!desc) continue;
    if (desc.get || desc.set) {
      const origGet = desc.get;
      const origSet = desc.set;
      let get = origGet;
      if (origGet && brandCheck) {
        get = function() {
          if (!this || this === proto || !(this instanceof ctor)) throw new TypeError(`Failed to read the '${name}' property from '${interfaceName}': The provided value is not of type '${interfaceName}'.`);
          return origGet.call(this);
        };
        Object.defineProperty(get, "name", {
          value: `get ${name}`,
          configurable: true
        });
      }
      let set = origSet;
      if (origSet && brandCheck) {
        set = function(val) {
          if (!this || this === proto || !(this instanceof ctor)) throw new TypeError(`Failed to set the '${name}' property on '${interfaceName}': The provided value is not of type '${interfaceName}'.`);
          return origSet.call(this, val);
        };
        Object.defineProperty(set, "name", {
          value: `set ${name}`,
          configurable: true
        });
      }
      Object.defineProperty(proto, name, {
        get,
        set: origSet ? set : void 0,
        enumerable: true,
        configurable: true
      });
      continue;
    }
    if (typeof desc.value === "function") {
      const origFn = desc.value;
      const minArgs = origFn.length;
      let fn = origFn;
      if (brandCheck || arityCheck && minArgs > 0) {
        fn = function(...args) {
          if (brandCheck && (!this || this === proto || !(this instanceof ctor))) {
            const err = /* @__PURE__ */ new TypeError(`Failed to execute '${name}' on '${interfaceName}': The provided value is not of type '${interfaceName}'.`);
            if (rejectSet.has(name)) return Promise.reject(err);
            throw err;
          }
          if (arityCheck && arguments.length < minArgs) {
            const err = /* @__PURE__ */ new TypeError(`Failed to execute '${name}' on '${interfaceName}': ${minArgs} argument${minArgs === 1 ? "" : "s"} required, but only ${arguments.length} present.`);
            if (rejectSet.has(name)) return Promise.reject(err);
            throw err;
          }
          return origFn.apply(this, args);
        };
        Object.defineProperty(fn, "name", {
          value: origFn.name,
          configurable: true
        });
        Object.defineProperty(fn, "length", {
          value: minArgs,
          configurable: true
        });
      }
      Object.defineProperty(proto, name, {
        value: fn,
        writable: true,
        enumerable: true,
        configurable: true
      });
    }
  }
}
function applyWebIDLConstants(ctor, constants) {
  for (const [name, val] of Object.entries(constants)) {
    Object.defineProperty(ctor, name, {
      value: val,
      writable: false,
      enumerable: true,
      configurable: false
    });
    if (ctor.prototype) Object.defineProperty(ctor.prototype, name, {
      value: val,
      writable: false,
      enumerable: true,
      configurable: false
    });
  }
}
function camelToDashed(str) {
  return str.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase()).replace(/^ms-/, "-ms-");
}
function createIndexedProxy(target, getArray, mapValue) {
  hideInternalFields(target);
  return new Proxy(target, {
    get(t, prop2, receiver) {
      if (typeof prop2 === "string") {
        const index = Number(prop2);
        if (Number.isInteger(index) && index >= 0) {
          const val = getArray(t)[index];
          return val !== void 0 ? mapValue ? mapValue(val) : val : void 0;
        }
      }
      return Reflect.get(t, prop2, receiver);
    },
    set(t, prop2, value) {
      return Reflect.set(t, prop2, value, t);
    }
  });
}
function deleteRuleFromArray(rules, index) {
  if (index < 0 || index >= rules.length) throw new DOMException("Index size error", "IndexSizeError");
  const oldRule = rules[index];
  rules.splice(index, 1);
  if (oldRule && typeof oldRule === "object") {
    if ("_parentRule" in oldRule) oldRule._parentRule = null;
    if ("_parentStyleSheet" in oldRule) oldRule._parentStyleSheet = null;
  }
  return oldRule;
}
var ParseHooks = {
  parseMediaQueryList: (text) => {
    return text.split(",").map((s) => s.trim()).filter(Boolean).map((m) => ({
      type: "media-query",
      mediaType: m,
      tokens: [],
      raw: m
    }));
  },
  serializeMediaQuery: (query2) => {
    return query2.raw ?? query2.mediaType ?? "";
  },
  validatePropertyValue: (_property, _value, _rawValue) => {
    return true;
  },
  supports: (_conditionText) => {
    return false;
  },
  createStylePropertyMap: (_style) => {
    throw new Error("createStylePropertyMap not injected (import cssomnom/typed-om)");
  },
  validatePropertyRuleDescriptor: (_def) => {
    return true;
  },
  registerPropertyRule: (_def) => {
    return false;
  },
  unregisterPropertyRule: (_name) => {
  }
};
var StyleSheetList = class {
  /** @internal */
  _sheets;
  constructor(sheets) {
    this._sheets = sheets;
    return createIndexedProxy(this, (t) => t._sheets);
  }
  get length() {
    return this._sheets.length;
  }
  item(index) {
    return this._sheets[index] || null;
  }
  *[Symbol.iterator]() {
    for (let i = 0; i < this.length; i++) yield this._sheets[i];
  }
};
var MediaList = class {
  /** @internal */
  _mediaQueries = [];
  constructor(mediaText = "") {
    this.mediaText = mediaText;
    return createIndexedProxy(this, (t) => t._mediaQueries.map((q) => ParseHooks.serializeMediaQuery(q)));
  }
  get mediaText() {
    return this._mediaQueries.map((q) => ParseHooks.serializeMediaQuery(q)).join(", ");
  }
  set mediaText(value) {
    if (!value) {
      this._mediaQueries = [];
      return;
    }
    this._mediaQueries = ParseHooks.parseMediaQueryList(value);
  }
  get length() {
    return this._mediaQueries.length;
  }
  item(index) {
    const q = this._mediaQueries[index];
    return q ? ParseHooks.serializeMediaQuery(q) : null;
  }
  toString() {
    return this.mediaText;
  }
  appendMedium(medium) {
    const parsed = ParseHooks.parseMediaQueryList(medium);
    if (parsed.length !== 1) return;
    const m = parsed[0];
    const mText = ParseHooks.serializeMediaQuery(m);
    if (this._mediaQueries.some((q) => ParseHooks.serializeMediaQuery(q) === mText)) return;
    this._mediaQueries.push(m);
  }
  deleteMedium(medium) {
    const parsed = ParseHooks.parseMediaQueryList(medium);
    if (parsed.length !== 1) return;
    const mText = ParseHooks.serializeMediaQuery(parsed[0]);
    let i = this._mediaQueries.length;
    let found = false;
    while (i--) if (ParseHooks.serializeMediaQuery(this._mediaQueries[i]) === mText) {
      this._mediaQueries.splice(i, 1);
      found = true;
    }
    if (!found) throw new DOMException(`The medium '${medium}' does not exist in the MediaList.`, "NotFoundError");
  }
  *[Symbol.iterator]() {
    for (let i = 0; i < this.length; i++) yield ParseHooks.serializeMediaQuery(this._mediaQueries[i]);
  }
};
var CSSRuleList = class {
  /** @internal */
  _getRules;
  constructor(rulesOrGetter) {
    this._getRules = typeof rulesOrGetter === "function" ? rulesOrGetter : () => rulesOrGetter;
    return createIndexedProxy(this, (t) => t._getRules(), (v) => v);
  }
  get length() {
    return this._getRules().length;
  }
  item(index) {
    return this._getRules()[index] || null;
  }
  *[Symbol.iterator]() {
    const rules = this._getRules();
    for (let i = 0; i < rules.length; i++) yield rules[i];
  }
};
function isImportRule(r) {
  return r.type === 3;
}
function isNamespaceRule(r) {
  return r.type === 10;
}
function isRegularRule(r) {
  return !isImportRule(r) && !isNamespaceRule(r);
}
function serializeGroupingRule(atKeyword, condition, rules) {
  const cond = condition ? " " + condition : "";
  const ruleTexts = rules.map((r) => r.cssText).filter((p) => p !== "");
  if (ruleTexts.length === 0) return atKeyword === "keyframes" ? `@${atKeyword}${cond} { }` : `@${atKeyword}${cond} {
}`;
  return `@${atKeyword}${cond} {
${ruleTexts.map((t) => "  " + t).join("\n")}
}`;
}
function findParentStyleSheet(rule) {
  let sheet = rule.parentStyleSheet;
  let curr = rule.parentRule;
  while (!sheet && curr) {
    sheet = curr.parentStyleSheet;
    curr = curr.parentRule;
  }
  return sheet;
}
function isGrammaticallyValidSupportsCondition(values) {
  const items = values.filter((v) => v.type !== "whitespace" && v.type !== "comment");
  if (items.length === 0) return false;
  const isSupportsInParens = (item) => {
    if (item.type === "function") return true;
    if (item.type === "simple-block" && item.associatedToken.value === "(") {
      const blockValues = item.value.filter((v) => v.type !== "whitespace" && v.type !== "comment");
      if (blockValues.length === 0) return true;
      const hasTopOp = blockValues.some((v) => v.type === "ident" && [
        "and",
        "or",
        "not"
      ].includes(String(v.value).toLowerCase()));
      const isNestedParenBlock = blockValues.length === 1 && blockValues[0].type === "simple-block" && blockValues[0].associatedToken.value === "(";
      if (hasTopOp || isNestedParenBlock) return isGrammaticallyValidSupportsCondition(item.value);
      return true;
    }
    return false;
  };
  const operands = [];
  const operators = [];
  let i = 0;
  while (i < items.length) {
    if (items[i].type === "ident" && String(items[i].value).toLowerCase() === "not") {
      if (i + 1 >= items.length) return false;
      if (!isSupportsInParens(items[i + 1])) return false;
      operands.push(true);
      i += 2;
    } else if (isSupportsInParens(items[i])) {
      operands.push(true);
      i += 1;
    } else return false;
    if (i < items.length) {
      if (items[i].type !== "ident") return false;
      const op = String(items[i].value).toLowerCase();
      if (op !== "and" && op !== "or") return false;
      operators.push(op);
      i += 1;
    }
  }
  if (operands.length === 0) return false;
  if (operands.length !== operators.length + 1) return false;
  if (operators.length > 0) {
    const firstOp = operators[0];
    if (!operators.every((op) => op === firstOp)) return false;
  }
  return true;
}
var RULE_CONSTANTS = {
  STYLE_RULE: 1,
  CHARSET_RULE: 2,
  IMPORT_RULE: 3,
  MEDIA_RULE: 4,
  FONT_FACE_RULE: 5,
  PAGE_RULE: 6,
  KEYFRAMES_RULE: 7,
  KEYFRAME_RULE: 8,
  MARGIN_RULE: 9,
  NAMESPACE_RULE: 10,
  COUNTER_STYLE_RULE: 11,
  SUPPORTS_RULE: 12,
  FONT_FEATURE_VALUES_RULE: 14
};
var CSSRule = class {
  /** @internal */
  _parentRule = null;
  /** @internal */
  _parentStyleSheet = null;
  /** @internal */
  _location;
  /** @internal */
  _assignedLayerName = null;
  constructor() {
    hideInternalFields(this);
  }
  get location() {
    return this._location;
  }
  get parentRule() {
    return this._parentRule;
  }
  get parentStyleSheet() {
    if (this._parentStyleSheet) return this._parentStyleSheet;
    if (this._parentRule) return this._parentRule.parentStyleSheet;
    return null;
  }
  get type() {
    return 0;
  }
  get cssText() {
    throw new Error("Not implemented");
  }
  set cssText(_value) {
  }
};
applyWebIDLConstants(CSSRule, RULE_CONSTANTS);
var CSSGroupingRule = class CSSGroupingRule2 extends CSSRule {
  /** @internal */
  static _parser = null;
  /** @internal */
  _cssRules;
  /** @internal */
  _rules;
  get cssRules() {
    if (!this._cssRules) this._cssRules = new CSSRuleList(() => this._rules);
    return this._cssRules;
  }
  constructor(rules, _parseRuleInBlock) {
    super();
    this._rules = rules;
    this._cssRules = new CSSRuleList(() => this._rules);
    for (const rule of rules) if (rule instanceof CSSRule) rule._parentRule = this;
    hideInternalFields(this);
  }
  insertRule(rule, index = 0) {
    if (index < 0 || index > this._rules.length) throw new DOMException("Index size error", "IndexSizeError");
    const isScopeRule = (r) => r[Symbol.toStringTag] === "CSSScopeRule";
    const isStyleRule = (r) => r[Symbol.toStringTag] === "CSSStyleRule";
    const isNested = isStyleRule(this) || isScopeRule(this) || this.parentRule !== null;
    let isInsideStyleRule = isStyleRule(this);
    let isDirectlyInScope = isScopeRule(this);
    for (let p = this.parentRule, seenStyle = isInsideStyleRule; p; p = p.parentRule) if (isStyleRule(p)) {
      isInsideStyleRule = true;
      seenStyle = true;
    } else if (!seenStyle && isScopeRule(p)) isDirectlyInScope = true;
    if (!CSSGroupingRule2._parser) throw new DOMException("Parser not initialized", "SyntaxError");
    const { parseRule: parseRule2, parseRuleInBlock: parseRuleInBlock2, parseRuleInScopeBlock: parseRuleInScopeBlock2 } = CSSGroupingRule2._parser;
    let topRule = null;
    try {
      topRule = parseRule2(rule);
    } catch {
    }
    if (topRule) {
      if (isImportRule(topRule) || isNamespaceRule(topRule)) throw new DOMException("HierarchyRequestError: @import and @namespace rules are not allowed inside grouping rules", "HierarchyRequestError");
      if (isInsideStyleRule && !(topRule instanceof CSSGroupingRule2)) throw new DOMException("HierarchyRequestError: This rule cannot be inserted inside a nested rule", "HierarchyRequestError");
    }
    const parsedRule = isDirectlyInScope ? parseRuleInScopeBlock2(rule) : parseRuleInBlock2(rule, isNested);
    if (!parsedRule) throw new DOMException("Syntax error", "SyntaxError");
    if (isImportRule(parsedRule) || isNamespaceRule(parsedRule)) throw new DOMException("HierarchyRequestError: @import and @namespace rules are not allowed inside grouping rules", "HierarchyRequestError");
    if (parsedRule[Symbol.toStringTag] === "CSSNestedDeclarations") {
      if (!isNested) throw new DOMException("Syntax error: CSSNestedDeclarations cannot be inserted into top-level grouping rule", "SyntaxError");
      if (parsedRule.style._declarations.filter((d) => {
        const name = d.name.toLowerCase();
        return name.startsWith("--") || SUPPORTED_PROPERTIES.has(name);
      }).length === 0) throw new DOMException("Syntax error: CSSNestedDeclarations contains no valid declarations", "SyntaxError");
    }
    if (parsedRule instanceof CSSRule) {
      parsedRule._parentRule = this;
      parsedRule._parentStyleSheet = null;
    }
    this._rules.splice(index, 0, parsedRule);
    return index;
  }
  deleteRule(index) {
    deleteRuleFromArray(this._rules, index);
  }
};
var SHORTHANDS_DATA = {
  "-webkit-animation": [
    "animation-name",
    "animation-duration",
    "animation-timing-function",
    "animation-delay",
    "animation-iteration-count",
    "animation-direction",
    "animation-fill-mode",
    "animation-play-state",
    "animation-timeline"
  ],
  "-webkit-border-radius": [
    "border-top-left-radius",
    "border-top-right-radius",
    "border-bottom-right-radius",
    "border-bottom-left-radius"
  ],
  "-webkit-box-shadow": [
    "box-shadow-color",
    "box-shadow-offset",
    "box-shadow-blur",
    "box-shadow-spread",
    "box-shadow-position"
  ],
  "-webkit-flex": [
    "flex-grow",
    "flex-shrink",
    "flex-basis"
  ],
  "-webkit-flex-flow": [
    "flex-direction",
    "flex-wrap"
  ],
  "-webkit-line-clamp": [
    "max-lines",
    "block-ellipsis",
    "continue"
  ],
  "-webkit-mask": [
    "mask-image",
    "mask-position",
    "mask-size",
    "mask-repeat",
    "mask-origin",
    "mask-clip",
    "mask-composite",
    "mask-mode"
  ],
  "-webkit-mask-box-image": [
    "mask-border-source",
    "mask-border-slice",
    "mask-border-width",
    "mask-border-outset",
    "mask-border-repeat",
    "mask-border-mode"
  ],
  "-webkit-text-stroke": [
    "-webkit-text-stroke-width",
    "-webkit-text-stroke-color"
  ],
  "-webkit-transition": [
    "transition-property",
    "transition-duration",
    "transition-timing-function",
    "transition-delay",
    "transition-behavior"
  ],
  "animation": [
    "animation-name",
    "animation-duration",
    "animation-timing-function",
    "animation-delay",
    "animation-iteration-count",
    "animation-direction",
    "animation-fill-mode",
    "animation-play-state",
    "animation-timeline"
  ],
  "animation-delay": [
    "animation-delay-start",
    "animation-delay-end"
  ],
  "animation-range": [
    "animation-range-start",
    "animation-range-end"
  ],
  "background": [
    "background-image",
    "background-position",
    "background-size",
    "background-repeat",
    "background-attachment",
    "background-origin",
    "background-clip",
    "background-color"
  ],
  "background-position": [
    "background-position-x",
    "background-position-y"
  ],
  "block-step": [
    "block-step-size",
    "block-step-insert",
    "block-step-align",
    "block-step-round"
  ],
  "border": [
    "border-width",
    "border-style",
    "border-color"
  ],
  "border-block": [
    "border-block-start",
    "border-block-end"
  ],
  "border-block-clip": [
    "border-block-start-clip",
    "border-block-end-clip"
  ],
  "border-block-color": [
    "border-block-start-color",
    "border-block-end-color"
  ],
  "border-block-end": [
    "border-block-end-width",
    "border-block-end-style",
    "border-block-end-color"
  ],
  "border-block-end-radius": [
    "border-end-start-radius",
    "border-end-end-radius"
  ],
  "border-block-start": [
    "border-block-start-width",
    "border-block-start-style",
    "border-block-start-color"
  ],
  "border-block-start-radius": [
    "border-start-start-radius",
    "border-start-end-radius"
  ],
  "border-block-style": [
    "border-block-start-style",
    "border-block-end-style"
  ],
  "border-block-width": [
    "border-block-start-width",
    "border-block-end-width"
  ],
  "border-bottom": [
    "border-bottom-width",
    "border-bottom-style",
    "border-bottom-color"
  ],
  "border-bottom-radius": [
    "border-bottom-left-radius",
    "border-bottom-right-radius"
  ],
  "border-clip": [
    "border-top-clip",
    "border-right-clip",
    "border-bottom-clip",
    "border-left-clip"
  ],
  "border-color": [
    "border-top-color",
    "border-right-color",
    "border-bottom-color",
    "border-left-color"
  ],
  "border-image": [
    "border-image-source",
    "border-image-slice",
    "border-image-width",
    "border-image-outset",
    "border-image-repeat"
  ],
  "border-inline": [
    "border-inline-start",
    "border-inline-end"
  ],
  "border-inline-clip": [
    "border-inline-start-clip",
    "border-inline-end-clip"
  ],
  "border-inline-color": [
    "border-inline-start-color",
    "border-inline-end-color"
  ],
  "border-inline-end": [
    "border-inline-end-width",
    "border-inline-end-style",
    "border-inline-end-color"
  ],
  "border-inline-end-radius": [
    "border-start-end-radius",
    "border-end-end-radius"
  ],
  "border-inline-start": [
    "border-inline-start-width",
    "border-inline-start-style",
    "border-inline-start-color"
  ],
  "border-inline-start-radius": [
    "border-start-start-radius",
    "border-end-start-radius"
  ],
  "border-inline-style": [
    "border-inline-start-style",
    "border-inline-end-style"
  ],
  "border-inline-width": [
    "border-inline-start-width",
    "border-inline-end-width"
  ],
  "border-left": [
    "border-left-width",
    "border-left-style",
    "border-left-color"
  ],
  "border-left-radius": [
    "border-top-left-radius",
    "border-bottom-left-radius"
  ],
  "border-radius": [
    "border-top-left-radius",
    "border-top-right-radius",
    "border-bottom-right-radius",
    "border-bottom-left-radius"
  ],
  "border-right": [
    "border-right-width",
    "border-right-style",
    "border-right-color"
  ],
  "border-right-radius": [
    "border-top-right-radius",
    "border-bottom-right-radius"
  ],
  "border-style": [
    "border-top-style",
    "border-right-style",
    "border-bottom-style",
    "border-left-style"
  ],
  "border-top": [
    "border-top-width",
    "border-top-style",
    "border-top-color"
  ],
  "border-top-radius": [
    "border-top-left-radius",
    "border-top-right-radius"
  ],
  "border-width": [
    "border-top-width",
    "border-right-width",
    "border-bottom-width",
    "border-left-width"
  ],
  "box-shadow": [
    "box-shadow-color",
    "box-shadow-offset",
    "box-shadow-blur",
    "box-shadow-spread",
    "box-shadow-position"
  ],
  "caret": [
    "caret-color",
    "caret-animation",
    "caret-shape"
  ],
  "color-adjust": [
    "print-color-adjust"
  ],
  "column-rule": [
    "column-rule-width",
    "column-rule-style",
    "column-rule-color"
  ],
  "column-rule-inset": [
    "column-rule-inset-cap-start",
    "column-rule-inset-cap-end",
    "column-rule-inset-junction-start",
    "column-rule-inset-junction-end"
  ],
  "column-rule-inset-cap": [
    "column-rule-inset-cap-start",
    "column-rule-inset-cap-end"
  ],
  "column-rule-inset-end": [
    "column-rule-inset-cap-end",
    "column-rule-inset-junction-end"
  ],
  "column-rule-inset-junction": [
    "column-rule-inset-junction-start",
    "column-rule-inset-junction-end"
  ],
  "column-rule-inset-start": [
    "column-rule-inset-cap-start",
    "column-rule-inset-junction-start"
  ],
  "columns": [
    "column-width",
    "column-count",
    "column-height"
  ],
  "contain-intrinsic-size": [
    "contain-intrinsic-width",
    "contain-intrinsic-height"
  ],
  "container": [
    "container-name",
    "container-type"
  ],
  "corner": [
    "corner-shape",
    "border-radius"
  ],
  "corner-block-end": [
    "border-block-end-radius",
    "corner-block-end-shape"
  ],
  "corner-block-end-shape": [
    "corner-end-start-shape",
    "corner-end-end-shape"
  ],
  "corner-block-start": [
    "border-block-start-radius",
    "corner-block-start-shape"
  ],
  "corner-block-start-shape": [
    "corner-start-start-shape",
    "corner-start-end-shape"
  ],
  "corner-bottom": [
    "border-bottom-radius",
    "corner-bottom-shape"
  ],
  "corner-bottom-left": [
    "border-bottom-left-radius",
    "corner-bottom-left-shape"
  ],
  "corner-bottom-right": [
    "border-bottom-right-radius",
    "corner-bottom-right-shape"
  ],
  "corner-bottom-shape": [
    "corner-bottom-left-shape",
    "corner-bottom-right-shape"
  ],
  "corner-end-end": [
    "border-end-end-radius",
    "corner-end-end-shape"
  ],
  "corner-end-start": [
    "border-end-start-radius",
    "corner-end-start-shape"
  ],
  "corner-inline-end": [
    "border-inline-end-radius",
    "corner-inline-end-shape"
  ],
  "corner-inline-end-shape": [
    "corner-start-end-shape",
    "corner-end-end-shape"
  ],
  "corner-inline-start": [
    "border-inline-start-radius",
    "corner-inline-start-shape"
  ],
  "corner-inline-start-shape": [
    "corner-start-start-shape",
    "corner-end-start-shape"
  ],
  "corner-left": [
    "border-left-radius",
    "corner-left-shape"
  ],
  "corner-left-shape": [
    "corner-top-left-shape",
    "corner-bottom-left-shape"
  ],
  "corner-right": [
    "border-right-radius",
    "corner-right-shape"
  ],
  "corner-right-shape": [
    "corner-top-right-shape",
    "corner-bottom-right-shape"
  ],
  "corner-shape": [
    "corner-top-left-shape",
    "corner-top-right-shape",
    "corner-bottom-right-shape",
    "corner-bottom-left-shape"
  ],
  "corner-start-end": [
    "border-start-end-radius",
    "corner-start-end-shape"
  ],
  "corner-start-start": [
    "border-start-start-radius",
    "corner-start-start-shape"
  ],
  "corner-top": [
    "border-top-radius",
    "corner-top-shape"
  ],
  "corner-top-left": [
    "border-top-left-radius",
    "corner-top-left-shape"
  ],
  "corner-top-right": [
    "border-top-right-radius",
    "corner-top-right-shape"
  ],
  "corner-top-shape": [
    "corner-top-left-shape",
    "corner-top-right-shape"
  ],
  "cue": [
    "cue-before",
    "cue-after"
  ],
  "flex": [
    "flex-grow",
    "flex-shrink",
    "flex-basis"
  ],
  "flex-flow": [
    "flex-direction",
    "flex-wrap"
  ],
  "font": [
    "font-style",
    "font-variant",
    "font-weight",
    "font-stretch",
    "font-size",
    "line-height",
    "font-family"
  ],
  "font-synthesis": [
    "font-synthesis-weight",
    "font-synthesis-style",
    "font-synthesis-small-caps"
  ],
  "font-variant": [
    "font-variant-ligatures",
    "font-variant-caps",
    "font-variant-alternates",
    "font-variant-numeric",
    "font-variant-east-asian",
    "font-variant-position",
    "font-variant-emoji"
  ],
  "gap": [
    "row-gap",
    "column-gap"
  ],
  "grid": [
    "grid-template-rows",
    "grid-template-columns",
    "grid-template-areas",
    "grid-auto-rows",
    "grid-auto-columns",
    "grid-auto-flow"
  ],
  "grid-area": [
    "grid-row-start",
    "grid-column-start",
    "grid-row-end",
    "grid-column-end"
  ],
  "grid-column": [
    "grid-column-start",
    "grid-column-end"
  ],
  "grid-gap": [
    "row-gap",
    "column-gap"
  ],
  "grid-row": [
    "grid-row-start",
    "grid-row-end"
  ],
  "grid-template": [
    "grid-template-rows",
    "grid-template-columns",
    "grid-template-areas"
  ],
  "inset": [
    "top",
    "right",
    "bottom",
    "left"
  ],
  "inset-block": [
    "inset-block-start",
    "inset-block-end"
  ],
  "inset-inline": [
    "inset-inline-start",
    "inset-inline-end"
  ],
  "interest-delay": [
    "interest-delay-start",
    "interest-delay-end"
  ],
  "line-clamp": [
    "max-lines",
    "block-ellipsis",
    "continue"
  ],
  "list-style": [
    "list-style-type",
    "list-style-position",
    "list-style-image"
  ],
  "margin": [
    "margin-top",
    "margin-right",
    "margin-bottom",
    "margin-left"
  ],
  "margin-block": [
    "margin-block-start",
    "margin-block-end"
  ],
  "margin-inline": [
    "margin-inline-start",
    "margin-inline-end"
  ],
  "marker": [
    "marker-start",
    "marker-mid",
    "marker-end"
  ],
  "mask": [
    "mask-image",
    "mask-position",
    "mask-size",
    "mask-repeat",
    "mask-origin",
    "mask-clip",
    "mask-composite",
    "mask-mode"
  ],
  "mask-border": [
    "mask-border-source",
    "mask-border-slice",
    "mask-border-width",
    "mask-border-outset",
    "mask-border-repeat",
    "mask-border-mode"
  ],
  "max-size": [
    "max-width",
    "max-height"
  ],
  "min-size": [
    "min-width",
    "min-height"
  ],
  "offset": [
    "offset-path",
    "offset-distance",
    "offset-rotate",
    "offset-anchor",
    "offset-position"
  ],
  "outline": [
    "outline-width",
    "outline-style",
    "outline-color"
  ],
  "overflow": [
    "overflow-x",
    "overflow-y"
  ],
  "overflow-clip-margin": [
    "overflow-clip-margin-top",
    "overflow-clip-margin-right",
    "overflow-clip-margin-bottom",
    "overflow-clip-margin-left"
  ],
  "overflow-clip-margin-block": [
    "overflow-clip-margin-block-start",
    "overflow-clip-margin-block-end"
  ],
  "overflow-clip-margin-inline": [
    "overflow-clip-margin-inline-start",
    "overflow-clip-margin-inline-end"
  ],
  "overscroll-behavior": [
    "overscroll-behavior-x",
    "overscroll-behavior-y"
  ],
  "padding": [
    "padding-top",
    "padding-right",
    "padding-bottom",
    "padding-left"
  ],
  "padding-block": [
    "padding-block-start",
    "padding-block-end"
  ],
  "padding-inline": [
    "padding-inline-start",
    "padding-inline-end"
  ],
  "pause": [
    "pause-before",
    "pause-after"
  ],
  "place-content": [
    "align-content",
    "justify-content"
  ],
  "place-items": [
    "align-items",
    "justify-items"
  ],
  "place-self": [
    "align-self",
    "justify-self"
  ],
  "pointer-timeline": [
    "pointer-timeline-name",
    "pointer-timeline-axis"
  ],
  "position-try": [
    "position-try-order",
    "position-try-fallbacks"
  ],
  "rest": [
    "rest-before",
    "rest-after"
  ],
  "row-rule": [
    "row-rule-width",
    "row-rule-style",
    "row-rule-color"
  ],
  "row-rule-inset": [
    "row-rule-inset-cap-start",
    "row-rule-inset-cap-end",
    "row-rule-inset-junction-start",
    "row-rule-inset-junction-end"
  ],
  "row-rule-inset-cap": [
    "row-rule-inset-cap-start",
    "row-rule-inset-cap-end"
  ],
  "row-rule-inset-end": [
    "row-rule-inset-cap-end",
    "row-rule-inset-junction-end"
  ],
  "row-rule-inset-junction": [
    "row-rule-inset-junction-start",
    "row-rule-inset-junction-end"
  ],
  "row-rule-inset-start": [
    "row-rule-inset-cap-start",
    "row-rule-inset-junction-start"
  ],
  "rule": [
    "column-rule",
    "row-rule"
  ],
  "rule-break": [
    "column-rule-break",
    "row-rule-break"
  ],
  "rule-color": [
    "column-rule-color",
    "row-rule-color"
  ],
  "rule-inset": [
    "column-rule-inset",
    "row-rule-inset"
  ],
  "rule-inset-cap": [
    "column-rule-inset-cap"
  ],
  "rule-inset-end": [
    "column-rule-inset-end",
    "row-rule-inset-end"
  ],
  "rule-inset-junction": [
    "column-rule-inset-junction"
  ],
  "rule-inset-start": [
    "column-rule-inset-start",
    "row-rule-inset-start"
  ],
  "rule-style": [
    "column-rule-style",
    "row-rule-style"
  ],
  "rule-visibility-items": [
    "column-rule-visibility-items"
  ],
  "rule-width": [
    "column-rule-width",
    "row-rule-width"
  ],
  "scroll-margin": [
    "scroll-margin-top",
    "scroll-margin-right",
    "scroll-margin-bottom",
    "scroll-margin-left"
  ],
  "scroll-margin-block": [
    "scroll-margin-block-start",
    "scroll-margin-block-end"
  ],
  "scroll-margin-inline": [
    "scroll-margin-inline-start",
    "scroll-margin-inline-end"
  ],
  "scroll-padding": [
    "scroll-padding-top",
    "scroll-padding-right",
    "scroll-padding-bottom",
    "scroll-padding-left"
  ],
  "scroll-padding-block": [
    "scroll-padding-block-start",
    "scroll-padding-block-end"
  ],
  "scroll-padding-inline": [
    "scroll-padding-inline-start",
    "scroll-padding-inline-end"
  ],
  "scroll-timeline": [
    "scroll-timeline-name",
    "scroll-timeline-axis"
  ],
  "size": [
    "width",
    "height"
  ],
  "text-align": [
    "text-align-all",
    "text-align-last"
  ],
  "text-decoration": [
    "text-decoration-line",
    "text-decoration-thickness",
    "text-decoration-style",
    "text-decoration-color"
  ],
  "text-decoration-skip": [
    "text-decoration-skip-self",
    "text-decoration-skip-box",
    "text-decoration-skip-spaces",
    "text-decoration-skip-ink"
  ],
  "text-emphasis": [
    "text-emphasis-style",
    "text-emphasis-color"
  ],
  "text-spacing": [
    "text-spacing-trim",
    "text-autospace"
  ],
  "text-wrap": [
    "text-wrap-mode",
    "text-wrap-style"
  ],
  "timeline-trigger": [
    "timeline-trigger-name",
    "timeline-trigger-source",
    "timeline-trigger-range"
  ],
  "timeline-trigger-activation-range": [
    "timeline-trigger-activation-range-start",
    "timeline-trigger-activation-range-end"
  ],
  "timeline-trigger-active-range": [
    "timeline-trigger-active-range-start",
    "timeline-trigger-active-range-end"
  ],
  "timeline-trigger-range": [
    "timeline-trigger-activation-range",
    "timeline-trigger-active-range"
  ],
  "transition": [
    "transition-property",
    "transition-duration",
    "transition-timing-function",
    "transition-delay",
    "transition-behavior"
  ],
  "vertical-align": [
    "alignment-baseline",
    "baseline-shift",
    "baseline-source"
  ],
  "view-timeline": [
    "view-timeline-name",
    "view-timeline-axis"
  ],
  "white-space": [
    "white-space-collapse",
    "text-wrap-mode"
  ]
};
var LOGICAL_MAPPING = {
  "background-position-block": "background-position-y",
  "background-position-inline": "background-position-x",
  "background-repeat-block": "background-repeat-y",
  "background-repeat-inline": "background-repeat-x",
  "block-size": "height",
  "border-block-end-clip": "border-bottom-clip",
  "border-block-end-color": "border-bottom-color",
  "border-block-end-style": "border-bottom-style",
  "border-block-end-width": "border-bottom-width",
  "border-block-start-clip": "border-top-clip",
  "border-block-start-color": "border-top-color",
  "border-block-start-style": "border-top-style",
  "border-block-start-width": "border-top-width",
  "border-end-end-radius": "border-bottom-right-radius",
  "border-end-start-radius": "border-bottom-left-radius",
  "border-inline-end-clip": "border-right-clip",
  "border-inline-end-color": "border-right-color",
  "border-inline-end-style": "border-right-style",
  "border-inline-end-width": "border-right-width",
  "border-inline-start-clip": "border-left-clip",
  "border-inline-start-color": "border-left-color",
  "border-inline-start-style": "border-left-style",
  "border-inline-start-width": "border-left-width",
  "border-start-end-radius": "border-top-right-radius",
  "border-start-start-radius": "border-top-left-radius",
  "contain-intrinsic-block-size": "contain-intrinsic-height",
  "contain-intrinsic-inline-size": "contain-intrinsic-width",
  "corner-end-end-shape": "corner-bottom-right-shape",
  "corner-end-start-shape": "corner-bottom-left-shape",
  "corner-start-end-shape": "corner-top-right-shape",
  "corner-start-start-shape": "corner-top-left-shape",
  "inline-size": "width",
  "inset-block-end": "bottom",
  "inset-block-start": "top",
  "inset-inline-end": "right",
  "inset-inline-start": "left",
  "margin-block-end": "margin-bottom",
  "margin-block-start": "margin-top",
  "margin-inline-end": "margin-right",
  "margin-inline-start": "margin-left",
  "max-block-size": "max-height",
  "max-inline-size": "max-width",
  "min-block-size": "min-height",
  "min-inline-size": "min-width",
  "overflow-block": "overflow-y",
  "overflow-clip-margin-block-end": "overflow-clip-margin-bottom",
  "overflow-clip-margin-block-start": "overflow-clip-margin-top",
  "overflow-clip-margin-inline-end": "overflow-clip-margin-right",
  "overflow-clip-margin-inline-start": "overflow-clip-margin-left",
  "overflow-inline": "overflow-x",
  "overscroll-behavior-block": "overscroll-behavior-y",
  "overscroll-behavior-inline": "overscroll-behavior-x",
  "padding-block-end": "padding-bottom",
  "padding-block-start": "padding-top",
  "padding-inline-end": "padding-right",
  "padding-inline-start": "padding-left",
  "scroll-margin-block-end": "scroll-margin-bottom",
  "scroll-margin-block-start": "scroll-margin-top",
  "scroll-margin-inline-end": "scroll-margin-right",
  "scroll-margin-inline-start": "scroll-margin-left",
  "scroll-padding-block-end": "scroll-padding-bottom",
  "scroll-padding-block-start": "scroll-padding-top",
  "scroll-padding-inline-end": "scroll-padding-right",
  "scroll-padding-inline-start": "scroll-padding-left"
};
var PHYSICAL_TO_LOGICAL = {};
for (const [logical, physical] of Object.entries(LOGICAL_MAPPING)) {
  if (!PHYSICAL_TO_LOGICAL[physical]) PHYSICAL_TO_LOGICAL[physical] = [];
  PHYSICAL_TO_LOGICAL[physical].push(logical);
}
var LOGICAL_PROPERTY_INFO = {
  "background-position-block": {
    group: "background-position",
    logic: "logical"
  },
  "background-position-inline": {
    group: "background-position",
    logic: "logical"
  },
  "background-position-x": {
    group: "background-position",
    logic: "physical"
  },
  "background-position-y": {
    group: "background-position",
    logic: "physical"
  },
  "background-repeat-block": {
    group: "background-repeat",
    logic: "logical"
  },
  "background-repeat-inline": {
    group: "background-repeat",
    logic: "logical"
  },
  "background-repeat-x": {
    group: "background-repeat",
    logic: "physical"
  },
  "background-repeat-y": {
    group: "background-repeat",
    logic: "physical"
  },
  "block-size": {
    group: "size",
    logic: "logical"
  },
  "border-block-end-clip": {
    group: "border-clip",
    logic: "logical"
  },
  "border-block-end-color": {
    group: "border-color",
    logic: "logical"
  },
  "border-block-end-style": {
    group: "border-style",
    logic: "logical"
  },
  "border-block-end-width": {
    group: "border-width",
    logic: "logical"
  },
  "border-block-start-clip": {
    group: "border-clip",
    logic: "logical"
  },
  "border-block-start-color": {
    group: "border-color",
    logic: "logical"
  },
  "border-block-start-style": {
    group: "border-style",
    logic: "logical"
  },
  "border-block-start-width": {
    group: "border-width",
    logic: "logical"
  },
  "border-bottom-clip": {
    group: "border-clip",
    logic: "physical"
  },
  "border-bottom-color": {
    group: "border-color",
    logic: "physical"
  },
  "border-bottom-left-radius": {
    group: "border-radius",
    logic: "physical"
  },
  "border-bottom-right-radius": {
    group: "border-radius",
    logic: "physical"
  },
  "border-bottom-style": {
    group: "border-style",
    logic: "physical"
  },
  "border-bottom-width": {
    group: "border-width",
    logic: "physical"
  },
  "border-end-end-radius": {
    group: "border-radius",
    logic: "logical"
  },
  "border-end-start-radius": {
    group: "border-radius",
    logic: "logical"
  },
  "border-inline-end-clip": {
    group: "border-clip",
    logic: "logical"
  },
  "border-inline-end-color": {
    group: "border-color",
    logic: "logical"
  },
  "border-inline-end-style": {
    group: "border-style",
    logic: "logical"
  },
  "border-inline-end-width": {
    group: "border-width",
    logic: "logical"
  },
  "border-inline-start-clip": {
    group: "border-clip",
    logic: "logical"
  },
  "border-inline-start-color": {
    group: "border-color",
    logic: "logical"
  },
  "border-inline-start-style": {
    group: "border-style",
    logic: "logical"
  },
  "border-inline-start-width": {
    group: "border-width",
    logic: "logical"
  },
  "border-left-clip": {
    group: "border-clip",
    logic: "physical"
  },
  "border-left-color": {
    group: "border-color",
    logic: "physical"
  },
  "border-left-style": {
    group: "border-style",
    logic: "physical"
  },
  "border-left-width": {
    group: "border-width",
    logic: "physical"
  },
  "border-right-clip": {
    group: "border-clip",
    logic: "physical"
  },
  "border-right-color": {
    group: "border-color",
    logic: "physical"
  },
  "border-right-style": {
    group: "border-style",
    logic: "physical"
  },
  "border-right-width": {
    group: "border-width",
    logic: "physical"
  },
  "border-start-end-radius": {
    group: "border-radius",
    logic: "logical"
  },
  "border-start-start-radius": {
    group: "border-radius",
    logic: "logical"
  },
  "border-top-clip": {
    group: "border-clip",
    logic: "physical"
  },
  "border-top-color": {
    group: "border-color",
    logic: "physical"
  },
  "border-top-left-radius": {
    group: "border-radius",
    logic: "physical"
  },
  "border-top-right-radius": {
    group: "border-radius",
    logic: "physical"
  },
  "border-top-style": {
    group: "border-style",
    logic: "physical"
  },
  "border-top-width": {
    group: "border-width",
    logic: "physical"
  },
  "bottom": {
    group: "inset",
    logic: "physical"
  },
  "contain-intrinsic-block-size": {
    group: "contain-intrinsic-size",
    logic: "logical"
  },
  "contain-intrinsic-height": {
    group: "contain-intrinsic-size",
    logic: "physical"
  },
  "contain-intrinsic-inline-size": {
    group: "contain-intrinsic-size",
    logic: "logical"
  },
  "contain-intrinsic-width": {
    group: "contain-intrinsic-size",
    logic: "physical"
  },
  "corner-bottom-left-shape": {
    group: "corner-shape",
    logic: "physical"
  },
  "corner-bottom-right-shape": {
    group: "corner-shape",
    logic: "physical"
  },
  "corner-end-end-shape": {
    group: "corner-shape",
    logic: "logical"
  },
  "corner-end-start-shape": {
    group: "corner-shape",
    logic: "logical"
  },
  "corner-start-end-shape": {
    group: "corner-shape",
    logic: "logical"
  },
  "corner-start-start-shape": {
    group: "corner-shape",
    logic: "logical"
  },
  "corner-top-left-shape": {
    group: "corner-shape",
    logic: "physical"
  },
  "corner-top-right-shape": {
    group: "corner-shape",
    logic: "physical"
  },
  "height": {
    group: "size",
    logic: "physical"
  },
  "inline-size": {
    group: "size",
    logic: "logical"
  },
  "inset-block-end": {
    group: "inset",
    logic: "logical"
  },
  "inset-block-start": {
    group: "inset",
    logic: "logical"
  },
  "inset-inline-end": {
    group: "inset",
    logic: "logical"
  },
  "inset-inline-start": {
    group: "inset",
    logic: "logical"
  },
  "left": {
    group: "inset",
    logic: "physical"
  },
  "margin-block-end": {
    group: "margin",
    logic: "logical"
  },
  "margin-block-start": {
    group: "margin",
    logic: "logical"
  },
  "margin-bottom": {
    group: "margin",
    logic: "physical"
  },
  "margin-inline-end": {
    group: "margin",
    logic: "logical"
  },
  "margin-inline-start": {
    group: "margin",
    logic: "logical"
  },
  "margin-left": {
    group: "margin",
    logic: "physical"
  },
  "margin-right": {
    group: "margin",
    logic: "physical"
  },
  "margin-top": {
    group: "margin",
    logic: "physical"
  },
  "max-block-size": {
    group: "max-size",
    logic: "logical"
  },
  "max-height": {
    group: "max-size",
    logic: "physical"
  },
  "max-inline-size": {
    group: "max-size",
    logic: "logical"
  },
  "max-width": {
    group: "max-size",
    logic: "physical"
  },
  "min-block-size": {
    group: "min-size",
    logic: "logical"
  },
  "min-height": {
    group: "min-size",
    logic: "physical"
  },
  "min-inline-size": {
    group: "min-size",
    logic: "logical"
  },
  "min-width": {
    group: "min-size",
    logic: "physical"
  },
  "overflow-block": {
    group: "overflow",
    logic: "logical"
  },
  "overflow-clip-margin-block-end": {
    group: "overflow-clip-margin",
    logic: "logical"
  },
  "overflow-clip-margin-block-start": {
    group: "overflow-clip-margin",
    logic: "logical"
  },
  "overflow-clip-margin-bottom": {
    group: "overflow-clip-margin",
    logic: "physical"
  },
  "overflow-clip-margin-inline-end": {
    group: "overflow-clip-margin",
    logic: "logical"
  },
  "overflow-clip-margin-inline-start": {
    group: "overflow-clip-margin",
    logic: "logical"
  },
  "overflow-clip-margin-left": {
    group: "overflow-clip-margin",
    logic: "physical"
  },
  "overflow-clip-margin-right": {
    group: "overflow-clip-margin",
    logic: "physical"
  },
  "overflow-clip-margin-top": {
    group: "overflow-clip-margin",
    logic: "physical"
  },
  "overflow-inline": {
    group: "overflow",
    logic: "logical"
  },
  "overflow-x": {
    group: "overflow",
    logic: "physical"
  },
  "overflow-y": {
    group: "overflow",
    logic: "physical"
  },
  "overscroll-behavior-block": {
    group: "overscroll-behavior",
    logic: "logical"
  },
  "overscroll-behavior-inline": {
    group: "overscroll-behavior",
    logic: "logical"
  },
  "overscroll-behavior-x": {
    group: "overscroll-behavior",
    logic: "physical"
  },
  "overscroll-behavior-y": {
    group: "overscroll-behavior",
    logic: "physical"
  },
  "padding-block-end": {
    group: "padding",
    logic: "logical"
  },
  "padding-block-start": {
    group: "padding",
    logic: "logical"
  },
  "padding-bottom": {
    group: "padding",
    logic: "physical"
  },
  "padding-inline-end": {
    group: "padding",
    logic: "logical"
  },
  "padding-inline-start": {
    group: "padding",
    logic: "logical"
  },
  "padding-left": {
    group: "padding",
    logic: "physical"
  },
  "padding-right": {
    group: "padding",
    logic: "physical"
  },
  "padding-top": {
    group: "padding",
    logic: "physical"
  },
  "right": {
    group: "inset",
    logic: "physical"
  },
  "scroll-margin-block-end": {
    group: "scroll-margin",
    logic: "logical"
  },
  "scroll-margin-block-start": {
    group: "scroll-margin",
    logic: "logical"
  },
  "scroll-margin-bottom": {
    group: "scroll-margin",
    logic: "physical"
  },
  "scroll-margin-inline-end": {
    group: "scroll-margin",
    logic: "logical"
  },
  "scroll-margin-inline-start": {
    group: "scroll-margin",
    logic: "logical"
  },
  "scroll-margin-left": {
    group: "scroll-margin",
    logic: "physical"
  },
  "scroll-margin-right": {
    group: "scroll-margin",
    logic: "physical"
  },
  "scroll-margin-top": {
    group: "scroll-margin",
    logic: "physical"
  },
  "scroll-padding-block-end": {
    group: "scroll-padding",
    logic: "logical"
  },
  "scroll-padding-block-start": {
    group: "scroll-padding",
    logic: "logical"
  },
  "scroll-padding-bottom": {
    group: "scroll-padding",
    logic: "physical"
  },
  "scroll-padding-inline-end": {
    group: "scroll-padding",
    logic: "logical"
  },
  "scroll-padding-inline-start": {
    group: "scroll-padding",
    logic: "logical"
  },
  "scroll-padding-left": {
    group: "scroll-padding",
    logic: "physical"
  },
  "scroll-padding-right": {
    group: "scroll-padding",
    logic: "physical"
  },
  "scroll-padding-top": {
    group: "scroll-padding",
    logic: "physical"
  },
  "top": {
    group: "inset",
    logic: "physical"
  },
  "width": {
    group: "size",
    logic: "physical"
  }
};
function resolveLogicalProperty(name, writingMode = "horizontal-tb", direction = "ltr") {
  if (!(name in LOGICAL_MAPPING)) return name;
  let blockStart = "top";
  let blockEnd = "bottom";
  let inlineStart = "left";
  let inlineEnd = "right";
  let blockAxis = "y";
  let inlineAxis = "x";
  if (writingMode === "vertical-rl" || writingMode === "sideways-rl") {
    blockStart = "right";
    blockEnd = "left";
    inlineStart = "top";
    inlineEnd = "bottom";
    blockAxis = "x";
    inlineAxis = "y";
  } else if (writingMode === "vertical-lr") {
    blockStart = "left";
    blockEnd = "right";
    inlineStart = "top";
    inlineEnd = "bottom";
    blockAxis = "x";
    inlineAxis = "y";
  } else if (writingMode === "sideways-lr") {
    blockStart = "left";
    blockEnd = "right";
    inlineStart = "bottom";
    inlineEnd = "top";
    blockAxis = "x";
    inlineAxis = "y";
  }
  if (direction === "rtl") {
    const tmp = inlineStart;
    inlineStart = inlineEnd;
    inlineEnd = tmp;
  }
  if (name.startsWith("inset-block-start")) return blockStart;
  if (name.startsWith("inset-block-end")) return blockEnd;
  if (name.startsWith("inset-inline-start")) return inlineStart;
  if (name.startsWith("inset-inline-end")) return inlineEnd;
  const radius = (s1, s2) => {
    return `-${s1 === "top" || s1 === "bottom" ? s1 : s2}-${s1 === "left" || s1 === "right" ? s1 : s2}-radius`;
  };
  const shape = (s1, s2) => {
    return `-${s1 === "top" || s1 === "bottom" ? s1 : s2}-${s1 === "left" || s1 === "right" ? s1 : s2}-shape`;
  };
  const replacements = [
    {
      logical: "-block-start",
      physical: `-${blockStart}`
    },
    {
      logical: "-block-end",
      physical: `-${blockEnd}`
    },
    {
      logical: "-inline-start",
      physical: `-${inlineStart}`
    },
    {
      logical: "-inline-end",
      physical: `-${inlineEnd}`
    },
    {
      logical: "-start-start-radius",
      physical: radius(blockStart, inlineStart)
    },
    {
      logical: "-start-end-radius",
      physical: radius(blockStart, inlineEnd)
    },
    {
      logical: "-end-start-radius",
      physical: radius(blockEnd, inlineStart)
    },
    {
      logical: "-end-end-radius",
      physical: radius(blockEnd, inlineEnd)
    },
    {
      logical: "-start-start-shape",
      physical: shape(blockStart, inlineStart)
    },
    {
      logical: "-start-end-shape",
      physical: shape(blockStart, inlineEnd)
    },
    {
      logical: "-end-start-shape",
      physical: shape(blockEnd, inlineStart)
    },
    {
      logical: "-end-end-shape",
      physical: shape(blockEnd, inlineEnd)
    },
    {
      logical: "-block",
      physical: `-${blockAxis}`
    },
    {
      logical: "-inline",
      physical: `-${inlineAxis}`
    }
  ];
  let resolved = name;
  for (const { logical, physical } of replacements) if (resolved.includes(logical)) {
    resolved = resolved.replace(logical, physical);
    break;
  }
  const isVertical = writingMode.startsWith("vertical") || writingMode.startsWith("sideways");
  if (resolved === "block-size") return isVertical ? "width" : "height";
  if (resolved === "inline-size") return isVertical ? "height" : "width";
  if (resolved === "min-block-size") return isVertical ? "min-width" : "min-height";
  if (resolved === "min-inline-size") return isVertical ? "min-height" : "min-width";
  if (resolved === "max-block-size") return isVertical ? "max-width" : "max-height";
  if (resolved === "max-inline-size") return isVertical ? "max-height" : "max-width";
  if (resolved === "contain-intrinsic-block-size") return isVertical ? "contain-intrinsic-width" : "contain-intrinsic-height";
  if (resolved === "contain-intrinsic-inline-size") return isVertical ? "contain-intrinsic-height" : "contain-intrinsic-width";
  return resolved;
}
var NAMED_COLORS = /* @__PURE__ */ new Set("accentcolor,accentcolortext,activeborder,activecaption,activetext,aliceblue,antiquewhite,appworkspace,aqua,aquamarine,azure,background,beige,bisque,black,blanchedalmond,blue,blueviolet,brown,burlywood,buttonborder,buttonface,buttonhighlight,buttonshadow,buttontext,cadetblue,canvas,canvastext,captiontext,chartreuse,chocolate,coral,cornflowerblue,cornsilk,crimson,currentcolor,cyan,darkblue,darkcyan,darkgoldenrod,darkgray,darkgreen,darkgrey,darkkhaki,darkmagenta,darkolivegreen,darkorange,darkorchid,darkred,darksalmon,darkseagreen,darkslateblue,darkslategray,darkslategrey,darkturquoise,darkviolet,deeppink,deepskyblue,dimgray,dimgrey,dodgerblue,field,fieldtext,firebrick,floralwhite,forestgreen,fuchsia,gainsboro,ghostwhite,gold,goldenrod,gray,graytext,green,greenyellow,grey,highlight,highlighttext,honeydew,hotpink,inactiveborder,inactivecaption,inactivecaptiontext,indianred,indigo,infobackground,infotext,ivory,khaki,lavender,lavenderblush,lawngreen,lemonchiffon,lightblue,lightcoral,lightcyan,lightgoldenrodyellow,lightgray,lightgreen,lightgrey,lightpink,lightsalmon,lightseagreen,lightskyblue,lightslategray,lightslategrey,lightsteelblue,lightyellow,lime,limegreen,linen,linktext,magenta,mark,marktext,maroon,mediumaquamarine,mediumblue,mediumorchid,mediumpurple,mediumseagreen,mediumslateblue,mediumspringgreen,mediumturquoise,mediumvioletred,menu,menutext,midnightblue,mintcream,mistyrose,moccasin,navajowhite,navy,oldlace,olive,olivedrab,orange,orangered,orchid,palegoldenrod,palegreen,paleturquoise,palevioletred,papayawhip,peachpuff,peru,pink,plum,powderblue,purple,rebeccapurple,red,rosybrown,royalblue,saddlebrown,salmon,sandybrown,scrollbar,seagreen,seashell,selecteditem,selecteditemtext,sienna,silver,skyblue,slateblue,slategray,slategrey,snow,springgreen,steelblue,tan,teal,thistle,threeddarkshadow,threedface,threedhighlight,threedlightshadow,threedshadow,tomato,transparent,turquoise,violet,visitedtext,wheat,white,whitesmoke,window,windowframe,windowtext,yellow,yellowgreen".split(","));
var LENGTH_UNITS = /* @__PURE__ */ new Set("cap,ch,cm,cqb,cqh,cqi,cqmax,cqmin,cqw,dvb,dvh,dvi,dvmax,dvmin,dvw,em,ex,ic,in,lh,lvb,lvh,lvi,lvmax,lvmin,lvw,mm,pc,pt,px,q,rcap,rch,rem,rex,ric,rlh,svb,svh,svi,svmax,svmin,svw,vb,vh,vi,vmax,vmin,vw,%".split(","));
var CSS_WIDE_KEYWORDS$2 = /* @__PURE__ */ new Set("initial,inherit,unset,revert,revert-layer".split(","));
var REPEAT_KEYWORDS = /* @__PURE__ */ new Set("repeat,no-repeat,space,round,repeat-x,repeat-y".split(","));
var ATTACHMENT_KEYWORDS = /* @__PURE__ */ new Set("scroll,fixed,local".split(","));
var BOX_KEYWORDS = /* @__PURE__ */ new Set("border-box,padding-box,content-box,text,border-area".split(","));
var CLIP_ONLY_BOX_KEYWORDS = /* @__PURE__ */ new Set("text,border-area".split(","));
var COLOR_FUNCTIONS = /* @__PURE__ */ new Set("rgb,rgba,hsl,hsla,hwb,lab,lch,oklab,oklch,color".split(","));
var IMAGE_FUNCTIONS = /* @__PURE__ */ new Set("url,src,image,image-set,linear-gradient,radial-gradient,conic-gradient,repeating-linear-gradient,repeating-radial-gradient,repeating-conic-gradient".split(","));
var MATH_FUNCTIONS = /* @__PURE__ */ new Set("calc,min,max,clamp".split(","));
var POSITION_OR_SIZE_KEYWORDS = /* @__PURE__ */ new Set("left,right,top,bottom,center,auto,cover,contain".split(","));
var BORDER_WIDTH_KEYWORDS = /* @__PURE__ */ new Set("thin,medium,thick".split(","));
var BORDER_STYLE_KEYWORDS = /* @__PURE__ */ new Set("none,hidden,dotted,dashed,solid,double,groove,ridge,inset,outset".split(","));
function filterSignificantTokens(values) {
  return values.filter((v) => v.type !== "whitespace" && v.type !== "comment" && v.type !== "EOF");
}
function splitTokensByComma(tokens) {
  const res = [
    []
  ];
  for (const t of tokens) if (t.type === "comma") res.push([]);
  else res[res.length - 1].push(t);
  return res;
}
function expandUniformLonghands(longhands, val) {
  const res = {};
  for (const lh of longhands) res[lh] = val;
  return res;
}
function tryExpandCssWide(filtered, longhands, extraKeywords) {
  if (filtered.length === 1 && filtered[0].type === "ident") {
    const v = filtered[0].value.toLowerCase();
    if (CSS_WIDE_KEYWORDS$2.has(v) || extraKeywords?.has(v)) return expandUniformLonghands(longhands, [
      filtered[0]
    ]);
  }
  return null;
}
function checkUniformCssWide(serializedVals, checkVar = false) {
  if (serializedVals.some((v) => CSS_WIDE_KEYWORDS$2.has(v.toLowerCase()) || checkVar && v.toLowerCase().startsWith("var("))) return serializedVals.every((v) => v.toLowerCase() === serializedVals[0].toLowerCase()) ? serializedVals[0] : null;
}
function expandFourSides(data) {
  const s0 = [
    data[0]
  ];
  const s1 = data.length > 1 ? [
    data[1]
  ] : s0;
  return [
    s0,
    s1,
    data.length > 2 ? [
      data[2]
    ] : s0,
    data.length > 3 ? [
      data[3]
    ] : s1
  ];
}
function formatFourSides(a, b, c, d) {
  if (a === b && a === c && a === d) return a;
  if (a === c && b === d) return `${a} ${b}`;
  if (b === d) return `${a} ${b} ${c}`;
  return `${a} ${b} ${c} ${d}`;
}
function getFunctionName(token) {
  if (token.type === "function") {
    if ("name" in token && typeof token.name === "string") return token.name.toLowerCase();
    if ("value" in token && typeof token.value === "string") return token.value.toLowerCase();
  }
  return "";
}
function isRepeatKeyword(token) {
  return token.type === "ident" && REPEAT_KEYWORDS.has(token.value.toLowerCase());
}
function isAttachmentKeyword(token) {
  return token.type === "ident" && ATTACHMENT_KEYWORDS.has(token.value.toLowerCase());
}
function isBoxKeyword(token) {
  return token.type === "ident" && BOX_KEYWORDS.has(token.value.toLowerCase());
}
function isClipOnlyBoxKeyword(keyword) {
  return CLIP_ONLY_BOX_KEYWORDS.has(keyword.toLowerCase());
}
function isColorToken(token) {
  if (token.type === "hash") return true;
  if (token.type === "ident") return NAMED_COLORS.has(token.value.toLowerCase());
  if (token.type === "function") return COLOR_FUNCTIONS.has(getFunctionName(token));
  return false;
}
function isImageToken(token) {
  if (token.type === "ident" && token.value.toLowerCase() === "none") return true;
  if (token.type === "url") return true;
  if (token.type === "function") return IMAGE_FUNCTIONS.has(getFunctionName(token));
  return false;
}
function isPositionOrSizeValue(token) {
  if (token.type === "ident") return POSITION_OR_SIZE_KEYWORDS.has(token.value.toLowerCase());
  if (token.type === "percentage" || token.type === "dimension") return true;
  if (token.type === "number" && token.value === 0) return true;
  if (token.type === "function") return MATH_FUNCTIONS.has(getFunctionName(token));
  return false;
}
function extractSizeTokens(tokens, slashIdx) {
  if (slashIdx + 1 >= tokens.length) return null;
  const first = tokens[slashIdx + 1];
  if (first.type === "ident" && [
    "cover",
    "contain"
  ].includes(first.value.toLowerCase())) return {
    size: [
      first
    ],
    consumed: 1
  };
  const isSizeVal = (t) => t.type === "ident" && t.value.toLowerCase() === "auto" || t.type === "percentage" || t.type === "dimension" || t.type === "number" && t.value === 0 || t.type === "function" && MATH_FUNCTIONS.has(getFunctionName(t));
  if (!isSizeVal(first)) return null;
  if (slashIdx + 2 < tokens.length && isSizeVal(tokens[slashIdx + 2])) return {
    size: [
      first,
      tokens[slashIdx + 2]
    ],
    consumed: 2
  };
  return {
    size: [
      first
    ],
    consumed: 1
  };
}
function mapBoxKeywords(keywords) {
  if (keywords.length === 0) return {
    origin: "padding-box",
    clip: "border-box"
  };
  if (keywords.length === 1) {
    const a = keywords[0].toLowerCase();
    return isClipOnlyBoxKeyword(a) ? {
      origin: "border-box",
      clip: a
    } : {
      origin: a,
      clip: a
    };
  }
  if (keywords.length === 2) {
    const a = keywords[0].toLowerCase();
    const b = keywords[1].toLowerCase();
    const aClip = isClipOnlyBoxKeyword(a);
    const bClip = isClipOnlyBoxKeyword(b);
    if (aClip && bClip) return {
      origin: "border-box",
      clip: `${a} ${b}`
    };
    if (aClip) return {
      origin: b,
      clip: a
    };
    if (bClip) return {
      origin: a,
      clip: b
    };
    return {
      origin: a,
      clip: b
    };
  }
  if (keywords.length === 3) {
    const clips = keywords.filter(isClipOnlyBoxKeyword);
    const origins = keywords.filter((k) => !isClipOnlyBoxKeyword(k));
    return clips.length === 2 && origins.length === 1 ? {
      origin: origins[0],
      clip: clips.join(" ")
    } : null;
  }
  return null;
}
function parseRepeatTokens(tokens) {
  if (tokens.length === 1) {
    const val = tokens[0].value?.toString().toLowerCase();
    if (val === "repeat-x") return [
      {
        type: "ident",
        value: "repeat"
      },
      {
        type: "ident",
        value: "no-repeat"
      }
    ];
    if (val === "repeat-y") return [
      {
        type: "ident",
        value: "no-repeat"
      },
      {
        type: "ident",
        value: "repeat"
      }
    ];
    return [
      tokens[0]
    ];
  }
  return tokens.length === 2 ? tokens : null;
}
function normalizePositionTokens(tokens) {
  if (tokens.length === 1) {
    const t0 = tokens[0];
    if (t0.type === "ident") {
      const v = t0.value.toLowerCase();
      if (v === "left" || v === "right") return [
        t0,
        {
          type: "ident",
          value: "center"
        }
      ];
      if (v === "top" || v === "bottom") return [
        {
          type: "ident",
          value: "center"
        },
        t0
      ];
      if (v === "center") return [
        t0,
        t0
      ];
    } else return [
      t0,
      {
        type: "percentage",
        value: 50,
        sign: null
      }
    ];
  }
  if (tokens.length === 2 && tokens[0].type === "ident" && tokens[1].type === "ident") {
    const [t0, t1] = tokens;
    const v0 = t0.value.toLowerCase();
    const v1 = t1.value.toLowerCase();
    const isHoriz = (v) => v === "left" || v === "right";
    const isVert = (v) => v === "top" || v === "bottom";
    if (isVert(v0) && isHoriz(v1) || isVert(v0) && v1 === "center") return [
      t1,
      t0
    ];
  }
  return tokens;
}
function normalizeSizeTokens(tokens) {
  if (tokens.length === 1) {
    const t0 = tokens[0];
    if (t0.type === "ident" && [
      "cover",
      "contain"
    ].includes(t0.value.toLowerCase())) return [
      t0
    ];
    return [
      t0,
      {
        type: "ident",
        value: "auto"
      }
    ];
  }
  return tokens;
}
function joinWithWhitespace(tokens) {
  const res = [];
  for (let i = 0; i < tokens.length; i++) {
    if (i > 0) res.push({
      type: "whitespace",
      value: " "
    });
    res.push(tokens[i]);
  }
  return res;
}
function expandBackground(values) {
  const cssWide = tryExpandCssWide(filterSignificantTokens(values), SHORTHANDS_DATA["background"]);
  if (cssWide) return cssWide;
  const layers = splitTokensByComma(values);
  const numLayers = layers.length;
  if (numLayers === 0) return null;
  const imageLayers = [];
  const positionLayers = [];
  const sizeLayers = [];
  const repeatLayers = [];
  const attachmentLayers = [];
  const originLayers = [];
  const clipLayers = [];
  let parsedColor = null;
  for (let i = 0; i < numLayers; i++) {
    const layerClean = filterSignificantTokens(layers[i]);
    if (layerClean.length === 0) return null;
    const slashIdx = layerClean.findIndex((t) => t.type === "delim" && t.value === "/");
    let sizeTokens = null;
    if (slashIdx !== -1) {
      const sizeResult = extractSizeTokens(layerClean, slashIdx);
      if (!sizeResult) return null;
      sizeTokens = sizeResult.size;
      layerClean.splice(slashIdx, 1 + sizeResult.consumed);
    }
    const repeatTokens = [];
    const attachmentTokens = [];
    const boxKeywords = [];
    let colorTokens = null;
    let imageTokens = null;
    const positionTokens = [];
    for (const token of layerClean) if (isRepeatKeyword(token)) repeatTokens.push(token);
    else if (isAttachmentKeyword(token)) attachmentTokens.push(token);
    else if (isBoxKeyword(token)) boxKeywords.push(token.value);
    else if (isColorToken(token)) {
      if (i !== numLayers - 1 || colorTokens !== null) return null;
      colorTokens = [
        token
      ];
    } else if (isImageToken(token)) {
      if (imageTokens !== null) return null;
      imageTokens = [
        token
      ];
    } else if (isPositionOrSizeValue(token)) positionTokens.push(token);
    else return null;
    if (sizeTokens !== null && positionTokens.length === 0 || positionTokens.length > 4) return null;
    const boxMapped = mapBoxKeywords(boxKeywords);
    if (!boxMapped) return null;
    const repeatMapped = parseRepeatTokens(repeatTokens);
    imageLayers.push(imageTokens || [
      {
        type: "ident",
        value: "none"
      }
    ]);
    positionLayers.push(positionTokens.length > 0 ? joinWithWhitespace(normalizePositionTokens(positionTokens)) : joinWithWhitespace([
      {
        type: "percentage",
        value: 0,
        sign: null
      },
      {
        type: "percentage",
        value: 0,
        sign: null
      }
    ]));
    sizeLayers.push(sizeTokens !== null ? joinWithWhitespace(normalizeSizeTokens(sizeTokens)) : [
      {
        type: "ident",
        value: "auto"
      }
    ]);
    repeatLayers.push(repeatMapped ? joinWithWhitespace(repeatMapped) : [
      {
        type: "ident",
        value: "repeat"
      }
    ]);
    attachmentLayers.push(attachmentTokens.length > 0 ? joinWithWhitespace(attachmentTokens) : [
      {
        type: "ident",
        value: "scroll"
      }
    ]);
    originLayers.push([
      {
        type: "ident",
        value: boxMapped.origin
      }
    ]);
    clipLayers.push(joinWithWhitespace(boxMapped.clip.split(" ").map((c) => ({
      type: "ident",
      value: c
    }))));
    if (colorTokens !== null) parsedColor = colorTokens;
  }
  const joinLayers = (layerList) => {
    const res = [];
    for (let i = 0; i < layerList.length; i++) {
      if (i > 0) res.push({
        type: "comma",
        value: ","
      }, {
        type: "whitespace",
        value: " "
      });
      res.push(...layerList[i]);
    }
    return res;
  };
  return {
    "background-image": joinLayers(imageLayers),
    "background-position": joinLayers(positionLayers),
    "background-size": joinLayers(sizeLayers),
    "background-repeat": joinLayers(repeatLayers),
    "background-attachment": joinLayers(attachmentLayers),
    "background-origin": joinLayers(originLayers),
    "background-clip": joinLayers(clipLayers),
    "background-color": parsedColor || [
      {
        type: "ident",
        value: "transparent"
      }
    ]
  };
}
function contractBackground(longhands) {
  const image = longhands["background-image"];
  const position = longhands["background-position"];
  const size = longhands["background-size"];
  const repeat = longhands["background-repeat"];
  const attachment = longhands["background-attachment"];
  const origin = longhands["background-origin"];
  const clip = longhands["background-clip"];
  const color = longhands["background-color"];
  if (!image || !position || !size || !repeat || !attachment || !origin || !clip || !color) return null;
  const imageLayers = splitTokensByComma(image);
  const positionLayers = splitTokensByComma(position);
  const sizeLayers = splitTokensByComma(size);
  const repeatLayers = splitTokensByComma(repeat);
  const attachmentLayers = splitTokensByComma(attachment);
  const originLayers = splitTokensByComma(origin);
  const clipLayers = splitTokensByComma(clip);
  const numLayers = imageLayers.length;
  if (positionLayers.length !== numLayers || sizeLayers.length !== numLayers || repeatLayers.length !== numLayers || attachmentLayers.length !== numLayers || originLayers.length !== numLayers || clipLayers.length !== numLayers) return null;
  const layerStrings = [];
  for (let i = 0; i < numLayers; i++) {
    const imgVal = serialize(imageLayers[i]).trim();
    const posVal = serialize(positionLayers[i]).trim();
    const sizeVal = serialize(sizeLayers[i]).trim();
    const repVal = serialize(repeatLayers[i]).trim();
    const attVal = serialize(attachmentLayers[i]).trim();
    const origVal = serialize(originLayers[i]).trim();
    const clipVal = serialize(clipLayers[i]).trim();
    const parts = [];
    if (imgVal !== "none" && imgVal !== "") parts.push(imgVal);
    const isInitialPosition = posVal !== "" && [
      "0% 0%",
      "left top",
      "0% center",
      "center left",
      "left center"
    ].includes(posVal.toLowerCase());
    const isInitialSize = sizeVal !== "" && [
      "auto",
      "auto auto"
    ].includes(sizeVal.toLowerCase());
    if (posVal !== "" && sizeVal !== "") {
      if (!isInitialSize) parts.push(`${posVal} / ${sizeVal}`);
      else if (!isInitialPosition) parts.push(posVal);
    }
    const isInitialRepeat = repVal !== "" && [
      "repeat",
      "repeat repeat"
    ].includes(repVal.toLowerCase());
    if (repVal !== "" && !isInitialRepeat) {
      const tokens = repeatLayers[i].filter((t) => t.type !== "whitespace" && t.type !== "EOF");
      if (tokens.length === 2) {
        const v0 = tokens[0].value?.toString().toLowerCase();
        const v1 = tokens[1].value?.toString().toLowerCase();
        if (v0 === "repeat" && v1 === "no-repeat") parts.push("repeat-x");
        else if (v0 === "no-repeat" && v1 === "repeat") parts.push("repeat-y");
        else if (v0 === v1 && v0) parts.push(v0);
        else parts.push(`${v0} ${v1}`);
      } else parts.push(repVal);
    }
    if (attVal !== "" && attVal.toLowerCase() !== "scroll") parts.push(attVal);
    if (origVal !== "" && clipVal !== "") {
      const isClipOnly = [
        "text",
        "border-area"
      ].includes(clipVal.toLowerCase()) || clipVal.toLowerCase().includes("text") || clipVal.toLowerCase().includes("border-area");
      const defaultOrigin = isClipOnly ? "border-box" : "padding-box";
      if (origVal.toLowerCase() !== "padding-box" || clipVal.toLowerCase() !== "border-box") {
        if (isClipOnly) parts.push(origVal.toLowerCase() === defaultOrigin ? clipVal : `${origVal} ${clipVal}`);
        else parts.push(origVal.toLowerCase() === clipVal.toLowerCase() ? origVal : `${origVal} ${clipVal}`);
      }
    }
    if (i === numLayers - 1) {
      const colVal = serialize(color).trim();
      if (colVal !== "" && colVal.toLowerCase() !== "transparent") parts.push(colVal);
    }
    if (parts.length === 0) parts.push("none");
    layerStrings.push(parts.join(" "));
  }
  return layerStrings.join(", ");
}
function isValidLengthOrPercentage(val, allowNegative = true) {
  if (val.type === "ident") {
    const kw = (val.value ?? "").toString().toLowerCase();
    return kw === "auto" || CSS_WIDE_KEYWORDS$2.has(kw);
  }
  if (val.type === "dimension") {
    if (!allowNegative && typeof val.value === "number" && val.value < 0) return false;
    return LENGTH_UNITS.has((val.unit ?? "").toLowerCase());
  }
  if (val.type === "percentage") return allowNegative || typeof val.value !== "number" || val.value >= 0;
  if (val.type === "number" && val.value === 0) return true;
  if (val.type === "function") {
    const fnName = getFunctionName(val);
    return MATH_FUNCTIONS.has(fnName) || fnName === "env";
  }
  return false;
}
var expandBox = (physical, logical) => (values) => {
  const filtered = filterSignificantTokens(values);
  if (filtered.length === 0) return null;
  const isLogical = filtered[0].type === "ident" && filtered[0].value.toLowerCase() === "logical";
  const data = isLogical ? filtered.slice(1) : filtered;
  if (data.length < 1 || data.length > 4) return null;
  const isLengthBox = physical[0].startsWith("margin") || physical[0].startsWith("padding") || physical[0] === "top" || physical[0].startsWith("scroll-") || physical[0].startsWith("border-") && physical[0].endsWith("-width");
  const allowNegative = !physical[0].startsWith("padding") && !physical[0].startsWith("scroll-padding") && !(physical[0].startsWith("border-") && physical[0].endsWith("-width"));
  if (isLengthBox && !data.every((v) => isValidLengthOrPercentage(v, allowNegative))) return null;
  const target = isLogical ? logical : physical;
  const [s0, s1, s2, s3] = expandFourSides(data);
  return {
    [target[0]]: s0,
    [target[1]]: s1,
    [target[2]]: s2,
    [target[3]]: s3
  };
};
var contractBox = (physical, logical) => (values) => {
  const t = values[physical[0]];
  const r = values[physical[1]];
  const b = values[physical[2]];
  const l = values[physical[3]];
  if (t && r && b && l) {
    const serialized = [
      t,
      r,
      b,
      l
    ].map((v) => serialize(v).trim());
    const cssWide = checkUniformCssWide(serialized);
    if (cssWide !== void 0) return cssWide;
    return formatFourSides(serialized[0], serialized[1], serialized[2], serialized[3]);
  }
  const lbs = values[logical[0]];
  const lbe = values[logical[2]];
  const lis = values[logical[1]];
  const lie = values[logical[3]];
  if (lbs && lbe && lis && lie) {
    const [sbs, sis, sbe, sie] = [
      lbs,
      lis,
      lbe,
      lie
    ].map((v) => serialize(v).trim());
    const cssWide = checkUniformCssWide([
      sbs,
      sis,
      sbe,
      sie
    ]);
    if (cssWide !== void 0) return cssWide;
    return `logical ${formatFourSides(sbs, sis, sbe, sie)}`;
  }
  return null;
};
var expandTwoValue = (longhands) => (values) => {
  const filtered = filterSignificantTokens(values);
  if (filtered.length < 1 || filtered.length > 2) return null;
  if (longhands[0].startsWith("padding") || longhands[0].endsWith("-width")) {
    for (const v of filtered) if ((v.type === "dimension" || v.type === "percentage" || v.type === "number") && typeof v.value === "number" && v.value < 0) return null;
  }
  return {
    [longhands[0]]: [
      filtered[0]
    ],
    [longhands[1]]: filtered.length > 1 ? [
      filtered[1]
    ] : [
      filtered[0]
    ]
  };
};
var contractTwoValue = (longhands) => (values) => {
  const v1 = values[longhands[0]];
  const v2 = values[longhands[1]];
  if (!v1 || !v2) return null;
  const s1 = serialize(v1).trim();
  const s2 = serialize(v2).trim();
  const cssWide = checkUniformCssWide([
    s1,
    s2
  ]);
  if (cssWide !== void 0) return cssWide;
  return s1 === s2 ? s1 : `${s1} ${s2}`;
};
function formatBorderSideValue(widthVal, styleVal, colorVal) {
  const w = widthVal.trim();
  const s = styleVal.trim();
  const c = colorVal.trim();
  const cssWide = checkUniformCssWide([
    w,
    s,
    c
  ]);
  if (cssWide !== void 0) return cssWide;
  const isInitialWidth = w.toLowerCase() === "medium";
  const isInitialStyle = s.toLowerCase() === "none";
  const isInitialColor = c.toLowerCase() === "currentcolor";
  if (isInitialWidth && isInitialStyle && isInitialColor) return "none";
  const parts = [];
  if (!isInitialWidth) parts.push(w);
  if (!isInitialStyle) parts.push(s);
  if (!isInitialColor) parts.push(c);
  return parts.length === 0 ? "none" : parts.join(" ");
}
function parseBorderTriplet(filtered, allowAutoStyle = false) {
  let widthVal = [
    {
      type: "ident",
      value: "medium"
    }
  ];
  let styleVal = [
    {
      type: "ident",
      value: "none"
    }
  ];
  let colorVal = [
    {
      type: "ident",
      value: "currentcolor"
    }
  ];
  for (const val of filtered) if (val.type === "ident") {
    const v = val.value.toLowerCase();
    if (BORDER_WIDTH_KEYWORDS.has(v)) widthVal = [
      val
    ];
    else if (BORDER_STYLE_KEYWORDS.has(v) || allowAutoStyle && v === "auto") styleVal = [
      val
    ];
    else colorVal = [
      val
    ];
  } else if (val.type === "dimension" || val.type === "percentage" || val.type === "number") widthVal = [
    val
  ];
  else colorVal = [
    val
  ];
  return {
    widthVal,
    styleVal,
    colorVal
  };
}
var BORDER_IMAGE_LONGHANDS = [
  "border-image-source",
  "border-image-slice",
  "border-image-width",
  "border-image-outset",
  "border-image-repeat"
];
var BORDER_ALL_LONGHANDS = [
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-top-style",
  "border-right-style",
  "border-bottom-style",
  "border-left-style",
  "border-top-color",
  "border-right-color",
  "border-bottom-color",
  "border-left-color",
  ...BORDER_IMAGE_LONGHANDS
];
function createInitialBorderImageValues(source = [
  {
    type: "ident",
    value: "none"
  }
]) {
  return {
    "border-image-source": source,
    "border-image-slice": [
      {
        type: "percentage",
        value: 100,
        sign: null
      }
    ],
    "border-image-width": [
      {
        type: "number",
        value: 1,
        sign: null,
        numberType: "integer"
      }
    ],
    "border-image-outset": [
      {
        type: "number",
        value: 0,
        sign: null,
        numberType: "integer"
      }
    ],
    "border-image-repeat": [
      {
        type: "ident",
        value: "stretch"
      }
    ]
  };
}
function isInitialBorderImage(values) {
  const src = values["border-image-source"];
  const slice = values["border-image-slice"];
  const width = values["border-image-width"];
  const outset = values["border-image-outset"];
  const repeat = values["border-image-repeat"];
  if (!src || !slice || !width || !outset || !repeat) return false;
  const sSrc = serialize(src).trim().toLowerCase();
  const sSlice = serialize(slice).trim().toLowerCase();
  const sWidth = serialize(width).trim().toLowerCase();
  const sOutset = serialize(outset).trim().toLowerCase();
  const sRepeat = serialize(repeat).trim().toLowerCase();
  return (sSrc === "none" || sSrc === "") && (sSlice === "100%" || sSlice === "100% 100% 100% 100%" || sSlice === "") && (sWidth === "1" || sWidth === "1 1 1 1" || sWidth === "") && (sOutset === "0" || sOutset === "0px" || sOutset === "0s" || sOutset === "0 0 0 0" || sOutset === "") && (sRepeat === "stretch" || sRepeat === "stretch stretch" || sRepeat === "");
}
var expandBorderSide = (prefix) => (values) => {
  const filtered = filterSignificantTokens(values);
  if (filtered.length === 0 || filtered.length > 3) return null;
  const longhands = [
    `${prefix}-width`,
    `${prefix}-style`,
    `${prefix}-color`
  ];
  const cssWide = tryExpandCssWide(filtered, longhands);
  if (cssWide) return cssWide;
  const { widthVal, styleVal, colorVal } = parseBorderTriplet(filtered);
  return {
    [longhands[0]]: widthVal,
    [longhands[1]]: styleVal,
    [longhands[2]]: colorVal
  };
};
var contractBorderSide = (prefix) => (values) => {
  const w = values[`${prefix}-width`];
  const s = values[`${prefix}-style`];
  const c = values[`${prefix}-color`];
  if (!w || !s || !c) return null;
  return formatBorderSideValue(serialize(w), serialize(s), serialize(c));
};
function expandBorder(values) {
  const filtered = filterSignificantTokens(values);
  if (filtered.length === 0 || filtered.length > 3) return null;
  const cssWide = tryExpandCssWide(filtered, BORDER_ALL_LONGHANDS);
  if (cssWide) return cssWide;
  const { widthVal, styleVal, colorVal } = parseBorderTriplet(filtered);
  return {
    "border-top-width": widthVal,
    "border-right-width": widthVal,
    "border-bottom-width": widthVal,
    "border-left-width": widthVal,
    "border-top-style": styleVal,
    "border-right-style": styleVal,
    "border-bottom-style": styleVal,
    "border-left-style": styleVal,
    "border-top-color": colorVal,
    "border-right-color": colorVal,
    "border-bottom-color": colorVal,
    "border-left-color": colorVal,
    ...createInitialBorderImageValues()
  };
}
function contractBorder(values) {
  for (const lh of BORDER_ALL_LONGHANDS) if (!values[lh]) return null;
  const allSerialized = BORDER_ALL_LONGHANDS.map((lh) => serialize(values[lh]).trim());
  const cssWide = checkUniformCssWide(allSerialized);
  if (cssWide !== void 0) return cssWide;
  if (!isInitialBorderImage(values)) return null;
  const [w0, w1, w2, w3, s0, s1, s2, s3, c0, c1, c2, c3] = allSerialized;
  if (w0 !== w1 || w0 !== w2 || w0 !== w3) return null;
  if (s0 !== s1 || s0 !== s2 || s0 !== s3) return null;
  if (c0 !== c1 || c0 !== c2 || c0 !== c3) return null;
  return formatBorderSideValue(w0, s0, c0);
}
function expandBorderImage(values) {
  const filtered = filterSignificantTokens(values);
  if (filtered.length === 0) return null;
  const cssWide = tryExpandCssWide(filtered, BORDER_IMAGE_LONGHANDS);
  if (cssWide) return cssWide;
  if (filtered.length === 1 && filtered[0].type === "ident" && filtered[0].value.toLowerCase() === "none") return createInitialBorderImageValues();
  if (filtered.some((t) => t.type === "function" && getFunctionName(t) === "var")) return expandUniformLonghands(BORDER_IMAGE_LONGHANDS, values);
  let source = [
    {
      type: "ident",
      value: "none"
    }
  ];
  for (const token of filtered) if (token.type === "url" || token.type === "function" && [
    "linear-gradient",
    "radial-gradient",
    "conic-gradient",
    "image",
    "image-set"
  ].includes(getFunctionName(token))) source = [
    token
  ];
  return createInitialBorderImageValues(source);
}
function contractBorderImage(values) {
  for (const lh of BORDER_IMAGE_LONGHANDS) if (!values[lh]) return null;
  const allVals = BORDER_IMAGE_LONGHANDS.map((lh) => serialize(values[lh]).trim());
  const cssWide = checkUniformCssWide(allVals, true);
  if (cssWide !== void 0) return cssWide;
  if (isInitialBorderImage(values)) return "none";
  const [sSrc, sSlice, sWidth, sOutset, sRepeat] = allVals;
  return (sSlice === "100%" || sSlice === "100% 100% 100% 100%") && (sWidth === "1" || sWidth === "1 1 1 1") && (sOutset === "0" || sOutset === "0px" || sOutset === "0s" || sOutset === "0 0 0 0") && (sRepeat === "stretch" || sRepeat === "stretch stretch") ? sSrc : null;
}
function expandOutline(values) {
  const filtered = filterSignificantTokens(values);
  if (filtered.length === 0 || filtered.length > 3) return null;
  const cssWide = tryExpandCssWide(filtered, [
    "outline-color",
    "outline-style",
    "outline-width"
  ]);
  if (cssWide) return cssWide;
  const { widthVal, styleVal, colorVal } = parseBorderTriplet(filtered, true);
  return {
    "outline-color": colorVal,
    "outline-style": styleVal,
    "outline-width": widthVal
  };
}
function contractOutline(values) {
  const c = values["outline-color"];
  const s = values["outline-style"];
  const w = values["outline-width"];
  if (!c || !s || !w) return null;
  const sc = serialize(c).trim();
  const ss = serialize(s).trim();
  const sw = serialize(w).trim();
  const cssWide = checkUniformCssWide([
    sc,
    ss,
    sw
  ]);
  if (cssWide !== void 0) return cssWide;
  const isInitialColor = sc.toLowerCase() === "currentcolor";
  const isInitialStyle = ss.toLowerCase() === "none";
  const isInitialWidth = sw.toLowerCase() === "medium";
  if (isInitialColor && isInitialStyle && isInitialWidth) return "none";
  const parts = [];
  if (!isInitialColor) parts.push(sc);
  if (!isInitialStyle) parts.push(ss);
  if (!isInitialWidth) parts.push(sw);
  return parts.length === 0 ? "none" : parts.join(" ");
}
var FONT_VARIANT_LONGHANDS = [
  "font-variant-ligatures",
  "font-variant-caps",
  "font-variant-alternates",
  "font-variant-numeric",
  "font-variant-east-asian",
  "font-variant-position",
  "font-variant-emoji"
];
function expandFontVariant(values) {
  const filtered = filterSignificantTokens(values);
  if (filtered.length === 0) return null;
  const wide = tryExpandCssWide(filtered, FONT_VARIANT_LONGHANDS);
  if (wide) return wide;
  if (filtered.length === 1 && filtered[0].type === "ident") {
    const v = filtered[0].value.toLowerCase();
    if (v === "normal") return expandUniformLonghands(FONT_VARIANT_LONGHANDS, [
      {
        type: "ident",
        value: "normal"
      }
    ]);
    if (v === "none") {
      const res2 = expandUniformLonghands(FONT_VARIANT_LONGHANDS, [
        {
          type: "ident",
          value: "normal"
        }
      ]);
      res2["font-variant-ligatures"] = [
        {
          type: "ident",
          value: "none"
        }
      ];
      return res2;
    }
  }
  const buckets = {
    "font-variant-ligatures": [],
    "font-variant-caps": [],
    "font-variant-alternates": [],
    "font-variant-numeric": [],
    "font-variant-east-asian": [],
    "font-variant-position": [],
    "font-variant-emoji": []
  };
  for (const token of filtered) if (token.type === "ident") {
    const val = token.value.toLowerCase();
    if (val === "normal") continue;
    if (val === "none" || FONT_VARIANT_LIGATURES_KEYWORDS.has(val)) buckets["font-variant-ligatures"].push(token);
    else if (FONT_VARIANT_CAPS_KEYWORDS.has(val)) buckets["font-variant-caps"].push(token);
    else if (val === "historical-forms") buckets["font-variant-alternates"].push(token);
    else if (FONT_VARIANT_NUMERIC_KEYWORDS.has(val)) buckets["font-variant-numeric"].push(token);
    else if (FONT_VARIANT_EAST_ASIAN_KEYWORDS.has(val)) buckets["font-variant-east-asian"].push(token);
    else if (FONT_VARIANT_POSITION_KEYWORDS.has(val)) buckets["font-variant-position"].push(token);
    else if (FONT_VARIANT_EMOJI_KEYWORDS.has(val)) buckets["font-variant-emoji"].push(token);
    else return null;
  } else if (token.type === "function" && FONT_VARIANT_ALTERNATES_FUNCTIONS.has(getFunctionName(token))) buckets["font-variant-alternates"].push(token);
  else return null;
  const norm = [
    {
      type: "ident",
      value: "normal"
    }
  ];
  const res = {};
  for (const lh of FONT_VARIANT_LONGHANDS) res[lh] = buckets[lh].length > 0 ? joinWithWhitespace(buckets[lh]) : norm;
  return res;
}
function contractFontVariant(values) {
  for (const lh of FONT_VARIANT_LONGHANDS) if (!values[lh]) return null;
  const allVals = FONT_VARIANT_LONGHANDS.map((lh) => serialize(values[lh]).trim());
  const wide = checkUniformCssWide(allVals);
  if (wide !== void 0) return wide;
  if (allVals.every((v) => v.toLowerCase() === "normal")) return "normal";
  if (allVals[0].toLowerCase() === "none") return allVals.slice(1).every((v) => v.toLowerCase() === "normal") ? "none" : null;
  const nonNormal = allVals.filter((v) => v.toLowerCase() !== "normal");
  return nonNormal.length === 0 ? "normal" : nonNormal.join(" ");
}
var FONT_LONGHANDS = [
  "font-style",
  "font-variant-caps",
  "font-variant-ligatures",
  "font-variant-alternates",
  "font-variant-numeric",
  "font-variant-east-asian",
  "font-variant-position",
  "font-variant-emoji",
  "font-weight",
  "font-stretch",
  "font-size",
  "line-height",
  "font-family"
];
function expandFont(values) {
  const filtered = filterSignificantTokens(values);
  if (filtered.length === 0) return null;
  if (filtered.length === 1 && filtered[0].type === "ident" && SYSTEM_FONT_KEYWORDS.has(filtered[0].value.toLowerCase())) return expandUniformLonghands(FONT_LONGHANDS, [
    filtered[0]
  ]);
  const norm = [
    {
      type: "ident",
      value: "normal"
    }
  ];
  let styleVal = norm;
  let capsVal = norm;
  let weightVal = norm;
  let stretchVal = norm;
  let lineHeightVal = norm;
  let i = 0;
  while (i < filtered.length) {
    const token = filtered[i];
    if (token.type === "ident") {
      const v = token.value.toLowerCase();
      if (v === "italic" || v === "oblique") {
        styleVal = [
          token
        ];
        i++;
        continue;
      }
      if (v === "small-caps") {
        capsVal = [
          token
        ];
        i++;
        continue;
      }
      if (v === "bold" || v === "bolder" || v === "lighter") {
        weightVal = [
          token
        ];
        i++;
        continue;
      }
      if (FONT_STRETCH_KEYWORDS.has(v)) {
        stretchVal = [
          token
        ];
        i++;
        continue;
      }
      if (v === "normal") {
        i++;
        continue;
      }
    } else if (token.type === "number" && typeof token.value === "number" && token.value >= 1 && token.value <= 1e3) {
      weightVal = [
        token
      ];
      i++;
      continue;
    }
    break;
  }
  if (i >= filtered.length) return null;
  const sizeToken = filtered[i];
  if (!(sizeToken.type === "dimension" || sizeToken.type === "percentage" || sizeToken.type === "number" && sizeToken.value === 0 || sizeToken.type === "ident" && FONT_SIZE_KEYWORDS.has(sizeToken.value.toLowerCase()) || sizeToken.type === "function" && MATH_FUNCTIONS.has(getFunctionName(sizeToken)))) return null;
  const sizeVal = [
    sizeToken
  ];
  i++;
  if (i < filtered.length && filtered[i].type === "delim" && filtered[i].value === "/") {
    i++;
    if (i >= filtered.length) return null;
    const lhToken = filtered[i];
    if (!(lhToken.type === "number" || lhToken.type === "dimension" || lhToken.type === "percentage" || lhToken.type === "ident" && lhToken.value.toLowerCase() === "normal" || lhToken.type === "function" && MATH_FUNCTIONS.has(getFunctionName(lhToken)))) return null;
    lineHeightVal = [
      lhToken
    ];
    i++;
  }
  if (i >= filtered.length) return null;
  const lastConsumed = lineHeightVal !== norm ? lineHeightVal[0] : sizeToken;
  const lastIdx = values.indexOf(lastConsumed);
  let familyVal;
  if (lastIdx !== -1) {
    familyVal = values.slice(lastIdx + 1).filter((t) => t.type !== "EOF");
    while (familyVal.length > 0 && (familyVal[0].type === "whitespace" || familyVal[0].type === "comment")) familyVal.shift();
  } else familyVal = filtered.slice(i);
  const res = expandUniformLonghands(FONT_LONGHANDS, norm);
  res["font-style"] = styleVal;
  res["font-variant-caps"] = capsVal;
  res["font-weight"] = weightVal;
  res["font-stretch"] = stretchVal;
  res["font-size"] = sizeVal;
  res["line-height"] = lineHeightVal;
  res["font-family"] = familyVal;
  return res;
}
var FONT_PRIMARY_LONGHANDS = [
  "font-style",
  "font-variant-caps",
  "font-weight",
  "font-stretch",
  "font-size",
  "line-height",
  "font-family"
];
var FONT_OTHER_VARIANTS = [
  "font-variant-ligatures",
  "font-variant-alternates",
  "font-variant-numeric",
  "font-variant-east-asian",
  "font-variant-position",
  "font-variant-emoji"
];
function contractFont(values) {
  for (const lh of FONT_PRIMARY_LONGHANDS) if (!values[lh]) return null;
  for (const lh of FONT_OTHER_VARIANTS) if (values[lh] && serialize(values[lh]).trim().toLowerCase() !== "normal") return null;
  const sStyle = serialize(values["font-style"]).trim();
  const sCaps = serialize(values["font-variant-caps"]).trim();
  const sWeight = serialize(values["font-weight"]).trim();
  const sStretch = serialize(values["font-stretch"]).trim();
  const sSize = serialize(values["font-size"]).trim();
  const sLineHeight = serialize(values["line-height"]).trim();
  const sFamily = serialize(values["font-family"], false, "font-family").trim();
  const wide = checkUniformCssWide([
    sStyle,
    sCaps,
    sWeight,
    sStretch,
    sSize,
    sLineHeight,
    sFamily
  ]);
  if (wide !== void 0) return wide;
  if (!sSize || !sFamily) return null;
  const parts = [];
  if (sStyle.toLowerCase() !== "normal") parts.push(sStyle);
  if (sCaps.toLowerCase() !== "normal") parts.push(sCaps);
  if (sWeight.toLowerCase() !== "normal" && sWeight !== "400") parts.push(sWeight);
  if (sStretch.toLowerCase() !== "normal") parts.push(sStretch);
  parts.push(sLineHeight.toLowerCase() !== "normal" ? `${sSize} / ${sLineHeight}` : sSize);
  parts.push(sFamily);
  return parts.join(" ");
}
var LIST_STYLE_LONGHANDS = [
  "list-style-type",
  "list-style-position",
  "list-style-image"
];
function expandListStyle(values) {
  const filtered = filterSignificantTokens(values);
  if (filtered.length === 0 || filtered.length > 3) return null;
  const wide = tryExpandCssWide(filtered, LIST_STYLE_LONGHANDS);
  if (wide) return wide;
  let typeVal = [
    {
      type: "ident",
      value: "disc"
    }
  ];
  let posVal = [
    {
      type: "ident",
      value: "outside"
    }
  ];
  let imgVal = [
    {
      type: "ident",
      value: "none"
    }
  ];
  let hasType = false;
  let hasPos = false;
  let hasImg = false;
  for (const token of filtered) if (token.type === "ident") {
    const v = token.value.toLowerCase();
    if ((v === "inside" || v === "outside") && !hasPos) {
      posVal = [
        token
      ];
      hasPos = true;
    } else if (v === "none") {
      if (!hasImg && !hasType) {
        imgVal = [
          token
        ];
        typeVal = [
          token
        ];
        hasImg = true;
        hasType = true;
      } else if (!hasImg) {
        imgVal = [
          token
        ];
        hasImg = true;
      } else if (!hasType) {
        typeVal = [
          token
        ];
        hasType = true;
      }
    } else if (!hasType) {
      typeVal = [
        token
      ];
      hasType = true;
    } else return null;
  } else if ((token.type === "url" || token.type === "function" && IMAGE_FUNCTIONS.has(getFunctionName(token))) && !hasImg) {
    imgVal = [
      token
    ];
    hasImg = true;
  } else return null;
  return {
    "list-style-type": typeVal,
    "list-style-position": posVal,
    "list-style-image": imgVal
  };
}
function contractListStyle(values) {
  const t = values["list-style-type"];
  const p = values["list-style-position"];
  const i = values["list-style-image"];
  if (!t || !p || !i) return null;
  const st = serialize(t).trim();
  const sp = serialize(p).trim();
  const si = serialize(i).trim();
  const wide = checkUniformCssWide([
    st,
    sp,
    si
  ]);
  if (wide !== void 0) return wide;
  const parts = [];
  if (sp.toLowerCase() !== "outside") parts.push(sp);
  if (si.toLowerCase() !== "none") parts.push(si);
  if (st.toLowerCase() !== "disc") parts.push(st);
  return parts.length === 0 ? "disc" : parts.join(" ");
}
var FLEX_LONGHANDS = [
  "flex-grow",
  "flex-shrink",
  "flex-basis"
];
function expandFlex(values) {
  const filtered = filterSignificantTokens(values);
  if (filtered.length === 0 || filtered.length > 3) return null;
  const wide = tryExpandCssWide(filtered, FLEX_LONGHANDS);
  if (wide) return wide;
  if (filtered.length === 1 && filtered[0].type === "ident") {
    const v = filtered[0].value.toLowerCase();
    if (v === "none") return {
      "flex-grow": [
        {
          type: "number",
          value: 0,
          sign: null,
          numberType: "integer"
        }
      ],
      "flex-shrink": [
        {
          type: "number",
          value: 0,
          sign: null,
          numberType: "integer"
        }
      ],
      "flex-basis": [
        {
          type: "ident",
          value: "auto"
        }
      ]
    };
    if (v === "auto") return {
      "flex-grow": [
        {
          type: "number",
          value: 1,
          sign: null,
          numberType: "integer"
        }
      ],
      "flex-shrink": [
        {
          type: "number",
          value: 1,
          sign: null,
          numberType: "integer"
        }
      ],
      "flex-basis": [
        {
          type: "ident",
          value: "auto"
        }
      ]
    };
  }
  let grow = null;
  let shrink = null;
  let basis = null;
  for (const token of filtered) if (token.type === "number") {
    if (grow === null) grow = [
      token
    ];
    else if (shrink === null) shrink = [
      token
    ];
    else return null;
  } else if (isValidLengthOrPercentage(token) || token.type === "ident" && FLEX_BASIS_KEYWORDS.has(token.value.toLowerCase())) {
    if (basis === null) basis = [
      token
    ];
    else return null;
  } else return null;
  if (grow === null && basis === null) return null;
  const one2 = [
    {
      type: "number",
      value: 1,
      sign: null,
      numberType: "integer"
    }
  ];
  return {
    "flex-grow": grow ?? one2,
    "flex-shrink": shrink ?? one2,
    "flex-basis": basis ?? (grow !== null ? [
      {
        type: "dimension",
        value: 0,
        unit: "px",
        sign: null,
        numberType: "integer"
      }
    ] : [
      {
        type: "ident",
        value: "auto"
      }
    ])
  };
}
function contractFlex(values) {
  const g = values["flex-grow"];
  const s = values["flex-shrink"];
  const b = values["flex-basis"];
  if (!g || !s || !b) return null;
  const sg = serialize(g).trim();
  const ss = serialize(s).trim();
  const sb = serialize(b).trim();
  const wide = checkUniformCssWide([
    sg,
    ss,
    sb
  ]);
  if (wide !== void 0) return wide;
  if (sg.includes("var(") || ss.includes("var(") || sb.includes("var(")) return sg === ss && sg === sb ? sg : null;
  if (sb.toLowerCase() === "auto") {
    if (sg === "0" && ss === "1") return "initial";
    if (sg === "1" && ss === "1") return "auto";
    if (sg === "0" && ss === "0") return "none";
  }
  if ((sb === "0px" || sb === "0%" || sb === "0") && ss === "1") return `${sg} 1 0px`;
  return `${sg} ${ss} ${sb}`;
}
function contractOverflow(values) {
  const x = values["overflow-x"];
  const y = values["overflow-y"];
  if (!x || !y) return null;
  const sx = serialize(x).trim();
  const sy = serialize(y).trim();
  const wide = checkUniformCssWide([
    sx,
    sy
  ]);
  if (wide !== void 0) return wide;
  if (sx.includes("var(") || sy.includes("var(")) return sx === sy ? sx : null;
  return sx === sy ? sx : `${sx} ${sy}`;
}
var LINE_CLAMP_LONGHANDS = [
  "max-lines",
  "block-ellipsis",
  "continue"
];
function expandLineClamp(values) {
  const filtered = filterSignificantTokens(values);
  if (filtered.length === 0) return null;
  const wide = tryExpandCssWide(filtered, LINE_CLAMP_LONGHANDS);
  if (wide) return wide;
  const autoToken = [
    {
      type: "ident",
      value: "auto"
    }
  ];
  if (filtered.length === 1 && filtered[0].type === "ident" && filtered[0].value.toLowerCase() === "none") return {
    "max-lines": [
      {
        type: "ident",
        value: "none"
      }
    ],
    "block-ellipsis": autoToken,
    "continue": autoToken
  };
  return {
    "max-lines": filtered,
    "block-ellipsis": autoToken,
    "continue": autoToken
  };
}
function contractLineClamp(values) {
  const lines = values["max-lines"];
  if (!lines) return null;
  const sLines = serialize(lines).trim();
  return sLines.toLowerCase() === "none" ? "none" : sLines;
}
var BORDER_RADIUS_PHYSICAL = [
  "border-top-left-radius",
  "border-top-right-radius",
  "border-bottom-right-radius",
  "border-bottom-left-radius"
];
function expandBorderRadius(values) {
  const filtered = filterSignificantTokens(values);
  if (filtered.length === 0) return null;
  if (filtered[0].type === "ident" && filtered[0].value.toLowerCase() === "logical") return null;
  const slashIndex = filtered.findIndex((v) => v.type === "delim" && v.value === "/");
  let hValues;
  let vValues;
  if (slashIndex !== -1) {
    hValues = filtered.slice(0, slashIndex);
    vValues = filtered.slice(slashIndex + 1);
    if (hValues.length === 0 || hValues.length > 4 || vValues.length === 0 || vValues.length > 4) return null;
    if (vValues.some((v) => v.type === "delim" && v.value === "/")) return null;
  } else {
    if (filtered.length > 4) return null;
    hValues = filtered;
    vValues = filtered;
  }
  const hExpanded = expandFourSides(hValues);
  const vExpanded = expandFourSides(vValues);
  const result = {};
  for (let i = 0; i < 4; i++) {
    const h = hExpanded[i];
    const v = vExpanded[i];
    result[BORDER_RADIUS_PHYSICAL[i]] = serialize(h) === serialize(v) ? h : [
      ...h,
      {
        type: "whitespace",
        value: " "
      },
      ...v
    ];
  }
  return result;
}
function contractBorderRadius(values) {
  if (!BORDER_RADIUS_PHYSICAL.every((prop2) => values[prop2] !== void 0)) return null;
  const longhands = BORDER_RADIUS_PHYSICAL.map((prop2) => values[prop2]);
  const wide = checkUniformCssWide(longhands.map((lh) => serialize(lh).trim()));
  if (wide !== void 0) return wide;
  const parsed = longhands.map((lh) => {
    const filtered = filterSignificantTokens(lh);
    return {
      h: serialize([
        filtered[0]
      ]).trim(),
      v: serialize([
        filtered.length > 1 ? filtered[1] : filtered[0]
      ]).trim()
    };
  });
  const hStr = formatFourSides(parsed[0].h, parsed[1].h, parsed[2].h, parsed[3].h);
  const vStr = formatFourSides(parsed[0].v, parsed[1].v, parsed[2].v, parsed[3].v);
  return hStr === vStr ? hStr : `${hStr} / ${vStr}`;
}
var logicalLonghands = [];
var physicalLonghands = [];
for (const prop2 of SUPPORTED_PROPERTIES) if (prop2 !== "all" && prop2 !== "direction" && prop2 !== "unicode-bidi" && !prop2.startsWith("--") && !(prop2 in SHORTHANDS_DATA)) {
  if (prop2 in LOGICAL_MAPPING) logicalLonghands.push(prop2);
  else physicalLonghands.push(prop2);
}
var ALL_SHORTHAND_LONGHANDS = Object.freeze([
  ...logicalLonghands,
  ...physicalLonghands
]);
function isCSSWideKeywordOrVar(tokens) {
  const nonWs = filterSignificantTokens(tokens);
  if (nonWs.length === 1 && nonWs[0].type === "ident" && CSS_WIDE_KEYWORDS$2.has(nonWs[0].value.toLowerCase())) return true;
  return nonWs.some((t) => t.type === "function" && getFunctionName(t) === "var");
}
function expandAll(value) {
  if (!value || value.length === 0 || !isCSSWideKeywordOrVar(value)) return null;
  return expandUniformLonghands(ALL_SHORTHAND_LONGHANDS, value);
}
function contractAll(longhands) {
  let firstVal = null;
  for (const lh of ALL_SHORTHAND_LONGHANDS) {
    const valTokens = longhands[lh];
    if (!valTokens || valTokens.length === 0) return null;
    const serialized = serialize(valTokens).trim();
    if (firstVal === null) firstVal = serialized;
    else if (serialized !== firstVal) return null;
  }
  if (!firstVal) return null;
  const lower = firstVal.toLowerCase();
  return CSS_WIDE_KEYWORDS$2.has(lower) || lower.startsWith("var(") ? firstVal : null;
}
function createBoxShorthand(name, physical, logical) {
  return {
    longhands: SHORTHANDS_DATA[name],
    logicalLonghands: logical,
    expand: expandBox(physical, logical),
    contract: contractBox(physical, logical)
  };
}
function createTwoValueShorthand(name, physicalLonghands2) {
  const longhands = SHORTHANDS_DATA[name];
  return {
    longhands,
    ...physicalLonghands2 ? {
      physicalLonghands: physicalLonghands2
    } : {},
    expand: expandTwoValue(longhands),
    contract: contractTwoValue(longhands)
  };
}
function createBorderSideShorthand(prefix, longhands, physicalLonghands2) {
  return {
    longhands,
    ...physicalLonghands2 ? {
      physicalLonghands: physicalLonghands2
    } : {},
    expand: expandBorderSide(prefix),
    contract: contractBorderSide(prefix)
  };
}
function createBorderAxisShorthand(name, startProp, endProp, physicalLonghands2, logicalLonghands2) {
  return {
    longhands: SHORTHANDS_DATA[name],
    physicalLonghands: physicalLonghands2,
    logicalLonghands: logicalLonghands2,
    expand: (values) => {
      if (filterSignificantTokens(values).length === 0) return null;
      return {
        [startProp]: values,
        [endProp]: values
      };
    },
    contract: (values) => {
      const sVal = values[startProp];
      const eVal = values[endProp];
      const start = sVal ? serialize(sVal).trim() : contractBorderSide(startProp)(values);
      const end = eVal ? serialize(eVal).trim() : contractBorderSide(endProp)(values);
      return start && end && start === end ? start : null;
    }
  };
}
var SHORTHANDS = {
  "border-block": createBorderAxisShorthand("border-block", "border-block-start", "border-block-end", [
    "border-top-width",
    "border-top-style",
    "border-top-color",
    "border-bottom-width",
    "border-bottom-style",
    "border-bottom-color"
  ], [
    "border-block-start-width",
    "border-block-start-style",
    "border-block-start-color",
    "border-block-end-width",
    "border-block-end-style",
    "border-block-end-color"
  ]),
  "border-block-color": createTwoValueShorthand("border-block-color", [
    "border-top-color",
    "border-bottom-color"
  ]),
  "border-block-end": createBorderSideShorthand("border-block-end", SHORTHANDS_DATA["border-block-end"], [
    "border-bottom-width",
    "border-bottom-style",
    "border-bottom-color"
  ]),
  "border-block-start": createBorderSideShorthand("border-block-start", SHORTHANDS_DATA["border-block-start"], [
    "border-top-width",
    "border-top-style",
    "border-top-color"
  ]),
  "border-block-style": createTwoValueShorthand("border-block-style", [
    "border-top-style",
    "border-bottom-style"
  ]),
  "border-block-width": createTwoValueShorthand("border-block-width", [
    "border-top-width",
    "border-bottom-width"
  ]),
  "border": {
    longhands: BORDER_ALL_LONGHANDS,
    expand: expandBorder,
    contract: contractBorder
  },
  "border-top": createBorderSideShorthand("border-top", [
    "border-top-width",
    "border-top-style",
    "border-top-color"
  ]),
  "border-right": createBorderSideShorthand("border-right", [
    "border-right-width",
    "border-right-style",
    "border-right-color"
  ]),
  "border-bottom": createBorderSideShorthand("border-bottom", [
    "border-bottom-width",
    "border-bottom-style",
    "border-bottom-color"
  ]),
  "border-left": createBorderSideShorthand("border-left", [
    "border-left-width",
    "border-left-style",
    "border-left-color"
  ]),
  "border-image": {
    longhands: BORDER_IMAGE_LONGHANDS,
    expand: expandBorderImage,
    contract: contractBorderImage
  },
  "outline": {
    longhands: [
      "outline-color",
      "outline-style",
      "outline-width"
    ],
    expand: expandOutline,
    contract: contractOutline
  },
  "font-variant": {
    longhands: FONT_VARIANT_LONGHANDS,
    expand: expandFontVariant,
    contract: contractFontVariant
  },
  "font": {
    longhands: FONT_LONGHANDS,
    expand: expandFont,
    contract: contractFont
  },
  "list-style": {
    longhands: LIST_STYLE_LONGHANDS,
    expand: expandListStyle,
    contract: contractListStyle
  },
  "overflow": {
    longhands: SHORTHANDS_DATA["overflow"],
    expand: expandTwoValue(SHORTHANDS_DATA["overflow"]),
    contract: contractOverflow
  },
  "flex": {
    longhands: FLEX_LONGHANDS,
    expand: expandFlex,
    contract: contractFlex
  },
  "-webkit-flex": {
    longhands: FLEX_LONGHANDS,
    expand: expandFlex,
    contract: contractFlex
  },
  "line-clamp": {
    longhands: LINE_CLAMP_LONGHANDS,
    expand: expandLineClamp,
    contract: contractLineClamp
  },
  "-webkit-line-clamp": {
    longhands: LINE_CLAMP_LONGHANDS,
    expand: expandLineClamp,
    contract: contractLineClamp
  },
  "border-color": createBoxShorthand("border-color", [
    "border-top-color",
    "border-right-color",
    "border-bottom-color",
    "border-left-color"
  ], [
    "border-block-start-color",
    "border-inline-start-color",
    "border-block-end-color",
    "border-inline-end-color"
  ]),
  "border-inline": createBorderAxisShorthand("border-inline", "border-inline-start", "border-inline-end", [
    "border-left-width",
    "border-left-style",
    "border-left-color",
    "border-right-width",
    "border-right-style",
    "border-right-color"
  ], [
    "border-inline-start-width",
    "border-inline-start-style",
    "border-inline-start-color",
    "border-inline-end-width",
    "border-inline-end-style",
    "border-inline-end-color"
  ]),
  "border-inline-color": createTwoValueShorthand("border-inline-color", [
    "border-left-color",
    "border-right-color"
  ]),
  "border-inline-end": createBorderSideShorthand("border-inline-end", SHORTHANDS_DATA["border-inline-end"], [
    "border-right-width",
    "border-right-style",
    "border-right-color"
  ]),
  "border-inline-start": createBorderSideShorthand("border-inline-start", SHORTHANDS_DATA["border-inline-start"], [
    "border-left-width",
    "border-left-style",
    "border-left-color"
  ]),
  "border-inline-style": createTwoValueShorthand("border-inline-style", [
    "border-left-style",
    "border-right-style"
  ]),
  "border-inline-width": createTwoValueShorthand("border-inline-width", [
    "border-left-width",
    "border-right-width"
  ]),
  "border-radius": {
    longhands: SHORTHANDS_DATA["border-radius"],
    logicalLonghands: [
      "border-start-start-radius",
      "border-start-end-radius",
      "border-end-end-radius",
      "border-end-start-radius"
    ],
    expand: expandBorderRadius,
    contract: contractBorderRadius
  },
  "border-style": createBoxShorthand("border-style", [
    "border-top-style",
    "border-right-style",
    "border-bottom-style",
    "border-left-style"
  ], [
    "border-block-start-style",
    "border-inline-start-style",
    "border-block-end-style",
    "border-inline-end-style"
  ]),
  "border-width": createBoxShorthand("border-width", [
    "border-top-width",
    "border-right-width",
    "border-bottom-width",
    "border-left-width"
  ], [
    "border-block-start-width",
    "border-inline-start-width",
    "border-block-end-width",
    "border-inline-end-width"
  ]),
  "inset": createBoxShorthand("inset", [
    "top",
    "right",
    "bottom",
    "left"
  ], [
    "inset-block-start",
    "inset-inline-start",
    "inset-block-end",
    "inset-inline-end"
  ]),
  "inset-block": createTwoValueShorthand("inset-block", [
    "top",
    "bottom"
  ]),
  "inset-inline": createTwoValueShorthand("inset-inline", [
    "left",
    "right"
  ]),
  "margin": createBoxShorthand("margin", [
    "margin-top",
    "margin-right",
    "margin-bottom",
    "margin-left"
  ], [
    "margin-block-start",
    "margin-inline-start",
    "margin-block-end",
    "margin-inline-end"
  ]),
  "margin-block": createTwoValueShorthand("margin-block", [
    "margin-top",
    "margin-bottom"
  ]),
  "margin-inline": createTwoValueShorthand("margin-inline", [
    "margin-left",
    "margin-right"
  ]),
  "padding": createBoxShorthand("padding", [
    "padding-top",
    "padding-right",
    "padding-bottom",
    "padding-left"
  ], [
    "padding-block-start",
    "padding-inline-start",
    "padding-block-end",
    "padding-inline-end"
  ]),
  "padding-block": createTwoValueShorthand("padding-block", [
    "padding-top",
    "padding-bottom"
  ]),
  "padding-inline": createTwoValueShorthand("padding-inline", [
    "padding-left",
    "padding-right"
  ]),
  "scroll-margin": createBoxShorthand("scroll-margin", [
    "scroll-margin-top",
    "scroll-margin-right",
    "scroll-margin-bottom",
    "scroll-margin-left"
  ], [
    "scroll-margin-block-start",
    "scroll-margin-inline-start",
    "scroll-margin-block-end",
    "scroll-margin-inline-end"
  ]),
  "scroll-padding": createBoxShorthand("scroll-padding", [
    "scroll-padding-top",
    "scroll-padding-right",
    "scroll-padding-bottom",
    "scroll-padding-left"
  ], [
    "scroll-padding-block-start",
    "scroll-padding-inline-start",
    "scroll-padding-block-end",
    "scroll-padding-inline-end"
  ]),
  "background": {
    longhands: SHORTHANDS_DATA["background"],
    expand: expandBackground,
    contract: contractBackground
  },
  "all": {
    longhands: ALL_SHORTHAND_LONGHANDS,
    expand: expandAll,
    contract: contractAll
  }
};
function getShorthandAllLonghands(shorthand) {
  if (shorthand.allLonghands) return shorthand.allLonghands;
  if (!shorthand.logicalLonghands && !shorthand.physicalLonghands) return shorthand.longhands;
  const combined = Object.freeze([
    ...shorthand.longhands,
    ...shorthand.logicalLonghands || [],
    ...shorthand.physicalLonghands || []
  ]);
  shorthand.allLonghands = combined;
  return combined;
}
var LONGHAND_TO_SHORTHAND = {};
for (const [shorthand, def] of Object.entries(SHORTHANDS)) {
  def.allLonghands = Object.freeze([
    ...def.longhands,
    ...def.logicalLonghands || [],
    ...def.physicalLonghands || []
  ]);
  if (shorthand === "all") continue;
  for (const longhand of def.longhands) {
    if (!LONGHAND_TO_SHORTHAND[longhand]) LONGHAND_TO_SHORTHAND[longhand] = [];
    LONGHAND_TO_SHORTHAND[longhand].push(shorthand);
  }
  if (def.logicalLonghands) for (const longhand of def.logicalLonghands) {
    if (!LONGHAND_TO_SHORTHAND[longhand]) LONGHAND_TO_SHORTHAND[longhand] = [];
    LONGHAND_TO_SHORTHAND[longhand].push(shorthand);
  }
  if (def.physicalLonghands) for (const longhand of def.physicalLonghands) {
    if (!LONGHAND_TO_SHORTHAND[longhand]) LONGHAND_TO_SHORTHAND[longhand] = [];
    if (!LONGHAND_TO_SHORTHAND[longhand].includes(shorthand)) LONGHAND_TO_SHORTHAND[longhand].push(shorthand);
  }
}
var formatter = new Intl.NumberFormat("en-US", {
  useGrouping: false,
  minimumFractionDigits: 0,
  maximumFractionDigits: 6
});
function formatNumber(val) {
  if (val === 0) return "0";
  if (!Number.isFinite(val)) {
    if (val === Infinity) return "infinity";
    if (val === -Infinity) return "-infinity";
    return "nan";
  }
  const formatted = formatter.format(val);
  return formatted === "-0" ? "0" : formatted;
}
var PSEUDO_CLASSES = /* @__PURE__ */ new Set("active,active-view-transition,active-view-transition-type,after,animated-image,any-link,autofill,before,blank,buffering,checked,current,default,defined,dir,disabled,empty,enabled,first,first-child,first-letter,first-line,first-of-page,first-of-type,focus,focus-visible,focus-within,fullscreen,future,has,has-slotted,heading,high-value,host,host-context,hover,in-range,indeterminate,interest-source,interest-target,invalid,is,lang,last-child,last-of-page,last-of-type,left,link,link-to,local-link,low-value,matches,modal,muted,navigation-source,not,nth,nth-child,nth-col,nth-last-child,nth-last-col,nth-last-of-type,nth-of-page,nth-of-type,only-child,only-of-type,open,optimal-value,optional,out-of-range,past,paused,picture-in-picture,placeholder-shown,playing,popover-open,read-only,read-write,required,right,root,scope,seeking,snapped,snapped-block,snapped-inline,snapped-x,snapped-y,stalled,start-of-page,state,target,target-after,target-before,target-current,target-within,unchecked,user-invalid,user-valid,valid,visited,volume-locked,where,xr-overlay".split(","));
var PSEUDO_ELEMENTS = /* @__PURE__ */ new Set("-moz-progress-bar,-moz-range-progress,-moz-range-thumb,-moz-range-track,-ms-browse,-ms-check,-ms-clear,-ms-expand,-ms-fill,-ms-fill-lower,-ms-fill-upper,-ms-reveal,-ms-thumb,-ms-ticks-after,-ms-ticks-before,-ms-tooltip,-ms-track,-ms-value,-webkit-progress-bar,-webkit-progress-inner-value,-webkit-progress-value,-webkit-slider-runnable-track,-webkit-slider-thumb,after,backdrop,before,checkmark,clear-icon,color-swatch,column,cue,cue-region,details-content,field-component,field-content,field-separator,file-selector-button,first-letter,first-line,grammar-error,highlight,interest-button,marker,nth-fragment,part,picker,picker-icon,placeholder,reveal-icon,scroll-button,scroll-marker,scroll-marker-group,search-text,selection,slider-fill,slider-thumb,slider-track,slotted,spelling-error,step-control,step-down,step-up,target-text,view-transition,view-transition-group,view-transition-group-children,view-transition-image-pair,view-transition-new,view-transition-old".split(","));
function isIdentToken(val) {
  return val !== void 0 && val.type === "ident";
}
function isDelimToken(val, char) {
  return val !== void 0 && val.type === "delim" && (char === void 0 || val.value === char);
}
function isHashToken(val) {
  return val !== void 0 && val.type === "hash";
}
function isStringToken(val) {
  return val !== void 0 && (val.type === "string" || val.type === "bad-string");
}
function isNumberToken(val) {
  return val !== void 0 && val.type === "number";
}
function isDimensionToken(val) {
  return val !== void 0 && val.type === "dimension";
}
function isSimpleBlock(val, associatedType) {
  return val !== void 0 && val.type === "simple-block" && (associatedType === void 0 || val.associatedToken.type === associatedType);
}
function isCSSFunction(val, name) {
  return val !== void 0 && val.type === "function" && name === void 0;
}
var ComponentValueCursor = class {
  values;
  _i = 0;
  constructor(values) {
    this.values = values;
  }
  get hasNext() {
    return this._i < this.values.length;
  }
  get i() {
    return this._i;
  }
  set i(pos) {
    this._i = pos;
  }
  get length() {
    return this.values.length;
  }
  get next() {
    return this.values[this._i];
  }
  peek(offset = 1) {
    return this.values[this._i + offset];
  }
  consume() {
    return this.values[this._i++] || {
      type: "EOF"
    };
  }
  skipWhitespace() {
    while (this._i < this.values.length && this.values[this._i].type === "whitespace") this._i++;
  }
  skipToNextComma() {
    const commaOffset = this.values.slice(this._i).findIndex((v) => v.type === "comma");
    this._i = commaOffset === -1 ? this.values.length : this._i + commaOffset;
  }
  slice(start, end) {
    return this.values.slice(start, end ?? this._i);
  }
};
var LEGACY_PSEUDO_CLASS_ALIASES = {
  "-webkit-autofill": "autofill"
};
var SelectorParser = class SelectorParser2 {
  static PSEUDO_CLASSES = PSEUDO_CLASSES;
  static PSEUDO_ELEMENTS = PSEUDO_ELEMENTS;
  cursor;
  allowRelative;
  forgiving;
  insideHas;
  forbidPseudo;
  declaredNamespaces;
  strictSupports;
  allowVendorPseudos;
  allowUnknownPseudos;
  constructor(values, options = {}) {
    this.cursor = new ComponentValueCursor(values);
    this.allowRelative = options.allowRelative ?? false;
    this.forgiving = options.forgiving ?? false;
    this.insideHas = options.insideHas ?? false;
    this.forbidPseudo = options.forbidPseudo ?? false;
    this.declaredNamespaces = options.declaredNamespaces;
    this.strictSupports = options.strictSupports ?? false;
    this.allowVendorPseudos = options.allowVendorPseudos ?? false;
    this.allowUnknownPseudos = options.allowUnknownPseudos ?? false;
  }
  hasAmpersand(values) {
    return values.some((val) => {
      if (isDelimToken(val, "&")) return true;
      if (isSimpleBlock(val)) return this.hasAmpersand(val.value);
      if (isCSSFunction(val)) return this.hasAmpersand(val.value);
      return false;
    });
  }
  /**
  * Parses component values into a SelectorList.
  *
  * selectors-4 #grouping (<selector-list>)
  * selectors-4 #grammar (<complex-selector-list>)
  * selectors-4 #forgiving-selector (parsing forgiving selector list)
  * selectors-4 #parse-selector
  */
  parse() {
    const selectors = [];
    while (this.cursor.hasNext) {
      this.cursor.skipWhitespace();
      if (!this.cursor.hasNext || this.cursor.next?.type === "EOF") break;
      const start = this.cursor.i;
      try {
        const selector = this.consumeComplexSelector();
        this.cursor.skipWhitespace();
        const next = this.cursor.next;
        if (!next || next.type === "comma") selectors.push(selector);
        else throw new DOMException("Unexpected token in selector", "SyntaxError");
      } catch (e) {
        if (this.forgiving) {
          this.cursor.skipToNextComma();
          const rawSlice = this.cursor.slice(start, this.cursor.i);
          let trimmedStart = 0;
          while (trimmedStart < rawSlice.length && rawSlice[trimmedStart].type === "whitespace") trimmedStart++;
          let trimmedEnd = rawSlice.length - 1;
          while (trimmedEnd >= trimmedStart && rawSlice[trimmedEnd].type === "whitespace") trimmedEnd--;
          const failedTokens = rawSlice.slice(trimmedStart, trimmedEnd + 1);
          if (failedTokens.length > 0) selectors.push({
            type: "invalid-selector",
            tokens: failedTokens
          });
        } else throw e;
      }
      if (this.cursor.next?.type === "comma") this.cursor.consume();
    }
    if (!this.forgiving && selectors.length === 0) throw new DOMException("Selector list cannot be empty", "SyntaxError");
    return {
      type: "selector-list",
      selectors
    };
  }
  /**
  * Validates namespace prefixes against declared namespaces.
  *
  * selectors-4 #namespaces
  * selectors-4 #parse-selector step 2
  */
  validateNamespace(namespace) {
    if (this.declaredNamespaces !== void 0 && namespace !== void 0 && namespace !== "*" && namespace !== "") {
      if (!this.declaredNamespaces.has(namespace)) throw new DOMException(`Undeclared namespace prefix: "${namespace}"`, "SyntaxError");
    }
  }
  /**
  * Consumes a complex selector.
  *
  * selectors-4 #structure (<complex-selector>)
  * selectors-4 #grammar
  */
  consumeComplexSelector() {
    const items = [];
    const start = this.cursor.i;
    let seenPseudoElement = false;
    while (this.cursor.hasNext) {
      this.cursor.skipWhitespace();
      if (!this.cursor.hasNext || this.cursor.next?.type === "comma") break;
      const combinator = this.tryConsumeCombinator();
      if (combinator) {
        if (items.length === 0 && !this.allowRelative) throw new DOMException("Relative selector not allowed in this context", "SyntaxError");
        if (seenPseudoElement) throw new DOMException("Pseudo-element must be at the end of the selector", "SyntaxError");
        if (items.length > 0 && items[items.length - 1].type === "combinator") throw new DOMException("Consecutive combinators are not allowed", "SyntaxError");
        items.push(combinator);
        continue;
      }
      const compound = this.consumeCompoundSelector();
      if (compound.selectors.length > 0) {
        if (seenPseudoElement) throw new DOMException("Pseudo-element must be at the end of the selector", "SyntaxError");
        const hasPseudo = compound.selectors.some((s) => s.type === "pseudo-element-selector");
        if (items.length > 0 && items[items.length - 1].type === "compound-selector") items.push({
          type: "combinator",
          value: " "
        });
        items.push(compound);
        if (hasPseudo) seenPseudoElement = true;
      } else break;
    }
    if (items.length > 0 && items[items.length - 1].type === "combinator") throw new DOMException("Trailing combinator is not allowed", "SyntaxError");
    if (items.length === 0) throw new DOMException("Complex selector cannot be empty", "SyntaxError");
    const end = this.cursor.i;
    return {
      type: "complex-selector",
      items,
      tokens: this.cursor.slice(start, end)
    };
  }
  /**
  * selectors-4 #combinators
  * selectors-5 #the-column-combinator (||)
  */
  tryConsumeCombinator() {
    const token = this.cursor.next;
    if (!token) return null;
    if (isDelimToken(token)) {
      const val = token.value;
      if (val === ">" || val === "+" || val === "~") {
        this.cursor.consume();
        return {
          type: "combinator",
          value: val
        };
      }
      if (val === "|" && isDelimToken(this.cursor.peek(1), "|")) {
        this.cursor.consume();
        this.cursor.consume();
        return {
          type: "combinator",
          value: "||"
        };
      }
    }
    return null;
  }
  isUserActionPseudoClass(name) {
    const lower = name.toLowerCase();
    return [
      "hover",
      "active",
      "focus",
      "focus-visible",
      "focus-within"
    ].includes(lower);
  }
  validateSimpleSelectorAfterPseudo(selector) {
    if (selector.type === "pseudo-class-selector") {
      const lowerName = selector.name.toLowerCase();
      if ([
        "not",
        "is",
        "where",
        "has"
      ].includes(lowerName)) return;
      else if (!this.isUserActionPseudoClass(selector.name)) throw new DOMException("Only user-action pseudo-classes are allowed after a pseudo-element", "SyntaxError");
    } else throw new DOMException("Only user-action pseudo-classes are allowed after a pseudo-element", "SyntaxError");
  }
  consumeCompoundSelector() {
    const selectors = [];
    let lastPseudoElement = null;
    while (this.cursor.hasNext) {
      const token = this.cursor.next;
      if (!token || token.type === "whitespace" || token.type === "comma") break;
      if (isDelimToken(token)) {
        const val = token.value;
        if (val === ">" || val === "+" || val === "~") break;
        if (val === "|") {
          if (lastPseudoElement) break;
          if (isDelimToken(this.cursor.peek(1), "|")) break;
          if (selectors.length > 0) throw new DOMException("Type selector must be first in compound selector", "SyntaxError");
          selectors.push(this.consumeTypeOrUniversalSelector());
          continue;
        }
        if (val === "*") {
          if (lastPseudoElement) break;
          if (selectors.length > 0) throw new DOMException("Universal selector must be first in compound selector", "SyntaxError");
          selectors.push(this.consumeTypeOrUniversalSelector());
          continue;
        }
        if (val === ".") {
          if (lastPseudoElement) break;
          selectors.push(this.consumeClassSelector());
          continue;
        }
        if (val === "&") {
          if (lastPseudoElement) break;
          this.cursor.consume();
          selectors.push({
            type: "nesting-selector"
          });
          continue;
        }
      }
      if (isHashToken(token)) {
        if (token.hashType !== "id") throw new DOMException("ID selector must be an identifier", "SyntaxError");
        if (lastPseudoElement) break;
        selectors.push({
          type: "id-selector",
          name: token.value
        });
        this.cursor.consume();
        continue;
      }
      if (isIdentToken(token)) {
        if (lastPseudoElement) break;
        if (selectors.length > 0) throw new DOMException("Type selector must be first in compound selector", "SyntaxError");
        selectors.push(this.consumeTypeOrUniversalSelector());
        continue;
      }
      if (isSimpleBlock(token, "[")) {
        if (lastPseudoElement) break;
        selectors.push(this.consumeAttributeSelector());
        continue;
      }
      if (token.type === "colon") {
        const selector = this.consumePseudoSelector();
        if (lastPseudoElement) {
          const isSlottedOrPart = [
            "slotted",
            "part"
          ].includes(lastPseudoElement.toLowerCase());
          if (selector.type === "pseudo-element-selector") {
            if (!isSlottedOrPart) throw new DOMException("Pseudo-elements cannot be nested", "SyntaxError");
          } else if (selector.type === "pseudo-class-selector") {
            if (!isSlottedOrPart) this.validateSimpleSelectorAfterPseudo(selector);
          } else throw new DOMException("Unexpected selector after pseudo-element", "SyntaxError");
        }
        if (selector.type === "pseudo-element-selector") lastPseudoElement = selector.name;
        selectors.push(selector);
        continue;
      }
      break;
    }
    return {
      type: "compound-selector",
      selectors
    };
  }
  consumeTypeOrUniversalSelector() {
    let namespace = void 0;
    const token = this.cursor.next;
    if (!token) throw new DOMException("Unexpected EOF in type selector", "SyntaxError");
    const isNextPipe = isDelimToken(this.cursor.peek(1), "|");
    const isNextNextPipe = isDelimToken(this.cursor.peek(2), "|");
    const isColumnCombinator = isNextPipe && isNextNextPipe;
    if (isIdentToken(token) && isNextPipe && !isColumnCombinator) {
      namespace = token.value;
      this.cursor.i += 2;
    } else if (isDelimToken(token, "*") && isNextPipe && !isColumnCombinator) {
      namespace = "*";
      this.cursor.i += 2;
    } else if (isDelimToken(token, "|") && !isNextPipe) {
      namespace = "";
      this.cursor.i += 1;
    }
    const next = this.cursor.consume();
    if (isDelimToken(next, "*")) {
      this.validateNamespace(namespace);
      return {
        type: "universal-selector",
        namespace
      };
    }
    if (!isIdentToken(next)) throw new DOMException("Expected identifier or * after namespace pipe", "SyntaxError");
    this.validateNamespace(namespace);
    return {
      type: "type-selector",
      name: next.value,
      namespace
    };
  }
  consumeClassSelector() {
    this.cursor.consume();
    const ident = this.cursor.consume();
    if (!isIdentToken(ident)) return {
      type: "class-selector",
      name: ""
    };
    return {
      type: "class-selector",
      name: ident.value
    };
  }
  consumeAttributeSelector() {
    const block2 = this.cursor.consume();
    if (!isSimpleBlock(block2, "[")) throw new DOMException("Expected attribute selector block", "SyntaxError");
    const subCursor = new ComponentValueCursor(block2.value);
    let name = "";
    let namespace = void 0;
    let operator = "";
    let value = "";
    let flags = "";
    subCursor.skipWhitespace();
    if (subCursor.hasNext) {
      const v1 = subCursor.next;
      const v2 = subCursor.peek(1);
      const v3 = subCursor.peek(2);
      const isPipeFollowedByEquals = isDelimToken(v2, "|") && isDelimToken(v3, "=");
      if (isIdentToken(v1) && isDelimToken(v2, "|") && !isPipeFollowedByEquals) {
        namespace = v1.value;
        subCursor.i += 2;
      } else if (isDelimToken(v1, "*") && isDelimToken(v2, "|") && !isPipeFollowedByEquals) {
        namespace = "*";
        subCursor.i += 2;
      } else if (isDelimToken(v1, "|") && !isDelimToken(v2, "=")) {
        namespace = "";
        subCursor.i += 1;
      }
    }
    const valName = subCursor.next;
    if (isIdentToken(valName)) {
      name = valName.value;
      subCursor.consume();
    }
    subCursor.skipWhitespace();
    const valOp = subCursor.next;
    if (isDelimToken(valOp)) {
      operator = valOp.value;
      subCursor.consume();
      const valEq = subCursor.next;
      if (isDelimToken(valEq, "=")) {
        operator += valEq.value;
        subCursor.consume();
      }
    }
    subCursor.skipWhitespace();
    const valVal = subCursor.next;
    if (isStringToken(valVal) || isIdentToken(valVal)) {
      value = valVal.value;
      subCursor.consume();
    }
    subCursor.skipWhitespace();
    const valFlag = subCursor.next;
    if (isIdentToken(valFlag)) {
      const flagValue = valFlag.value;
      const lowerFlag = flagValue.toLowerCase();
      if (lowerFlag !== "i" && lowerFlag !== "s") throw new DOMException(`Invalid attribute selector flag: ${flagValue}`, "SyntaxError");
      flags = flagValue;
      subCursor.consume();
    }
    subCursor.skipWhitespace();
    if (subCursor.hasNext) throw new DOMException("Unexpected content in attribute selector", "SyntaxError");
    if (!name) throw new DOMException("Expected attribute name in attribute selector", "SyntaxError");
    this.validateNamespace(namespace);
    return {
      type: "attribute-selector",
      name,
      namespace,
      operator,
      value,
      flags
    };
  }
  consumePseudoSelector() {
    this.cursor.consume();
    let isPseudoElement = false;
    if (this.cursor.next?.type === "colon") {
      this.cursor.consume();
      isPseudoElement = true;
    }
    const token = this.cursor.consume();
    if (!token) return {
      type: "pseudo-class-selector",
      name: ""
    };
    if (isIdentToken(token)) {
      const originalName = token.value;
      const lowerName = originalName.toLowerCase();
      const name = LEGACY_PSEUDO_CLASS_ALIASES[lowerName] || originalName;
      const effectiveLowerName = name.toLowerCase();
      const isVendorPrefixed = /^-[a-zA-Z0-9]+-/.test(effectiveLowerName);
      if (isPseudoElement) {
        if (this.forbidPseudo || this.insideHas) throw new DOMException("Pseudo-elements are not allowed in this context", "SyntaxError");
        const isAllowedVendor2 = this.allowVendorPseudos && isVendorPrefixed || !this.strictSupports && effectiveLowerName.startsWith("-webkit-");
        if (!PSEUDO_ELEMENTS.has(effectiveLowerName) && !isAllowedVendor2 && !this.allowUnknownPseudos) throw new DOMException(`Unknown pseudo-element ::${name}`, "SyntaxError");
        return {
          type: "pseudo-element-selector",
          name
        };
      }
      if ([
        "before",
        "after",
        "first-line",
        "first-letter"
      ].includes(effectiveLowerName)) {
        if (this.forbidPseudo || this.insideHas) throw new DOMException("Pseudo-elements are not allowed in this context", "SyntaxError");
        return {
          type: "pseudo-element-selector",
          name
        };
      }
      const isAllowedVendor = this.allowVendorPseudos && isVendorPrefixed || !this.strictSupports && effectiveLowerName.startsWith("-webkit-");
      if (!PSEUDO_CLASSES.has(effectiveLowerName) && !isAllowedVendor && !this.allowUnknownPseudos) throw new DOMException(`Unknown pseudo-class :${name}`, "SyntaxError");
      return {
        type: "pseudo-class-selector",
        name
      };
    } else if (isCSSFunction(token)) {
      const func = token;
      const name = func.name;
      const lowerName = name.toLowerCase();
      const isVendorPrefixed = /^-[a-zA-Z0-9]+-/.test(lowerName);
      if (isPseudoElement) {
        if (this.forbidPseudo || this.insideHas) throw new DOMException("Pseudo-elements are not allowed in this context", "SyntaxError");
        if (!PSEUDO_ELEMENTS.has(lowerName) && !(this.allowVendorPseudos && isVendorPrefixed) && !this.allowUnknownPseudos) throw new DOMException(`Unknown pseudo-element ::${name}()`, "SyntaxError");
        if (lowerName === "slotted") {
          const subParser = new SelectorParser2(func.value, {
            insideHas: this.insideHas,
            forbidPseudo: true,
            declaredNamespaces: this.declaredNamespaces,
            strictSupports: this.strictSupports,
            allowVendorPseudos: this.allowVendorPseudos,
            allowUnknownPseudos: this.allowUnknownPseudos
          });
          subParser.cursor.skipWhitespace();
          const compound = subParser.consumeCompoundSelector();
          subParser.cursor.skipWhitespace();
          if (subParser.cursor.i !== func.value.length || compound.selectors.length === 0) throw new DOMException("Argument to ::slotted() must be a compound selector", "SyntaxError");
          return {
            type: "pseudo-element-selector",
            name,
            argument: {
              type: "selector-list",
              selectors: [
                {
                  type: "complex-selector",
                  items: [
                    compound
                  ],
                  tokens: func.value
                }
              ]
            }
          };
        }
        return {
          type: "pseudo-element-selector",
          name,
          argument: func.value
        };
      }
      if (!PSEUDO_CLASSES.has(lowerName) && lowerName !== "matches" && !(this.allowVendorPseudos && isVendorPrefixed) && !this.allowUnknownPseudos) throw new DOMException(`Unknown pseudo-class :${name}()`, "SyntaxError");
      if ([
        "is",
        "not",
        "has",
        "where",
        "matches"
      ].includes(lowerName)) {
        const isHas = lowerName === "has";
        if (isHas && this.insideHas) throw new DOMException(":has() cannot be nested", "SyntaxError");
        const isForgiving = !this.strictSupports && [
          "is",
          "where",
          "matches"
        ].includes(lowerName);
        const isLogicalPseudo = [
          "is",
          "where",
          "not",
          "matches"
        ].includes(lowerName);
        return {
          type: "pseudo-class-selector",
          name,
          argument: new SelectorParser2(func.value, {
            allowRelative: isHas,
            forgiving: isForgiving,
            insideHas: isHas || this.insideHas,
            forbidPseudo: isLogicalPseudo || isHas || this.forbidPseudo,
            declaredNamespaces: this.declaredNamespaces,
            strictSupports: this.strictSupports,
            allowVendorPseudos: this.allowVendorPseudos,
            allowUnknownPseudos: this.allowUnknownPseudos
          }).parse()
        };
      }
      if ([
        "host",
        "host-context"
      ].includes(lowerName)) {
        const subParser = new SelectorParser2(func.value, {
          insideHas: this.insideHas,
          forbidPseudo: true,
          declaredNamespaces: this.declaredNamespaces,
          strictSupports: this.strictSupports,
          allowVendorPseudos: this.allowVendorPseudos,
          allowUnknownPseudos: this.allowUnknownPseudos
        });
        subParser.cursor.skipWhitespace();
        const compound = subParser.consumeCompoundSelector();
        subParser.cursor.skipWhitespace();
        if (subParser.cursor.i !== func.value.length || compound.selectors.length === 0) throw new DOMException(`Argument to :${name}() must be a compound selector`, "SyntaxError");
        return {
          type: "pseudo-class-selector",
          name,
          argument: {
            type: "selector-list",
            selectors: [
              {
                type: "complex-selector",
                items: [
                  compound
                ],
                tokens: func.value
              }
            ]
          }
        };
      }
      if ([
        "nth-child",
        "nth-last-child",
        "nth-of-type",
        "nth-last-of-type"
      ].includes(lowerName)) {
        let ofIdx = -1;
        for (let k = 0; k < func.value.length; k++) {
          const v = func.value[k];
          if (isIdentToken(v) && v.value.toLowerCase() === "of") {
            ofIdx = k;
            break;
          }
        }
        if (ofIdx !== -1) {
          if ([
            "nth-of-type",
            "nth-last-of-type"
          ].includes(lowerName)) throw new DOMException(`'of' is not allowed in :${name}()`, "SyntaxError");
          const nth = func.value.slice(0, ofIdx);
          this.validateAnPlusB(nth);
          return {
            type: "pseudo-class-selector",
            name,
            argument: new SelectorParser2(func.value.slice(ofIdx + 1), {
              insideHas: this.insideHas,
              forbidPseudo: true,
              allowRelative: false,
              declaredNamespaces: this.declaredNamespaces,
              strictSupports: this.strictSupports,
              allowVendorPseudos: this.allowVendorPseudos,
              allowUnknownPseudos: this.allowUnknownPseudos
            }).parse(),
            nth
          };
        } else {
          this.validateAnPlusB(func.value);
          return {
            type: "pseudo-class-selector",
            name,
            argument: func.value,
            nth: func.value
          };
        }
      }
      if (lowerName === "dir") this.validateDir(func.value);
      if (lowerName === "heading") this.validateHeading(func.value);
      if (lowerName === "lang") this.validateLang(func.value);
      return {
        type: "pseudo-class-selector",
        name,
        argument: func.value
      };
    }
    throw new DOMException("Expected identifier or function after colon in pseudo-selector", "SyntaxError");
  }
  validateAnPlusB(values) {
    const res = parseAnPlusB(values);
    if (!res) {
      const text = getOriginalText(values).trim();
      throw new DOMException(`Invalid An+B expression: ${text}`, "SyntaxError");
    }
    return res;
  }
  validateHeading(values) {
    const nonComment = values.filter((v) => v.type !== "comment");
    let start = 0;
    while (start < nonComment.length && nonComment[start].type === "whitespace") start++;
    let end = nonComment.length - 1;
    while (end >= start && nonComment[end].type === "whitespace") end--;
    if (start > end) throw new DOMException("Argument to :heading() cannot be empty", "SyntaxError");
    const tokens = nonComment.slice(start, end + 1);
    let expectInteger = true;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (t.type === "whitespace") continue;
      if (expectInteger) {
        if (t.type === "number" && t.numberType === "integer") expectInteger = false;
        else throw new DOMException("Argument to :heading() must be comma-separated integers", "SyntaxError");
      } else if (t.type === "comma" || t.type === "delim" && t.value === ",") expectInteger = true;
      else throw new DOMException("Expected comma in :heading() arguments", "SyntaxError");
    }
    if (expectInteger) throw new DOMException("Trailing comma in :heading() arguments", "SyntaxError");
  }
  validateDir(values) {
    const nonWs = values.filter((v) => v.type !== "whitespace" && v.type !== "comment");
    const firstToken = nonWs[0];
    if (nonWs.length !== 1 || !isIdentToken(firstToken)) throw new DOMException("Argument to :dir() must be a single identifier", "SyntaxError");
    const val = firstToken.value.toLowerCase();
    if (val !== "ltr" && val !== "rtl" && val !== "auto") throw new DOMException("Argument to :dir() must be ltr, rtl, or auto", "SyntaxError");
  }
  validateLang(values) {
    const nonWs = values.filter((v) => v.type !== "whitespace" && v.type !== "comment");
    if (nonWs.length === 0) throw new DOMException("Argument to :lang() cannot be empty", "SyntaxError");
    let expectItem = true;
    for (const v of nonWs) if (expectItem) {
      if (!isIdentToken(v) && !isStringToken(v)) throw new DOMException("Argument to :lang() must be identifiers or strings", "SyntaxError");
      expectItem = false;
    } else {
      if (v.type !== "comma") throw new DOMException("Expected comma in :lang() argument", "SyntaxError");
      expectItem = true;
    }
    if (expectItem) throw new DOMException("Trailing comma in :lang() argument", "SyntaxError");
  }
};
function parseAnPlusB(values) {
  const nonComment = values.filter((v) => v.type !== "comment");
  let start = 0;
  while (start < nonComment.length && nonComment[start].type === "whitespace") start++;
  let end = nonComment.length - 1;
  while (end >= start && nonComment[end].type === "whitespace") end--;
  if (start > end) return null;
  const tokens = nonComment.slice(start, end + 1);
  const isIntegerNumber = (t) => {
    return isNumberToken(t) && t.numberType === "integer";
  };
  if (tokens.length === 1) {
    const t = tokens[0];
    if (isIdentToken(t)) {
      const lower = t.value.toLowerCase();
      if (lower === "odd") return {
        a: 2,
        b: 1
      };
      if (lower === "even") return {
        a: 2,
        b: 0
      };
      if (lower === "n") return {
        a: 1,
        b: 0
      };
      if (lower === "-n") return {
        a: -1,
        b: 0
      };
      const matchNdashDigit = lower.match(/^n-(\d+)$/);
      if (matchNdashDigit) return {
        a: 1,
        b: -parseInt(matchNdashDigit[1], 10)
      };
      const matchDashNdashDigit = lower.match(/^-n-(\d+)$/);
      if (matchDashNdashDigit) return {
        a: -1,
        b: -parseInt(matchDashNdashDigit[1], 10)
      };
      return null;
    }
    if (isIntegerNumber(t)) return {
      a: 0,
      b: Number(t.value)
    };
    if (isDimensionToken(t) && t.numberType === "integer") {
      const unit = (t.unit || "").toLowerCase();
      if (unit === "n") return {
        a: Number(t.value),
        b: 0
      };
      const matchDim = unit.match(/^n-(\d+)$/);
      if (matchDim) return {
        a: Number(t.value),
        b: -parseInt(matchDim[1], 10)
      };
      return null;
    }
    return null;
  }
  let idx = 0;
  let plusPrefix = false;
  if (isDelimToken(tokens[0], "+")) {
    plusPrefix = true;
    idx = 1;
    if (tokens[1]?.type === "whitespace") return null;
  }
  const nextNonWs = (from) => {
    let p = from;
    while (p < tokens.length && tokens[p].type === "whitespace") p++;
    return p;
  };
  const t1 = tokens[idx];
  if (!t1) return null;
  let a = null;
  let hasDashAfterN = false;
  if (isIdentToken(t1)) {
    const lower = t1.value.toLowerCase();
    if (lower === "n") a = 1;
    else if (lower === "-n" && !plusPrefix) a = -1;
    else if (lower === "n-") {
      a = 1;
      hasDashAfterN = true;
    } else if (lower === "-n-" && !plusPrefix) {
      a = -1;
      hasDashAfterN = true;
    } else if (lower.startsWith("n-")) {
      const match = lower.match(/^n-(\d+)$/);
      if (match && idx === tokens.length - 1) return {
        a: 1,
        b: -parseInt(match[1], 10)
      };
    }
  } else if (isDimensionToken(t1) && t1.numberType === "integer" && !plusPrefix) {
    const unit = (t1.unit || "").toLowerCase();
    if (unit === "n") a = Number(t1.value);
    else if (unit === "n-") {
      a = Number(t1.value);
      hasDashAfterN = true;
    }
  }
  if (a === null) return null;
  const afterT1 = nextNonWs(idx + 1);
  if (afterT1 >= tokens.length) {
    if (!hasDashAfterN) return {
      a,
      b: 0
    };
    return null;
  }
  const t2 = tokens[afterT1];
  if (hasDashAfterN) {
    if (isIntegerNumber(t2) && !t2.sign) {
      if (nextNonWs(afterT1 + 1) < tokens.length) return null;
      return {
        a,
        b: -Number(t2.value)
      };
    }
    return null;
  }
  if (isIntegerNumber(t2) && t2.sign) {
    if (nextNonWs(afterT1 + 1) < tokens.length) return null;
    return {
      a,
      b: Number(t2.value)
    };
  }
  if (isDelimToken(t2, "+") || isDelimToken(t2, "-")) {
    const sign = t2.value === "+" ? 1 : -1;
    const afterT2 = nextNonWs(afterT1 + 1);
    if (afterT2 >= tokens.length) return null;
    const t3 = tokens[afterT2];
    if (isIntegerNumber(t3) && !t3.sign) {
      if (nextNonWs(afterT2 + 1) < tokens.length) return null;
      return {
        a,
        b: sign * Number(t3.value)
      };
    }
    return null;
  }
  return null;
}
function requiresTokenSeparator(t1, t2) {
  const isIdent1 = t1.type === "ident";
  const isAtKeyword1 = t1.type === "at-keyword";
  const isHash1 = t1.type === "hash";
  const isDimension1 = t1.type === "dimension";
  const isDelimHash1 = t1.type === "delim" && t1.value === "#";
  const isDelimDash1 = t1.type === "delim" && t1.value === "-";
  const isNumber1 = t1.type === "number";
  const isDelimAt1 = t1.type === "delim" && t1.value === "@";
  const isDelimDot1 = t1.type === "delim" && t1.value === ".";
  const isDelimPlus1 = t1.type === "delim" && t1.value === "+";
  const isDelimSlash1 = t1.type === "delim" && t1.value === "/";
  if (!isIdent1 && !isAtKeyword1 && !isHash1 && !isDimension1 && !isDelimHash1 && !isDelimDash1 && !isNumber1 && !isDelimAt1 && !isDelimDot1 && !isDelimPlus1 && !isDelimSlash1) return false;
  const isIdent2 = t2.type === "ident";
  const isFunction2 = t2.type === "function";
  const isUrl2 = t2.type === "url";
  const isBadUrl2 = t2.type === "bad-url";
  const isDelimDash2 = t2.type === "delim" && t2.value === "-";
  const isNumber2 = t2.type === "number";
  const isPercentage2 = t2.type === "percentage";
  const isDimension2 = t2.type === "dimension";
  const isCDC2 = t2.type === "CDC";
  const isOpenParen2 = t2.type === "(" || t2.type === "delim" && t2.value === "(";
  const isDelimStar2 = t2.type === "delim" && t2.value === "*";
  const isDelimPercent2 = t2.type === "delim" && t2.value === "%";
  const inGroupA = isIdent2 || isFunction2 || isUrl2 || isBadUrl2 || isDelimDash2 || isNumber2 || isPercentage2 || isDimension2 || isCDC2;
  if (isIdent1) return inGroupA || isOpenParen2;
  if (isAtKeyword1 || isHash1 || isDimension1 || isDelimHash1 || isDelimDash1) return inGroupA;
  if (isNumber1) return isIdent2 || isFunction2 || isUrl2 || isBadUrl2 || isNumber2 || isPercentage2 || isDimension2 || isCDC2 || isDelimPercent2;
  if (isDelimAt1) return isIdent2 || isFunction2 || isUrl2 || isBadUrl2 || isDelimDash2 || isCDC2;
  if (isDelimDot1 || isDelimPlus1) return isNumber2 || isPercentage2 || isDimension2;
  if (isDelimSlash1) return isDelimStar2;
  return false;
}
function getFirstToken(node) {
  if (typeof node !== "object" || node === null) return null;
  if (node.type === "simple-block") return node.associatedToken;
  if (node.type === "function" && "name" in node) return {
    type: "function",
    value: node.name
  };
  const t = node;
  if (t.type === "EOF") return null;
  return t;
}
function getLastToken(node) {
  if (typeof node !== "object" || node === null) return null;
  if (node.type === "simple-block") {
    const start = node.associatedToken?.value;
    const end = getMirrorToken(start);
    return {
      type: end || ")",
      value: end
    };
  }
  if (node.type === "function" && "name" in node) return {
    type: ")",
    value: ")"
  };
  const t = node;
  if (t.type === "EOF") return null;
  return t;
}
function serialize(nodes, preserveCase = false, propertyName) {
  if (propertyName === "font-family") return serializeFontFamily(nodes);
  let result = "";
  let prevLastToken = null;
  for (const node of nodes) {
    if (node.type === "EOF") continue;
    const firstToken = getFirstToken(node);
    if (prevLastToken && firstToken && requiresTokenSeparator(prevLastToken, firstToken)) result += "/**/";
    result += serializeNode(node, preserveCase);
    const last = getLastToken(node);
    if (last) prevLastToken = last;
  }
  return result;
}
function trimWhitespaceTokens(tokens) {
  let start = 0;
  while (start < tokens.length && tokens[start].type === "whitespace") start++;
  let end = tokens.length - 1;
  while (end >= start && tokens[end].type === "whitespace") end--;
  return start <= end ? tokens.slice(start, end + 1) : [];
}
function serializeNode(node, preserveCase) {
  if (typeof node !== "object" || node === null || !("type" in node)) return "";
  if (node.type === "simple-block") {
    const start = node.associatedToken.value;
    return start + serialize(node.value, preserveCase) + getMirrorToken(start);
  }
  if (node.type === "function" && "name" in node) {
    let args = node.value;
    const funcName = preserveCase ? node.name : node.name.toLowerCase();
    if (funcName === "counter") {
      let i = args.length - 1;
      while (i >= 0 && args[i].type === "whitespace") i--;
      if (i >= 0 && args[i].type === "ident" && args[i].value === "decimal") {
        let j = i - 1;
        while (j >= 0 && args[j].type === "whitespace") j--;
        if (j >= 0 && args[j].type === "comma") args = args.slice(0, j);
      }
    } else if (funcName === "url") args = trimWhitespaceTokens(args);
    else if (funcName === "attr") {
      let i = 0;
      while (i < args.length && args[i].type === "whitespace") i++;
      if (i < args.length && args[i].type === "delim" && args[i].value === "|") {
        args = args.slice(i + 1);
        let k = args.length - 1;
        while (k >= 0 && args[k].type === "whitespace") k--;
        if (k >= 0 && args[k].type === "string" && args[k].value === "") {
          let l = k - 1;
          while (l >= 0 && args[l].type === "whitespace") l--;
          if (l >= 0 && args[l].type === "comma") args = args.slice(0, l);
        }
      }
      args = trimWhitespaceTokens(args);
    }
    return `${funcName}(${serialize(args, preserveCase)})`;
  }
  return serializeToken(node, preserveCase);
}
function serializeToken(token, preserveCase = false) {
  switch (token.type) {
    case "ident":
      return serializeIdentifier(token.value);
    case "at-keyword":
      return "@" + serializeIdentifier(token.value);
    case "hash":
      return "#" + token.value;
    case "string":
      return preserveCase && token.originalText && !token.originalText.endsWith("\\") ? token.originalText : serializeString(token.value);
    case "url":
      return preserveCase ? serializeUrlToken(token.value, token.originalText) : serializeUrl(token.value);
    case "delim":
      return token.value === "\\" ? "\\\n" : token.value;
    case "number":
      return formatNumber(token.value);
    case "percentage":
      return formatNumber(token.value) + "%";
    case "dimension":
      return formatNumber(token.value) + (token.unit ? serializeIdentifier(token.unit) : "");
    case "whitespace":
      return preserveCase && token.originalText ? token.originalText : token.value;
    case "comment":
      return token.value || "/**/";
    case "CDO":
      return "<!--";
    case "CDC":
      return "-->";
    case "colon":
      return ":";
    case "semicolon":
      return ";";
    case "comma":
      return ",";
    case "[":
    case "]":
    case "{":
    case "}":
    case "(":
    case ")":
      return token.value;
    case "function":
      return serializeIdentifier(preserveCase ? token.value : token.value.toLowerCase()) + "(";
    case "unicode-range":
      return token.value;
    case "EOF":
      return "";
    default:
      return token.value || "";
  }
}
function getMirrorToken(start) {
  if (start === "{") return "}";
  if (start === "[") return "]";
  if (start === "(") return ")";
  return "";
}
function getOriginalText(values) {
  let text = "";
  for (const val of values) if (val.type === "simple-block") text += (val.associatedToken.originalText || "") + getOriginalText(val.value) + getMirrorToken(val.associatedToken.value);
  else if (val.type === "function") {
    const func = val;
    text += `${func.name}(${getOriginalText(func.value)})`;
  } else text += val.originalText || val.value;
  return text;
}
function serializeIdentifier(id) {
  let result = "";
  for (let i = 0; i < id.length; i++) {
    const charCode = id.charCodeAt(i);
    const char = id[i];
    if (charCode === 0) {
      result += "\uFFFD";
      continue;
    }
    if (charCode >= 1 && charCode <= 31 || charCode === 127) {
      result += escapeAsCodePoint(charCode);
      continue;
    }
    if (i === 0 && charCode >= 48 && charCode <= 57) {
      result += escapeAsCodePoint(charCode);
      continue;
    }
    if (i === 1 && charCode >= 48 && charCode <= 57 && id.charCodeAt(0) === 45) {
      result += escapeAsCodePoint(charCode);
      continue;
    }
    if (i === 0 && charCode === 45 && id.length === 1) {
      result += "\\-";
      continue;
    }
    if (charCode >= 128 || charCode === 45 || charCode === 95 || charCode >= 48 && charCode <= 57 || charCode >= 65 && charCode <= 90 || charCode >= 97 && charCode <= 122) {
      result += char;
      continue;
    }
    result += "\\" + char;
  }
  return result;
}
function serializeString(s) {
  let result = '"';
  for (let i = 0; i < s.length; i++) {
    const charCode = s.charCodeAt(i);
    const char = s[i];
    if (charCode === 0) {
      result += "\uFFFD";
      continue;
    }
    if (charCode >= 1 && charCode <= 31 || charCode === 127) {
      result += escapeAsCodePoint(charCode);
      continue;
    }
    if (charCode === 34 || charCode === 92) {
      result += "\\" + char;
      continue;
    }
    result += char;
  }
  result += '"';
  return result;
}
function serializeUrl(val) {
  return `url(${serializeString(val)})`;
}
function serializeUrlToken(val, originalText) {
  if (originalText && !val.includes("\uFFFD") && originalText.endsWith(")")) return originalText;
  let result = "";
  for (let i = 0; i < val.length; i++) {
    const charCode = val.charCodeAt(i);
    const char = val[i];
    if (charCode === 34 || charCode === 39 || charCode === 40 || charCode === 41 || charCode === 92 || charCode <= 32 || charCode === 127) result += "\\" + char;
    else result += char;
  }
  return `url(${result})`;
}
function escapeAsCodePoint(charCode) {
  return "\\" + charCode.toString(16) + " ";
}
var logicalShorthandsEntries = Object.entries({
  "margin-inline": {
    start: "margin-inline-start",
    end: "margin-inline-end",
    allowDifferent: true
  },
  "padding-inline": {
    start: "padding-inline-start",
    end: "padding-inline-end",
    allowDifferent: true
  },
  "margin-block": {
    start: "margin-block-start",
    end: "margin-block-end",
    allowDifferent: true
  },
  "padding-block": {
    start: "padding-block-start",
    end: "padding-block-end",
    allowDifferent: true
  },
  "inset-inline": {
    start: "inset-inline-start",
    end: "inset-inline-end",
    allowDifferent: true
  },
  "inset-block": {
    start: "inset-block-start",
    end: "inset-block-end",
    allowDifferent: true
  },
  "border-inline-width": {
    start: "border-inline-start-width",
    end: "border-inline-end-width",
    allowDifferent: true
  },
  "border-block-width": {
    start: "border-block-start-width",
    end: "border-block-end-width",
    allowDifferent: true
  },
  "border-inline-style": {
    start: "border-inline-start-style",
    end: "border-inline-end-style",
    allowDifferent: true
  },
  "border-block-style": {
    start: "border-block-start-style",
    end: "border-block-end-style",
    allowDifferent: true
  },
  "border-inline-color": {
    start: "border-inline-start-color",
    end: "border-inline-end-color",
    allowDifferent: true
  },
  "border-block-color": {
    start: "border-block-start-color",
    end: "border-block-end-color",
    allowDifferent: true
  },
  "border-inline": {
    start: "border-inline-start",
    end: "border-inline-end",
    allowDifferent: false
  },
  "border-block": {
    start: "border-block-start",
    end: "border-block-end",
    allowDifferent: false
  },
  "overflow": {
    start: "overflow-x",
    end: "overflow-y",
    allowDifferent: true
  },
  "overscroll-behavior": {
    start: "overscroll-behavior-x",
    end: "overscroll-behavior-y",
    allowDifferent: true
  }
});
var propertyToGroup = {
  "margin-top": "margin",
  "margin-right": "margin",
  "margin-bottom": "margin",
  "margin-left": "margin",
  "margin-inline-start": "margin",
  "margin-inline-end": "margin",
  "margin-block-start": "margin",
  "margin-block-end": "margin",
  "padding-top": "padding",
  "padding-right": "padding",
  "padding-bottom": "padding",
  "padding-left": "padding",
  "padding-inline-start": "padding",
  "padding-inline-end": "padding",
  "padding-block-start": "padding",
  "padding-block-end": "padding",
  "top": "inset",
  "right": "inset",
  "bottom": "inset",
  "left": "inset",
  "inset-inline-start": "inset",
  "inset-inline-end": "inset",
  "inset-block-start": "inset",
  "inset-block-end": "inset",
  "border-top-width": "border-width",
  "border-right-width": "border-width",
  "border-bottom-width": "border-width",
  "border-left-width": "border-width",
  "border-inline-start-width": "border-width",
  "border-inline-end-width": "border-width",
  "border-block-start-width": "border-width",
  "border-block-end-width": "border-width",
  "border-top-style": "border-style",
  "border-right-style": "border-style",
  "border-bottom-style": "border-style",
  "border-left-style": "border-style",
  "border-inline-start-style": "border-style",
  "border-inline-end-style": "border-style",
  "border-block-start-style": "border-style",
  "border-block-end-style": "border-style",
  "border-top-color": "border-color",
  "border-right-color": "border-color",
  "border-bottom-color": "border-color",
  "border-left-color": "border-color",
  "border-inline-start-color": "border-color",
  "border-inline-end-color": "border-color",
  "border-block-start-color": "border-color",
  "border-block-end-color": "border-color",
  "width": "size",
  "height": "size",
  "inline-size": "size",
  "block-size": "size",
  "min-width": "min-size",
  "min-height": "min-size",
  "min-inline-size": "min-size",
  "min-block-size": "min-size",
  "max-width": "max-size",
  "max-height": "max-size",
  "max-inline-size": "max-size",
  "max-block-size": "max-size",
  "border-top-left-radius": "border-radius",
  "border-top-right-radius": "border-radius",
  "border-bottom-right-radius": "border-radius",
  "border-bottom-left-radius": "border-radius",
  "border-start-start-radius": "border-radius",
  "border-start-end-radius": "border-radius",
  "border-end-start-radius": "border-radius",
  "border-end-end-radius": "border-radius",
  "border-top": "border",
  "border-right": "border",
  "border-bottom": "border",
  "border-left": "border",
  "border-block-start": "border",
  "border-block-end": "border",
  "border-inline-start": "border",
  "border-inline-end": "border",
  "overflow-x": "overflow",
  "overflow-y": "overflow",
  "overflow-inline": "overflow",
  "overflow-block": "overflow",
  "overscroll-behavior-x": "overscroll-behavior",
  "overscroll-behavior-y": "overscroll-behavior",
  "overscroll-behavior-inline": "overscroll-behavior",
  "overscroll-behavior-block": "overscroll-behavior",
  "outline-color": "outline",
  "outline-style": "outline",
  "outline-width": "outline",
  "list-style-type": "list-style",
  "list-style-position": "list-style",
  "list-style-image": "list-style",
  "flex-grow": "flex",
  "flex-shrink": "flex",
  "flex-basis": "flex",
  "font-style": "font",
  "font-variant-caps": "font",
  "font-weight": "font",
  "font-stretch": "font",
  "font-size": "font",
  "line-height": "font",
  "font-family": "font",
  "font-variant-ligatures": "font-variant",
  "font-variant-alternates": "font-variant",
  "font-variant-numeric": "font-variant",
  "font-variant-east-asian": "font-variant",
  "font-variant-position": "font-variant",
  "font-variant-emoji": "font-variant"
};
var genericShorthands = {
  "border-top": [
    "border-top-width",
    "border-top-style",
    "border-top-color"
  ],
  "border-right": [
    "border-right-width",
    "border-right-style",
    "border-right-color"
  ],
  "border-bottom": [
    "border-bottom-width",
    "border-bottom-style",
    "border-bottom-color"
  ],
  "border-left": [
    "border-left-width",
    "border-left-style",
    "border-left-color"
  ],
  "border-block-start": [
    "border-block-start-width",
    "border-block-start-style",
    "border-block-start-color"
  ],
  "border-block-end": [
    "border-block-end-width",
    "border-block-end-style",
    "border-block-end-color"
  ],
  "border-inline-start": [
    "border-inline-start-width",
    "border-inline-start-style",
    "border-inline-start-color"
  ],
  "border-inline-end": [
    "border-inline-end-width",
    "border-inline-end-style",
    "border-inline-end-color"
  ],
  "outline": [
    "outline-color",
    "outline-style",
    "outline-width"
  ],
  "list-style": [
    "list-style-type",
    "list-style-position",
    "list-style-image"
  ],
  "flex": [
    "flex-grow",
    "flex-shrink",
    "flex-basis"
  ],
  "border-image": [
    "border-image-source",
    "border-image-slice",
    "border-image-width",
    "border-image-outset",
    "border-image-repeat"
  ],
  "line-clamp": [
    "max-lines",
    "block-ellipsis",
    "continue"
  ]
};
var genericShorthandsEntries = Object.entries(genericShorthands);
function checkIntervening(decls, allDecls, declIndices) {
  const indices = decls.map((d) => declIndices.get(d));
  const startIdx = Math.min(...indices);
  const endIdx = Math.max(...indices);
  const names = new Set(decls.map((d) => d.name));
  const groups = new Set(decls.map((d) => propertyToGroup[d.name]).filter(Boolean));
  const isSideShorthand = groups.size > 1;
  for (let i = startIdx + 1; i < endIdx; i++) {
    const intervening = allDecls[i];
    if (names.has(intervening.name)) continue;
    const interveningGroup = propertyToGroup[intervening.name];
    if (!interveningGroup) continue;
    if (isSideShorthand) {
      const sidePrefix = decls[0].name.replace(/-(width|style|color)$/, "");
      if (intervening.name.startsWith(sidePrefix + "-") || [
        "all",
        "border"
      ].includes(intervening.name)) return true;
    } else {
      if (groups.has(interveningGroup)) return true;
      if ([
        "all",
        "border"
      ].includes(intervening.name)) return true;
    }
  }
  return false;
}
var BOX_SHORTHAND_NAMES = /* @__PURE__ */ new Set("margin,padding,border-width,border-style,border-color,scroll-margin,scroll-padding,inset,overflow-clip-margin,border-radius".split(","));
var BOX_SHORTHAND_ENTRIES = Object.entries(SHORTHANDS).filter(([shorthand, def]) => BOX_SHORTHAND_NAMES.has(shorthand) && def.logicalLonghands?.length === 4);
function tryCombineBoxShorthand(d, declMap, processed, declarations, declIndices) {
  for (const [shorthand, def] of BOX_SHORTHAND_ENTRIES) {
    const physical = def.longhands;
    const logical = def.logicalLonghands;
    const isPhysical = physical.includes(d.name);
    const isLogical = logical.includes(d.name);
    if (!isPhysical && !isLogical) continue;
    const allDecls = (isPhysical ? physical : logical).map((name) => declMap.get(name));
    if (!allDecls.every((other) => other && !processed.has(other) && other.important === d.important)) continue;
    if (checkIntervening(allDecls, declarations, declIndices)) continue;
    const valuesForContract = {};
    for (const other of allDecls) valuesForContract[other.name] = other.value;
    const value = def.contract(valuesForContract);
    if (value !== null) {
      for (const other of allDecls) processed.add(other);
      return `${shorthand}: ${value}${d.important ? " !important" : ""}`;
    }
  }
  return null;
}
function tryCombineLogicalShorthand(d, declMap, processed, declarations, declIndices) {
  for (const [shorthand, longhands] of logicalShorthandsEntries) {
    if (d.name !== longhands.start && d.name !== longhands.end) continue;
    const otherName = d.name === longhands.start ? longhands.end : longhands.start;
    const otherDecl = declMap.get(otherName);
    if (!otherDecl || processed.has(otherDecl) || d.important !== otherDecl.important) continue;
    if (checkIntervening([
      d,
      otherDecl
    ], declarations, declIndices)) continue;
    const startDecl = d.name === longhands.start ? d : otherDecl;
    const endDecl = d.name === longhands.end ? d : otherDecl;
    const valS = serialize(startDecl.value).trim();
    const valE = serialize(endDecl.value).trim();
    if (valS === valE) {
      processed.add(startDecl);
      processed.add(endDecl);
      return `${shorthand}: ${valS}${d.important ? " !important" : ""}`;
    }
    if (longhands.allowDifferent && !valS.includes("var(") && !valE.includes("var(")) {
      processed.add(startDecl);
      processed.add(endDecl);
      return `${shorthand}: ${valS} ${valE}${d.important ? " !important" : ""}`;
    }
  }
  return null;
}
function tryCombineGenericShorthand(d, declMap, processed, declarations, declIndices) {
  for (const [shorthand, longhands] of genericShorthandsEntries) {
    if (!longhands.includes(d.name)) continue;
    const allDecls = longhands.map((name) => declMap.get(name));
    if (!allDecls.every((other) => other && !processed.has(other) && other.important === d.important)) continue;
    if (checkIntervening(allDecls, declarations, declIndices)) continue;
    const record = {};
    for (const other of allDecls) record[other.name] = other.value;
    const contracted = SHORTHANDS[shorthand]?.contract(record);
    if (contracted !== null && contracted !== void 0) {
      for (const other of allDecls) processed.add(other);
      return {
        name: shorthand,
        value: contracted,
        important: d.important
      };
    }
  }
  return null;
}
var BORDER_PHYSICAL_SIDE_LONGHANDS = [
  "border-top-width",
  "border-top-style",
  "border-top-color",
  "border-right-width",
  "border-right-style",
  "border-right-color",
  "border-bottom-width",
  "border-bottom-style",
  "border-bottom-color",
  "border-left-width",
  "border-left-style",
  "border-left-color"
];
var BORDER_IMAGE_LONGHAND_NAMES = [
  "border-image-source",
  "border-image-slice",
  "border-image-width",
  "border-image-outset",
  "border-image-repeat"
];
function tryCombineBorderFull(d, declMap, processed, declarations, declIndices) {
  if (!BORDER_PHYSICAL_SIDE_LONGHANDS.includes(d.name)) return null;
  const allDecls = BORDER_PHYSICAL_SIDE_LONGHANDS.map((name) => declMap.get(name));
  if (!allDecls.every((other) => other && !processed.has(other) && other.important === d.important)) return null;
  if (checkIntervening(allDecls, declarations, declIndices)) return null;
  const imageDecls = BORDER_IMAGE_LONGHAND_NAMES.map((name) => declMap.get(name)).filter((img) => Boolean(img && !processed.has(img)));
  if (imageDecls.length === 0) return null;
  const imageRecord = {
    "border-image-source": [
      {
        type: "ident",
        value: "none"
      }
    ],
    "border-image-slice": [
      {
        type: "percentage",
        value: 100,
        sign: null
      }
    ],
    "border-image-width": [
      {
        type: "number",
        value: 1,
        sign: null,
        numberType: "integer"
      }
    ],
    "border-image-outset": [
      {
        type: "number",
        value: 0,
        sign: null,
        numberType: "integer"
      }
    ],
    "border-image-repeat": [
      {
        type: "ident",
        value: "stretch"
      }
    ]
  };
  for (const img of imageDecls) imageRecord[img.name] = img.value;
  if (!isInitialBorderImage(imageRecord)) return null;
  const record = {
    ...imageRecord
  };
  for (const other of allDecls) record[other.name] = other.value;
  const contracted = SHORTHANDS["border"]?.contract(record);
  if (contracted !== null && contracted !== void 0) {
    for (const other of allDecls) processed.add(other);
    for (const img of imageDecls) processed.add(img);
    return `border: ${contracted}${d.important ? " !important" : ""}`;
  }
  return null;
}
var ORDERED_SHORTHAND_COMBINERS = [
  {
    name: "font",
    longhands: SHORTHANDS["font"].longhands
  },
  {
    name: "font-variant",
    longhands: SHORTHANDS["font-variant"].longhands
  },
  {
    name: "background",
    longhands: [
      "background-image",
      "background-position",
      "background-size",
      "background-repeat",
      "background-attachment",
      "background-origin",
      "background-clip",
      "background-color"
    ]
  },
  {
    name: "border-block",
    longhands: [
      "border-block-start-width",
      "border-block-start-style",
      "border-block-start-color",
      "border-block-end-width",
      "border-block-end-style",
      "border-block-end-color"
    ]
  },
  {
    name: "border-inline",
    longhands: [
      "border-inline-start-width",
      "border-inline-start-style",
      "border-inline-start-color",
      "border-inline-end-width",
      "border-inline-end-style",
      "border-inline-end-color"
    ]
  }
];
function tryCombineNamedShorthand(shorthandName, longhands, d, declMap, processed, declarations, declIndices) {
  if (!longhands.includes(d.name)) return null;
  const allDecls = longhands.map((name) => declMap.get(name));
  if (!allDecls.every((other) => other && !processed.has(other) && other.important === d.important)) return null;
  if (checkIntervening(allDecls, declarations, declIndices)) return null;
  const record = {};
  for (const other of allDecls) record[other.name] = other.value;
  const contracted = SHORTHANDS[shorthandName]?.contract(record);
  if (contracted !== null && contracted !== void 0) {
    for (const other of allDecls) processed.add(other);
    return `${shorthandName}: ${contracted}${d.important ? " !important" : ""}`;
  }
  return null;
}
var CSS_WIDE_AND_DEFAULT = /* @__PURE__ */ new Set("initial,inherit,unset,revert,revert-layer,default".split(","));
function serializeFontFamilyItem(tokens) {
  const nonWs = tokens.filter((t) => t.type !== "whitespace" && t.type !== "comment" && t.type !== "EOF");
  if (nonWs.length === 1 && nonWs[0].type === "string") {
    let strVal = nonWs[0].value;
    if (strVal.startsWith("'") && strVal.endsWith("'") || strVal.startsWith('"') && strVal.endsWith('"')) strVal = strVal.slice(1, -1);
    const lower = strVal.toLowerCase();
    if (GENERIC_FONT_FAMILIES.has(lower) || CSS_WIDE_AND_DEFAULT.has(lower)) return `"${strVal}"`;
    if (strVal !== strVal.trim() || /\s{2,}|\t|\n|\r/.test(strVal)) return `"${strVal}"`;
    const words = strVal.split(" ");
    return words.length > 0 && words.every((word) => word.length > 0 && !/^[0-9]|^--|^-[0-9]/.test(word) && /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(word)) ? strVal : `"${strVal}"`;
  }
  if (nonWs.every((t) => t.type === "ident")) return nonWs.map((t) => serializeNode(t, false)).join(" ");
  return tokens.map((t) => serializeNode(t, false)).join("");
}
function serializeFontFamily(values) {
  const groups = [];
  let current = [];
  for (const token of values) if (token.type === "comma") {
    groups.push(current);
    current = [];
  } else current.push(token);
  if (current.length > 0) groups.push(current);
  return groups.map((g) => serializeFontFamilyItem(g).trim()).filter((s) => s.length > 0).join(", ");
}
function serializeDeclarations(declarations) {
  if (declarations.length === 0) return "";
  const declMap = /* @__PURE__ */ new Map();
  const declIndices = /* @__PURE__ */ new Map();
  for (let i = 0; i < declarations.length; i++) {
    const d = declarations[i];
    declMap.set(d.name, d);
    declIndices.set(d, i);
  }
  if (declarations.length >= ALL_SHORTHAND_LONGHANDS.length) {
    const firstDecl = declMap.get(ALL_SHORTHAND_LONGHANDS[0]);
    if (firstDecl) {
      const firstValLower = serialize(firstDecl.value).trim().toLowerCase();
      const firstImportant = firstDecl.important;
      if (CSS_WIDE_AND_DEFAULT.has(firstValLower) || firstValLower.startsWith("var(")) {
        if (ALL_SHORTHAND_LONGHANDS.every((lh) => {
          const d = declMap.get(lh);
          return d && serialize(d.value).trim().toLowerCase() === firstValLower && d.important === firstImportant;
        })) {
          const allLonghandsSet = new Set(ALL_SHORTHAND_LONGHANDS);
          const allDecl = {
            type: "declaration",
            name: "all",
            value: firstDecl.value,
            important: firstImportant
          };
          const newDecls = [];
          let inserted = false;
          for (const d of declarations) if (allLonghandsSet.has(d.name)) {
            if (!inserted) {
              newDecls.push(allDecl);
              inserted = true;
            }
          } else newDecls.push(d);
          return serializeDeclarations(newDecls);
        }
      }
    }
  }
  const processed = /* @__PURE__ */ new Set();
  const result = [];
  for (const d of declarations) {
    if (processed.has(d)) continue;
    let combined = tryCombineBorderFull(d, declMap, processed, declarations, declIndices);
    if (!combined) for (const spec of ORDERED_SHORTHAND_COMBINERS) {
      combined = tryCombineNamedShorthand(spec.name, spec.longhands, d, declMap, processed, declarations, declIndices);
      if (combined) break;
    }
    if (!combined) combined = tryCombineBoxShorthand(d, declMap, processed, declarations, declIndices);
    if (!combined) {
      const generic = tryCombineGenericShorthand(d, declMap, processed, declarations, declIndices);
      if (generic) {
        const sides = [
          "border-top",
          "border-right",
          "border-bottom",
          "border-left"
        ];
        if (sides.includes(generic.name)) {
          const sideResults = sides.map((side) => {
            if (side === generic.name) return generic;
            const existing = declMap.get(side);
            if (existing && !processed.has(existing)) return {
              name: side,
              value: serialize(existing.value).trim(),
              important: existing.important,
              decl: existing
            };
            const longhands = genericShorthands[side];
            if (!longhands) return null;
            const sideLonghands = longhands.map((lh) => declMap.get(lh));
            if (sideLonghands.every((lh) => lh && !processed.has(lh) && lh.important === generic.important)) {
              if (checkIntervening(sideLonghands, declarations, declIndices)) return null;
              return {
                name: side,
                value: sideLonghands.map((lh) => serialize(lh.value).trim()).filter((v) => v !== "").join(" "),
                important: generic.important,
                longhands: sideLonghands
              };
            }
            return null;
          });
          if (sideResults.every((r) => r !== null && r.value === generic.value && r.important === generic.important)) {
            for (const r of sideResults) if (r && "longhands" in r) r.longhands.forEach((lh) => processed.add(lh));
            else if (r && "decl" in r) processed.add(r.decl);
            combined = `border: ${generic.value}${generic.important ? " !important" : ""}`;
          } else combined = `${generic.name}: ${generic.value}${generic.important ? " !important" : ""}`;
        } else combined = `${generic.name}: ${generic.value}${generic.important ? " !important" : ""}`;
      }
    }
    if (!combined) combined = tryCombineLogicalShorthand(d, declMap, processed, declarations, declIndices);
    if (combined) result.push(combined);
    else {
      const isCustom = d.name.startsWith("--");
      let val;
      if (d.name === "font-family") val = serializeFontFamily(d.value);
      else if (d.name === "flex-basis" && serialize(d.value).trim() === "0") val = "0px";
      else val = d.raw && !d.raw.includes("var(") ? d.raw : serialize(d.value, isCustom, d.name).trim();
      result.push(`${serializeIdentifier(d.name)}: ${val}${d.important ? " !important" : ""}`);
      processed.add(d);
    }
  }
  return result.join("; ") + ";";
}
function serializeSelectorList(list, nsContext) {
  const context = {
    hasDefaultNamespace: typeof nsContext === "boolean" ? nsContext : Boolean(nsContext?.hasDefaultNamespace),
    defaultNamespacePrefixes: typeof nsContext === "object" && nsContext !== null ? nsContext.defaultNamespacePrefixes : void 0
  };
  return list.selectors.map((s) => s.type === "invalid-selector" ? serialize(s.tokens) : serializeComplexSelector(s, context)).join(", ");
}
function serializeComplexSelector(complex, nsContext) {
  const { hasDefaultNamespace, defaultNamespacePrefixes } = nsContext;
  return complex.items.map((item, idx) => {
    if (item.type === "combinator") {
      if (item.value === " ") return " ";
      return idx === 0 ? `${item.value} ` : ` ${item.value} `;
    }
    return item.selectors.filter((s, sIdx) => {
      if (s.type === "universal-selector" && item.selectors.length > 1 && sIdx === 0) {
        const isDefaultNs = s.namespace !== void 0 && s.namespace !== "" && defaultNamespacePrefixes?.has(s.namespace);
        if (s.namespace === void 0 || isDefaultNs || s.namespace === "*" && !hasDefaultNamespace) return false;
      }
      return true;
    }).map((s) => serializeSimpleSelector(s, nsContext)).join("");
  }).join("");
}
function formatAnPlusB(tokens) {
  const parsed = parseAnPlusB(tokens);
  if (parsed === null) return serialize(tokens).trim();
  const { a, b } = parsed;
  if (a === 0) return b.toString();
  const partA = a === 1 ? "n" : a === -1 ? "-n" : `${a}n`;
  if (b === 0) return partA;
  return b > 0 ? `${partA}+${b}` : `${partA}${b}`;
}
function formatSelectorNamespacePrefix(namespace, nsContext, isElementSelector) {
  if (namespace === void 0) return "";
  if (isElementSelector && namespace !== "" && nsContext.defaultNamespacePrefixes?.has(namespace)) return "";
  if (namespace === "*") return !isElementSelector || nsContext.hasDefaultNamespace ? "*|" : "";
  if (namespace === "") return isElementSelector ? "|" : "";
  return `${serializeIdentifier(namespace)}|`;
}
var NTH_PSEUDO_CLASSES = /* @__PURE__ */ new Set("nth-child,nth-last-child,nth-of-type,nth-last-of-type".split(","));
function serializeSimpleSelector(simple, nsContext) {
  switch (simple.type) {
    case "type-selector":
      return formatSelectorNamespacePrefix(simple.namespace, nsContext, true) + serializeIdentifier(simple.name);
    case "universal-selector":
      return formatSelectorNamespacePrefix(simple.namespace, nsContext, true) + "*";
    case "id-selector":
      return "#" + serializeIdentifier(simple.name);
    case "class-selector":
      return "." + serializeIdentifier(simple.name);
    case "attribute-selector": {
      let attr = "[" + formatSelectorNamespacePrefix(simple.namespace, nsContext, false) + serializeIdentifier(simple.name);
      if (simple.operator) attr += simple.operator + serializeString(simple.value || "");
      if (simple.flags) attr += " " + simple.flags;
      return attr + "]";
    }
    case "pseudo-class-selector": {
      let pc = `:${simple.name}`;
      const isNth = NTH_PSEUDO_CLASSES.has(simple.name.toLowerCase());
      if (simple.argument) {
        if ("type" in simple.argument && simple.argument.type === "selector-list") {
          const selStr = serializeSelectorList(simple.argument, nsContext);
          pc += isNth && simple.nth ? `(${formatAnPlusB(simple.nth)} of ${selStr})` : `(${selStr})`;
        } else {
          const tokens = simple.argument;
          pc += `(${isNth ? formatAnPlusB(tokens) : serialize(tokens).trim()})`;
        }
      }
      return pc;
    }
    case "pseudo-element-selector": {
      let pe2 = `::${simple.name}`;
      if (simple.argument) pe2 += "type" in simple.argument && simple.argument.type === "selector-list" ? `(${serializeSelectorList(simple.argument, nsContext)})` : `(${serialize(simple.argument).trim()})`;
      return pe2;
    }
    case "nesting-selector":
      return "&";
    default:
      return "";
  }
}
var AbstractTokenizer = class {
  unicodeRangesAllowed = false;
  errors = [];
  parseError(message) {
    this.errors.push({
      message
    });
    console.warn(`CSS Parse Error: ${message}`);
  }
  consumeToken() {
    while (true) {
      this.consumeComments();
      const cp = this.consume();
      if (cp === -1) return {
        type: "EOF",
        value: ""
      };
      if (this.isWhitespace(cp)) {
        while (this.isWhitespace(this.cp)) this.consume();
        return {
          type: "whitespace",
          value: " "
        };
      }
      switch (cp) {
        case 34:
          return this.consumeStringToken(34);
        case 35:
          if (this.isIdentCodePoint(this.cp) || this.isValidEscape(this.cp, this.peek(1))) {
            const token = {
              type: "hash",
              value: "",
              hashType: "unrestricted"
            };
            if (this.wouldStartIdentSequence(this.cp, this.peek(1), this.peek(2))) token.hashType = "id";
            token.value = this.consumeIdentSequence();
            return token;
          }
          return {
            type: "delim",
            value: String.fromCodePoint(cp)
          };
        case 39:
          return this.consumeStringToken(39);
        case 40:
          return {
            type: "(",
            value: "("
          };
        case 41:
          return {
            type: ")",
            value: ")"
          };
        case 43:
          if (this.wouldStartNumber(cp, this.cp, this.peek(1))) {
            this.reconsume();
            return this.consumeNumericToken();
          }
          return {
            type: "delim",
            value: "+"
          };
        case 44:
          return {
            type: "comma",
            value: ","
          };
        case 45:
          if (this.wouldStartNumber(cp, this.cp, this.peek(1))) {
            this.reconsume();
            return this.consumeNumericToken();
          }
          if (this.cp === 45 && this.peek(1) === 62) {
            this.consume();
            this.consume();
            return {
              type: "CDC",
              value: "-->"
            };
          }
          if (this.wouldStartIdentSequence(cp, this.cp, this.peek(1))) {
            this.reconsume();
            return this.consumeIdentLikeToken();
          }
          return {
            type: "delim",
            value: "-"
          };
        case 46:
          if (this.wouldStartNumber(cp, this.cp, this.peek(1))) {
            this.reconsume();
            return this.consumeNumericToken();
          }
          return {
            type: "delim",
            value: "."
          };
        case 47:
          return {
            type: "delim",
            value: "/"
          };
        case 58:
          return {
            type: "colon",
            value: ":"
          };
        case 59:
          return {
            type: "semicolon",
            value: ";"
          };
        case 60:
          if (this.cp === 33 && this.peek(1) === 45 && this.peek(2) === 45) {
            this.consume();
            this.consume();
            this.consume();
            return {
              type: "CDO",
              value: "<!--"
            };
          }
          return {
            type: "delim",
            value: "<"
          };
        case 64:
          if (this.wouldStartIdentSequence(this.cp, this.peek(1), this.peek(2))) return {
            type: "at-keyword",
            value: this.consumeIdentSequence()
          };
          return {
            type: "delim",
            value: "@"
          };
        case 91:
          return {
            type: "[",
            value: "["
          };
        case 92:
          if (this.isValidEscape(cp, this.cp)) {
            this.reconsume();
            return this.consumeIdentLikeToken();
          }
          this.parseError("Invalid escape sequence");
          return {
            type: "delim",
            value: "\\"
          };
        case 93:
          return {
            type: "]",
            value: "]"
          };
        case 123:
          return {
            type: "{",
            value: "{"
          };
        case 125:
          return {
            type: "}",
            value: "}"
          };
      }
      if (this.isDigit(cp)) {
        this.reconsume();
        return this.consumeNumericToken();
      }
      if (this.isIdentStartCodePoint(cp)) {
        this.reconsume();
        if (this.unicodeRangesAllowed && this.wouldStartUnicodeRange(this.cp, this.peek(1), this.peek(2))) {
          this.consume();
          this.consume();
          return this.consumeUnicodeRangeToken();
        }
        return this.consumeIdentLikeToken();
      }
      return {
        type: "delim",
        value: String.fromCodePoint(cp)
      };
    }
  }
  consumeComments() {
    while (this.cp === 47 && this.peek(1) === 42) {
      this.consume();
      this.consume();
      while (true) {
        const cp = this.consume();
        if (cp === -1) {
          this.parseError("EOF reached before comment was closed");
          return;
        }
        if (cp === 42 && this.cp === 47) {
          this.consume();
          break;
        }
      }
    }
  }
  consumeNumericToken() {
    const number = this.consumeNumber();
    if (this.wouldStartIdentSequence(this.cp, this.peek(1), this.peek(2))) {
      const unit = this.consumeIdentSequence();
      return {
        type: "dimension",
        value: number.value,
        unit,
        numberType: number.type,
        sign: number.sign
      };
    }
    if (this.cp === 37) {
      this.consume();
      return {
        type: "percentage",
        value: number.value,
        sign: number.sign
      };
    }
    return {
      type: "number",
      value: number.value,
      numberType: number.type,
      sign: number.sign
    };
  }
  consumeIdentLikeToken() {
    const string = this.consumeIdentSequence();
    if (string.toLowerCase() === "url" && this.cp === 40) {
      this.consume();
      while (this.isWhitespace(this.cp) && this.isWhitespace(this.peek(1))) this.consume();
      const currentCp = this.cp;
      if (currentCp === 34 || currentCp === 39 || this.isWhitespace(currentCp) && (this.peek(1) === 34 || this.peek(1) === 39)) return {
        type: "function",
        value: string
      };
      return this.consumeUrlToken();
    }
    if (this.cp === 40) {
      this.consume();
      return {
        type: "function",
        value: string
      };
    }
    return {
      type: "ident",
      value: string
    };
  }
  consumeStringToken(endingCodePoint) {
    const startPos = this.getPosition();
    let hasEscapes = false;
    let result = "";
    while (true) {
      const cp = this.consume();
      if (cp === endingCodePoint || cp === -1) {
        if (cp === -1) this.parseError("EOF reached before string was closed");
        if (!hasEscapes) {
          const lengthOffset = cp === -1 ? 0 : 1;
          return {
            type: "string",
            value: this.slice(startPos, this.getPosition() - lengthOffset)
          };
        }
        return {
          type: "string",
          value: result
        };
      }
      if (this.isNewline(cp)) {
        this.parseError("Newline reached before string was closed");
        this.reconsume();
        if (!hasEscapes) return {
          type: "bad-string",
          value: this.slice(startPos, this.getPosition())
        };
        return {
          type: "bad-string",
          value: result
        };
      }
      if (cp === 92) {
        if (!hasEscapes) {
          hasEscapes = true;
          this.reconsume();
          result = this.slice(startPos, this.getPosition());
          this.consume();
        }
        if (this.cp === -1) ;
        else if (this.isNewline(this.cp)) this.consume();
        else result += String.fromCodePoint(this.consumeEscapedCodePoint());
      } else if (hasEscapes) result += String.fromCodePoint(cp);
    }
  }
  consumeUrlToken() {
    let value = "";
    while (this.isWhitespace(this.cp)) this.consume();
    while (true) {
      const cp = this.consume();
      if (cp === 41 || cp === -1) {
        if (cp === -1) this.parseError("EOF reached before URL was closed");
        return {
          type: "url",
          value
        };
      }
      if (this.isWhitespace(cp)) {
        while (this.isWhitespace(this.cp)) this.consume();
        if (this.cp === 41 || this.cp === -1) {
          if (this.cp === -1) this.parseError("EOF reached before URL was closed");
          this.consume();
          return {
            type: "url",
            value
          };
        }
        this.consumeRemnantsOfBadUrl();
        return {
          type: "bad-url",
          value
        };
      }
      if (cp === 34 || cp === 39 || cp === 40 || this.isNonPrintable(cp)) {
        this.parseError("Invalid character in URL");
        this.consumeRemnantsOfBadUrl();
        return {
          type: "bad-url",
          value
        };
      }
      if (cp === 92) {
        if (this.isValidEscape(cp, this.cp)) value += String.fromCodePoint(this.consumeEscapedCodePoint());
        else {
          this.parseError("Invalid escape sequence in URL");
          this.consumeRemnantsOfBadUrl();
          return {
            type: "bad-url",
            value
          };
        }
      } else value += String.fromCodePoint(cp);
    }
  }
  consumeEscapedCodePoint() {
    const cp = this.consume();
    if (this.isHexDigit(cp)) {
      let hex = String.fromCodePoint(cp);
      let count = 1;
      while (count < 6 && this.isHexDigit(this.cp)) {
        hex += String.fromCodePoint(this.consume());
        count++;
      }
      if (this.isWhitespace(this.cp)) this.consume();
      const value = parseInt(hex, 16);
      if (value === 0 || value >= 55296 && value <= 57343 || value > 1114111) return 65533;
      return value;
    }
    if (cp === -1) {
      this.parseError("EOF reached in escape sequence");
      return 65533;
    }
    return cp;
  }
  isValidEscape(cp1, cp2) {
    if (cp1 !== 92) return false;
    if (this.isNewline(cp2)) return false;
    return true;
  }
  wouldStartIdentSequence(cp1, cp2, cp3) {
    if (cp1 === 45) {
      if (this.isIdentStartCodePoint(cp2) || cp2 === 45) return true;
      if (this.isValidEscape(cp2, cp3)) return true;
      return false;
    }
    if (this.isIdentStartCodePoint(cp1)) return true;
    if (cp1 === 92) {
      if (this.isValidEscape(cp1, cp2)) return true;
      return false;
    }
    return false;
  }
  wouldStartNumber(cp1, cp2, cp3) {
    if (cp1 === 43 || cp1 === 45) {
      if (this.isDigit(cp2)) return true;
      if (cp2 === 46 && this.isDigit(cp3)) return true;
      return false;
    }
    if (cp1 === 46) {
      if (this.isDigit(cp2)) return true;
      return false;
    }
    if (this.isDigit(cp1)) return true;
    return false;
  }
  consumeIdentSequence() {
    const startPos = this.getPosition();
    let hasEscapes = false;
    let result = "";
    while (true) {
      const cp = this.consume();
      if (this.isIdentCodePoint(cp)) {
        if (hasEscapes) result += String.fromCodePoint(cp);
      } else if (this.isValidEscape(cp, this.cp)) {
        if (!hasEscapes) {
          hasEscapes = true;
          this.reconsume();
          result = this.slice(startPos, this.getPosition());
          this.consume();
        }
        result += String.fromCodePoint(this.consumeEscapedCodePoint());
      } else {
        if (cp !== -1) this.reconsume();
        break;
      }
    }
    if (!hasEscapes) return this.slice(startPos, this.getPosition());
    return result;
  }
  consumeNumber() {
    let type = "integer";
    let sign = null;
    if (this.cp === 43) {
      sign = "+";
      this.consume();
    } else if (this.cp === 45) {
      sign = "-";
      this.consume();
    }
    let value = 0;
    let power = 0;
    while (this.isDigit(this.cp)) {
      value = value * 10 + (this.cp - 48);
      this.consume();
    }
    if (this.cp === 46 && this.isDigit(this.peek(1))) {
      this.consume();
      type = "number";
      while (this.isDigit(this.cp)) {
        value = value * 10 + (this.cp - 48);
        power--;
        this.consume();
      }
    }
    let exp = 0;
    let expSign = 1;
    const currentCp = this.cp;
    if ((currentCp === 69 || currentCp === 101) && (this.isDigit(this.peek(1)) || (this.peek(1) === 43 || this.peek(1) === 45) && this.isDigit(this.peek(2)))) {
      this.consume();
      const nextCp = this.cp;
      if (nextCp === 43) this.consume();
      else if (nextCp === 45) {
        expSign = -1;
        this.consume();
      }
      while (this.isDigit(this.cp)) {
        exp = exp * 10 + (this.cp - 48);
        this.consume();
      }
      type = "number";
    }
    value = value * Math.pow(10, power + expSign * exp);
    if (sign === "-") value = -value;
    return {
      value,
      type,
      sign
    };
  }
  consumeRemnantsOfBadUrl() {
    while (true) {
      const cp = this.consume();
      if (cp === 41 || cp === -1) break;
      if (this.isValidEscape(cp, this.cp)) this.consumeEscapedCodePoint();
    }
  }
  wouldStartUnicodeRange(cp1, cp2, cp3) {
    if (cp1 !== 85 && cp1 !== 117) return false;
    if (cp2 !== 43) return false;
    if (cp3 === 63 || this.isHexDigit(cp3)) return true;
    return false;
  }
  consumeUnicodeRangeToken() {
    let hex = "";
    let hasQuestionMarks = false;
    while (hex.length < 6 && this.isHexDigit(this.cp)) hex += String.fromCodePoint(this.consume());
    let questionMarks = "";
    while (hex.length + questionMarks.length < 6 && this.cp === 63) {
      questionMarks += String.fromCodePoint(this.consume());
      hasQuestionMarks = true;
    }
    if (hasQuestionMarks) {
      const startStr = hex + questionMarks.replace(/\?/g, "0");
      const endStr = hex + questionMarks.replace(/\?/g, "F");
      const start2 = parseInt(startStr, 16);
      const end = parseInt(endStr, 16);
      return {
        type: "unicode-range",
        value: `U+${start2.toString(16).toUpperCase()}-${end.toString(16).toUpperCase()}`,
        unicodeRangeStart: start2,
        unicodeRangeEnd: end
      };
    }
    const start = parseInt(hex, 16);
    if (this.cp === 45 && this.isHexDigit(this.peek(1))) {
      this.consume();
      let endHex = "";
      while (endHex.length < 6 && this.isHexDigit(this.cp)) endHex += String.fromCodePoint(this.consume());
      const end = parseInt(endHex, 16);
      return {
        type: "unicode-range",
        value: `U+${start.toString(16).toUpperCase()}-${end.toString(16).toUpperCase()}`,
        unicodeRangeStart: start,
        unicodeRangeEnd: end
      };
    }
    return {
      type: "unicode-range",
      value: `U+${start.toString(16).toUpperCase()}`,
      unicodeRangeStart: start,
      unicodeRangeEnd: start
    };
  }
  startsComment() {
    return this.cp === 47 && this.peek(1) === 42;
  }
  isWhitespace(cp) {
    return cp === 10 || cp === 9 || cp === 32;
  }
  isNewline(cp) {
    return cp === 10;
  }
  isDigit(cp) {
    return cp >= 48 && cp <= 57;
  }
  isHexDigit(cp) {
    return this.isDigit(cp) || cp >= 65 && cp <= 70 || cp >= 97 && cp <= 102;
  }
  isIdentStartCodePoint(cp) {
    return cp >= 65 && cp <= 90 || cp >= 97 && cp <= 122 || cp === 95 || this.isNonAsciiIdentCodePoint(cp);
  }
  isIdentCodePoint(cp) {
    return this.isIdentStartCodePoint(cp) || this.isDigit(cp) || cp === 45;
  }
  isNonAsciiIdentCodePoint(cp) {
    return cp === 183 || cp >= 192 && cp <= 214 || cp >= 216 && cp <= 246 || cp >= 248 && cp <= 893 || cp >= 895 && cp <= 8191 || cp === 8204 || cp === 8205 || cp === 8255 || cp === 8256 || cp >= 8304 && cp <= 8591 || cp >= 11264 && cp <= 12271 || cp >= 12289 && cp <= 55295 || cp >= 63744 && cp <= 64975 || cp >= 65008 && cp <= 65533 || cp >= 65536;
  }
  isNonPrintable(cp) {
    return cp >= 0 && cp <= 8 || cp === 11 || cp >= 14 && cp <= 31 || cp === 127;
  }
};
function tokenize(input, unicodeRangesAllowed = false, errors) {
  const tokenizer = new Tokenizer3(input);
  tokenizer.unicodeRangesAllowed = unicodeRangesAllowed;
  const tokens = tokenizer.tokenize();
  if (errors) errors.push(...tokenizer.errors);
  return tokens;
}
var Tokenizer3 = class extends AbstractTokenizer {
  input;
  pos = 0;
  constructor(input) {
    super();
    this.input = this.preprocess(input);
  }
  preprocess(input) {
    return input.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\f/g, "\n").replace(/\0/g, "\uFFFD").replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD");
  }
  tokenize() {
    const tokens = [];
    while (true) {
      const start = this.getPosition();
      const token = this.consumeToken();
      token.startIndex = start;
      token.endIndex = this.getPosition();
      token.originalText = this.input.slice(start, token.endIndex);
      tokens.push(token);
      if (token.type === "EOF") break;
    }
    return tokens;
  }
  get cp() {
    return this.pos < this.input.length ? this.input.codePointAt(this.pos) : -1;
  }
  peek(offset) {
    let index = this.pos;
    for (let i = 0; i < offset; i++) {
      if (index >= this.input.length) return -1;
      const cp = this.input.codePointAt(index);
      index += cp > 65535 ? 2 : 1;
    }
    return index < this.input.length ? this.input.codePointAt(index) : -1;
  }
  consume() {
    const cp = this.cp;
    if (cp !== -1) this.pos += cp > 65535 ? 2 : 1;
    return cp;
  }
  reconsume() {
    if (this.pos > 0) {
      this.pos--;
      const codeUnit = this.input.charCodeAt(this.pos);
      if (codeUnit >= 56320 && codeUnit <= 57343 && this.pos > 0) {
        const prevCodeUnit = this.input.charCodeAt(this.pos - 1);
        if (prevCodeUnit >= 55296 && prevCodeUnit <= 56319) this.pos--;
      }
    }
  }
  slice(start, end) {
    return this.input.slice(start, end);
  }
  getPosition() {
    return this.pos;
  }
};
var CSSStyleProperties = class {
};
Object.defineProperty(CSSStyleProperties.prototype, "cssFloat", {
  get() {
    const target = this;
    return typeof target.getPropertyValue === "function" ? target.getPropertyValue("float") : target._float ?? "";
  },
  set(val) {
    const target = this;
    const strVal = val === null || val === void 0 ? "" : String(val);
    if (typeof target.setProperty === "function") target.setProperty("float", strVal);
    else target._float = strVal;
  },
  enumerable: true,
  configurable: true
});
var StyleSheet = class {
  /** @internal */
  _type = "text/css";
  /** @internal */
  _href = null;
  /** @internal */
  _ownerNode = null;
  /** @internal */
  _parentStyleSheet = null;
  /** @internal */
  _titleVal = null;
  /** @internal */
  _media;
  /** @internal */
  _disabledFlag = false;
  get type() {
    return this._type;
  }
  get href() {
    return this._href;
  }
  get ownerNode() {
    return this._ownerNode;
  }
  get parentStyleSheet() {
    return this._parentStyleSheet;
  }
  get title() {
    if (this.ownerNode && "getAttribute" in this.ownerNode && typeof this.ownerNode.getAttribute === "function") {
      const t = this.ownerNode.getAttribute("title");
      return t === null || t === "" ? null : t;
    }
    return this._titleVal ?? null;
  }
  constructor(mediaText = "") {
    this._media = new MediaList(mediaText);
    hideInternalFields(this);
  }
  get media() {
    return this._media;
  }
  set media(value) {
    if (value === null) this._media.mediaText = "";
    else if (typeof value === "string") this._media.mediaText = value;
    else this._media.mediaText = value.mediaText;
  }
  get disabled() {
    return this._disabledFlag;
  }
  set disabled(value) {
    this._disabledFlag = value;
  }
};
var CSSStyleSheet = class CSSStyleSheet2 extends StyleSheet {
  /** @internal */
  _ownerRule = null;
  /** @internal */
  _cssRules;
  /** @internal */
  _rules = [];
  /** @internal */
  _registeredProperties = [];
  /** @internal */
  _originCleanFlag = true;
  /** @internal */
  _constructed = false;
  /** @internal */
  get _constructedFlag() {
    return this._constructed;
  }
  /** @internal */
  set _constructedFlag(val) {
    this._constructed = val;
  }
  /** @internal */
  _disallowModificationFlag = false;
  /** @internal */
  _baseURL = null;
  get ownerRule() {
    return this._ownerRule;
  }
  /** @internal */
  _initImportedSheet(ownerRule, parentStyleSheet, href) {
    this._ownerRule = ownerRule;
    this._parentStyleSheet = parentStyleSheet;
    this._href = href;
  }
  get parentStyleSheet() {
    if (this._ownerRule) return this._ownerRule.parentStyleSheet;
    return super.parentStyleSheet;
  }
  get cssRules() {
    if (!this._originCleanFlag) throw new DOMException("The stylesheet is not origin-clean", "SecurityError");
    return this._cssRules;
  }
  _registerRuleProperties(rule) {
    if (rule instanceof CSSPropertyRule) {
      if (ParseHooks.registerPropertyRule({
        name: rule.name,
        syntax: rule.syntax,
        inherits: rule.inherits,
        initialValue: rule.initialValue ?? void 0
      })) ;
    } else if (rule instanceof CSSGroupingRule || rule && typeof rule === "object" && "cssRules" in rule) {
      const childRules = rule.cssRules;
      if (childRules) for (let i = 0; i < childRules.length; i++) this._registerRuleProperties(childRules[i]);
    }
  }
  _unregisterProperties() {
    for (const name of this._registeredProperties) ParseHooks.unregisterPropertyRule(name);
    this._registeredProperties = [];
  }
  constructor(options = {}) {
    const mediaText = options.media instanceof MediaList ? options.media.mediaText : options.media || "";
    super(mediaText);
    this._rules = [];
    this._constructed = true;
    this._originCleanFlag = true;
    this.disabled = !!options.disabled;
    if (options.baseURL !== void 0 && options.baseURL !== null) {
      const baseURI = typeof globalThis.document !== "undefined" && globalThis.document.baseURI || typeof globalThis.location !== "undefined" && globalThis.location.href || "about:blank";
      try {
        const url = new URL(options.baseURL, baseURI);
        this._baseURL = url.href;
      } catch {
        throw new DOMException("Invalid baseURL", "NotAllowedError");
      }
    } else this._baseURL = null;
    this._cssRules = new CSSRuleList(() => this._rules);
    hideInternalFields(this);
  }
  /** @internal */
  static createInternal(rules, _parseRule, originClean = true) {
    const sheet = new CSSStyleSheet2();
    sheet._rules.push(...rules);
    sheet._constructed = false;
    sheet._originCleanFlag = originClean;
    for (const rule of rules) {
      if (rule instanceof CSSRule) rule._parentStyleSheet = sheet;
      sheet._registerRuleProperties(rule);
    }
    return sheet;
  }
  _replaceRulesFromText(text) {
    const filteredRules = consumeListOfRules(tokenize(text), true, {
      source: text
    }).filter((rule) => {
      if (isImportRule(rule)) {
        console.warn("CSS Parse Error: @import rules are not allowed in constructed stylesheets and were removed.");
        return false;
      }
      return true;
    });
    for (const rule of this._rules) if (rule instanceof CSSRule) {
      rule._parentRule = null;
      rule._parentStyleSheet = null;
    }
    this._unregisterProperties();
    this._rules = filteredRules;
    for (const rule of this._rules) {
      if (rule instanceof CSSRule) {
        rule._parentStyleSheet = this;
        rule._parentRule = null;
      }
      this._registerRuleProperties(rule);
    }
  }
  replace(text) {
    if (!this._constructed || this._disallowModificationFlag) return Promise.reject(new DOMException("Can't call replace or replaceSync on non-constructed stylesheets.", "NotAllowedError"));
    this._disallowModificationFlag = true;
    return new Promise((resolve, reject) => {
      queueMicrotask(() => {
        try {
          this._replaceRulesFromText(text);
          this._disallowModificationFlag = false;
          resolve(this);
        } catch (e) {
          this._disallowModificationFlag = false;
          reject(e);
        }
      });
    });
  }
  replaceSync(text) {
    if (!this._constructed) throw new DOMException("Can't call replace or replaceSync on non-constructed stylesheets.", "NotAllowedError");
    if (this._disallowModificationFlag) throw new DOMException("Modification is disallowed", "NotAllowedError");
    this._replaceRulesFromText(text);
  }
  insertRule(rule, index = 0) {
    if (this._disallowModificationFlag) throw new DOMException("Modification is disallowed", "NotAllowedError");
    if (!this._originCleanFlag) throw new DOMException("The style sheet is not origin-clean.", "SecurityError");
    if (index < 0 || index > this._rules.length) throw new DOMException("Index size error", "IndexSizeError");
    const parsedRule = parseRule(rule);
    if (!parsedRule) throw new DOMException("Syntax error", "SyntaxError");
    const isImport = isImportRule(parsedRule);
    const isNamespace = isNamespaceRule(parsedRule);
    if (isImport && this._constructed) throw new DOMException("HierarchyRequestError: @import rules are not allowed in constructed stylesheets", "SyntaxError");
    if (isImport) {
      for (let i = 0; i < index; i++) if (!isImportRule(this._rules[i])) throw new DOMException("HierarchyRequestError: @import rules must precede all other rules", "HierarchyRequestError");
    } else if (isNamespace) {
      if (this._rules.some((r) => isRegularRule(r))) throw new DOMException("InvalidStateError: @namespace rules must precede all regular rules", "InvalidStateError");
      for (let i = index; i < this._rules.length; i++) if (isImportRule(this._rules[i])) throw new DOMException("HierarchyRequestError: @namespace rules must follow all @import rules", "HierarchyRequestError");
    } else for (let i = index; i < this._rules.length; i++) if (isImportRule(this._rules[i]) || isNamespaceRule(this._rules[i])) throw new DOMException("HierarchyRequestError: Regular rules must follow all @import and @namespace rules", "HierarchyRequestError");
    if (parsedRule instanceof CSSRule) {
      parsedRule._parentStyleSheet = this;
      parsedRule._parentRule = null;
    }
    this._rules.splice(index, 0, parsedRule);
    this._registerRuleProperties(parsedRule);
    return index;
  }
  deleteRule(index) {
    if (this._disallowModificationFlag) throw new DOMException("Modification is disallowed", "NotAllowedError");
    if (!this._originCleanFlag) throw new DOMException("The style sheet is not origin-clean.", "SecurityError");
    if (index < 0 || index >= this._rules.length) throw new DOMException("Index size error", "IndexSizeError");
    const rule = this._rules[index];
    if (isNamespaceRule(rule) && this._rules.some((r) => isRegularRule(r))) throw new DOMException("InvalidStateError: Cannot remove @namespace rule when regular rules exist", "InvalidStateError");
    deleteRuleFromArray(this._rules, index);
    if (rule instanceof CSSPropertyRule) {
      ParseHooks.unregisterPropertyRule(rule.name);
      const idx = this._registeredProperties.indexOf(rule.name);
      if (idx !== -1) this._registeredProperties.splice(idx, 1);
    }
  }
  get rules() {
    return this.cssRules;
  }
  addRule(selector = "undefined", style = "undefined", optionalIndex) {
    let rule = "";
    rule += selector;
    rule += " { ";
    if (style !== "") rule += style + " ";
    rule += "}";
    const index = optionalIndex !== void 0 ? optionalIndex : this._rules.length;
    this.insertRule(rule, index);
    return -1;
  }
  removeRule(index = 0) {
    this.deleteRule(index);
  }
};
var CSSStyleRule = class CSSStyleRule2 extends CSSGroupingRule {
  /** @internal */
  _selectorText;
  /** @internal */
  _selectorAST = null;
  /** @internal */
  _style;
  /** @internal */
  _styleMap = null;
  constructor(selectorText, styleDeclarations, rules, parseRuleInBlock2, selectorAST = null) {
    super(rules, parseRuleInBlock2);
    this._selectorText = selectorText;
    this._selectorAST = selectorAST;
    this._style = new CSSStyleDeclaration2(styleDeclarations);
    this._style._parentRule = this;
    hideInternalFields(this);
  }
  get styleMap() {
    if (!this || !(this instanceof CSSStyleRule2)) throw new TypeError("Value of 'this' is not a CSSStyleRule");
    if (!this._styleMap) this._styleMap = ParseHooks.createStylePropertyMap(this._style);
    return this._styleMap;
  }
  get style() {
    return this._style;
  }
  set style(value) {
    this._style.cssText = value;
  }
  _getNamespaceContext() {
    let hasDefaultNamespace = false;
    const defaultNamespacePrefixes = /* @__PURE__ */ new Set();
    const sheet = this.parentStyleSheet || (this.parentRule ? findParentStyleSheet(this.parentRule) : null);
    if (sheet) {
      const nsRules = Array.from(sheet.cssRules).filter((r) => r.type === 10);
      const defaultNs = nsRules.find((ns) => ns.prefix === "");
      if (defaultNs) {
        hasDefaultNamespace = true;
        for (const ns of nsRules) if (ns.namespaceURI === defaultNs.namespaceURI && ns.prefix !== "") defaultNamespacePrefixes.add(ns.prefix);
      }
    }
    return {
      hasDefaultNamespace,
      defaultNamespacePrefixes
    };
  }
  get selectorText() {
    if (this._selectorAST) {
      const nsContext = this._getNamespaceContext();
      return serializeSelectorList(this._selectorAST, nsContext);
    }
    return this._selectorText;
  }
  set selectorText(value) {
    const sheet = this.parentStyleSheet || (this.parentRule ? findParentStyleSheet(this.parentRule) : null);
    const declaredNamespaces = new Set(sheet ? Array.from(sheet.cssRules).filter((r) => r.type === 10).map((r) => r.prefix) : []);
    const nsContext = this._getNamespaceContext();
    let isNested = false;
    let allowRelative = false;
    let currParent = this.parentRule;
    while (currParent !== null) {
      if (currParent.type === 1 || currParent[Symbol.toStringTag] === "CSSStyleRule") {
        isNested = true;
        allowRelative = true;
      }
      if (currParent[Symbol.toStringTag] === "CSSScopeRule") {
        allowRelative = true;
        break;
      }
      currParent = currParent.parentRule;
    }
    let selectorAST = null;
    try {
      selectorAST = parseSelectorAST(value, declaredNamespaces, allowRelative);
    } catch {
      return;
    }
    if (selectorAST !== null) {
      if (isNested) {
        for (const selector of selectorAST.selectors) if (selector.type === "complex-selector") {
          if (selector.items.length > 0 && selector.items[0].type === "combinator") selector.items.unshift({
            type: "compound-selector",
            selectors: [
              {
                type: "nesting-selector"
              }
            ]
          });
          else if (!selector.items.some((item) => {
            if (item.type === "compound-selector") return item.selectors.some((s) => s.type === "nesting-selector");
            return false;
          })) selector.items.unshift({
            type: "compound-selector",
            selectors: [
              {
                type: "nesting-selector"
              }
            ]
          }, {
            type: "combinator",
            value: " "
          });
        }
      }
      this._selectorAST = selectorAST;
      this._selectorText = serializeSelectorList(selectorAST, nsContext);
    }
  }
  get type() {
    return 1;
  }
  get cssText() {
    const declsStr = serializeDeclarations(this.style._declarations);
    if (this._rules.length > 0) {
      const bodyParts = [];
      if (declsStr) bodyParts.push("  " + declsStr);
      for (const r of this._rules) {
        const text = r.cssText;
        if (text !== "") bodyParts.push("  " + text);
      }
      if (bodyParts.length === 0) return `${this.selectorText} { }`;
      return `${this.selectorText} {
${bodyParts.join("\n")}
}`;
    } else {
      const bodyText = declsStr.trim();
      return `${this.selectorText} {${bodyText ? " " + bodyText + " " : " "}}`;
    }
  }
  set cssText(_value) {
  }
};
Object.defineProperty(CSSStyleRule.prototype, "styleMap", {
  enumerable: true
});
var cssomClasses = [
  StyleSheet,
  CSSStyleSheet,
  CSSRule,
  CSSGroupingRule,
  MediaList,
  StyleSheetList,
  CSSRuleList,
  CSSStyleRule,
  CSSStyleProperties
];
for (const ctor of cssomClasses) if (ctor === CSSStyleSheet) applyWebIDLInterface(ctor, {
  rejectOperations: [
    "replace"
  ]
});
else if (ctor === CSSRule) applyWebIDLInterface(ctor, {
  exclude: [
    "location"
  ]
});
else applyWebIDLInterface(ctor);
var INTERNAL_RULE_TOKEN = Symbol("CSSRule.internal");
var CSSConditionRule = class extends CSSGroupingRule {
  get conditionText() {
    return "";
  }
};
var CSSMediaRule = class extends CSSConditionRule {
  /** @internal */
  _media;
  constructor(mediaText, rules, parseRuleInBlock2) {
    super(rules, parseRuleInBlock2);
    this._media = new MediaList(mediaText);
    hideInternalFields(this);
  }
  get media() {
    return this._media;
  }
  set media(val) {
    this._media.mediaText = val === null ? "" : String(val);
  }
  get conditionText() {
    return this._media.mediaText;
  }
  get type() {
    return 4;
  }
  get cssText() {
    return serializeGroupingRule("media", this._media.mediaText, this._rules);
  }
  set cssText(_value) {
  }
};
var CSSCustomMediaRule = class extends CSSRule {
  /** @internal */
  _name;
  /** @internal */
  _query;
  constructor(name, query2) {
    super();
    this._name = name;
    this._query = query2;
    hideInternalFields(this);
  }
  get name() {
    return this._name;
  }
  get query() {
    return this._query;
  }
  get cssText() {
    const queryStr = typeof this._query === "boolean" ? String(this._query) : this._query.mediaText;
    return `@custom-media ${this._name}${queryStr ? " " + queryStr : ""};`;
  }
  set cssText(_value) {
  }
};
var CSSSupportsRule = class extends CSSConditionRule {
  /** @internal */
  _conditionText;
  constructor(conditionText, rules, parseRuleInBlock2) {
    super(rules, parseRuleInBlock2);
    this._conditionText = conditionText;
    hideInternalFields(this);
  }
  get conditionText() {
    return this._conditionText;
  }
  get matches() {
    return ParseHooks.supports(this._conditionText);
  }
  get type() {
    return 12;
  }
  get cssText() {
    return serializeGroupingRule("supports", this._conditionText, this._rules);
  }
  set cssText(_value) {
  }
};
var CONTAINER_KEYWORDS = /* @__PURE__ */ new Set("not,and,or,none".split(","));
function parseContainerPrelude(containerQuery, containerName) {
  if (containerName || !containerQuery) return {
    name: containerName,
    query: containerQuery
  };
  const trimmed = containerQuery.trim();
  const firstSpace = trimmed.indexOf(" ");
  if (firstSpace > 0) {
    const potentialName = trimmed.slice(0, firstSpace);
    if (!CONTAINER_KEYWORDS.has(potentialName.toLowerCase()) && !potentialName.startsWith("(")) return {
      name: potentialName,
      query: trimmed.slice(firstSpace + 1).trim()
    };
  } else if (!CONTAINER_KEYWORDS.has(trimmed.toLowerCase()) && !trimmed.startsWith("(")) return {
    name: trimmed,
    query: ""
  };
  return {
    name: "",
    query: trimmed
  };
}
var CSSContainerRule = class extends CSSConditionRule {
  /** @internal */
  _containerName;
  /** @internal */
  _containerQuery;
  constructor(containerQuery, rules, parseRuleInBlock2, containerName = "") {
    super(rules, parseRuleInBlock2);
    const parsed = parseContainerPrelude(containerQuery, containerName);
    this._containerName = parsed.name;
    this._containerQuery = parsed.query;
    hideInternalFields(this);
  }
  get containerName() {
    return this._containerName;
  }
  get containerQuery() {
    return this._containerQuery;
  }
  get conditionText() {
    if (this._containerName) return this._containerQuery ? `${this._containerName} ${this._containerQuery}` : this._containerName;
    return this._containerQuery;
  }
  get cssText() {
    return serializeGroupingRule("container", this.conditionText, this._rules);
  }
  set cssText(_value) {
  }
};
function serializeLayerName(name) {
  return name ? name.split(".").map((p) => serializeIdentifier(p)).join(".") : "";
}
function formatInlineStyleBlock(prefix, style) {
  const body = style.cssText.trim();
  return `${prefix} {${body ? " " + body + " " : ""}}`;
}
var CSSLayerBlockRule = class extends CSSGroupingRule {
  /** @internal */
  _name;
  constructor(name, rules, parseRuleInBlock2) {
    super(rules, parseRuleInBlock2);
    this._name = name;
    hideInternalFields(this);
  }
  get name() {
    return this._name;
  }
  get cssText() {
    return serializeGroupingRule("layer", serializeLayerName(this._name), this._rules);
  }
  set cssText(_value) {
  }
};
var CSSLayerStatementRule = class extends CSSRule {
  /** @internal */
  _nameList;
  constructor(nameList) {
    if (!nameList || arguments.length === 0) throw new TypeError("Illegal constructor");
    super();
    this._nameList = Object.freeze([
      ...nameList
    ]);
    hideInternalFields(this);
  }
  get nameList() {
    return this._nameList;
  }
  get cssText() {
    return `@layer ${this._nameList.map(serializeLayerName).join(", ")};`;
  }
  set cssText(_value) {
  }
};
var CSSStartingStyleRule = class extends CSSGroupingRule {
  constructor(_prelude, rules, parseRuleInBlock2) {
    super(rules, parseRuleInBlock2);
  }
  get cssText() {
    return serializeGroupingRule("starting-style", "", this._rules);
  }
  set cssText(_value) {
  }
};
var CSSScopeRule = class extends CSSGroupingRule {
  /** @internal */
  _startSelector;
  /** @internal */
  _endSelector;
  constructor(startSelector, endSelector, rules, parseRuleInBlock2) {
    super(rules, parseRuleInBlock2);
    this._startSelector = startSelector;
    this._endSelector = endSelector;
    hideInternalFields(this);
  }
  get start() {
    return this._startSelector ? this._startSelector.replace(/^\(/, "").replace(/\)$/, "").trim() || null : null;
  }
  get end() {
    return this._endSelector ? this._endSelector.replace(/^\(/, "").replace(/\)$/, "").trim() || null : null;
  }
  get cssText() {
    let prelude = this._startSelector || "";
    if (this._endSelector) prelude += `${prelude ? " " : ""}to ${this._endSelector}`;
    return serializeGroupingRule("scope", prelude, this._rules);
  }
  set cssText(_value) {
  }
};
var CSSViewTransitionRule = class extends CSSRule {
  /** @internal */
  _navigation;
  constructor(declarations) {
    super();
    const navDecl = declarations.findLast((d) => d.name === "navigation");
    this._navigation = navDecl ? serialize(navDecl.value).trim() : "none";
    hideInternalFields(this);
  }
  get navigation() {
    return this._navigation;
  }
  get cssText() {
    return `@view-transition { navigation: ${this._navigation}; }`;
  }
  set cssText(_value) {
  }
};
function normalizeKeyframeSelector(selector) {
  const normalized = [];
  for (const part of selector.split(",")) {
    const trimmed = part.trim().toLowerCase();
    if (trimmed === "from") normalized.push("0%");
    else if (trimmed === "to") normalized.push("100%");
    else {
      if (!trimmed.endsWith("%")) throw new DOMException("Invalid keyframe selector", "SyntaxError");
      const valStr = trimmed.slice(0, -1).trim();
      const val = Number(valStr);
      if (Number.isNaN(val) || valStr === "" || val < 0 || val > 100) throw new DOMException("Invalid keyframe selector", "SyntaxError");
      normalized.push(`${val}%`);
    }
  }
  if (normalized.length === 0) throw new DOMException("Invalid keyframe selector", "SyntaxError");
  return normalized.join(", ");
}
var DISALLOWED_KEYFRAME_NAMES = /* @__PURE__ */ new Set("none,initial,inherit,unset,revert,default".split(","));
var CSSKeyframesRule = class extends CSSRule {
  /** @internal */
  _name;
  /** @internal */
  _rules;
  /** @internal */
  _cssRules;
  constructor(name, rules) {
    super();
    this._name = name;
    this._rules = rules;
    this._cssRules = new CSSRuleList(() => this._rules);
    const proxy = createIndexedProxy(this, (t) => t._rules);
    for (const rule of rules) if (rule instanceof CSSRule) rule._parentRule = proxy;
    return proxy;
  }
  get name() {
    return this._name;
  }
  set name(val) {
    this._name = val;
  }
  get cssRules() {
    return this._cssRules;
  }
  get type() {
    return 7;
  }
  get length() {
    return this._rules.length;
  }
  get cssText() {
    return serializeGroupingRule("keyframes", DISALLOWED_KEYFRAME_NAMES.has(this._name.toLowerCase()) ? JSON.stringify(this._name) : serializeIdentifier(this._name), this._rules);
  }
  set cssText(_value) {
  }
  _findRuleIndex(select) {
    let normalized;
    try {
      normalized = normalizeKeyframeSelector(select);
    } catch {
      return -1;
    }
    for (let i = this._rules.length - 1; i >= 0; i--) if (this._rules[i].keyText === normalized) return i;
    return -1;
  }
  findRule(select) {
    const idx = this._findRuleIndex(select);
    return idx !== -1 ? this._rules[idx] : null;
  }
  appendRule(ruleText) {
    const tokens = tokenize(ruleText);
    let openIdx = -1;
    let closeIdx = -1;
    let depth = 0;
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.type === "{") {
        if (openIdx === -1) openIdx = i;
        depth++;
      } else if (tok.type === "}") {
        depth--;
        if (depth === 0 && openIdx !== -1) {
          closeIdx = i;
          break;
        }
      }
    }
    if (openIdx === -1 || closeIdx === -1) return;
    const preludeText = serialize(tokens.slice(0, openIdx)).trim();
    let keyText;
    try {
      keyText = normalizeKeyframeSelector(preludeText);
    } catch {
      return;
    }
    const styleDecl = parseStyleAttribute(tokens.slice(openIdx + 1, closeIdx));
    const keyframe = new CSSKeyframeRule(keyText, styleDecl._declarations);
    keyframe._parentRule = this;
    this._rules.push(keyframe);
  }
  deleteRule(select) {
    const idx = this._findRuleIndex(select);
    if (idx !== -1) deleteRuleFromArray(this._rules, idx);
  }
};
var CSSKeyframeRule = class extends CSSRule {
  /** @internal */
  _keyText;
  /** @internal */
  _style;
  constructor(keyText, styleDeclarations) {
    super();
    this.keyText = keyText;
    this._style = new CSSKeyframeStyleDeclaration(styleDeclarations);
    this._style._parentRule = this;
    hideInternalFields(this);
  }
  get keyText() {
    return this._keyText;
  }
  set keyText(value) {
    this._keyText = normalizeKeyframeSelector(value);
  }
  get style() {
    return this._style;
  }
  set style(value) {
    this._style.cssText = value;
  }
  get type() {
    return 8;
  }
  get cssText() {
    return formatInlineStyleBlock(this.keyText, this._style);
  }
  set cssText(_value) {
  }
};
var CSSNestedDeclarations = class extends CSSRule {
  /** @internal */
  _style;
  constructor(styleDeclarations) {
    super();
    this._style = new CSSStyleDeclaration2(styleDeclarations);
    this._style._parentRule = this;
    hideInternalFields(this);
  }
  get style() {
    return this._style;
  }
  set style(value) {
    this._style.cssText = value;
  }
  get cssText() {
    return this._style.cssText;
  }
  set cssText(_value) {
  }
};
var CSSFontFaceRule = class extends CSSRule {
  /** @internal */
  _style;
  constructor(styleDeclarations) {
    super();
    this._style = new CSSFontFaceDescriptors(styleDeclarations);
    this._style._parentRule = this;
    hideInternalFields(this);
  }
  get style() {
    return this._style;
  }
  set style(value) {
    this._style.cssText = value;
  }
  get type() {
    return 5;
  }
  get cssText() {
    return formatInlineStyleBlock("@font-face", this._style);
  }
  set cssText(_value) {
  }
};
var CSSMarginRule = class extends CSSRule {
  /** @internal */
  _name;
  /** @internal */
  _style;
  constructor(name, declarations, internalToken) {
    if (internalToken !== INTERNAL_RULE_TOKEN) throw new TypeError("Illegal constructor");
    super();
    this._name = name;
    this._style = new CSSMarginDescriptors(declarations);
    this._style._parentRule = this;
    hideInternalFields(this);
  }
  get name() {
    return this._name;
  }
  get style() {
    return this._style;
  }
  set style(value) {
    this._style.cssText = value;
  }
  get type() {
    return 9;
  }
  get cssText() {
    return formatInlineStyleBlock(`@${this.name}`, this.style);
  }
  set cssText(_value) {
  }
};
function parseDataUrlRules(href) {
  if (!href || !href.startsWith("data:")) return [];
  const commaIdx = href.indexOf(",");
  if (commaIdx === -1) return [];
  const meta = href.slice(5, commaIdx).toLowerCase();
  const content = href.slice(commaIdx + 1);
  try {
    return consumeListOfRules(tokenize(meta.includes(";base64") ? typeof atob === "function" ? atob(content) : Buffer.from(content, "base64").toString("utf-8") : decodeURIComponent(content)), true);
  } catch {
    return [];
  }
}
var CSSImportRule = class extends CSSRule {
  /** @internal */
  _href;
  /** @internal */
  _media;
  /** @internal */
  _styleSheet = null;
  /** @internal */
  _layerName;
  /** @internal */
  _supportsText;
  /** @internal */
  _scopeStart;
  /** @internal */
  _scopeEnd;
  /** @internal */
  _isScoped;
  constructor(href, mediaText = "", layerName = null, supportsText = null, scopeStart = null, scopeEnd = null, isScoped = false, internalToken) {
    if (internalToken !== INTERNAL_RULE_TOKEN) throw new TypeError("Illegal constructor");
    super();
    this._href = href;
    this._media = new MediaList(mediaText);
    this._layerName = layerName;
    this._supportsText = supportsText;
    this._scopeStart = scopeStart;
    this._scopeEnd = scopeEnd;
    this._isScoped = isScoped || Boolean(scopeStart || scopeEnd);
    hideInternalFields(this);
  }
  get href() {
    return this._href;
  }
  get media() {
    return this._media;
  }
  set media(val) {
    this._media.mediaText = val === null ? "" : String(val);
  }
  get styleSheet() {
    if (!this._styleSheet) {
      this._styleSheet = CSSStyleSheet.createInternal(parseDataUrlRules(this._href), (text) => consumeRule(tokenize(text)));
      this._styleSheet._initImportedSheet(this, this.parentStyleSheet, this._href);
    }
    return this._styleSheet;
  }
  get layerName() {
    return this._layerName;
  }
  get supportsText() {
    return this._supportsText;
  }
  get type() {
    return 3;
  }
  get cssText() {
    let text = `@import url(${serializeString(this.href)})`;
    if (this.layerName !== null) text += this.layerName ? ` layer(${this.layerName})` : ` layer`;
    if (this.supportsText !== null) text += ` supports(${this.supportsText})`;
    if (this._isScoped) {
      if (this._scopeStart || this._scopeEnd) {
        const startPart = this._scopeStart ? `(${this._scopeStart})` : "";
        const endPart = this._scopeEnd ? ` to (${this._scopeEnd})` : "";
        text += ` scope(${(startPart + endPart).trim()})`;
      } else text += ` scope`;
    }
    const mediaStr = this.media.mediaText;
    if (mediaStr) text += ` ${mediaStr}`;
    return text + `;`;
  }
  set cssText(_value) {
  }
};
var CSSNamespaceRule = class extends CSSRule {
  /** @internal */
  _namespaceURI;
  /** @internal */
  _prefix;
  constructor(prefix, namespaceURI, internalToken) {
    if (internalToken !== INTERNAL_RULE_TOKEN) throw new TypeError("Illegal constructor");
    super();
    this._prefix = prefix;
    this._namespaceURI = namespaceURI;
    hideInternalFields(this);
  }
  get namespaceURI() {
    return this._namespaceURI;
  }
  get prefix() {
    return this._prefix;
  }
  get type() {
    return 10;
  }
  get cssText() {
    return `@namespace ${this._prefix ? `${serializeIdentifier(this._prefix)} ` : ""}url("${this._namespaceURI}");`;
  }
  set cssText(_value) {
  }
};
var VALID_PAGE_PSEUDOS = /* @__PURE__ */ new Set("left,right,first,blank".split(","));
function parsePageSelectorList(text) {
  if (text.trim() === "") return [
    ""
  ];
  const values = parseComponentValues(tokenize(text));
  const selectorTokensList = [
    []
  ];
  for (const v of values) if (v.type === "comma") selectorTokensList.push([]);
  else selectorTokensList[selectorTokensList.length - 1].push(v);
  const results = [];
  for (const selTokens of selectorTokensList) {
    let start = 0;
    let end = selTokens.length;
    while (start < end && (selTokens[start].type === "whitespace" || selTokens[start].type === "comment")) start++;
    while (end > start && (selTokens[end - 1].type === "whitespace" || selTokens[end - 1].type === "comment")) end--;
    const trimmed = selTokens.slice(start, end);
    if (trimmed.length === 0 || trimmed.some((t) => t.type === "whitespace" || t.type === "comment")) return null;
    let pos = 0;
    let serialized = "";
    if (trimmed[0].type === "ident") {
      serialized += serializeIdentifier(trimmed[0].value);
      pos = 1;
    }
    while (pos < trimmed.length) {
      const colon = trimmed[pos];
      const ident = trimmed[pos + 1];
      if (colon?.type !== "colon" || ident?.type !== "ident") return null;
      const pseudoName = ident.value.toLowerCase();
      if (!VALID_PAGE_PSEUDOS.has(pseudoName)) return null;
      serialized += ":" + serializeIdentifier(pseudoName);
      pos += 2;
    }
    results.push(serialized);
  }
  return results;
}
function formatPageSelectorText(text) {
  const parsed = parsePageSelectorList(text);
  if (parsed === null) return null;
  return parsed.length === 1 && parsed[0] === "" ? "" : parsed.join(", ");
}
var CSSPageRule = class extends CSSGroupingRule {
  /** @internal */
  _selectorText;
  /** @internal */
  _style;
  constructor(selectorText, declarations, rules, parseRuleInBlock2) {
    super(rules, parseRuleInBlock2);
    this._selectorText = formatPageSelectorText(selectorText) ?? selectorText;
    this._style = new CSSPageDescriptors(declarations, PAGE_DESCRIPTORS_INTERNAL);
    this._style._parentRule = this;
    hideInternalFields(this);
  }
  get selectorText() {
    return this._selectorText;
  }
  set selectorText(value) {
    const formatted = formatPageSelectorText(value);
    if (formatted !== null) this._selectorText = formatted;
  }
  get style() {
    return this._style;
  }
  set style(value) {
    this._style.cssText = value;
  }
  get type() {
    return 6;
  }
  get cssText() {
    const sel = this.selectorText ? this.selectorText + " " : "";
    const declsStr = this.style.cssText.trim();
    const rulesStr = this._rules.map((r) => r.cssText).join("\n").trim();
    const bodyText = declsStr && rulesStr ? `${declsStr}
${rulesStr}` : declsStr || rulesStr;
    if (!bodyText) return `@page ${sel}{ }`;
    return `@page ${sel}{
${bodyText.split("\n").map((line) => "  " + line).join("\n")}
}`;
  }
  set cssText(_value) {
  }
};
var CSSPropertyRule = class extends CSSRule {
  /** @internal */
  _name;
  /** @internal */
  _syntax;
  /** @internal */
  _inherits;
  /** @internal */
  _initialValue;
  constructor(name, syntax, inherits, initialValue) {
    super();
    this._name = name;
    this._syntax = syntax;
    this._inherits = inherits;
    this._initialValue = initialValue;
    hideInternalFields(this);
  }
  get name() {
    return this._name;
  }
  get syntax() {
    return this._syntax;
  }
  get inherits() {
    return this._inherits;
  }
  get initialValue() {
    return this._initialValue;
  }
  get cssText() {
    let body = `syntax: ${serializeString(this._syntax)}; inherits: ${this._inherits};`;
    if (this._initialValue !== null) body += `initial-value: ${this._initialValue};`;
    return `@property ${serializeIdentifier(this._name)} {${body}}`;
  }
  set cssText(_value) {
  }
};
var AT_RULE_TYPE_MAP = {
  import: CSSRule.IMPORT_RULE,
  charset: CSSRule.CHARSET_RULE,
  namespace: CSSRule.NAMESPACE_RULE,
  page: CSSRule.PAGE_RULE,
  "font-face": CSSRule.FONT_FACE_RULE,
  supports: 12
};
var CSSAtRule = class extends CSSRule {
  /** @internal */
  _name;
  /** @internal */
  _prelude;
  /** @internal */
  _block;
  /** @internal */
  _childRules;
  /** @internal */
  _declarations;
  constructor(name, prelude, block2, childRules, declarations) {
    super();
    this._name = name;
    this._prelude = prelude;
    this._block = block2;
    this._childRules = childRules;
    this._declarations = declarations;
    if (childRules) {
      for (const rule of childRules) if (rule instanceof CSSRule) rule._parentRule = this;
    }
    hideInternalFields(this);
  }
  get name() {
    return this._name;
  }
  set name(val) {
    this._name = val;
  }
  get prelude() {
    return this._prelude;
  }
  set prelude(val) {
    this._prelude = val;
  }
  get block() {
    return this._block;
  }
  set block(val) {
    this._block = val;
  }
  get childRules() {
    return this._childRules;
  }
  set childRules(val) {
    this._childRules = val;
  }
  get declarations() {
    return this._declarations;
  }
  set declarations(val) {
    this._declarations = val;
  }
  get type() {
    return AT_RULE_TYPE_MAP[this._name] ?? 0;
  }
  get cssText() {
    const serializedPrelude = serialize(this._prelude).trim();
    const cond = serializedPrelude.length > 0 ? " " + serializedPrelude : "";
    if (!this._block) return `@${this._name}${cond};`;
    const childRules = this._childRules || [];
    if (childRules.length > 0) return serializeGroupingRule(this._name, cond.trim(), childRules);
    const blockContentText = serialize(this._block.value).trim();
    if (!blockContentText) return `@${this._name}${cond} { }`;
    const indentedBody = blockContentText.split("\n").map((line) => "  " + line).join("\n");
    return `@${this._name}${cond} {
${indentedBody}
}`;
  }
};
var CSSCounterStyleRule = class extends CSSRule {
  /** @internal */
  _name;
  /** @internal */
  _declarations = [];
  /** @internal */
  _descriptors = {
    system: "",
    symbols: "",
    additiveSymbols: "",
    negative: "",
    prefix: "",
    suffix: "",
    range: "",
    pad: "",
    speakAs: "",
    fallback: ""
  };
  constructor(name, declarations = []) {
    super();
    this._name = name;
    this._declarations = declarations;
    for (const d of declarations) {
      const prop2 = COUNTER_STYLE_PROP_BY_DESCRIPTOR.get(d.name);
      if (prop2) this._descriptors[prop2] = Array.isArray(d.value) ? serialize(d.value).trim() : typeof d.value === "string" ? d.value : "";
    }
    hideInternalFields(this);
  }
  get name() {
    return this._name;
  }
  set name(value) {
    this._name = value;
  }
  get type() {
    return 11;
  }
  get cssText() {
    const decls = this._declarations.map((d) => {
      const valStr = Array.isArray(d.value) ? serialize(d.value).trim() : typeof d.value === "string" ? d.value : "";
      return `${d.name}: ${valStr};`;
    }).join(" ");
    return decls.length > 0 ? `@counter-style ${this._name} { ${decls} }` : `@counter-style ${this._name} {}`;
  }
  set cssText(_value) {
  }
};
for (const prop2 of COUNTER_STYLE_PROP_BY_DESCRIPTOR.values()) Object.defineProperty(CSSCounterStyleRule.prototype, prop2, {
  get() {
    return this._descriptors[prop2];
  },
  set(value) {
    this._descriptors[prop2] = value;
  },
  enumerable: true,
  configurable: true
});
var CSSFontFeatureValuesMap = class {
  /** @internal */
  _map = /* @__PURE__ */ new Map();
  constructor() {
    hideInternalFields(this);
  }
  get size() {
    return this._map.size;
  }
  get(featureValueName) {
    return this._map.get(featureValueName);
  }
  set(featureValueName, values) {
    this._map.set(featureValueName, Array.isArray(values) ? values.map(Number) : [
      Number(values)
    ]);
  }
  has(featureValueName) {
    return this._map.has(featureValueName);
  }
  delete(featureValueName) {
    return this._map.delete(featureValueName);
  }
  clear() {
    this._map.clear();
  }
  entries() {
    return this._map.entries();
  }
  keys() {
    return this._map.keys();
  }
  values() {
    return this._map.values();
  }
  forEach(callbackfn, thisArg) {
    this._map.forEach((value, key2) => callbackfn.call(thisArg, value, key2, this));
  }
  [Symbol.iterator]() {
    return this._map[Symbol.iterator]();
  }
};
var CSSFontFeatureValuesRule = class extends CSSRule {
  /** @internal */
  _fontFamily;
  constructor(fontFamily) {
    super();
    this._fontFamily = fontFamily;
    for (const [, prop2] of FONT_FEATURE_VALUE_MAP_DEFS) this[`_${prop2}`] = new CSSFontFeatureValuesMap();
    hideInternalFields(this);
  }
  get fontFamily() {
    return this._fontFamily;
  }
  set fontFamily(value) {
    this._fontFamily = value;
  }
  get type() {
    return 14;
  }
  get cssText() {
    const blocks = [];
    for (const [atName, prop2] of FONT_FEATURE_VALUE_MAP_DEFS) {
      const map = this[prop2];
      if (map && map.size > 0) {
        const entries2 = Array.from(map.entries(), ([k, v]) => `${k}: ${v.join(" ")};`).join(" ");
        blocks.push(`@${atName} { ${entries2} }`);
      }
    }
    const body = blocks.length > 0 ? ` { ${blocks.join(" ")} }` : " {}";
    return `@font-feature-values ${this._fontFamily}${body}`;
  }
  set cssText(_value) {
  }
};
for (const [, prop2] of FONT_FEATURE_VALUE_MAP_DEFS) Object.defineProperty(CSSFontFeatureValuesRule.prototype, prop2, {
  get() {
    return this[`_${prop2}`];
  },
  enumerable: true,
  configurable: true
});
var CSSPositionTryRule = class extends CSSRule {
  /** @internal */
  _name;
  /** @internal */
  _style;
  constructor(name, declarations, internalToken) {
    if (internalToken !== INTERNAL_RULE_TOKEN) throw new TypeError("Illegal constructor");
    super();
    this._name = name;
    this._style = new CSSPositionTryDescriptors(declarations, PAGE_DESCRIPTORS_INTERNAL);
    this._style._parentRule = this;
    hideInternalFields(this);
  }
  get name() {
    return serializeIdentifier(this._name);
  }
  get style() {
    return this._style;
  }
  set style(value) {
    this._style.cssText = value;
  }
  get cssText() {
    const body = this._style.cssText.trim();
    return `@position-try ${this.name} { ${body ? body + " " : ""}}`;
  }
  set cssText(_value) {
  }
};
for (const ctor of [
  CSSAtRule,
  CSSConditionRule,
  CSSFontFeatureValuesMap,
  CSSMediaRule,
  CSSSupportsRule,
  CSSContainerRule,
  CSSLayerBlockRule,
  CSSLayerStatementRule,
  CSSStartingStyleRule,
  CSSViewTransitionRule,
  CSSKeyframesRule,
  CSSKeyframeRule,
  CSSNestedDeclarations,
  CSSMarginRule,
  CSSImportRule,
  CSSNamespaceRule,
  CSSPropertyRule,
  CSSScopeRule,
  CSSCounterStyleRule,
  CSSFontFeatureValuesRule,
  CSSCustomMediaRule,
  CSSFontFaceRule,
  CSSPageRule,
  CSSPositionTryRule
]) applyWebIDLInterface(ctor);
var ArrayTokenStream = class {
  tokens;
  index = 0;
  constructor(tokens) {
    this.tokens = tokens;
  }
  next() {
    const token = this.peek();
    if (token.type !== "EOF") this.index++;
    return token;
  }
  peek() {
    return this.tokens[this.index] || {
      type: "EOF",
      value: ""
    };
  }
};
var ArrayComponentValueStream = class {
  values;
  index = 0;
  constructor(values) {
    this.values = values;
  }
  next() {
    const val = this.peek();
    if (val.type !== "EOF") this.index++;
    return val;
  }
  peek() {
    return this.values[this.index] || {
      type: "EOF",
      value: ""
    };
  }
  get position() {
    return this.index;
  }
  set position(pos) {
    this.index = pos;
  }
  slice(start, end) {
    return this.values.slice(start, end);
  }
};
var LazyComponentValueStream = class {
  fetchNext;
  mirrorToken;
  buffer = [];
  index = 0;
  done = false;
  terminator = null;
  constructor(fetchNext, mirrorToken) {
    this.fetchNext = fetchNext;
    this.mirrorToken = mirrorToken;
  }
  next() {
    const val = this.peek();
    if (val.type !== "EOF") this.index++;
    return val;
  }
  peek() {
    if (this.index < this.buffer.length) return this.buffer[this.index];
    if (this.done) return {
      type: "EOF",
      value: ""
    };
    const val = this.fetchNext();
    if (val.type === this.mirrorToken) {
      this.terminator = val;
      this.done = true;
      return {
        type: "EOF",
        value: ""
      };
    }
    if (val.type === "EOF") {
      this.done = true;
      return val;
    }
    this.buffer.push(val);
    return val;
  }
  get position() {
    return this.index;
  }
  set position(pos) {
    if (pos > this.buffer.length) throw new Error("Cannot seek past buffered content in LazyComponentValueStream");
    this.index = pos;
  }
  slice(start, end) {
    return this.buffer.slice(start, end);
  }
};
function getComponentValueStartIndex(item) {
  if (!item) return void 0;
  return item.type === "simple-block" ? item.associatedToken?.startIndex : "startIndex" in item && typeof item.startIndex === "number" ? item.startIndex : void 0;
}
function getComponentValueEndIndex(item) {
  if (!item) return void 0;
  return item.type === "simple-block" ? item.endIndex ?? item.associatedToken?.endIndex : "endIndex" in item && typeof item.endIndex === "number" ? item.endIndex : void 0;
}
function trimComponentValues(values, trimEof = false) {
  let start = 0;
  while (start < values.length && (values[start].type === "whitespace" || values[start].type === "comment")) start++;
  let end = values.length - 1;
  while (end >= start && (values[end].type === "whitespace" || values[end].type === "comment" || trimEof && values[end].type === "EOF")) end--;
  return start > end ? [] : values.slice(start, end + 1);
}
function splitComponentValuesByComma(values, allowDelimComma = false) {
  const result = [
    []
  ];
  for (const v of values) if (v.type === "comma" || allowDelimComma && v.type === "delim" && v.value === ",") result.push([]);
  else result[result.length - 1].push(v);
  return result;
}
function extractUriFromComponentValue(token) {
  if (token.type === "string") return token.value;
  if (token.type === "url") return token.value;
  if (token.type === "function" && token.name === "url") {
    const fn = token;
    const urlArg = fn.value.find((v) => v.type === "string");
    if (urlArg) return urlArg.value;
    return fn.value.map((v) => serialize([
      v
    ])).join("").trim();
  }
  return null;
}
function splitLeadingDeclarations(blockContents) {
  const declarations = [];
  const nestedRules = [];
  for (let i = 0; i < blockContents.length; i++) {
    const item = blockContents[i];
    if (i === 0 && item instanceof CSSNestedDeclarations) declarations.push(...item.style._rawDeclarations);
    else nestedRules.push(item);
  }
  return {
    declarations,
    nestedRules
  };
}
var CSS_WIDE_KEYWORDS$1 = /* @__PURE__ */ new Set("initial,inherit,unset,revert,revert-layer,default".split(","));
var KEYFRAMES_DISALLOWED_NAMES = /* @__PURE__ */ new Set("none,initial,inherit,unset,revert,default".split(","));
function isValidDashedIdent(name) {
  return typeof name === "string" && name.startsWith("--") && name !== "--" && !/\s/.test(name);
}
function isCustomPropertyDeclaration(prelude) {
  let idx = 0;
  while (idx < prelude.length && prelude[idx].type === "whitespace") idx++;
  if (idx >= prelude.length) return false;
  const firstNonWs = prelude[idx++];
  while (idx < prelude.length && prelude[idx].type === "whitespace") idx++;
  if (idx >= prelude.length) return false;
  const secondNonWs = prelude[idx++];
  return firstNonWs.type === "ident" && firstNonWs.value.startsWith("--") && secondNonWs.type === "colon";
}
var Parser2 = class Parser3 {
  tokens;
  errors = [];
  declaredNamespaces = /* @__PURE__ */ new Set();
  static AT_RULE_HANDLERS = {
    media: (parser, rule, block2, nested) => parser.handleGroupingAtRule(rule, block2, nested || false, CSSMediaRule),
    "font-face": (parser, rule, block2) => block2 ? parser.handleFontFaceRule(rule, block2) : null,
    page: (parser, rule, block2) => block2 ? parser.handlePageRule(rule, block2) : null,
    property: (parser, rule, block2) => block2 ? parser.handlePropertyRule(rule, block2) : null,
    supports: (parser, rule, block2, nested) => {
      if (!isGrammaticallyValidSupportsCondition(rule.prelude)) return null;
      return parser.handleGroupingAtRule(rule, block2, nested || false, CSSSupportsRule);
    },
    container: (parser, rule, block2, nested) => parser.handleGroupingAtRule(rule, block2, nested || false, CSSContainerRule),
    layer: (parser, rule, block2, nested) => parser.handleLayerRule(rule, block2, nested || false),
    "starting-style": (parser, rule, block2, nested) => parser.handleGroupingAtRule(rule, block2, nested || false, CSSStartingStyleRule),
    scope: (parser, rule, block2, nested) => parser.handleScopeRule(rule, block2, nested || false),
    "view-transition": (parser, rule, block2) => block2 ? parser.handleViewTransitionRule(rule, block2) : null,
    import: (parser, rule) => parser.handleImportRule(rule),
    namespace: (parser, rule) => parser.handleNamespaceRule(rule),
    "counter-style": (parser, rule, block2) => block2 ? parser.handleCounterStyleRule(rule, block2) : null,
    "font-feature-values": (parser, rule, block2) => block2 ? parser.handleFontFeatureValuesRule(rule, block2) : null,
    "custom-media": (parser, rule) => parser.handleCustomMediaRule(rule),
    "position-try": (parser, rule, block2) => block2 ? parser.handlePositionTryRule(rule, block2) : null
  };
  getAtRuleHandler(name) {
    if (MARGIN_RULE_NAMES.has(name)) return (parser, rule, block2) => block2 ? parser.handleMarginRule(rule, block2) : null;
    if (name === "keyframes" || name.endsWith("-keyframes")) return (parser, rule, block2) => block2 ? parser.handleKeyframesRule(rule, block2) : null;
    return Parser3.AT_RULE_HANDLERS[name];
  }
  static NESTED_GROUP_AT_RULES = /* @__PURE__ */ new Set("media,supports,container,layer,scope,starting-style,keyframes,property,counter-style,font-feature-values,view-transition,position-try".split(","));
  isSupportedAtRule(name, nested = false) {
    const lower = name.toLowerCase();
    if (lower === "charset") return false;
    if (lower === "mediaall") return false;
    if (lower.startsWith("--")) return false;
    if (MARGIN_RULE_NAMES.has(lower)) return true;
    if (nested) {
      if (lower.endsWith("-keyframes")) return true;
      return Parser3.NESTED_GROUP_AT_RULES.has(lower);
    }
    return true;
  }
  options;
  lineStarts;
  constructor(tokens, options = {}) {
    this.options = options;
    this.tokens = Array.isArray(tokens) ? new ArrayTokenStream(tokens) : tokens;
  }
  getLineStarts() {
    if (this.lineStarts) return this.lineStarts;
    const starts = [
      0
    ];
    if (this.options.source) {
      const s = this.options.source.replace(/\r\n|\r|\f/g, "\n");
      let pos = 0;
      while ((pos = s.indexOf("\n", pos)) !== -1) starts.push(++pos);
    }
    return this.lineStarts = starts;
  }
  getLineColumn(start) {
    if (start <= 0) return {
      line: 1,
      column: 1
    };
    const starts = this.getLineStarts();
    let low = 0;
    let high = starts.length - 1;
    while (low <= high) {
      const mid = low + high >> 1;
      if (starts[mid] <= start) low = mid + 1;
      else high = mid - 1;
    }
    const lineIdx = high >= 0 ? high : 0;
    return {
      line: lineIdx + 1,
      column: start - starts[lineIdx] + 1
    };
  }
  makeLocation(start, end, bodyStart, bodyEnd) {
    const getLineCol = (offset) => this.getLineColumn(offset);
    return {
      start,
      end,
      bodyStart,
      bodyEnd,
      get line() {
        return getLineCol(start).line;
      },
      get column() {
        return getLineCol(start).column;
      }
    };
  }
  createBlockLocation(start, block2) {
    const end = block2.endIndex ?? block2.associatedToken.startIndex ?? start;
    const bodyStart = block2.associatedToken.endIndex;
    const bodyEnd = block2.endIndex !== void 0 ? block2.isClosed ? block2.endIndex - 1 : block2.endIndex : void 0;
    return this.makeLocation(start, end, bodyStart, bodyEnd);
  }
  reportError(message, token) {
    this.errors.push({
      message,
      token
    });
  }
  get nextToken() {
    return this.tokens.peek();
  }
  /** @internal */
  consumeToken() {
    return this.tokens.next();
  }
  discardToken() {
    this.tokens.next();
  }
  skipWhitespace() {
    while (this.nextToken.type === "whitespace") this.discardToken();
  }
  parseComponentValues() {
    const values = [];
    while (this.nextToken.type !== "EOF") values.push(this.consumeComponentValue());
    return values;
  }
  parseCommaSeparatedListOfComponentValues() {
    return splitComponentValuesByComma(this.parseComponentValues());
  }
  parseStyleSheet() {
    const rules = this.consumeListOfRules(true);
    return CSSStyleSheet.createInternal(rules, (text) => this.parseRule(text));
  }
  parseRule(ruleString) {
    const errors = [];
    const tokens = tokenize(ruleString, false, errors);
    const parser = new Parser3(tokens, this.options);
    parser.errors.push(...errors);
    const rule = parser.consumeRule();
    parser.ensureEOF();
    return rule;
  }
  parseStyleAttribute() {
    return new CSSStyleDeclaration2(this.consumeDeclarationsFromBlockContents(this.parseComponentValues()));
  }
  parseStyleSheetContents() {
    return this.consumeListOfRules(true);
  }
  parseBlockContents() {
    return this.consumeBlockContents(new ArrayComponentValueStream(this.parseComponentValues()), true, false);
  }
  parseDeclaration() {
    this.skipWhitespace();
    if (this.nextToken.type !== "ident") return null;
    const stream = new LazyComponentValueStream(() => this.consumeComponentValue(), "EOF");
    const decl = this.consumeDeclarationFromStream(stream);
    if (!decl) return null;
    this.skipWhitespace();
    return this.nextToken.type === "EOF" ? decl : null;
  }
  parseComponentValue() {
    this.skipWhitespace();
    if (this.nextToken.type === "EOF") return null;
    const value = this.consumeComponentValue();
    this.skipWhitespace();
    return this.nextToken.type === "EOF" ? value : null;
  }
  consumeListOfRules(topLevel) {
    const rules = [];
    while (true) {
      const token = this.nextToken;
      if (token.type === "whitespace") this.discardToken();
      else if (token.type === "EOF") return rules;
      else if ((token.type === "CDO" || token.type === "CDC") && topLevel) this.discardToken();
      else {
        const rule = this.consumeRule();
        if (rule) rules.push(rule);
      }
    }
  }
  consumeRule(nested = false) {
    this.skipWhitespace();
    if (this.nextToken.type === "EOF") return null;
    return this.nextToken.type === "at-keyword" ? this.consumeAtRule(nested) : this.consumeQualifiedRule(nested);
  }
  finalizeAtRule(rule, block2, nested, location, isTopLevelTokenStream) {
    if (!this.isSupportedAtRule(rule.name, nested)) return null;
    const handler2 = this.getAtRuleHandler(rule.name);
    if (handler2) {
      const res = handler2(this, rule, block2, nested);
      if (res instanceof CSSRule && !res.location) res._location = location;
      return res;
    }
    if (nested) return null;
    if (block2 && isTopLevelTokenStream && this.options?.atRules?.[rule.name]) {
      const type = this.options.atRules[rule.name];
      if (type === "declaration") {
        const decls = this.consumeDeclarationsFromBlockContents(block2.value);
        const atRule2 = new CSSAtRule(rule.name, rule.prelude, block2, void 0, decls);
        atRule2._location = location;
        return atRule2;
      }
      if (type === "rule") {
        const childRules = this.consumeNestedRules(block2, false);
        const atRule2 = new CSSAtRule(rule.name, rule.prelude, block2, childRules);
        atRule2._location = location;
        return atRule2;
      }
    }
    let cssRules;
    if (block2 && !isTopLevelTokenStream) {
      rule.childRules = this.consumeBlockContents(new ArrayComponentValueStream(block2.value), nested);
      cssRules = rule.childRules;
    }
    const atRule = new CSSAtRule(rule.name, rule.prelude, block2, cssRules);
    atRule._location = location;
    return atRule;
  }
  consumeAtRule(nested = false) {
    const token = this.consumeToken();
    if (token.type !== "at-keyword") return null;
    const rule = {
      type: "at-rule",
      name: token.value,
      prelude: [],
      childRules: []
    };
    const start = token.startIndex ?? 0;
    while (true) {
      const next = this.nextToken;
      if (next.type === "semicolon" || next.type === "EOF") {
        const end = next.endIndex ?? next.startIndex ?? start;
        this.discardToken();
        return this.finalizeAtRule(rule, void 0, nested, this.makeLocation(start, end), true);
      } else if (next.type === "}") {
        if (nested) return null;
        this.consumeToken();
        rule.prelude.push(next);
      } else if (next.type === "{") {
        const block2 = this.consumeBlock(this.consumeToken());
        return this.finalizeAtRule(rule, block2, nested, this.createBlockLocation(start, block2), true);
      } else rule.prelude.push(this.consumeComponentValue());
    }
  }
  /** @internal */
  scopeContextDepth = 0;
  consumeNestedRules(block2, isNestedStyleRule) {
    const allowRelative = !isNestedStyleRule && this.scopeContextDepth > 0;
    return this.consumeBlockContents(new ArrayComponentValueStream(block2.value), isNestedStyleRule || allowRelative, isNestedStyleRule, allowRelative);
  }
  handleGroupingAtRule(rule, block2, nested, ctor) {
    if (!block2) return null;
    const childRules = this.consumeNestedRules(block2, nested);
    return new ctor(serialize(rule.prelude).trim(), childRules, parseRuleInBlock);
  }
  parseLayerNameFromTokens(tokens, forbidCssWide = false) {
    const trimmed = trimComponentValues(tokens, true);
    if (trimmed.length === 0 || trimmed.length % 2 === 0) return null;
    const parts = [];
    for (let i = 0; i < trimmed.length; i++) {
      const t = trimmed[i];
      if (i % 2 === 0) {
        if (t.type !== "ident" || forbidCssWide && CSS_WIDE_KEYWORDS$1.has(t.value.toLowerCase())) return null;
        parts.push(t.value);
      } else {
        if (t.type !== "delim" || t.value !== ".") return null;
        parts.push(".");
      }
    }
    return parts.join("");
  }
  handleLayerRule(rule, block2, nested = false) {
    if (block2) {
      const trimmed = trimComponentValues(rule.prelude, true);
      let layerName = "";
      if (trimmed.length > 0) {
        const parsed = this.parseLayerNameFromTokens(trimmed);
        if (parsed === null) return null;
        layerName = parsed;
      }
      return new CSSLayerBlockRule(layerName, this.consumeNestedRules(block2, nested), parseRuleInBlock);
    }
    const segments = splitComponentValuesByComma(rule.prelude);
    const nameList = [];
    for (const seg of segments) {
      const name = this.parseLayerNameFromTokens(seg);
      if (name === null) return null;
      nameList.push(name);
    }
    return nameList.length > 0 ? new CSSLayerStatementRule(nameList) : null;
  }
  parseScopeSelectorBlock(block2) {
    try {
      new SelectorParser(block2.value, {
        allowRelative: true,
        forbidPseudo: true,
        declaredNamespaces: this.declaredNamespaces
      }).parse();
      const text = serialize(block2.value).trim();
      return text ? `(${text})` : "";
    } catch {
      return null;
    }
  }
  handleScopeRule(rule, block2, _nested = false) {
    if (!block2) return null;
    this.scopeContextDepth++;
    let childRules;
    try {
      childRules = this.consumeBlockContents(new ArrayComponentValueStream(block2.value), true, false, true);
    } finally {
      this.scopeContextDepth--;
    }
    let startSelector = null;
    let endSelector = null;
    const prelude = rule.prelude;
    let i = 0;
    while (i < prelude.length && prelude[i].type === "whitespace") i++;
    if (i < prelude.length && prelude[i].type === "simple-block" && prelude[i].associatedToken.type === "(") {
      startSelector = this.parseScopeSelectorBlock(prelude[i]);
      if (startSelector === null) return null;
      i++;
    }
    while (i < prelude.length && prelude[i].type === "whitespace") i++;
    if (i < prelude.length && prelude[i].type === "ident" && String(prelude[i].value).toLowerCase() === "to") {
      i++;
      while (i < prelude.length && prelude[i].type === "whitespace") i++;
      if (i < prelude.length && prelude[i].type === "simple-block" && prelude[i].associatedToken.type === "(") {
        endSelector = this.parseScopeSelectorBlock(prelude[i]);
        if (endSelector === null) return null;
        i++;
      } else return null;
    }
    while (i < prelude.length && prelude[i].type === "whitespace") i++;
    if (i < prelude.length) return null;
    return new CSSScopeRule(startSelector, endSelector, childRules, parseRuleInScopeBlock);
  }
  handleViewTransitionRule(_rule, block2) {
    return new CSSViewTransitionRule(this.consumeDeclarationsFromBlockContents(block2.value));
  }
  parseKeyframeSelector(prelude) {
    const lists = splitComponentValuesByComma(prelude);
    const normalizedParts = [];
    for (const list of lists) {
      const trimmed = trimComponentValues(list);
      if (trimmed.length !== 1) return null;
      const v = trimmed[0];
      if (v.type === "ident") {
        const valStr = v.value.toLowerCase();
        if (valStr === "from") normalizedParts.push("0%");
        else if (valStr === "to") normalizedParts.push("100%");
        else return null;
      } else if (v.type === "percentage") {
        const val = v.value;
        if (val < 0 || val > 100) return null;
        normalizedParts.push(`${val}%`);
      } else return null;
    }
    return normalizedParts.length > 0 ? normalizedParts.join(", ") : null;
  }
  handleKeyframesRule(rule, block2) {
    const preludeClean = rule.prelude.filter((v) => v.type !== "whitespace" && v.type !== "comment");
    if (preludeClean.length !== 1) return null;
    const first = preludeClean[0];
    let keyframesName = "";
    if (first.type === "ident") {
      if (KEYFRAMES_DISALLOWED_NAMES.has(first.value.toLowerCase())) return null;
      keyframesName = first.value;
    } else if (first.type === "string" && first.value !== "") keyframesName = first.value;
    else return null;
    const keyframeRules = [];
    const stream = new ArrayComponentValueStream(block2.value);
    while (true) {
      const val = stream.peek();
      if (val.type === "whitespace" || val.type === "semicolon") {
        stream.next();
        continue;
      }
      if (val.type === "EOF") break;
      const prelude = [];
      let blockVal = null;
      while (true) {
        const next = stream.peek();
        if (next.type === "EOF") break;
        if (next.type === "simple-block" && next.associatedToken.type === "{") {
          blockVal = stream.next();
          break;
        }
        prelude.push(stream.next());
      }
      if (!blockVal) break;
      const selectorText = this.parseKeyframeSelector(prelude);
      if (selectorText) {
        const keyframeRule = new CSSKeyframeRule(selectorText, this.consumeDeclarationsFromBlockContents(blockVal.value));
        const kfStart = getComponentValueStartIndex(prelude[0]) ?? blockVal.associatedToken.startIndex ?? 0;
        keyframeRule._location = this.createBlockLocation(kfStart, blockVal);
        keyframeRules.push(keyframeRule);
      }
    }
    return new CSSKeyframesRule(keyframesName, keyframeRules);
  }
  handleFontFaceRule(_rule, block2) {
    return new CSSFontFaceRule(this.consumeDeclarationsFromBlockContents(block2.value));
  }
  handlePageRule(rule, block2) {
    const { declarations, nestedRules } = splitLeadingDeclarations(this.consumeBlockContents(new ArrayComponentValueStream(block2.value), true));
    return new CSSPageRule(serialize(rule.prelude).trim(), declarations, nestedRules, parseRule);
  }
  handleMarginRule(rule, block2) {
    return new CSSMarginRule(rule.name, this.consumeDeclarationsFromBlockContents(block2.value), INTERNAL_RULE_TOKEN);
  }
  handleCounterStyleRule(rule, block2) {
    return new CSSCounterStyleRule(serialize(rule.prelude).trim(), this.consumeDeclarationsFromBlockContents(block2.value));
  }
  handleFontFeatureValuesRule(rule, block2) {
    const fontFeatureRule = new CSSFontFeatureValuesRule(serialize(rule.prelude).trim());
    const stream = new ArrayComponentValueStream(block2.value);
    while (stream.peek().type !== "EOF") {
      const token = stream.peek();
      if (token.type === "whitespace" || token.type === "comment") {
        stream.next();
        continue;
      }
      if (token.type === "at-keyword") {
        const atToken = stream.next();
        const target = FONT_FEATURE_VALUE_BLOCKS[atToken.value.toLowerCase()];
        while (stream.peek().type === "whitespace" || stream.peek().type === "comment") stream.next();
        const next = stream.peek();
        if (next.type === "simple-block" && next.associatedToken.type === "{") {
          const childBlock = stream.next();
          if (target) for (const d of this.consumeDeclarationsFromBlockContents(childBlock.value)) {
            const values = d.value.filter((v) => v.type === "number").map((v) => v.value);
            fontFeatureRule[target].set(d.name, values);
          }
        }
      } else stream.next();
    }
    return fontFeatureRule;
  }
  handlePropertyRule(rule, block2) {
    const nonWsPrelude = trimComponentValues(rule.prelude, true);
    if (nonWsPrelude.length !== 1 || nonWsPrelude[0].type !== "ident") return null;
    const name = nonWsPrelude[0].value;
    if (!name.startsWith("--") || name === "--") return null;
    const declarations = this.consumeDeclarationsFromBlockContents(block2.value);
    let syntax = null;
    let inherits = null;
    let initialValue = null;
    for (const d of declarations) {
      const val = serialize(d.value).trim();
      const descName = d.name.toLowerCase();
      if (descName === "syntax") {
        const nonWsTokens = trimComponentValues(d.value, true);
        if (nonWsTokens.length === 1 && nonWsTokens[0].type === "string") syntax = nonWsTokens[0].value;
      } else if (descName === "inherits") {
        if (val === "true") inherits = true;
        else if (val === "false") inherits = false;
      } else if (descName === "initial-value") initialValue = val;
    }
    if (syntax === null || inherits === null) return null;
    if (ParseHooks.validatePropertyRuleDescriptor) ;
    else if (!isValidDashedIdent(name) || typeof syntax !== "string" || syntax.length === 0 || typeof inherits !== "boolean") return null;
    return new CSSPropertyRule(name, syntax, inherits, initialValue);
  }
  handlePositionTryRule(rule, block2) {
    const nonWsPrelude = trimComponentValues(rule.prelude, true);
    if (nonWsPrelude.length !== 1 || nonWsPrelude[0].type !== "ident") return null;
    const name = nonWsPrelude[0].value;
    if (!isValidDashedIdent(name)) return null;
    return new CSSPositionTryRule(name, this.consumeDeclarationsFromBlockContents(block2.value), INTERNAL_RULE_TOKEN);
  }
  parseImportScopeArgs(scopeArgs) {
    let scopeStart = null;
    let scopeEnd = null;
    let k = 0;
    while (k < scopeArgs.length && scopeArgs[k].type === "whitespace") k++;
    if (k < scopeArgs.length && scopeArgs[k].type === "simple-block" && scopeArgs[k].associatedToken.type === "(") {
      scopeStart = serialize(scopeArgs[k].value).trim();
      k++;
    } else {
      const startTokens = [];
      while (k < scopeArgs.length) {
        const tok = scopeArgs[k];
        if (tok.type === "ident" && String(tok.value).toLowerCase() === "to") break;
        startTokens.push(tok);
        k++;
      }
      const s = serialize(startTokens).trim();
      if (s) scopeStart = s;
    }
    while (k < scopeArgs.length && scopeArgs[k].type === "whitespace") k++;
    if (k < scopeArgs.length && scopeArgs[k].type === "ident" && String(scopeArgs[k].value).toLowerCase() === "to") {
      k++;
      while (k < scopeArgs.length && scopeArgs[k].type === "whitespace") k++;
      if (k < scopeArgs.length && scopeArgs[k].type === "simple-block" && scopeArgs[k].associatedToken.type === "(") scopeEnd = serialize(scopeArgs[k].value).trim();
      else {
        const e = serialize(scopeArgs.slice(k)).trim();
        if (e) scopeEnd = e;
      }
    }
    if (scopeStart) scopeStart = scopeStart.replace(/^\(/, "").replace(/\)$/, "").trim();
    if (scopeEnd) scopeEnd = scopeEnd.replace(/^\(/, "").replace(/\)$/, "").trim();
    return {
      scopeStart,
      scopeEnd
    };
  }
  handleImportRule(rule) {
    let href = "";
    let layerName = null;
    let supportsText = null;
    let isScoped = false;
    let scopeStart = null;
    let scopeEnd = null;
    const prelude = rule.prelude;
    let i = 0;
    while (i < prelude.length && prelude[i].type === "whitespace") i++;
    if (i < prelude.length) {
      const extracted = extractUriFromComponentValue(prelude[i]);
      if (extracted !== null) {
        href = extracted;
        i++;
      }
    }
    while (i < prelude.length) {
      while (i < prelude.length && prelude[i].type === "whitespace") i++;
      if (i >= prelude.length) break;
      const val = prelude[i];
      if (layerName === null && val.type === "ident" && val.value.toLowerCase() === "layer") {
        layerName = "";
        i++;
      } else if (layerName === null && val.type === "function" && val.name.toLowerCase() === "layer") {
        const fnTokens = val.value;
        if (fnTokens.some((t) => t.type === "whitespace")) break;
        const parsed = this.parseLayerNameFromTokens(fnTokens, true);
        if (parsed === null) break;
        layerName = parsed;
        i++;
      } else if (supportsText === null && val.type === "function" && val.name.toLowerCase() === "supports") {
        supportsText = serialize(val.value).trim();
        i++;
      } else if (!isScoped && val.type === "ident" && val.value.toLowerCase() === "scope") {
        isScoped = true;
        i++;
      } else if (!isScoped && val.type === "function" && val.name.toLowerCase() === "scope") {
        isScoped = true;
        ({ scopeStart, scopeEnd } = this.parseImportScopeArgs(val.value));
        i++;
      } else break;
    }
    const mediaText = serialize(prelude.slice(i)).trim();
    return new CSSImportRule(href, mediaText, layerName, supportsText, scopeStart, scopeEnd, isScoped, INTERNAL_RULE_TOKEN);
  }
  handleNamespaceRule(rule) {
    const tokens = rule.prelude.filter((t) => t.type !== "whitespace" && t.type !== "comment" && t.type !== "EOF");
    let prefix = "";
    let namespaceURI = "";
    if (tokens.length === 1) namespaceURI = extractUriFromComponentValue(tokens[0]) ?? "";
    else if (tokens.length >= 2) {
      if (tokens[0].type === "ident") {
        prefix = tokens[0].value;
        namespaceURI = extractUriFromComponentValue(tokens[1]) ?? "";
      } else namespaceURI = extractUriFromComponentValue(tokens[0]) ?? "";
    }
    const nsRule = new CSSNamespaceRule(prefix, namespaceURI, INTERNAL_RULE_TOKEN);
    this.declaredNamespaces.add(nsRule.prefix);
    return nsRule;
  }
  handleCustomMediaRule(rule) {
    const prelude = rule.prelude;
    let i = 0;
    while (i < prelude.length && prelude[i].type === "whitespace") i++;
    if (i >= prelude.length) return null;
    const nameToken = prelude[i];
    if (nameToken.type !== "ident" || !nameToken.value.startsWith("--")) return null;
    const name = nameToken.value;
    i++;
    const remainingTokens = prelude.slice(i).filter((v) => v.type !== "whitespace" && v.type !== "comment");
    let query2;
    if (remainingTokens.length === 0) query2 = new MediaList("");
    else if (remainingTokens.length === 1 && remainingTokens[0].type === "ident" && remainingTokens[0].value.toLowerCase() === "true") query2 = true;
    else if (remainingTokens.length === 1 && remainingTokens[0].type === "ident" && remainingTokens[0].value.toLowerCase() === "false") query2 = false;
    else {
      const mediaText = serialize(prelude.slice(i)).trim();
      const parsed = ParseHooks.parseMediaQueryList(mediaText);
      if (parsed.length === 0 || parsed.some((q) => q.invalid)) return null;
      query2 = new MediaList(mediaText);
    }
    return new CSSCustomMediaRule(name, query2);
  }
  consumeQualifiedRule(nested = false) {
    const prelude = [];
    while (true) {
      const next = this.nextToken;
      if (next.type === "EOF") {
        this.reportError("Unexpected EOF in qualified rule", next);
        return null;
      } else if (next.type === "}") {
        this.reportError("Unexpected } in qualified rule", next);
        if (nested) return null;
        this.consumeToken();
        prelude.push(next);
      } else if (next.type === "{") {
        if (isCustomPropertyDeclaration(prelude)) {
          this.reportError("Qualified rule prelude looks like a custom property", next);
          const blockToken2 = this.consumeToken();
          this.consumeBlock(blockToken2);
          return null;
        }
        const blockToken = this.consumeToken();
        const start = getComponentValueStartIndex(prelude[0]) ?? blockToken.startIndex ?? 0;
        const stream = new LazyComponentValueStream(() => this.consumeComponentValue(), "}");
        const blockContents = this.consumeBlockContents(stream, true);
        const term = stream.terminator;
        let end;
        if (term) end = term.endIndex ?? (term.startIndex !== void 0 ? term.startIndex + 1 : start);
        else {
          const eofPos = this.nextToken.startIndex ?? this.nextToken.endIndex;
          if (eofPos !== void 0) end = eofPos;
          else {
            const buffered = stream.slice(0, stream.position);
            end = (buffered.length > 0 ? getComponentValueEndIndex(buffered[buffered.length - 1]) : void 0) ?? blockToken.endIndex ?? blockToken.startIndex ?? start;
          }
        }
        const bodyStart = blockToken.endIndex;
        const bodyEnd = term ? term.startIndex ?? end : end;
        const location = this.makeLocation(start, end, bodyStart, bodyEnd);
        return this.createStyleRule(prelude, blockContents, nested, nested, location);
      } else prelude.push(this.consumeComponentValue());
    }
  }
  consumeDeclarationsFromBlockContents(values) {
    const stream = new ArrayComponentValueStream(values);
    const decls = [];
    while (true) {
      const val = stream.peek();
      if (val.type === "whitespace" || val.type === "semicolon") stream.next();
      else if (val.type === "EOF" || val.type === "}") break;
      else if (val.type === "at-keyword") this.consumeAtRuleFromStream(stream);
      else {
        const decl = this.consumeDeclarationFromStream(stream);
        if (decl) decls.push(decl);
        else while (true) {
          const next = stream.peek();
          if (next.type === "EOF" || next.type === "semicolon" || next.type === "}") break;
          stream.next();
        }
      }
    }
    return decls;
  }
  /** @internal */
  consumeBlockContents(stream, nested = false, isNestedStyleRule = nested, allowRelative = false) {
    const rules = [];
    let decls = [];
    const flushDecls = () => {
      if (decls.length > 0) {
        const nestedDecl = new CSSNestedDeclarations(decls);
        const start = decls[0].startIndex ?? 0;
        const end = decls[decls.length - 1].endIndex ?? start;
        nestedDecl._location = this.makeLocation(start, end, start, end);
        rules.push(nestedDecl);
        decls = [];
      }
    };
    while (true) {
      const val = stream.peek();
      if (val.type === "whitespace" || val.type === "semicolon") stream.next();
      else if (val.type === "EOF" || val.type === "}") break;
      else if (val.type === "at-keyword") {
        const atRule = this.consumeAtRuleFromStream(stream, isNestedStyleRule);
        if (atRule) {
          flushDecls();
          rules.push(atRule);
        }
      } else {
        const pos = stream.position;
        if (nested && this.isNestedDeclarationAhead(stream)) {
          const decl = this.consumeDeclarationFromStream(stream);
          if (decl) {
            if (stream.peek().type === "semicolon") {
              const semi = stream.next();
              if (semi.endIndex !== void 0) decl.endIndex = semi.endIndex;
            }
            decls.push(decl);
          }
        } else {
          stream.position = pos;
          const rule = this.consumeNestedQualifiedRuleFromStream(stream, isNestedStyleRule, "semicolon", allowRelative);
          flushDecls();
          if (rule) rules.push(rule);
        }
      }
    }
    flushDecls();
    return rules;
  }
  isNestedDeclarationAhead(stream) {
    const first = stream.peek();
    if (first.type !== "ident" || first.value === "--") return false;
    if (first.value.startsWith("--")) return true;
    const lookaheadPos = stream.position;
    try {
      stream.next();
      while (stream.peek().type === "whitespace") stream.next();
      if (stream.peek().type !== "colon") return false;
      stream.next();
      const lookaheadTokens = [
        first,
        {
          type: "colon",
          value: ":"
        }
      ];
      while (true) {
        const next = stream.peek();
        if (next.type === "EOF" || next.type === "}" || next.type === "semicolon") return true;
        if (next.type === "simple-block" && next.associatedToken?.type === "{") {
          const selectorCandidate = serialize(lookaheadTokens).trim();
          return Parser3.parseSelectorAST(selectorCandidate, {
            allowVendorPseudos: Boolean(this.options.allowVendorPseudos),
            allowUnknownPseudos: Boolean(this.options.allowUnknownPseudos)
          }) === null;
        }
        lookaheadTokens.push(stream.next());
      }
    } finally {
      stream.position = lookaheadPos;
    }
  }
  consumeDeclarationFromStream(stream) {
    const firstValue = stream.peek();
    if (firstValue.type !== "ident") return null;
    const startIndex = getComponentValueStartIndex(firstValue) ?? firstValue.startIndex;
    stream.next();
    const name = firstValue.value;
    if (name === "--") return null;
    while (stream.peek().type === "whitespace") stream.next();
    if (stream.peek().type !== "colon") return null;
    stream.next();
    while (stream.peek().type === "whitespace") stream.next();
    const declValue = [];
    while (true) {
      const val = stream.peek();
      if (val.type === "EOF" || val.type === "semicolon") break;
      if (!name.startsWith("--") && val.type === "simple-block" && val.associatedToken?.type === "{" && declValue.some((v) => v.type !== "whitespace")) {
        declValue.push(stream.next());
        break;
      }
      declValue.push(stream.next());
    }
    let important = false;
    const lastNonWsIndex = (end) => {
      let j = end;
      while (j >= 0 && declValue[j].type === "whitespace") j--;
      return j;
    };
    const lastNonWs = declValue[lastNonWsIndex(declValue.length - 1)];
    const endIndex = (lastNonWs && (getComponentValueEndIndex(lastNonWs) ?? lastNonWs.endIndex)) ?? firstValue.endIndex;
    const i1 = lastNonWsIndex(declValue.length - 1);
    const t1 = declValue[i1];
    if (i1 >= 0 && t1?.type === "ident" && t1.value.toLowerCase() === "important") {
      const i2 = lastNonWsIndex(i1 - 1);
      const t2 = declValue[i2];
      if (i2 >= 0 && t2?.type === "delim" && t2.value === "!") {
        important = true;
        declValue.splice(i2);
      }
    }
    while (declValue.length > 0 && declValue[declValue.length - 1].type === "whitespace") declValue.pop();
    if (name.startsWith("--")) {
      if (!validateDeclarationValue(declValue, true, true)) return null;
    } else {
      if (declValue.some((v) => v.type === "simple-block" && v.associatedToken.type === "{") && declValue.reduce((count, v) => v.type !== "whitespace" ? count + 1 : count, 0) > 1) return null;
      if (!validateDeclarationValue(declValue, true, false)) return null;
    }
    if (name.toLowerCase() === "unicode-range") {
      const text = getOriginalText(declValue);
      const errors = [];
      const reParser = new Parser3(tokenize(text, true, errors));
      reParser.errors.push(...errors);
      const reParsed = reParser.parseComponentValues();
      if (!isValidUnicodeRangeValue(reParsed)) return null;
      this.errors.push(...reParser.errors);
      declValue.splice(0, declValue.length, ...reParsed);
    }
    return {
      type: "declaration",
      name,
      value: declValue,
      important,
      raw: name.startsWith("--") ? getOriginalText(declValue) : void 0,
      startIndex,
      endIndex
    };
  }
  consumeNestedQualifiedRuleFromStream(stream, nested = true, stopToken, allowRelative = nested) {
    const prelude = [];
    while (true) {
      const val = stream.peek();
      if (val.type === "EOF" || val.type === "}" || stopToken && val.type === stopToken) return null;
      if (val.type === "simple-block" && val.associatedToken.type === "{") {
        stream.next();
        if (isCustomPropertyDeclaration(prelude)) {
          this.consumeRemnantsOfABadDeclaration(stream, nested);
          return null;
        }
        const block2 = val;
        const blockContents = this.consumeBlockContents(new ArrayComponentValueStream(block2.value), true);
        const start = getComponentValueStartIndex(prelude[0]) ?? block2.associatedToken.startIndex ?? 0;
        return this.createStyleRule(prelude, blockContents, nested, allowRelative, this.createBlockLocation(start, block2));
      }
      prelude.push(stream.next());
    }
  }
  consumeAtRuleFromStream(stream, nested = false) {
    const token = stream.next();
    if (token.type !== "at-keyword") return null;
    const rule = {
      type: "at-rule",
      name: token.value,
      prelude: [],
      childRules: []
    };
    const start = token.startIndex ?? 0;
    while (true) {
      const val = stream.peek();
      if (val.type === "semicolon") {
        const semiToken = stream.next();
        const end = semiToken.endIndex ?? semiToken.startIndex ?? start;
        return this.finalizeAtRule(rule, void 0, nested, this.makeLocation(start, end), false);
      } else if (val.type === "EOF" || val.type === "}") {
        const end = val.startIndex ?? start;
        return this.finalizeAtRule(rule, void 0, nested, this.makeLocation(start, end), false);
      } else if (val.type === "simple-block" && val.associatedToken.type === "{") {
        const block2 = stream.next();
        return this.finalizeAtRule(rule, block2, nested, this.createBlockLocation(start, block2), false);
      } else rule.prelude.push(stream.next());
    }
  }
  consumeRemnantsOfABadDeclaration(stream, nested = false) {
    while (true) {
      const val = stream.peek();
      if (val.type === "EOF" || val.type === "semicolon") {
        stream.next();
        break;
      } else if (val.type === "}" && nested) break;
      else stream.next();
    }
  }
  isValidSelector(prelude) {
    const trimmed = trimComponentValues(prelude);
    if (trimmed.length === 0) return false;
    const lastToken = trimmed[trimmed.length - 1];
    if (lastToken.type === "delim" && (lastToken.value === "." || lastToken.value === "#") || lastToken.type === "colon") return false;
    for (let i = 0; i < trimmed.length; i++) {
      const val = trimmed[i];
      if (val.type === "number" || val.type === "dimension") return false;
      if (val.type === "delim") {
        if (val.value === "#") return false;
        if (val.value === "." && (i + 1 >= trimmed.length || trimmed[i + 1].type !== "ident")) return false;
      }
      if (val.type === "colon" && i + 1 < trimmed.length) {
        const nextVal = trimmed[i + 1];
        if (nextVal.type !== "ident" && nextVal.type !== "function" && nextVal.type !== "colon") return false;
      }
    }
    return true;
  }
  createStyleRule(prelude, blockContents, isNested = false, allowRelative = isNested, location) {
    const { declarations, nestedRules } = splitLeadingDeclarations(blockContents);
    let selectorText = "";
    let selectorAST = null;
    if (isNested) {
      selectorText = this.normalizeNestedSelector(prelude);
      if (selectorText === "") return null;
      selectorAST = Parser3.parseSelectorAST(selectorText, {
        declaredNamespaces: this.declaredNamespaces,
        allowRelative: true,
        allowVendorPseudos: Boolean(this.options.allowVendorPseudos),
        allowUnknownPseudos: Boolean(this.options.allowUnknownPseudos)
      });
      if (selectorAST === null) return null;
    } else {
      if (!this.isValidSelector(prelude)) return null;
      try {
        selectorAST = new SelectorParser(prelude, {
          declaredNamespaces: this.declaredNamespaces,
          allowRelative,
          allowVendorPseudos: Boolean(this.options.allowVendorPseudos),
          allowUnknownPseudos: Boolean(this.options.allowUnknownPseudos)
        }).parse();
      } catch {
        return null;
      }
      selectorText = serialize(prelude).trim();
    }
    const rule = new CSSStyleRule(selectorText, declarations, nestedRules, parseRuleInBlock, selectorAST);
    if (location) rule._location = location;
    return rule;
  }
  static #consumeSelectorTokens(parser) {
    const prelude = [];
    while (true) {
      const next = parser.nextToken;
      if (next.type === "EOF") break;
      if (next.type === "{" || next.type === "}" || next.type === "at-keyword") return null;
      prelude.push(parser.consumeComponentValue());
    }
    return prelude;
  }
  static parseSelectorAST(text, declaredNamespacesOrOptions, allowRelative = false, allowVendorPseudos = false) {
    const isOptionsObj = declaredNamespacesOrOptions && !(declaredNamespacesOrOptions instanceof Set);
    const declaredNamespaces = isOptionsObj ? declaredNamespacesOrOptions.declaredNamespaces : declaredNamespacesOrOptions;
    const isRelative = isOptionsObj ? declaredNamespacesOrOptions.allowRelative ?? false : allowRelative;
    const vendorPseudos = isOptionsObj ? declaredNamespacesOrOptions.allowVendorPseudos ?? false : allowVendorPseudos;
    const unknownPseudos = isOptionsObj ? declaredNamespacesOrOptions.allowUnknownPseudos ?? false : false;
    const parser = new Parser3(tokenize(text), {
      allowVendorPseudos: vendorPseudos,
      allowUnknownPseudos: unknownPseudos
    });
    const prelude = Parser3.#consumeSelectorTokens(parser);
    if (prelude === null) return null;
    try {
      return new SelectorParser(prelude, {
        allowRelative: isRelative,
        declaredNamespaces,
        allowVendorPseudos: vendorPseudos,
        allowUnknownPseudos: unknownPseudos
      }).parse();
    } catch {
      return null;
    }
  }
  normalizeNestedSelector(prelude) {
    const segments = splitComponentValuesByComma(prelude, true);
    if (segments.length === 1 && segments[0].length === 0) return "";
    const hasAmpersand = (values) => values.some((val) => val.type === "delim" && val.value === "&" || val.type === "simple-block" && hasAmpersand(val.value) || val.type === "function" && hasAmpersand(val.value));
    const normalizedSegments = [];
    for (const segment of segments) {
      const trimmed = trimComponentValues(segment);
      if (trimmed.length === 0) return "";
      const firstNode = trimmed[0];
      const secondNode = trimmed[1];
      const startsWithCombinator = firstNode.type === "delim" && [
        ">",
        "+",
        "~"
      ].includes(firstNode.value) || firstNode.type === "delim" && firstNode.value === "|" && secondNode?.type === "delim" && secondNode.value === "|";
      const serialized = serialize(trimmed);
      normalizedSegments.push(startsWithCombinator || !hasAmpersand(trimmed) ? `& ${serialized}` : serialized);
    }
    return normalizedSegments.join(", ");
  }
  /** @internal */
  consumeBlock(startToken) {
    const block2 = {
      type: "simple-block",
      associatedToken: startToken,
      value: []
    };
    const mirror = getMirrorToken(startToken.type);
    while (true) {
      const next = this.nextToken;
      if (next.type === mirror) {
        block2.endIndex = next.endIndex ?? next.startIndex;
        block2.isClosed = true;
        this.discardToken();
        return block2;
      } else if (next.type === "EOF") {
        block2.endIndex = next.startIndex;
        block2.isClosed = false;
        this.reportError("Unexpected EOF in block", next);
        return block2;
      } else block2.value.push(this.consumeComponentValue());
    }
  }
  consumeFunction(nameToken) {
    const func = {
      type: "function",
      name: nameToken.value,
      value: []
    };
    while (true) {
      const next = this.nextToken;
      if (next.type === ")") {
        this.discardToken();
        return func;
      } else if (next.type === "EOF") {
        this.reportError("Unexpected EOF in function", next);
        return func;
      } else func.value.push(this.consumeComponentValue());
    }
  }
  consumeComponentValue() {
    const token = this.consumeToken();
    if (token.type === "{" || token.type === "[" || token.type === "(") return this.consumeBlock(token);
    if (token.type === "function") return this.consumeFunction(token);
    return token;
  }
  ensureEOF() {
    this.skipWhitespace();
    if (this.nextToken.type !== "EOF") throw new DOMException("Syntax error", "SyntaxError");
  }
  static parseSelector(text) {
    const prelude = Parser3.#consumeSelectorTokens(new Parser3(tokenize(text)));
    if (prelude === null) return null;
    return serialize(prelude).trim() || null;
  }
  static parseRuleText(text) {
    const parser = new Parser3(tokenize(text), {
      source: text
    });
    const rule = parser.consumeRule();
    if (!rule) throw new DOMException("Syntax error", "SyntaxError");
    parser.ensureEOF();
    return rule;
  }
  static parseStyleSheetText(text) {
    return new Parser3(tokenize(text), {
      source: text
    }).consumeListOfRules(true);
  }
};
function parseRuleInBlockText(text, nested = true, inScope = false) {
  const parser = new Parser2(tokenize(`{ ${text} }`));
  if (inScope) parser.scopeContextDepth = 1;
  const block2 = parser.consumeBlock(parser.consumeToken());
  const contents = parser.consumeBlockContents(new ArrayComponentValueStream(block2.value), inScope ? true : nested, inScope ? false : nested, inScope);
  if (contents.length !== 1) throw new DOMException("Syntax error", "SyntaxError");
  return contents[0];
}
function parseRuleInScopeBlockText(text) {
  return parseRuleInBlockText(text, true, true);
}
function isValidVarArg(func) {
  if ((func.name || ("value" in func && typeof func.value === "string" ? func.value : "")).toLowerCase() !== "var" || !Array.isArray(func.value)) return true;
  const args = func.value;
  const commaIndex = args.findIndex((t) => t.type === "comma");
  const nameTokens = (commaIndex !== -1 ? args.slice(0, commaIndex) : args).filter((t) => t.type !== "whitespace" && t.type !== "comment");
  if (nameTokens.length === 0) return false;
  if (nameTokens.length === 1 && nameTokens[0].type === "simple-block" && nameTokens[0].associatedToken?.type === "{") return nameTokens[0].value.some((t) => t.type !== "whitespace" && t.type !== "comment");
  return !nameTokens.some((t) => t.type === "simple-block" && t.associatedToken?.type === "{");
}
function validateDeclarationValue(values, isTopLevel = true, isCustomProperty = false) {
  for (const v of values) {
    if (v.type === "bad-string" || v.type === "bad-url" || v.type === ")" || v.type === "]" || v.type === "}") return false;
    if (isTopLevel && (v.type === "semicolon" || v.type === "delim" && v.value === "!")) return false;
    if (v.type === "simple-block") {
      if (!validateDeclarationValue(v.value, false, isCustomProperty)) return false;
    } else if (v.type === "function") {
      const func = v;
      if (!isCustomProperty && !isValidVarArg(func)) return false;
      if (Array.isArray(func.value) && !validateDeclarationValue(func.value, false, isCustomProperty)) return false;
    }
  }
  return true;
}
function parseRule(text) {
  return Parser2.parseRuleText(text);
}
function parseRuleInBlock(text, nested = true) {
  return parseRuleInBlockText(text, nested);
}
function parseRuleInScopeBlock(text) {
  return parseRuleInScopeBlockText(text);
}
function assembleUnicodeRanges(values) {
  const result = [];
  let i = 0;
  while (i < values.length && (values[i].type === "whitespace" || values[i].type === "comment")) i++;
  if (i >= values.length) return null;
  while (i < values.length) {
    const v = values[i];
    if (v.type === "unicode-range") {
      const tok = v;
      const start = tok.unicodeRangeStart ?? parseInt(tok.value.slice(2).split("-")[0], 16);
      const end = tok.unicodeRangeEnd ?? (tok.value.includes("-") ? parseInt(tok.value.split("-")[1], 16) : start);
      if (start > 1114111 || end > 1114111 || start > end) return null;
      result.push(v);
      i++;
    } else if (v.type === "ident" && (v.value.toLowerCase() === "u" || v.value.toLowerCase().startsWith("u+"))) {
      let text = "";
      if (v.value.toLowerCase() === "u") {
        i++;
        while (i < values.length && values[i].type === "comment") i++;
        let hasPlus = false;
        if (i < values.length && values[i].type === "delim" && values[i].value === "+") {
          hasPlus = true;
          i++;
          while (i < values.length && values[i].type === "comment") i++;
        } else if (i < values.length && (values[i].type === "number" || values[i].type === "dimension") && values[i].sign === "+") hasPlus = true;
        if (hasPlus) {
          let hexPart = "";
          while (i < values.length) {
            const t = values[i];
            if (t.type === "dimension") {
              const signStr = t.sign === "-" ? "-" : "";
              hexPart += signStr + Math.abs(t.value).toString(16) + (t.unit || "");
              i++;
            } else if (t.type === "number") {
              const signStr = t.sign === "-" ? "-" : "";
              hexPart += signStr + Math.abs(t.value).toString(16);
              i++;
            } else if (t.type === "ident" || t.type === "delim" && [
              "?",
              "-"
            ].includes(String(t.value))) {
              hexPart += String(t.value);
              i++;
            } else if (t.type === "comment") i++;
            else break;
          }
          text = `u+${hexPart}`;
        } else return null;
      } else {
        text = v.value;
        i++;
        while (i < values.length && values[i].type === "delim" && values[i].value === "?") {
          text += "?";
          i++;
        }
      }
      const match1 = /^u\+([0-9a-f]{1,6})(-([0-9a-f]{1,6}))?$/i.exec(text);
      if (match1) {
        const startHex = match1[1];
        const endHex = match1[3];
        const startNum = parseInt(startHex, 16);
        if (startNum > 1114111) return null;
        if (endHex !== void 0) {
          const endNum = parseInt(endHex, 16);
          if (endNum > 1114111 || endNum < startNum) return null;
          result.push({
            type: "unicode-range",
            value: `U+${startNum.toString(16).toUpperCase()}-${endNum.toString(16).toUpperCase()}`
          });
        } else result.push({
          type: "unicode-range",
          value: `U+${startNum.toString(16).toUpperCase()}`
        });
      } else {
        const match2 = /^u\+([0-9a-f]{0,5})(\?{1,6})$/i.exec(text);
        if (match2 && match2[1].length + match2[2].length <= 6) {
          const prefix = match2[1];
          const q = match2[2];
          const startHex = prefix + "0".repeat(q.length);
          const endHex = prefix + "F".repeat(q.length);
          const startNum = parseInt(startHex, 16);
          const endNum = parseInt(endHex, 16);
          if (startNum > 1114111 || endNum > 1114111) return null;
          result.push({
            type: "unicode-range",
            value: `U+${startNum.toString(16).toUpperCase()}-${endNum.toString(16).toUpperCase()}`
          });
        } else return null;
      }
    } else return null;
    while (i < values.length && (values[i].type === "whitespace" || values[i].type === "comment")) i++;
    if (i >= values.length || values[i].type === "EOF") break;
    if (values[i].type === "comma" || values[i].type === "delim" && values[i].value === ",") {
      result.push({
        type: "comma",
        value: ","
      });
      i++;
      while (i < values.length && (values[i].type === "whitespace" || values[i].type === "comment")) i++;
      if (i >= values.length) return null;
    } else return null;
  }
  return result;
}
function isValidUnicodeRangeValue(values) {
  return assembleUnicodeRanges(values) !== null;
}
function parseStyleAttribute(tokens) {
  return new Parser2(tokens).parseStyleAttribute();
}
function consumeRule(tokens) {
  return new Parser2(tokens).consumeRule();
}
function consumeListOfRules(tokens, topLevel, options) {
  return new Parser2(tokens, options).consumeListOfRules(topLevel);
}
function parseComponentValues(tokens, errors) {
  const p = new Parser2(tokens);
  const res = p.parseComponentValues();
  return res;
}
Parser2.parseSelector;
var parseSelectorAST = Parser2.parseSelectorAST;
function validateCustomPropertyValue(values) {
  return validateDeclarationValue(values, true, true);
}
function parse$1(css, options) {
  return new Parser2(tokenize(css), {
    source: css,
    ...options
  }).parseStyleSheet();
}
CSSGroupingRule._parser = {
  parseRule,
  parseRuleInBlock,
  parseRuleInScopeBlock
};
var CSS_WIDE_KEYWORDS = /* @__PURE__ */ new Set("inherit,initial,unset,revert,revert-layer".split(","));
var LOGICAL_SHORTHANDS = /* @__PURE__ */ new Set("margin,padding,inset,scroll-margin,scroll-padding,border-width,border-style,border-color".split(","));
function createStyleProxy(target) {
  return new Proxy(target, {
    get(t, prop2) {
      if (typeof prop2 === "string") {
        if (!isNaN(Number(prop2))) {
          const index = Number(prop2);
          const decl = t._declarations[index];
          return decl ? decl.name : void 0;
        }
        if (prop2 in t && (typeof t[prop2] !== "undefined" || prop2.startsWith("_"))) return t[prop2];
        if (prop2.startsWith("--")) return t._allowCustomProperties ? t.getPropertyValue(prop2) : void 0;
        const isCustomProp = prop2.startsWith("--");
        let cssProp = prop2;
        if (!isCustomProp) {
          if (prop2 === "cssFloat") cssProp = "float";
          else cssProp = camelToDashed(prop2);
        }
        if (t._isPropertySupported(cssProp)) return t.getPropertyValue(cssProp);
      }
      return t[prop2];
    },
    set(t, prop2, value) {
      if (typeof prop2 === "string") {
        if (!isNaN(Number(prop2))) return false;
        if (prop2 in t && (typeof t[prop2] !== "undefined" || prop2.startsWith("_"))) {
          t[prop2] = value;
          return true;
        }
        if (prop2.startsWith("--")) {
          if (t._allowCustomProperties) t.setProperty(prop2, value);
          return true;
        }
        let cssProp = prop2;
        if (prop2 === "cssFloat") cssProp = "float";
        else cssProp = camelToDashed(prop2);
        if (t._isPropertySupported(cssProp)) {
          t.setProperty(cssProp, value);
          return true;
        }
      }
      t[prop2] = value;
      return true;
    },
    has(t, prop2) {
      if (typeof prop2 === "string") {
        if (!isNaN(Number(prop2))) {
          const index = Number(prop2);
          return index >= 0 && index < t._declarations.length;
        }
        if (prop2 in t) return true;
        if (prop2.startsWith("--")) return true;
        const dashed = camelToDashed(prop2);
        if (t._isPropertySupported(dashed)) return true;
        if (prop2 in SHORTHANDS) return true;
        for (const s of Object.values(SHORTHANDS)) if (s.longhands.includes(prop2)) return true;
      }
      return Reflect.has(t, prop2);
    },
    ownKeys(t) {
      return Array.from({
        length: t.length
      }, (_, i) => String(i));
    },
    getOwnPropertyDescriptor(t, prop2) {
      const i = typeof prop2 === "string" ? Number(prop2) : NaN;
      if (Number.isInteger(i) && i >= 0 && i < t.length && String(i) === prop2) return {
        value: t.item(i),
        writable: false,
        enumerable: true,
        configurable: true
      };
      const desc = Reflect.getOwnPropertyDescriptor(t, prop2);
      return desc ? {
        ...desc,
        enumerable: false
      } : void 0;
    }
  });
}
var CSSStyleDeclaration2 = class extends CSSStyleProperties {
  /** @internal */
  _declarations;
  /** @internal */
  _rawDeclarations;
  /** @internal */
  _declMap;
  /** @internal */
  _readonly = false;
  /** @internal */
  _parentRule = null;
  /** @internal */
  _onChange = null;
  get parentRule() {
    return this._parentRule;
  }
  get onChange() {
    return this._onChange;
  }
  set onChange(fn) {
    this._onChange = fn ?? null;
  }
  /** @internal */
  get _filterDeclarationsInConstructor() {
    return false;
  }
  /** @internal */
  get _allowCustomProperties() {
    return true;
  }
  /** @internal */
  get _allowImportant() {
    return true;
  }
  constructor(parentRuleOrDeclarations, onChangeOrReadonly) {
    super();
    this._declarations = [];
    this._rawDeclarations = [];
    this._declMap = /* @__PURE__ */ new Map();
    let declarations = [];
    if (Array.isArray(parentRuleOrDeclarations)) {
      declarations = parentRuleOrDeclarations;
      this._readonly = typeof onChangeOrReadonly === "boolean" ? onChangeOrReadonly : false;
      if (typeof onChangeOrReadonly === "function") this._onChange = onChangeOrReadonly;
    } else {
      this._parentRule = parentRuleOrDeclarations ?? null;
      this._readonly = typeof onChangeOrReadonly === "boolean" ? onChangeOrReadonly : false;
      if (typeof onChangeOrReadonly === "function") this._onChange = onChangeOrReadonly;
    }
    const addDeclarationRecursive = (decl, isTopLevel = false) => {
      if (decl.name === "--") return;
      if (decl.important && !this._allowImportant) return;
      const normalizedName = decl.name.startsWith("--") ? decl.name : decl.name.toLowerCase();
      if (normalizedName.startsWith("--") && !this._allowCustomProperties) return;
      if (this._filterDeclarationsInConstructor && !normalizedName.startsWith("--") && !this._isPropertySupported(normalizedName)) return;
      decl.name = normalizedName;
      if (isTopLevel) this._rawDeclarations.push(decl);
      const shorthand = SHORTHANDS[decl.name];
      if (shorthand) {
        if (!(serialize(decl.value).includes("var(") || serialize(decl.value).includes("env("))) {
          const expanded = shorthand.expand(decl.value);
          if (expanded) {
            for (const [lh, val] of Object.entries(expanded)) addDeclarationRecursive({
              type: "declaration",
              name: lh,
              value: val,
              important: decl.important,
              fromAll: decl.name === "all" || decl.fromAll
            });
            return;
          }
        }
      }
      this._addDeclaration(decl);
    };
    for (const d of declarations) addDeclarationRecursive(d, true);
    return createStyleProxy(this);
  }
  _addDeclaration(d) {
    const shorthand = SHORTHANDS[d.name];
    if (shorthand) {
      for (const lh of shorthand.longhands) if (this._declMap.has(lh)) {
        const existing = this._declMap.get(lh);
        if (existing.important && !d.important) continue;
        const index = this._declarations.indexOf(existing);
        if (index !== -1) this._declarations.splice(index, 1);
        this._declMap.delete(lh);
      }
    }
    if (this._declMap.has(d.name)) {
      const existing = this._declMap.get(d.name);
      if (existing.important && !d.important) return;
      const index = this._declarations.indexOf(existing);
      if (index !== -1) this._declarations.splice(index, 1);
      this._declarations.push(d);
      this._declMap.set(d.name, d);
    } else {
      this._declarations.push(d);
      this._declMap.set(d.name, d);
    }
  }
  get length() {
    return this._declarations.length;
  }
  item(index) {
    return this._declarations[index]?.name || "";
  }
  /** @internal */
  _getLonghandForContraction(lh) {
    const decl = this._getWinningDeclaration(lh);
    if (decl && decl.value.length > 0) return {
      value: decl.value,
      important: decl.important
    };
    return null;
  }
  getPropertyValue(property) {
    if (!property.startsWith("--")) property = property.toLowerCase();
    else if (!isValidDashedIdent(property)) return "";
    const shorthandLonghands = SHORTHANDS[property]?.longhands || SHORTHANDS_DATA[property];
    if (shorthandLonghands && shorthandLonghands.length > 0) {
      let allCssWide = null;
      let allMatch = true;
      let firstPrio = null;
      let allSamePriority = true;
      for (const lh of shorthandLonghands) {
        const val = this.getPropertyValue(lh);
        if (!val) {
          allMatch = false;
          break;
        }
        const prio = this.getPropertyPriority(lh);
        if (firstPrio === null) firstPrio = prio;
        else if (firstPrio !== prio) allSamePriority = false;
        const trimmed = val.trim().toLowerCase();
        if ([
          "initial",
          "inherit",
          "unset",
          "revert",
          "revert-layer"
        ].includes(trimmed)) {
          if (allCssWide === null) allCssWide = trimmed;
          else if (allCssWide !== trimmed) {
            allMatch = false;
            break;
          }
        } else {
          allMatch = false;
          break;
        }
      }
      if (allMatch && allCssWide && allSamePriority) return allCssWide;
    }
    const shorthand = SHORTHANDS[property];
    if (shorthand) {
      const longhandValues = {};
      let anySet = false;
      let important = null;
      let consistentImportant = true;
      const allLonghandsToCheck = getShorthandAllLonghands(shorthand);
      for (const lh of allLonghandsToCheck) {
        const item = this._getLonghandForContraction(lh);
        if (item && item.value.length > 0) {
          anySet = true;
          longhandValues[lh] = item.value;
          const isImp = item.important;
          if (important === null) important = isImp;
          else if (important !== isImp) consistentImportant = false;
        }
      }
      if (anySet && consistentImportant) {
        const wm2 = this.getPropertyValue("writing-mode") || "horizontal-tb";
        const dir = this.getPropertyValue("direction") || "ltr";
        const physicalToLogicalSet = /* @__PURE__ */ new Map();
        for (const lh of Object.keys(longhandValues)) {
          const physicalProp = resolveLogicalProperty(lh, wm2, dir);
          const decl = this._getWinningDeclaration(lh);
          if (physicalToLogicalSet.has(physicalProp)) {
            const other = physicalToLogicalSet.get(physicalProp);
            if (!(decl?.name === "all" || decl?.fromAll || other.decl?.name === "all" || other.decl?.fromAll)) {
              if (serialize(longhandValues[lh]).trim() !== serialize(longhandValues[other.lh]).trim()) return "";
            }
          }
          if (decl && decl.name !== "all" && !decl.fromAll) physicalToLogicalSet.set(physicalProp, {
            lh,
            decl
          });
          else if (!physicalToLogicalSet.has(physicalProp)) physicalToLogicalSet.set(physicalProp, {
            lh,
            decl
          });
        }
        const valuesForContractor = {};
        let anyLogical = false;
        const allLonghands = shorthand.logicalLonghands ? [
          ...shorthand.longhands,
          ...shorthand.logicalLonghands
        ] : shorthand.longhands;
        for (const lh of allLonghands) {
          const val = longhandValues[lh];
          if (val) {
            valuesForContractor[lh] = val;
            if (resolveLogicalProperty(lh, wm2, dir) !== lh) anyLogical = true;
            if (shorthand.logicalLonghands?.includes(lh)) anyLogical = true;
          }
        }
        const hasAllLonghands = shorthand.longhands.every((lh) => valuesForContractor[lh]);
        const hasAllLogicals = shorthand.logicalLonghands?.every((lh) => valuesForContractor[lh]);
        if (hasAllLonghands) {
          const res = shorthand.contract(valuesForContractor);
          if (res) return res;
        }
        if (hasAllLogicals && anyLogical) {
          let res = shorthand.contract(valuesForContractor);
          if (res && !res.startsWith("logical") && LOGICAL_SHORTHANDS.has(property) && !CSS_WIDE_KEYWORDS.has(res.trim().toLowerCase())) res = "logical " + res;
          return res || "";
        }
      }
      const directDecl = this._getWinningDeclaration(property);
      if (directDecl) {
        const directIdx = this._declarations.indexOf(directDecl);
        const allLonghands = getShorthandAllLonghands(shorthand);
        if (this._declarations.some((d, idx) => {
          if (!allLonghands.includes(d.name)) return false;
          if (d.important && !directDecl.important) return true;
          if (d.important === directDecl.important && idx > directIdx) return true;
          return false;
        })) return "";
        return serialize(directDecl.value).trim();
      }
      return "";
    }
    const winner = this._getWinningDeclaration(property);
    if (winner) {
      if (winner.name === "all") return serialize(winner.value);
      const isCustom = winner.name.startsWith("--");
      if (isCustom) {
        if (winner.raw !== void 0 && winner.raw.includes("/*")) return winner.raw.trim();
        const serialized = serialize(winner.value, isCustom).trim();
        if (serialized === "") return " ";
        return serialized;
      }
      if (winner.name === "font-family") return serializeFontFamily(winner.value);
      if (winner.name === "flex-basis" && serialize(winner.value).trim() === "0") return "0px";
      return serialize(winner.value, isCustom);
    }
    return "";
  }
  /** @internal */
  _getExactWinningDeclaration(property) {
    if (!property.startsWith("--")) property = property.toLowerCase();
    const isCoveredByAll = !property.startsWith("--") && property !== "direction" && property !== "unicode-bidi" && property !== "all";
    let winner = null;
    for (let i = this._declarations.length - 1; i >= 0; i--) {
      const d = this._declarations[i];
      const isMatch = d.name === property;
      const isAll = d.name === "all" && isCoveredByAll;
      if (isMatch || isAll) {
        if (!winner || d.important && !winner.important) {
          winner = d;
          if (winner.important) break;
        }
      }
    }
    return winner;
  }
  /** @internal */
  _getWinningDeclaration(property) {
    const exact = this._getExactWinningDeclaration(property);
    const shorthands = LONGHAND_TO_SHORTHAND[property];
    if (shorthands) for (const sh of shorthands) {
      const shDecl = this._getExactWinningDeclaration(sh);
      if (shDecl) {
        if (shDecl.important && (!exact || !exact.important)) return null;
        if (exact && !exact.important && !shDecl.important) {
          if (this._declarations.indexOf(shDecl) > this._declarations.indexOf(exact)) return null;
        }
      }
    }
    return exact;
  }
  getPropertyPriority(property) {
    if (!property.startsWith("--")) property = property.toLowerCase();
    const shorthand = SHORTHANDS[property];
    if (shorthand) {
      if (this.getPropertyValue(property) === "") return "";
      const checkSet = (longhands) => {
        let importantCount = 0;
        const values = {};
        for (const lh of longhands) {
          const item = this._getLonghandForContraction(lh);
          if (item && item.value.length > 0) {
            values[lh] = item.value;
            if (item.important) importantCount++;
          }
        }
        return {
          importantCount,
          values
        };
      };
      const primaryResult = checkSet(shorthand.longhands);
      if (primaryResult.importantCount === shorthand.longhands.length && shorthand.longhands.length > 0) {
        if (shorthand.contract(primaryResult.values)) return "important";
      }
      if (shorthand.logicalLonghands) {
        const logicalResult = checkSet(shorthand.logicalLonghands);
        if (logicalResult.importantCount === shorthand.logicalLonghands.length && shorthand.logicalLonghands.length > 0) {
          if (shorthand.contract(logicalResult.values)) return "important";
        }
      }
      if (shorthand.physicalLonghands) {
        const physicalResult = checkSet(shorthand.physicalLonghands);
        if (physicalResult.importantCount === shorthand.physicalLonghands.length && shorthand.physicalLonghands.length > 0) {
          if (shorthand.contract(physicalResult.values)) return "important";
        }
      }
      const directDecl = this._getWinningDeclaration(property);
      if (directDecl && directDecl.important) return "important";
      return "";
    }
    const winner = this._getWinningDeclaration(property);
    return winner && winner.important ? "important" : "";
  }
  setProperty(property, value, priority = "") {
    this._setPropertyInternal(property, value, priority, true, false);
  }
  /** @internal */
  _setPropertyInternal(property, value, priority = "", notify = true, fromAll = false) {
    if (this._readonly) throw new DOMException("Modification is disallowed", "NoModificationAllowedError");
    if (property === "--") return;
    if (property.startsWith("--") && !this._allowCustomProperties) return;
    if (!property.startsWith("--")) property = property.toLowerCase();
    if (!property.startsWith("--") && !this._isPropertySupported(property)) return;
    const normalizedPriority = (priority ?? "").trim().toLowerCase();
    if (normalizedPriority !== "" && normalizedPriority !== "important") return;
    const isImportant = normalizedPriority === "important";
    if (isImportant && !this._allowImportant) return;
    if (value === null || value === "") {
      this.removeProperty(property);
      return;
    }
    if (value === void 0 && !property.startsWith("--") && !CUSTOM_IDENT_PROPERTIES.has(property)) return;
    const valueStr = typeof value === "string" ? value : String(value);
    if (property.startsWith("--")) {
      if (!isValidDashedIdent(property)) return;
      const tokens2 = tokenize(valueStr);
      if (tokens2.some((t) => t.type === "bad-string" || t.type === "bad-url")) return;
      if (!validateCustomPropertyValue(parseComponentValues(tokens2))) return;
    }
    const tokens = tokenize(valueStr, property === "unicode-range");
    if (tokens.some((t) => t.type === "bad-string" || t.type === "bad-url")) return;
    if (property === "all") {
      this._declarations = this._declarations.filter((d) => d.name !== "all");
      this._declMap.delete("all");
    }
    const compVals = parseComponentValues(tokens);
    if (!property.startsWith("--")) {
      if (!validateDeclarationValue(compVals)) return;
    }
    const shorthand = SHORTHANDS[property];
    if (shorthand) {
      const hasVar = valueStr.includes("var(") || valueStr.includes("env(");
      if (!hasVar) {
        const expanded = shorthand.expand(compVals);
        if (expanded) {
          if (ParseHooks.validatePropertyValue) {
            for (const [lh, val] of Object.entries(expanded)) if (!ParseHooks.validatePropertyValue(lh, serialize(val), val)) ;
          }
          for (const [lh, val] of Object.entries(expanded)) this._setPropertyInternal(lh, serialize(val), normalizedPriority, false, property === "all" || fromAll);
          if (notify) {
            const allLh = getShorthandAllLonghands(shorthand);
            this._rawDeclarations = this._rawDeclarations.filter((d) => d.name !== property && !allLh.includes(d.name));
            this._rawDeclarations.push({
              type: "declaration",
              name: property,
              value: compVals,
              important: isImportant
            });
            this._onChange?.();
          }
          return;
        }
      }
      if (hasVar && validateDeclarationValue(compVals)) for (const lh of shorthand.longhands) this.removeProperty(lh);
      else if (!shorthand.stub) return;
    }
    const existing = this._declMap.get(property);
    const componentValues = parseComponentValues(tokens);
    if (property === "unicode-range") {
      const assembled = assembleUnicodeRanges(componentValues);
      if (!assembled) return;
      componentValues.splice(0, componentValues.length, ...assembled);
    }
    if (existing) {
      existing.value = componentValues;
      existing.important = isImportant;
      existing.fromAll = fromAll;
      if (property.startsWith("--")) existing.raw = valueStr ?? void 0;
      const idx = this._declarations.indexOf(existing);
      if (idx !== -1) {
        const info = LOGICAL_PROPERTY_INFO[property];
        if (this._declarations.slice(idx + 1).some((d) => {
          if (d.name === "all") return true;
          if (!info) return false;
          const otherInfo = LOGICAL_PROPERTY_INFO[d.name];
          return otherInfo && otherInfo.group === info.group && otherInfo.logic !== info.logic;
        })) {
          this._declarations.splice(idx, 1);
          this._declarations.push(existing);
        }
      }
    } else {
      const decl = {
        type: "declaration",
        name: property,
        value: componentValues,
        important: isImportant,
        fromAll: fromAll || void 0,
        raw: property.startsWith("--") ? valueStr ?? void 0 : void 0
      };
      this._declarations.push(decl);
      this._declMap.set(property, decl);
    }
    if (notify) {
      this._rawDeclarations = this._rawDeclarations.filter((d) => d.name !== property);
      this._rawDeclarations.push({
        type: "declaration",
        name: property,
        value: componentValues,
        important: isImportant,
        raw: property.startsWith("--") ? valueStr ?? void 0 : void 0
      });
      this._onChange?.();
    }
  }
  removeProperty(property) {
    if (this._readonly) throw new DOMException("Modification is disallowed", "NoModificationAllowedError");
    if (!property.startsWith("--")) property = property.toLowerCase();
    if (property === "all") {
      const value2 = this.getPropertyValue("all");
      let changed = false;
      this._rawDeclarations = this._rawDeclarations.filter((d) => d.name === "direction" || d.name === "unicode-bidi" || d.name.startsWith("--"));
      for (let i = this._declarations.length - 1; i >= 0; i--) {
        const d = this._declarations[i];
        if (d.name !== "direction" && d.name !== "unicode-bidi" && !d.name.startsWith("--")) {
          this._declarations.splice(i, 1);
          this._declMap.delete(d.name);
          changed = true;
        }
      }
      if (changed) this._onChange?.();
      return value2;
    }
    const shorthand = SHORTHANDS[property];
    if (shorthand) {
      const value2 = this.getPropertyValue(property);
      const allLh = shorthand.logicalLonghands ? [
        ...shorthand.longhands,
        ...shorthand.logicalLonghands
      ] : shorthand.longhands;
      this._rawDeclarations = this._rawDeclarations.filter((d) => d.name !== property && !allLh.includes(d.name));
      let changed = false;
      for (const lh of allLh) if (this._declMap.has(lh)) {
        const index3 = this._declarations.findIndex((d) => d.name === lh);
        if (index3 !== -1) {
          this._declarations.splice(index3, 1);
          this._declMap.delete(lh);
          changed = true;
        }
      }
      const index2 = this._declarations.findIndex((d) => d.name === property);
      if (index2 !== -1) {
        this._declarations.splice(index2, 1);
        this._declMap.delete(property);
        changed = true;
      }
      if (changed) this._onChange?.();
      return value2;
    }
    const value = this.getPropertyValue(property);
    this._rawDeclarations = this._rawDeclarations.filter((d) => d.name !== property);
    const index = this._declarations.findIndex((d) => d.name === property);
    if (index !== -1) {
      this._declarations.splice(index, 1);
      this._declMap.delete(property);
      this._onChange?.();
      return value;
    }
    return "";
  }
  get cssText() {
    if (this._declarations.length === 0) return "";
    return serializeDeclarations(this._declarations);
  }
  _applyCssText(value) {
    const tokens = tokenize(value);
    let newStyle;
    try {
      newStyle = parseStyleAttribute(tokens);
    } catch {
      return false;
    }
    if (!newStyle) return false;
    this._declarations.length = 0;
    this._rawDeclarations = newStyle._rawDeclarations.filter((d) => {
      if (d.important && !this._allowImportant) return false;
      if (d.name.startsWith("--")) return this._allowCustomProperties;
      return this._isPropertySupported(d.name.toLowerCase());
    });
    this._declMap.clear();
    for (const d of newStyle._declarations) {
      if (d.name === "--") continue;
      if (d.important && !this._allowImportant) continue;
      const normalizedName = d.name.startsWith("--") ? d.name : d.name.toLowerCase();
      if (normalizedName.startsWith("--") && !this._allowCustomProperties) continue;
      if (!normalizedName.startsWith("--") && !this._isPropertySupported(normalizedName)) continue;
      d.name = normalizedName;
      const shorthand = SHORTHANDS[d.name];
      if (shorthand) {
        if (!(serialize(d.value).includes("var(") || serialize(d.value).includes("env("))) {
          const expanded = shorthand.expand(d.value);
          if (expanded) {
            for (const [lh, val] of Object.entries(expanded)) this._addDeclaration({
              type: "declaration",
              name: lh,
              value: val,
              important: d.important,
              fromAll: d.name === "all" || d.fromAll
            });
            continue;
          }
        }
      }
      this._addDeclaration(d);
    }
    return true;
  }
  set cssText(value) {
    if (this._readonly) throw new DOMException("Modification is disallowed", "NoModificationAllowedError");
    if (this._applyCssText(value)) this._onChange?.(true);
  }
  /** @internal */
  _isPropertySupported(property) {
    return SUPPORTED_PROPERTIES.has(property);
  }
  *[Symbol.iterator]() {
    for (let i = 0; i < this.length; i++) yield this.item(i);
  }
};
applyWebIDLInterface(CSSStyleDeclaration2);
var CSSKeyframeStyleDeclaration = class extends CSSStyleDeclaration2 {
  /** @internal */
  get _filterDeclarationsInConstructor() {
    return true;
  }
  /** @internal */
  _isPropertySupported(property) {
    return property !== "animation-name" && super._isPropertySupported(property);
  }
};
var CSSFontFaceDescriptors = class extends CSSStyleDeclaration2 {
  /** @internal */
  _isPropertySupported(property) {
    return super._isPropertySupported(property) || FONT_FACE_DESCRIPTORS.has(property);
  }
};
var PAGE_DESCRIPTORS_INTERNAL = Symbol("CSSPageDescriptors.internal");
var CSSPageDescriptors = class extends CSSStyleDeclaration2 {
  /** @internal */
  get _filterDeclarationsInConstructor() {
    return true;
  }
  constructor(declarations, internalToken) {
    if (internalToken !== PAGE_DESCRIPTORS_INTERNAL) throw new TypeError("Illegal constructor");
    super(declarations);
  }
  /** @internal */
  _isPropertySupported(property) {
    return PAGE_ALLOWED_PROPERTIES.has(property);
  }
};
function defineDescriptorProperties(proto, dashedProps, skip) {
  for (const cssProp of dashedProps) {
    if (cssProp === skip) continue;
    const desc = {
      get() {
        return this.getPropertyValue(cssProp);
      },
      set(val) {
        this.setProperty(cssProp, val === null || val === void 0 ? "" : String(val));
      },
      enumerable: true,
      configurable: true
    };
    Object.defineProperty(proto, cssProp, desc);
    if (cssProp.includes("-")) {
      const camelProp = cssProp.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      Object.defineProperty(proto, camelProp, desc);
    }
  }
}
defineDescriptorProperties(CSSPageDescriptors.prototype, PAGE_DESCRIPTOR_PROPERTIES);
var CSSPositionTryDescriptors = class extends CSSStyleDeclaration2 {
  /** @internal */
  get _filterDeclarationsInConstructor() {
    return true;
  }
  /** @internal */
  get _allowCustomProperties() {
    return false;
  }
  /** @internal */
  get _allowImportant() {
    return false;
  }
  constructor(declarations, internalToken) {
    if (internalToken !== PAGE_DESCRIPTORS_INTERNAL) throw new TypeError("Illegal constructor");
    super(declarations);
  }
  /** @internal */
  _isPropertySupported(property) {
    return POSITION_TRY_ALLOWED_PROPERTIES.has(property);
  }
};
defineDescriptorProperties(CSSPositionTryDescriptors.prototype, POSITION_TRY_ALLOWED_PROPERTIES, "inset-area");
var CSSMarginDescriptors = class extends CSSStyleDeclaration2 {
};
applyWebIDLInterface(CSSFontFaceDescriptors);
applyWebIDLInterface(CSSPageDescriptors);
applyWebIDLInterface(CSSPositionTryDescriptors);
applyWebIDLInterface(CSSMarginDescriptors);
var tagName$e = "style";
var HTMLStyleElement = class extends TextElement {
  constructor(ownerDocument, localName = tagName$e) {
    super(ownerDocument, localName);
    this[SHEET] = null;
  }
  get sheet() {
    const sheet = this[SHEET];
    if (sheet !== null) {
      return sheet;
    }
    return this[SHEET] = parse$1(this.textContent);
  }
  get innerHTML() {
    return super.innerHTML || "";
  }
  set innerHTML(value) {
    super.textContent = value;
    this[SHEET] = null;
  }
  get innerText() {
    return super.innerText || "";
  }
  set innerText(value) {
    super.textContent = value;
    this[SHEET] = null;
  }
  get textContent() {
    return super.textContent || "";
  }
  set textContent(value) {
    super.textContent = value;
    this[SHEET] = null;
  }
};
registerHTMLClass(tagName$e, HTMLStyleElement);
var HTMLTimeElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "time") {
    super(ownerDocument, localName);
  }
  /**
   * @type {string}
   */
  get dateTime() {
    return stringAttribute.get(this, "datetime");
  }
  set dateTime(value) {
    stringAttribute.set(this, "datetime", value);
  }
};
registerHTMLClass("time", HTMLTimeElement);
var HTMLFieldSetElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "fieldset") {
    super(ownerDocument, localName);
  }
};
var HTMLEmbedElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "embed") {
    super(ownerDocument, localName);
  }
};
var HTMLHRElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "hr") {
    super(ownerDocument, localName);
  }
};
var HTMLProgressElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "progress") {
    super(ownerDocument, localName);
  }
};
var HTMLParagraphElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "p") {
    super(ownerDocument, localName);
  }
};
var HTMLTableElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "table") {
    super(ownerDocument, localName);
  }
};
var HTMLFrameSetElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "frameset") {
    super(ownerDocument, localName);
  }
};
var HTMLLIElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "li") {
    super(ownerDocument, localName);
  }
};
var HTMLBaseElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "base") {
    super(ownerDocument, localName);
  }
};
var HTMLDataListElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "datalist") {
    super(ownerDocument, localName);
  }
};
var tagName$d = "input";
var HTMLInputElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName$d) {
    super(ownerDocument, localName);
  }
  /* c8 ignore start */
  get autofocus() {
    return booleanAttribute.get(this, "autofocus") || -1;
  }
  set autofocus(value) {
    booleanAttribute.set(this, "autofocus", value);
  }
  get disabled() {
    return booleanAttribute.get(this, "disabled");
  }
  set disabled(value) {
    booleanAttribute.set(this, "disabled", value);
  }
  get name() {
    return this.getAttribute("name");
  }
  set name(value) {
    this.setAttribute("name", value);
  }
  get placeholder() {
    return this.getAttribute("placeholder");
  }
  set placeholder(value) {
    this.setAttribute("placeholder", value);
  }
  get type() {
    return this.getAttribute("type");
  }
  set type(value) {
    this.setAttribute("type", value);
  }
  get value() {
    return stringAttribute.get(this, "value");
  }
  set value(value) {
    stringAttribute.set(this, "value", value);
  }
};
registerHTMLClass(tagName$d, HTMLInputElement);
var HTMLParamElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "param") {
    super(ownerDocument, localName);
  }
};
var HTMLMediaElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "media") {
    super(ownerDocument, localName);
  }
};
var HTMLAudioElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "audio") {
    super(ownerDocument, localName);
  }
};
var tagName$c = "h1";
var HTMLHeadingElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName$c) {
    super(ownerDocument, localName);
  }
};
registerHTMLClass([
  tagName$c,
  "h2",
  "h3",
  "h4",
  "h5",
  "h6"
], HTMLHeadingElement);
var HTMLDirectoryElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "dir") {
    super(ownerDocument, localName);
  }
};
var HTMLQuoteElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "quote") {
    super(ownerDocument, localName);
  }
};
var Canvas = class {
  constructor(width, height) {
    this.width = width;
    this.height = height;
  }
  getContext() {
    return null;
  }
  toDataURL() {
    return "";
  }
};
var Canvas$1 = {
  createCanvas: (width, height) => new Canvas(width, height)
};
var { createCanvas } = Canvas$1;
var tagName$b = "canvas";
var HTMLCanvasElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName$b) {
    super(ownerDocument, localName);
    this[IMAGE] = createCanvas(300, 150);
  }
  get width() {
    return this[IMAGE].width;
  }
  set width(value) {
    numericAttribute.set(this, "width", value);
    this[IMAGE].width = value;
  }
  get height() {
    return this[IMAGE].height;
  }
  set height(value) {
    numericAttribute.set(this, "height", value);
    this[IMAGE].height = value;
  }
  getContext(type) {
    return this[IMAGE].getContext(type);
  }
  toDataURL(...args) {
    return this[IMAGE].toDataURL(...args);
  }
};
registerHTMLClass(tagName$b, HTMLCanvasElement);
var HTMLLegendElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "legend") {
    super(ownerDocument, localName);
  }
};
var tagName$a = "option";
var HTMLOptionElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName$a) {
    super(ownerDocument, localName);
  }
  /* c8 ignore start */
  get value() {
    return stringAttribute.get(this, "value");
  }
  set value(value) {
    stringAttribute.set(this, "value", value);
  }
  /* c8 ignore stop */
  get selected() {
    return booleanAttribute.get(this, "selected");
  }
  set selected(value) {
    const option = this.parentElement?.querySelector("option[selected]");
    if (option && option !== this) option.selected = false;
    booleanAttribute.set(this, "selected", value);
  }
};
registerHTMLClass(tagName$a, HTMLOptionElement);
var HTMLSpanElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "span") {
    super(ownerDocument, localName);
  }
};
var HTMLMeterElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "meter") {
    super(ownerDocument, localName);
  }
};
var HTMLVideoElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "video") {
    super(ownerDocument, localName);
  }
};
var HTMLTableCellElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "td") {
    super(ownerDocument, localName);
  }
};
var tagName$9 = "title";
var HTMLTitleElement = class extends TextElement {
  constructor(ownerDocument, localName = tagName$9) {
    super(ownerDocument, localName);
  }
};
registerHTMLClass(tagName$9, HTMLTitleElement);
var HTMLOutputElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "output") {
    super(ownerDocument, localName);
  }
};
var HTMLTableRowElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "tr") {
    super(ownerDocument, localName);
  }
};
var HTMLDataElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "data") {
    super(ownerDocument, localName);
  }
};
var HTMLMenuElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "menu") {
    super(ownerDocument, localName);
  }
};
var tagName$8 = "select";
var HTMLSelectElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName$8) {
    super(ownerDocument, localName);
  }
  get options() {
    let children = new NodeList();
    let { firstElementChild } = this;
    while (firstElementChild) {
      if (firstElementChild.tagName === "OPTGROUP") children.push(...firstElementChild.children);
      else children.push(firstElementChild);
      firstElementChild = firstElementChild.nextElementSibling;
    }
    return children;
  }
  /* c8 ignore start */
  get disabled() {
    return booleanAttribute.get(this, "disabled");
  }
  set disabled(value) {
    booleanAttribute.set(this, "disabled", value);
  }
  get name() {
    return this.getAttribute("name");
  }
  set name(value) {
    this.setAttribute("name", value);
  }
  /* c8 ignore stop */
  get value() {
    return this.querySelector("option[selected]")?.value;
  }
};
registerHTMLClass(tagName$8, HTMLSelectElement);
var HTMLBRElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "br") {
    super(ownerDocument, localName);
  }
};
var tagName$7 = "button";
var HTMLButtonElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName$7) {
    super(ownerDocument, localName);
  }
  /* c8 ignore start */
  get disabled() {
    return booleanAttribute.get(this, "disabled");
  }
  set disabled(value) {
    booleanAttribute.set(this, "disabled", value);
  }
  get name() {
    return this.getAttribute("name");
  }
  set name(value) {
    this.setAttribute("name", value);
  }
  get type() {
    return this.getAttribute("type");
  }
  set type(value) {
    this.setAttribute("type", value);
  }
};
registerHTMLClass(tagName$7, HTMLButtonElement);
var HTMLMapElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "map") {
    super(ownerDocument, localName);
  }
};
var HTMLOptGroupElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "optgroup") {
    super(ownerDocument, localName);
  }
};
var HTMLDListElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "dl") {
    super(ownerDocument, localName);
  }
};
var tagName$6 = "textarea";
var HTMLTextAreaElement = class extends TextElement {
  constructor(ownerDocument, localName = tagName$6) {
    super(ownerDocument, localName);
  }
  /* c8 ignore start */
  get disabled() {
    return booleanAttribute.get(this, "disabled");
  }
  set disabled(value) {
    booleanAttribute.set(this, "disabled", value);
  }
  get name() {
    return this.getAttribute("name");
  }
  set name(value) {
    this.setAttribute("name", value);
  }
  get placeholder() {
    return this.getAttribute("placeholder");
  }
  set placeholder(value) {
    this.setAttribute("placeholder", value);
  }
  get type() {
    return this.getAttribute("type");
  }
  set type(value) {
    this.setAttribute("type", value);
  }
  get value() {
    return this.textContent;
  }
  set value(content) {
    this.textContent = content;
  }
};
registerHTMLClass(tagName$6, HTMLTextAreaElement);
var HTMLFontElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "font") {
    super(ownerDocument, localName);
  }
};
var HTMLDivElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "div") {
    super(ownerDocument, localName);
  }
};
var tagName$5 = "link";
var HTMLLinkElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName$5) {
    super(ownerDocument, localName);
  }
  /* c8 ignore start */
  // copy paste from img.src, already covered
  get disabled() {
    return booleanAttribute.get(this, "disabled");
  }
  set disabled(value) {
    booleanAttribute.set(this, "disabled", value);
  }
  get href() {
    return stringAttribute.get(this, "href").trim();
  }
  set href(value) {
    stringAttribute.set(this, "href", value);
  }
  get hreflang() {
    return stringAttribute.get(this, "hreflang");
  }
  set hreflang(value) {
    stringAttribute.set(this, "hreflang", value);
  }
  get media() {
    return stringAttribute.get(this, "media");
  }
  set media(value) {
    stringAttribute.set(this, "media", value);
  }
  get rel() {
    return stringAttribute.get(this, "rel");
  }
  set rel(value) {
    stringAttribute.set(this, "rel", value);
  }
  get type() {
    return stringAttribute.get(this, "type");
  }
  set type(value) {
    stringAttribute.set(this, "type", value);
  }
};
registerHTMLClass(tagName$5, HTMLLinkElement);
var tagName$4 = "slot";
var HTMLSlotElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName$4) {
    super(ownerDocument, localName);
  }
  /* c8 ignore start */
  get name() {
    return this.getAttribute("name");
  }
  set name(value) {
    this.setAttribute("name", value);
  }
  assign() {
  }
  assignedNodes(options) {
    const isNamedSlot = !!this.name;
    const hostChildNodes = this.getRootNode().host?.childNodes ?? [];
    let slottables;
    if (isNamedSlot) {
      slottables = [
        ...hostChildNodes
      ].filter((node) => node.slot === this.name);
    } else {
      slottables = [
        ...hostChildNodes
      ].filter((node) => !node.slot);
    }
    if (options?.flatten) {
      const result = [];
      for (let slottable of slottables) {
        if (slottable.localName === "slot") {
          result.push(...slottable.assignedNodes({
            flatten: true
          }));
        } else {
          result.push(slottable);
        }
      }
      slottables = result;
    }
    return slottables.length ? slottables : [
      ...this.childNodes
    ];
  }
  assignedElements(options) {
    const slottables = this.assignedNodes(options).filter((n) => n.nodeType === 1);
    return slottables.length ? slottables : [
      ...this.children
    ];
  }
};
registerHTMLClass(tagName$4, HTMLSlotElement);
var HTMLFormElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "form") {
    super(ownerDocument, localName);
  }
};
var tagName$3 = "img";
var HTMLImageElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName$3) {
    super(ownerDocument, localName);
  }
  /* c8 ignore start */
  get alt() {
    return stringAttribute.get(this, "alt");
  }
  set alt(value) {
    stringAttribute.set(this, "alt", value);
  }
  get sizes() {
    return stringAttribute.get(this, "sizes");
  }
  set sizes(value) {
    stringAttribute.set(this, "sizes", value);
  }
  get src() {
    return stringAttribute.get(this, "src");
  }
  set src(value) {
    stringAttribute.set(this, "src", value);
  }
  get srcset() {
    return stringAttribute.get(this, "srcset");
  }
  set srcset(value) {
    stringAttribute.set(this, "srcset", value);
  }
  get title() {
    return stringAttribute.get(this, "title");
  }
  set title(value) {
    stringAttribute.set(this, "title", value);
  }
  get width() {
    return numericAttribute.get(this, "width");
  }
  set width(value) {
    numericAttribute.set(this, "width", value);
  }
  get height() {
    return numericAttribute.get(this, "height");
  }
  set height(value) {
    numericAttribute.set(this, "height", value);
  }
};
registerHTMLClass(tagName$3, HTMLImageElement);
var HTMLPreElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "pre") {
    super(ownerDocument, localName);
  }
};
var HTMLUListElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "ul") {
    super(ownerDocument, localName);
  }
};
var tagName$2 = "meta";
var HTMLMetaElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName$2) {
    super(ownerDocument, localName);
  }
  /* c8 ignore start */
  get name() {
    return stringAttribute.get(this, "name");
  }
  set name(value) {
    stringAttribute.set(this, "name", value);
  }
  get httpEquiv() {
    return stringAttribute.get(this, "http-equiv");
  }
  set httpEquiv(value) {
    stringAttribute.set(this, "http-equiv", value);
  }
  get content() {
    return stringAttribute.get(this, "content");
  }
  set content(value) {
    stringAttribute.set(this, "content", value);
  }
  get charset() {
    return stringAttribute.get(this, "charset");
  }
  set charset(value) {
    stringAttribute.set(this, "charset", value);
  }
  get media() {
    return stringAttribute.get(this, "media");
  }
  set media(value) {
    stringAttribute.set(this, "media", value);
  }
};
registerHTMLClass(tagName$2, HTMLMetaElement);
var HTMLPictureElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "picture") {
    super(ownerDocument, localName);
  }
};
var HTMLAreaElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "area") {
    super(ownerDocument, localName);
  }
};
var HTMLOListElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "ol") {
    super(ownerDocument, localName);
  }
};
var HTMLTableCaptionElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "caption") {
    super(ownerDocument, localName);
  }
};
var tagName$1 = "a";
var HTMLAnchorElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName$1) {
    super(ownerDocument, localName);
  }
  /* c8 ignore start */
  // copy paste from img.src, already covered
  get href() {
    return encodeURI(decodeURI(stringAttribute.get(this, "href"))).trim();
  }
  set href(value) {
    stringAttribute.set(this, "href", decodeURI(value));
  }
  get download() {
    return encodeURI(decodeURI(stringAttribute.get(this, "download")));
  }
  set download(value) {
    stringAttribute.set(this, "download", decodeURI(value));
  }
  get target() {
    return stringAttribute.get(this, "target");
  }
  set target(value) {
    stringAttribute.set(this, "target", value);
  }
  get type() {
    return stringAttribute.get(this, "type");
  }
  set type(value) {
    stringAttribute.set(this, "type", value);
  }
  get rel() {
    return stringAttribute.get(this, "rel");
  }
  set rel(value) {
    stringAttribute.set(this, "rel", value);
  }
};
registerHTMLClass(tagName$1, HTMLAnchorElement);
var HTMLLabelElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "label") {
    super(ownerDocument, localName);
  }
};
var HTMLUnknownElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "unknown") {
    super(ownerDocument, localName);
  }
};
var HTMLModElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "mod") {
    super(ownerDocument, localName);
  }
};
var HTMLDetailsElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "details") {
    super(ownerDocument, localName);
  }
};
var tagName = "source";
var HTMLSourceElement = class extends HTMLElement {
  constructor(ownerDocument, localName = tagName) {
    super(ownerDocument, localName);
  }
  /* c8 ignore start */
  get src() {
    return stringAttribute.get(this, "src");
  }
  set src(value) {
    stringAttribute.set(this, "src", value);
  }
  get srcset() {
    return stringAttribute.get(this, "srcset");
  }
  set srcset(value) {
    stringAttribute.set(this, "srcset", value);
  }
  get sizes() {
    return stringAttribute.get(this, "sizes");
  }
  set sizes(value) {
    stringAttribute.set(this, "sizes", value);
  }
  get type() {
    return stringAttribute.get(this, "type");
  }
  set type(value) {
    stringAttribute.set(this, "type", value);
  }
};
registerHTMLClass(tagName, HTMLSourceElement);
var HTMLTrackElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "track") {
    super(ownerDocument, localName);
  }
};
var HTMLMarqueeElement = class extends HTMLElement {
  constructor(ownerDocument, localName = "marquee") {
    super(ownerDocument, localName);
  }
};
var HTMLClasses = {
  HTMLElement,
  HTMLTemplateElement,
  HTMLHtmlElement,
  HTMLScriptElement,
  HTMLFrameElement,
  HTMLIFrameElement,
  HTMLObjectElement,
  HTMLHeadElement,
  HTMLBodyElement,
  HTMLStyleElement,
  HTMLTimeElement,
  HTMLFieldSetElement,
  HTMLEmbedElement,
  HTMLHRElement,
  HTMLProgressElement,
  HTMLParagraphElement,
  HTMLTableElement,
  HTMLFrameSetElement,
  HTMLLIElement,
  HTMLBaseElement,
  HTMLDataListElement,
  HTMLInputElement,
  HTMLParamElement,
  HTMLMediaElement,
  HTMLAudioElement,
  HTMLHeadingElement,
  HTMLDirectoryElement,
  HTMLQuoteElement,
  HTMLCanvasElement,
  HTMLLegendElement,
  HTMLOptionElement,
  HTMLSpanElement,
  HTMLMeterElement,
  HTMLVideoElement,
  HTMLTableCellElement,
  HTMLTitleElement,
  HTMLOutputElement,
  HTMLTableRowElement,
  HTMLDataElement,
  HTMLMenuElement,
  HTMLSelectElement,
  HTMLBRElement,
  HTMLButtonElement,
  HTMLMapElement,
  HTMLOptGroupElement,
  HTMLDListElement,
  HTMLTextAreaElement,
  HTMLFontElement,
  HTMLDivElement,
  HTMLLinkElement,
  HTMLSlotElement,
  HTMLFormElement,
  HTMLImageElement,
  HTMLPreElement,
  HTMLUListElement,
  HTMLMetaElement,
  HTMLPictureElement,
  HTMLAreaElement,
  HTMLOListElement,
  HTMLTableCaptionElement,
  HTMLAnchorElement,
  HTMLLabelElement,
  HTMLUnknownElement,
  HTMLModElement,
  HTMLDetailsElement,
  HTMLSourceElement,
  HTMLTrackElement,
  HTMLMarqueeElement
};
var voidElements = {
  test: () => true
};
var Mime = {
  "text/html": {
    docType: "<!DOCTYPE html>",
    ignoreCase: true,
    voidElements: /^(?:area|base|br|col|embed|hr|img|input|keygen|link|menuitem|meta|param|source|track|wbr)$/i
  },
  "image/svg+xml": {
    docType: '<?xml version="1.0" encoding="utf-8"?>',
    ignoreCase: false,
    voidElements
  },
  "text/xml": {
    docType: '<?xml version="1.0" encoding="utf-8"?>',
    ignoreCase: false,
    voidElements
  },
  "application/xml": {
    docType: '<?xml version="1.0" encoding="utf-8"?>',
    ignoreCase: false,
    voidElements
  },
  "application/xhtml+xml": {
    docType: '<?xml version="1.0" encoding="utf-8"?>',
    ignoreCase: false,
    voidElements
  }
};
var CustomEvent = class extends GlobalEvent {
  constructor(type, eventInitDict = {}) {
    super(type, eventInitDict);
    this.detail = eventInitDict.detail;
  }
};
var InputEvent = class extends GlobalEvent {
  constructor(type, inputEventInit = {}) {
    super(type, inputEventInit);
    this.inputType = inputEventInit.inputType;
    this.data = inputEventInit.data;
    this.dataTransfer = inputEventInit.dataTransfer;
    this.isComposing = inputEventInit.isComposing || false;
    this.ranges = inputEventInit.ranges;
  }
};
var ImageClass = (ownerDocument) => (
  /**
  * @implements globalThis.Image
  */
  class Image extends HTMLImageElement {
    constructor(width, height) {
      super(ownerDocument);
      switch (arguments.length) {
        case 1:
          this.height = width;
          this.width = width;
          break;
        case 2:
          this.height = height;
          this.width = width;
          break;
      }
    }
  }
);
var deleteContents = ({ [START]: start, [END]: end }, fragment = null) => {
  setAdjacent(start[PREV], end[NEXT]);
  do {
    const after2 = getEnd(start);
    const next = after2 === end ? after2 : after2[NEXT];
    if (fragment) fragment.insertBefore(start, fragment[END]);
    else start.remove();
    start = next;
  } while (start !== end);
};
var Range = class _Range {
  constructor() {
    this[START] = null;
    this[END] = null;
    this.commonAncestorContainer = null;
  }
  /* TODO: this is more complicated than it looks
    setStart(node, offset) {
      this[START] = node.childNodes[offset];
    }
  
    setEnd(node, offset) {
      this[END] = getEnd(node.childNodes[offset]);
    }
    //*/
  insertNode(newNode) {
    this[END].parentNode.insertBefore(newNode, this[START]);
  }
  selectNode(node) {
    this[START] = node;
    this[END] = getEnd(node);
  }
  // TODO: SVG elements should then create contextual fragments
  //       that return SVG nodes
  selectNodeContents(node) {
    this.selectNode(node);
    this.commonAncestorContainer = node;
  }
  surroundContents(parentNode) {
    parentNode.replaceChildren(this.extractContents());
  }
  setStartBefore(node) {
    this[START] = node;
  }
  setStartAfter(node) {
    this[START] = node.nextSibling;
  }
  setEndBefore(node) {
    this[END] = getEnd(node.previousSibling);
  }
  setEndAfter(node) {
    this[END] = getEnd(node);
  }
  cloneContents() {
    let { [START]: start, [END]: end } = this;
    const fragment = start.ownerDocument.createDocumentFragment();
    while (start !== end) {
      fragment.insertBefore(start.cloneNode(true), fragment[END]);
      start = getEnd(start);
      if (start !== end) start = start[NEXT];
    }
    return fragment;
  }
  deleteContents() {
    deleteContents(this);
  }
  extractContents() {
    const fragment = this[START].ownerDocument.createDocumentFragment();
    deleteContents(this, fragment);
    return fragment;
  }
  createContextualFragment(html) {
    const { commonAncestorContainer: doc } = this;
    const isSVG = "ownerSVGElement" in doc;
    const document = isSVG ? doc.ownerDocument : doc;
    let content = htmlToFragment(document, html);
    if (isSVG) {
      const childNodes = [
        ...content.childNodes
      ];
      content = document.createDocumentFragment();
      Object.setPrototypeOf(content, SVGElement$1.prototype);
      content.ownerSVGElement = document;
      for (const child of childNodes) {
        Object.setPrototypeOf(child, SVGElement$1.prototype);
        child.ownerSVGElement = document;
        content.appendChild(child);
      }
    } else this.selectNode(content);
    return content;
  }
  cloneRange() {
    const range = new _Range();
    range[START] = this[START];
    range[END] = this[END];
    return range;
  }
};
var isOK = ({ nodeType }, mask) => {
  switch (nodeType) {
    case ELEMENT_NODE:
      return mask & SHOW_ELEMENT;
    case TEXT_NODE:
      return mask & SHOW_TEXT;
    case COMMENT_NODE:
      return mask & SHOW_COMMENT;
    case CDATA_SECTION_NODE:
      return mask & SHOW_CDATA_SECTION;
  }
  return 0;
};
var TreeWalker = class {
  constructor(root, whatToShow = SHOW_ALL) {
    this.root = root;
    this.currentNode = root;
    this.whatToShow = whatToShow;
    let { [NEXT]: next, [END]: end } = root;
    if (root.nodeType === DOCUMENT_NODE) {
      const { documentElement } = root;
      next = documentElement;
      end = documentElement[END];
    }
    const nodes = [];
    while (next && next !== end) {
      if (isOK(next, whatToShow)) nodes.push(next);
      next = next[NEXT];
    }
    this[PRIVATE] = {
      i: 0,
      nodes
    };
  }
  nextNode() {
    const $ = this[PRIVATE];
    this.currentNode = $.i < $.nodes.length ? $.nodes[$.i++] : null;
    return this.currentNode;
  }
};
var query = (method, ownerDocument, selectors) => {
  let { [NEXT]: next, [END]: end } = ownerDocument;
  return method.call({
    ownerDocument,
    [NEXT]: next,
    [END]: end
  }, selectors);
};
var globalExports = assign({}, Facades, HTMLClasses, {
  CustomEvent,
  Event: GlobalEvent,
  EventTarget: DOMEventTarget,
  InputEvent,
  NamedNodeMap,
  NodeList
});
var window = /* @__PURE__ */ new WeakMap();
var Document$1 = class Document extends NonElementParentNode {
  constructor(type) {
    super(null, "#document", DOCUMENT_NODE);
    this[CUSTOM_ELEMENTS] = {
      active: false,
      registry: null
    };
    this[MUTATION_OBSERVER] = {
      active: false,
      class: null
    };
    this[MIME] = Mime[type];
    this[DOCTYPE] = null;
    this[DOM_PARSER] = null;
    this[GLOBALS] = null;
    this[IMAGE] = null;
    this[UPGRADE] = null;
  }
  /**
   * @type {globalThis.Document['defaultView']}
   */
  get defaultView() {
    if (!window.has(this)) window.set(this, new Proxy(globalThis, {
      set: (target, name, value) => {
        switch (name) {
          case "addEventListener":
          case "removeEventListener":
          case "dispatchEvent":
            this[EVENT_TARGET][name] = value;
            break;
          default:
            target[name] = value;
            break;
        }
        return true;
      },
      get: (globalThis2, name) => {
        switch (name) {
          case "addEventListener":
          case "removeEventListener":
          case "dispatchEvent":
            if (!this[EVENT_TARGET]) {
              const et = this[EVENT_TARGET] = new DOMEventTarget();
              et.dispatchEvent = et.dispatchEvent.bind(et);
              et.addEventListener = et.addEventListener.bind(et);
              et.removeEventListener = et.removeEventListener.bind(et);
            }
            return this[EVENT_TARGET][name];
          case "document":
            return this;
          /* c8 ignore start */
          case "navigator":
            return {
              userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/88.0.4324.150 Safari/537.36"
            };
          /* c8 ignore stop */
          case "window":
            return window.get(this);
          case "customElements":
            if (!this[CUSTOM_ELEMENTS].registry) this[CUSTOM_ELEMENTS] = new CustomElementRegistry(this);
            return this[CUSTOM_ELEMENTS];
          case "performance":
            return globalThis2.performance;
          case "DOMParser":
            return this[DOM_PARSER];
          case "Image":
            if (!this[IMAGE]) this[IMAGE] = ImageClass(this);
            return this[IMAGE];
          case "MutationObserver":
            if (!this[MUTATION_OBSERVER].class) this[MUTATION_OBSERVER] = new MutationObserverClass(this);
            return this[MUTATION_OBSERVER].class;
        }
        return this[GLOBALS] && this[GLOBALS][name] || globalExports[name] || globalThis2[name];
      }
    }));
    return window.get(this);
  }
  get doctype() {
    const docType = this[DOCTYPE];
    if (docType) return docType;
    const { firstChild } = this;
    if (firstChild && firstChild.nodeType === DOCUMENT_TYPE_NODE) return this[DOCTYPE] = firstChild;
    return null;
  }
  set doctype(value) {
    if (/^([a-z:]+)(\s+system|\s+public(\s+"([^"]+)")?)?(\s+"([^"]+)")?/i.test(value)) {
      const { $1: name, $4: publicId, $6: systemId } = RegExp;
      this[DOCTYPE] = new DocumentType$1(this, name, publicId, systemId);
      knownSiblings(this, this[DOCTYPE], this[NEXT]);
    }
  }
  get documentElement() {
    return this.firstElementChild;
  }
  get isConnected() {
    return true;
  }
  /**
   * @protected
   */
  _getParent() {
    return this[EVENT_TARGET];
  }
  createAttribute(name) {
    return new Attr$1(this, name);
  }
  createCDATASection(data) {
    return new CDATASection$1(this, data);
  }
  createComment(textContent2) {
    return new Comment$2(this, textContent2);
  }
  createDocumentFragment() {
    return new DocumentFragment$1(this);
  }
  createDocumentType(name, publicId, systemId) {
    return new DocumentType$1(this, name, publicId, systemId);
  }
  createElement(localName) {
    return new Element$1(this, localName);
  }
  createRange() {
    const range = new Range();
    range.commonAncestorContainer = this;
    return range;
  }
  createTextNode(textContent2) {
    return new Text$1(this, textContent2);
  }
  createTreeWalker(root, whatToShow = -1) {
    return new TreeWalker(root, whatToShow);
  }
  createNodeIterator(root, whatToShow = -1) {
    return this.createTreeWalker(root, whatToShow);
  }
  createEvent(name) {
    const event = create$1(name === "Event" ? new GlobalEvent("") : new CustomEvent(""));
    event.initEvent = event.initCustomEvent = (type, canBubble = false, cancelable = false, detail) => {
      event.bubbles = !!canBubble;
      defineProperties(event, {
        type: {
          value: type
        },
        canBubble: {
          value: canBubble
        },
        cancelable: {
          value: cancelable
        },
        detail: {
          value: detail
        }
      });
    };
    return event;
  }
  cloneNode(deep = false) {
    const { constructor, [CUSTOM_ELEMENTS]: customElements2, [DOCTYPE]: doctype } = this;
    const document = new constructor();
    document[CUSTOM_ELEMENTS] = customElements2;
    if (deep) {
      const end = document[END];
      const { childNodes } = this;
      for (let { length } = childNodes, i = 0; i < length; i++) document.insertBefore(childNodes[i].cloneNode(true), end);
      if (doctype) document[DOCTYPE] = childNodes[0];
    }
    return document;
  }
  importNode(externalNode) {
    const deep = 1 < arguments.length && !!arguments[1];
    const node = externalNode.cloneNode(deep);
    const { [CUSTOM_ELEMENTS]: customElements2 } = this;
    const { active } = customElements2;
    const upgrade = (element) => {
      const { ownerDocument, nodeType } = element;
      element.ownerDocument = this;
      if (active && ownerDocument !== this && nodeType === ELEMENT_NODE) customElements2.upgrade(element);
    };
    upgrade(node);
    if (deep) {
      switch (node.nodeType) {
        case ELEMENT_NODE:
        case DOCUMENT_FRAGMENT_NODE: {
          let { [NEXT]: next, [END]: end } = node;
          while (next !== end) {
            if (next.nodeType === ELEMENT_NODE) upgrade(next);
            next = next[NEXT];
          }
          break;
        }
      }
    }
    return node;
  }
  toString() {
    return this.childNodes.join("");
  }
  querySelector(selectors) {
    return query(super.querySelector, this, selectors);
  }
  querySelectorAll(selectors) {
    return query(super.querySelectorAll, this, selectors);
  }
  /* c8 ignore start */
  getElementsByTagNameNS(_, name) {
    return this.getElementsByTagName(name);
  }
  createAttributeNS(_, name) {
    return this.createAttribute(name);
  }
  createElementNS(nsp, localName, options) {
    return nsp === SVG_NAMESPACE ? new SVGElement$1(this, localName, null) : this.createElement(localName, options);
  }
};
setPrototypeOf(globalExports.Document = function Document2() {
  illegalConstructor();
}, Document$1).prototype = Document$1.prototype;
var createHTMLElement$1 = (ownerDocument, builtin, localName, options) => {
  if (!builtin && htmlClasses.has(localName)) {
    const Class = htmlClasses.get(localName);
    return new Class(ownerDocument, localName);
  }
  const { [CUSTOM_ELEMENTS]: { active, registry } } = ownerDocument;
  if (active) {
    const ce = builtin ? options.is : localName;
    if (registry.has(ce)) {
      const { Class } = registry.get(ce);
      const element = new Class(ownerDocument, localName);
      customElements.set(element, {
        connected: false
      });
      return element;
    }
  }
  return new HTMLElement(ownerDocument, localName);
};
var HTMLDocument = class extends Document$1 {
  constructor() {
    super("text/html");
  }
  get all() {
    const nodeList = new NodeList();
    let { [NEXT]: next, [END]: end } = this;
    while (next !== end) {
      switch (next.nodeType) {
        case ELEMENT_NODE:
          nodeList.push(next);
          break;
      }
      next = next[NEXT];
    }
    return nodeList;
  }
  /**
   * @type HTMLHeadElement
   */
  get head() {
    const { documentElement } = this;
    let { firstElementChild } = documentElement;
    if (!firstElementChild || firstElementChild.tagName !== "HEAD") {
      firstElementChild = this.createElement("head");
      documentElement.prepend(firstElementChild);
    }
    return firstElementChild;
  }
  /**
   * @type HTMLBodyElement
   */
  get body() {
    const { head } = this;
    let { nextElementSibling: nextElementSibling2 } = head;
    if (!nextElementSibling2 || nextElementSibling2.tagName !== "BODY") {
      nextElementSibling2 = this.createElement("body");
      head.after(nextElementSibling2);
    }
    return nextElementSibling2;
  }
  /**
   * @type HTMLTitleElement
   */
  get title() {
    const { head } = this;
    return head.getElementsByTagName("title").at(0)?.textContent || "";
  }
  set title(textContent2) {
    const { head } = this;
    let title = head.getElementsByTagName("title").at(0);
    if (title) title.textContent = textContent2;
    else {
      head.insertBefore(this.createElement("title"), head.firstChild).textContent = textContent2;
    }
  }
  createElement(localName, options) {
    const builtin = !!(options && options.is);
    const element = createHTMLElement$1(this, builtin, localName, options);
    if (builtin) element.setAttribute("is", options.is);
    return element;
  }
};
var SVGDocument = class extends Document$1 {
  constructor() {
    super("image/svg+xml");
  }
  toString() {
    return this[MIME].docType + super.toString();
  }
};
var XMLDocument = class extends Document$1 {
  constructor() {
    super("text/xml");
  }
  toString() {
    return this[MIME].docType + super.toString();
  }
};
var DOMParser = class _DOMParser {
  /** @typedef {{ "text/html": HTMLDocument, "image/svg+xml": SVGDocument, "text/xml": XMLDocument }} MimeToDoc */
  /**
  * @template {keyof MimeToDoc} MIME
  * @param {string} markupLanguage
  * @param {MIME} mimeType
  * @returns {MimeToDoc[MIME]}
  */
  parseFromString(markupLanguage, mimeType, globals = null) {
    let isHTML = false, document;
    if (mimeType === "text/html") {
      isHTML = true;
      document = new HTMLDocument();
    } else if (mimeType === "image/svg+xml") document = new SVGDocument();
    else document = new XMLDocument();
    document[DOM_PARSER] = _DOMParser;
    if (globals) document[GLOBALS] = globals;
    if (isHTML && markupLanguage === "...") markupLanguage = "<!doctype html><html><head></head><body></body></html>";
    return markupLanguage ? parseFromString(document, isHTML, markupLanguage) : document;
  }
};
var { parse } = JSON;
var parseHTML = (html, globals = null) => new DOMParser().parseFromString(html, "text/html", globals).defaultView;
function Document3() {
  illegalConstructor();
}
setPrototypeOf(Document3, Document$1).prototype = Document$1.prototype;

// src/mail/parse/html.ts
var DROP_TAGS = [
  "script",
  "style",
  "noscript",
  "iframe",
  "object",
  "embed",
  "form",
  "input",
  "button",
  "svg",
  "canvas",
  "video",
  "audio"
];
var ALLOWED_PROTOCOLS = /^(https?:|mailto:)/i;
var BLOCK_TAGS = /* @__PURE__ */ new Set([
  "p",
  "div",
  "section",
  "article",
  "header",
  "footer",
  "main",
  "aside",
  "figure",
  "figcaption",
  "address"
]);
function safeHref(href) {
  const value = href.trim();
  return ALLOWED_PROTOCOLS.test(value) ? value : "";
}
function textOf(node) {
  return String(node?.textContent ?? "").replace(/\s+/g, " ").trim();
}
function inline(node) {
  if (!node) return "";
  if (node.nodeType === 3) {
    return String(node.textContent ?? "").replace(/\s+/g, " ");
  }
  const tag = String(node.tagName ?? "").toLowerCase();
  if (tag === "br") return "\n";
  if (tag === "a") {
    const href = safeHref(node.getAttribute?.("href") ?? "");
    const label = childrenInline(node);
    return href && label ? `[${label}](${href})` : label;
  }
  if (tag === "strong" || tag === "b") return `**${childrenInline(node)}**`;
  if (tag === "em" || tag === "i") return `*${childrenInline(node)}*`;
  if (tag === "del" || tag === "s" || tag === "strike") {
    return `~~${childrenInline(node)}~~`;
  }
  if (tag === "code") return `\`${textOf(node)}\``;
  if (tag === "img") return "";
  return childrenInline(node);
}
function childrenInline(node) {
  return [
    ...node.childNodes
  ].map((child) => inline(child)).join("").replace(/[ \t]+/g, " ").replace(/ *\n */g, "\n").trim();
}
function renderList(node, depth) {
  const ordered = String(node.tagName).toLowerCase() === "ol";
  const items = [
    ...node.children
  ].filter((item) => String(item.tagName).toLowerCase() === "li");
  const lines = [];
  items.forEach((item, index) => {
    const marker = ordered ? `${index + 1}.` : "-";
    const nested = [
      ...item.children
    ].filter((child) => [
      "ul",
      "ol"
    ].includes(String(child.tagName).toLowerCase()));
    const clone = item.cloneNode(true);
    for (const list of clone.querySelectorAll("ul,ol")) list.remove();
    const cloneText = childrenInline(clone).replace(/\n+/g, " ");
    lines.push(`${"  ".repeat(depth)}${marker} ${cloneText}`.trimEnd());
    for (const child of nested) {
      lines.push(renderList(child, depth + 1));
    }
  });
  return lines.filter(Boolean).join("\n") + "\n\n";
}
function renderTable(node) {
  const rows = [
    ...node.querySelectorAll("tr")
  ].map((tr) => [
    ...tr.children
  ].filter((cell) => [
    "td",
    "th"
  ].includes(String(cell.tagName).toLowerCase())).map((cell) => childrenInline(cell).replace(/\|/g, "\\|"))).filter((row) => row.length > 0);
  if (rows.length === 0) return "";
  const width = Math.max(...rows.map((row) => row.length));
  const normalized = rows.map((row) => [
    ...row,
    ...Array.from({
      length: width - row.length
    }, () => "")
  ]);
  const header = normalized[0];
  const body = normalized.slice(1);
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [
    line(header),
    `| ${Array.from({
      length: width
    }, () => "---").join(" | ")} |`,
    ...body.map(line)
  ].join("\n") + "\n\n";
}
function block(node) {
  if (!node) return "";
  if (node.nodeType === 3) return String(node.textContent ?? "");
  const tag = String(node.tagName ?? "").toLowerCase();
  if (!tag) return "";
  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag.slice(1));
    const content = childrenInline(node);
    return content ? `${"#".repeat(level)} ${content}

` : "";
  }
  if (tag === "p" || BLOCK_TAGS.has(tag)) {
    const content = childrenInline(node);
    return content ? `${content}

` : "";
  }
  if (tag === "br") return "\n";
  if (tag === "hr") return "---\n\n";
  if (tag === "blockquote") {
    const content = childrenBlocks(node).trim();
    if (!content) return "";
    return content.split("\n").map((line) => `> ${line}`).join("\n") + "\n\n";
  }
  if (tag === "ul" || tag === "ol") return renderList(node, 0);
  if (tag === "table") return renderTable(node);
  if (tag === "pre") {
    const code = String(node.textContent ?? "").replace(/\n+$/, "");
    return "```\n" + code + "\n```\n\n";
  }
  if (tag === "code") return `\`${textOf(node)}\` `;
  return childrenBlocks(node);
}
function childrenBlocks(node) {
  return [
    ...node.childNodes
  ].map((child) => block(child)).join("");
}
function tidy(markdown) {
  return markdown.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
function htmlToMarkdown(html, options = {}) {
  const warnings = [];
  if (!html.trim()) return {
    markdown: "",
    imagesStripped: 0,
    warnings
  };
  const parsed = parseHTML(`<html><body>${html}</body></html>`);
  const document = parsed.document;
  for (const tag of DROP_TAGS) {
    for (const node of document.querySelectorAll(tag)) node.remove();
  }
  for (const el of document.querySelectorAll("*")) {
    for (const attr of [
      ...el.attributes
    ]) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || name === "style" || name === "class" || name === "srcset") {
        el.removeAttribute(attr.name);
      }
    }
    const href = el.getAttribute("href");
    if (href !== null && !safeHref(href)) el.removeAttribute("href");
  }
  let imagesStripped = 0;
  const maxImages = options.maxImageCount ?? 200;
  for (const img of [
    ...document.querySelectorAll("img")
  ]) {
    const w = Number(img.getAttribute("width") ?? 0);
    const h = Number(img.getAttribute("height") ?? 0);
    if (w > 0 && w <= 2 || h > 0 && h <= 2) {
      img.remove();
      imagesStripped += 1;
      continue;
    }
    imagesStripped += 1;
    if (options.keepImageAlt && imagesStripped <= maxImages) {
      const alt = (img.getAttribute("alt") ?? "").trim();
      if (alt) {
        const text = document.createTextNode(`[\u56FE\u7247\uFF1A${alt}]`);
        img.replaceWith(text);
      } else {
        img.remove();
      }
    } else {
      img.remove();
    }
  }
  if (imagesStripped > 0) warnings.push("images-stripped");
  const markdown = tidy(childrenBlocks(document.body));
  return {
    markdown,
    imagesStripped,
    warnings
  };
}

// src/mail/parse/types.ts
var EmailParseError = class extends Error {
  code;
  constructor(message, code) {
    super(message), this.code = code;
    this.name = "EmailParseError";
  }
};

// src/mail/parse/index.ts
var DEFAULT_MAX_RAW_BYTES = 25 * 1024 * 1024;
var DEFAULT_MAX_CONTENT_CHARS = 1e6;
var MAX_ATTACHMENTS = 50;
var PLAIN_SPARSE_CHARS = 80;
function toAddress(address) {
  if (!address) return void 0;
  return {
    name: (address.name ?? "").trim(),
    address: (address.address ?? "").trim()
  };
}
function toAddressList(list) {
  if (!Array.isArray(list)) return [];
  return list.map(toAddress).filter((item) => Boolean(item));
}
function attachmentSize(content) {
  if (typeof content === "string") {
    return new TextEncoder().encode(content).length;
  }
  if (content instanceof Uint8Array) return content.byteLength;
  if (content instanceof ArrayBuffer) return content.byteLength;
  return 0;
}
function safeFilename(name) {
  const base = String(name ?? "").split(/[\\/]/).pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 200);
}
function attachmentMetadata(email) {
  const out = [];
  for (const item of email.attachments ?? []) {
    if (out.length >= MAX_ATTACHMENTS) break;
    out.push({
      filename: safeFilename(item.filename ?? ""),
      mime: (item.mimeType ?? "application/octet-stream").trim(),
      size: attachmentSize(item.content),
      ...item.disposition ? {
        disposition: item.disposition
      } : {},
      ...item.contentId ? {
        cid: item.contentId
      } : {}
    });
  }
  return out;
}
function replacementRatio(text) {
  if (!text) return 0;
  const chars = [
    ...text
  ];
  if (chars.length === 0) return 0;
  let bad = 0;
  for (const char of chars) if (char === "\uFFFD") bad += 1;
  return bad / chars.length;
}
function normalizeReferences(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item ?? "").trim()).filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) {
    return value.split(/\s+/).map((item) => item.trim()).filter(Boolean);
  }
  return [];
}
function toIsoDate(value) {
  if (!value) return void 0;
  const time = Date.parse(value);
  return Number.isNaN(time) ? void 0 : new Date(time).toISOString();
}
async function parseEmail(raw, ctx = {}) {
  const maxRaw = ctx.maxRawBytes ?? DEFAULT_MAX_RAW_BYTES;
  if (!(raw instanceof Uint8Array) || raw.byteLength === 0) {
    throw new EmailParseError("\u90AE\u4EF6\u5185\u5BB9\u4E3A\u7A7A", "empty-raw");
  }
  if (raw.byteLength > maxRaw) {
    throw new EmailParseError(`\u90AE\u4EF6\u539F\u59CB\u5927\u5C0F ${raw.byteLength} \u8D85\u8FC7\u4E0A\u9650 ${maxRaw}`, "too-large");
  }
  let email;
  try {
    email = await PostalMime.parse(raw, {
      attachmentEncoding: "base64",
      maxNestingDepth: 10
    });
  } catch (error) {
    throw new EmailParseError(`MIME \u89E3\u6790\u5931\u8D25\uFF1A${error instanceof Error ? error.message : String(error)}`, "mime-parse-failed");
  }
  const warnings = [];
  const plain = (email.text ?? "").trim();
  const html = (email.html ?? "").trim();
  let htmlResult = null;
  if (html) htmlResult = htmlToMarkdown(html);
  if (htmlResult?.warnings.length) warnings.push(...htmlResult.warnings);
  const htmlMarkdown = htmlResult?.markdown.trim() ?? "";
  const useHtml = Boolean(htmlMarkdown && (!plain || plain.length < PLAIN_SPARSE_CHARS && htmlMarkdown.length > plain.length * 3));
  const selected = useHtml ? htmlMarkdown : plain;
  if (!selected) {
    throw new EmailParseError("\u90AE\u4EF6\u6CA1\u6709\u53EF\u7D22\u5F15\u7684\u6B63\u6587", "empty-body");
  }
  if (useHtml) warnings.push("html-body");
  if (replacementRatio(selected) > 0.02) warnings.push("encoding-replacement");
  const normalized = normalizeMarkdown(selected);
  const cleaned = splitQuotedAndSignature(normalized, {
    quotedFallbackChars: ctx.quotedFallbackChars ?? 40
  });
  const fallback = cleaned.bodyFromQuote || cleaned.body.length < (ctx.quotedFallbackChars ?? 40);
  let content = ctx.stripQuoted === false ? [
    cleaned.body,
    cleaned.quoted
  ].filter(Boolean).join("\n\n---\n\n## \u5F15\u7528\n\n") : fallback ? [
    cleaned.body,
    cleaned.quoted
  ].filter(Boolean).join("\n\n") : cleaned.body;
  if (!content) content = cleaned.quoted || normalized;
  const truncated = truncateText(content, ctx.maxContentChars ?? DEFAULT_MAX_CONTENT_CHARS);
  if (truncated.truncated) warnings.push("content-truncated");
  content = truncated.text;
  const from = toAddress(email.from);
  const subject = (email.subject ?? "").replace(/\s+/g, " ").trim();
  const date = toIsoDate(email.date ?? void 0);
  const uidValidity = ctx.uidValidity === void 0 ? void 0 : String(ctx.uidValidity);
  if (!email.messageId) warnings.push("missing-message-id");
  const metadata = {
    ...email.messageId ? {
      message_id: email.messageId
    } : {},
    ...email.inReplyTo ? {
      in_reply_to: email.inReplyTo
    } : {},
    references: normalizeReferences(email.references),
    ...from ? {
      from
    } : {},
    to: toAddressList(email.to),
    cc: toAddressList(email.cc),
    subject,
    ...date ? {
      date
    } : {},
    ...ctx.folder ? {
      folder: ctx.folder
    } : {},
    ...ctx.uid !== void 0 ? {
      uid: ctx.uid
    } : {},
    ...uidValidity ? {
      uid_validity: uidValidity
    } : {},
    ...ctx.accountId ? {
      account_id: ctx.accountId
    } : {},
    has_quoted: cleaned.hasQuoted,
    signature_stripped: cleaned.signatureStripped,
    original_length: cleaned.originalLength,
    attachments: attachmentMetadata(email),
    truncated: truncated.truncated,
    warnings: [
      ...new Set(warnings)
    ]
  };
  return {
    title: buildEmailTitle(subject, from, date),
    content,
    metadata
  };
}

// src/mail/classify.ts
var CATEGORY_LABELS = {
  bill: "\u8D26\u5355",
  otp: "\u9A8C\u8BC1\u7801",
  notification: "\u901A\u77E5",
  newsletter: "\u8BA2\u9605",
  personal: "\u4E2A\u4EBA",
  calendar: "\u65E5\u7A0B",
  marketing: "\u8425\u9500",
  other: "\u5176\u4ED6"
};
var BILL_SUBJECT = /账单|发票|收据|对账单|扣款|支付成功|付款成功|invoice|receipt|billing|payment|order confirmation|your order/i;
var BILL_DOMAIN = /alipay|wechat|unionpay|bank|visa|mastercard|amazon|taobao|tmall|jd\.com|stripe|paypal/i;
var OTP_WORD = /验证码|校验码|动态码|安全码|verification code|security code|one-time code|one time code|\botp\b/i;
var OTP_CODE = /(?<!\d)\d{4,8}(?!\d)/;
var CALENDAR_SUBJECT = /邀请|会议|日程|邀您参加|calendar|invitation|meeting invite|rsvp/i;
var NOTICE_SUBJECT = /通知|提醒|预警|物流|发货|签收|预约成功|到期|异常|notification|alert|shipped|delivered|reminder|due/i;
var NEWSLETTER_SUBJECT = /周刊|简报|日报|订阅|精选|digest|weekly|newsletter|issue\s*#?\d+/i;
var MARKETING_SUBJECT = /促销|优惠|折扣|限时|领取|抽奖|特价|sale|promo|offer|coupon|deal|低至/i;
var UNSUBSCRIBE = /退订|取消订阅|unsubscribe|manage preferences/i;
var BILL_AMOUNT = /(?:[¥￥$€£]\s?[\d,]+(?:\.\d{1,2})?|(?:金额|total|amount|应付|实付)[:：]?\s*[¥￥$€£]?\s?[\d,]+(?:\.\d{1,2})?)/i;
var ORDER_ID = /(?:订单号|订单编号|order\s*(?:#|no\.?|number)|invoice\s*(?:#|no\.?)|交易号)[:：\s#]*[A-Z0-9-]{4,}/i;
var DUE_DATE = /(?:到期|还款日|截止|due(?:\s*date)?|payment due)[:：\s]*\d{4}[-/年]\d{1,2}[-/月]\d{1,2}/i;
var PROMO_SOFT = /低至|起价|优惠|促销|限时|折扣|退订|unsubscribe/i;
function textOf2(parsed) {
  return `${parsed.metadata.subject}
${parsed.content}`;
}
function linkCount(text) {
  return (text.match(/https?:\/\//gi) ?? []).length;
}
function hasIcs(metadata) {
  return metadata.attachments.some((item) => item.mime.toLowerCase() === "text/calendar" || /\.ics$/i.test(item.filename));
}
function classifyEmail(parsed) {
  const metadata = parsed.metadata;
  const subject = metadata.subject ?? "";
  const text = textOf2(parsed);
  const from = `${metadata.from?.address ?? ""} ${metadata.from?.name ?? ""}`;
  const links = linkCount(text);
  const scores = {
    bill: 0,
    otp: 0,
    notification: 0,
    newsletter: 0,
    personal: 0,
    calendar: 0,
    marketing: 0,
    other: 10
  };
  const reasons = [];
  const add2 = (category2, points, reason) => {
    scores[category2] += points;
    reasons.push(`${CATEGORY_LABELS[category2]}+${points}:${reason}`);
  };
  if (OTP_WORD.test(text) && OTP_CODE.test(text)) {
    add2("otp", 70, "\u9A8C\u8BC1\u7801\u5173\u952E\u8BCD+4-8\u4F4D\u6570\u5B57");
    if (text.length < 800) add2("otp", 15, "\u77ED\u6587\u672C");
  }
  if (BILL_SUBJECT.test(subject)) add2("bill", 60, "\u8D26\u5355\u4E3B\u9898");
  if (BILL_DOMAIN.test(from)) add2("bill", 25, "\u652F\u4ED8/\u94F6\u884C/\u7535\u5546\u57DF");
  if (BILL_AMOUNT.test(text)) add2("bill", 15, "\u91D1\u989D");
  if (ORDER_ID.test(text)) add2("bill", 15, "\u8BA2\u5355\u53F7");
  if (DUE_DATE.test(text)) add2("bill", 15, "\u5230\u671F/\u8FD8\u6B3E\u65E5");
  if (PROMO_SOFT.test(text) && !ORDER_ID.test(text)) {
    add2("bill", -30, "\u4FC3\u9500\u8BED\u5883\u4E14\u65E0\u8BA2\u5355\u53F7");
  }
  if (hasIcs(metadata)) add2("calendar", 70, "ICS \u9644\u4EF6");
  if (CALENDAR_SUBJECT.test(subject)) add2("calendar", 50, "\u65E5\u7A0B/\u9080\u8BF7\u4E3B\u9898");
  if (/(?:时间|地点|组织者|参加者|time|location|organizer|attendees?)[:：]/i.test(text)) {
    add2("calendar", 15, "\u65F6\u95F4/\u5730\u70B9/\u7EC4\u7EC7\u8005\u5B57\u6BB5");
  }
  if (NOTICE_SUBJECT.test(subject)) add2("notification", 55, "\u901A\u77E5\u4E3B\u9898");
  if (/no-?reply|notice|system|service/i.test(from)) {
    add2("notification", 15, "\u7CFB\u7EDF/\u901A\u77E5\u53D1\u4EF6\u57DF");
  }
  if (BILL_DOMAIN.test(from)) add2("notification", 15, "\u94F6\u884C/\u670D\u52A1\u57DF");
  if (/(?:单号|tracking|预计|deadline|截止|到期)[:：]?\s*[A-Z0-9-]{4,}/i.test(text)) {
    add2("notification", 15, "\u5355\u53F7/\u622A\u6B62");
  }
  if (NOTICE_SUBJECT.test(subject) && /\d{4}[-/年]\d{1,2}[-/月]\d{1,2}/.test(text)) {
    add2("notification", 15, "\u901A\u77E5\u542B\u660E\u786E\u65E5\u671F");
  }
  if (UNSUBSCRIBE.test(text) && MARKETING_SUBJECT.test(subject)) {
    add2("notification", -20, "\u8425\u9500\u9000\u8BA2\u8BED\u5883");
  }
  if (NEWSLETTER_SUBJECT.test(subject)) add2("newsletter", 50, "\u5468\u520A/\u8BA2\u9605\u4E3B\u9898");
  if (UNSUBSCRIBE.test(text)) add2("newsletter", 25, "\u9000\u8BA2/\u53D6\u6D88\u8BA2\u9605");
  if (/issue\s*#?\d+/i.test(text)) add2("newsletter", 15, "Issue \u7F16\u53F7");
  if (links >= 8) add2("newsletter", 15, "\u591A\u94FE\u63A5");
  if (links >= 20) add2("newsletter", 10, "\u5927\u91CF\u94FE\u63A5");
  if (MARKETING_SUBJECT.test(subject)) add2("marketing", 55, "\u4FC3\u9500\u4E3B\u9898");
  if (UNSUBSCRIBE.test(text)) add2("marketing", 10, "\u9000\u8BA2\u5165\u53E3");
  if (links >= 5) add2("marketing", 10, "CTA \u94FE\u63A5");
  if (links >= 20) add2("marketing", 10, "\u56FE\u7247/\u5546\u54C1\u5217\u8868");
  add2("personal", 45, "\u9ED8\u8BA4\u4E2A\u4EBA/\u5DE5\u4F5C");
  if (metadata.to.length > 0) add2("personal", 10, "\u76F4\u63A5\u6536\u4EF6\u4EBA");
  if (!UNSUBSCRIBE.test(text)) add2("personal", 10, "\u65E0\u9000\u8BA2\u5934/\u6587\u6848");
  if (metadata.in_reply_to) add2("personal", 20, "\u56DE\u590D\u7EBF\u7A0B");
  if ((metadata.references ?? []).length > 0) add2("personal", 5, "References");
  const candidates = Object.entries(scores).filter(([category2]) => category2 !== "other").map(([category2, score]) => ({
    category: category2,
    score
  })).sort((a, b) => b.score - a.score);
  if (scores.otp >= 60) {
    return {
      category: "otp",
      confidence: "high",
      score: scores.otp,
      candidates,
      reasons
    };
  }
  const top = candidates[0];
  const second = candidates[1];
  const high = top.score >= 60 && (!second || top.score - second.score >= 20);
  const category = high ? top.category : "other";
  return {
    category,
    confidence: high ? "high" : "low",
    score: top.score,
    candidates,
    reasons
  };
}

// src/mail/templates/redact.ts
var OTP_CONTEXT = /((?:验证码|校验码|动态码|安全码|verification\s*code|security\s*code|one[-\s]?time\s*code|\botp\b|code)[^0-9\n\[\]]{0,16})(\d{4,8})(?!\d)/gi;
var CARDISH = /(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g;
var ID_NUMBER = /(?<!\d)\d{17}[\dXx](?!\d)/g;
var PASSWORD = /(密码|password|passcode|\bPIN\b|口令)([^:：\n]{0,8})[:：]\s*(\S{2,})/gi;
var ACCOUNT = /(账号|账户|account|卡号)([^0-9]{0,8})(\d{8,20})(?!\d)/gi;
function luhn(digits) {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let value = Number(digits[i]);
    if (double) {
      value *= 2;
      if (value > 9) value -= 9;
    }
    sum += value;
    double = !double;
  }
  return sum % 10 === 0;
}
function maskLast4(digits) {
  return `**** **** **** ${digits.slice(-4)}`;
}
function redactSensitive(text) {
  const redactions = /* @__PURE__ */ new Set();
  let value = String(text ?? "");
  value = value.replace(OTP_CONTEXT, (_match, prefix) => {
    redactions.add("otp");
    return `${prefix}[\u9A8C\u8BC1\u7801\u5DF2\u9690\u85CF]`;
  });
  value = value.replace(ID_NUMBER, () => {
    redactions.add("id");
    return "[\u8BC1\u4EF6\u53F7\u5DF2\u9690\u85CF]";
  });
  value = value.replace(CARDISH, (match, offset) => {
    const digits = match.replace(/[ -]/g, "");
    const nearCard = /卡|card|银行卡|信用卡/i.test(value.slice(Math.max(0, offset - 24), offset));
    if (digits.length >= 13 && digits.length <= 19 && (luhn(digits) || nearCard)) {
      redactions.add("card");
      return maskLast4(digits);
    }
    return match;
  });
  value = value.replace(ACCOUNT, (_match, prefix, gap, digits) => {
    redactions.add("account");
    return `${prefix}${gap}****${digits.slice(-4)}`;
  });
  value = value.replace(PASSWORD, (_match, prefix, gap) => {
    redactions.add("password");
    return `${prefix}${gap}\uFF1A[\u5DF2\u9690\u85CF]`;
  });
  return {
    text: value,
    redactions: [
      ...redactions
    ]
  };
}
function hideOtpDigits(text) {
  return String(text ?? "").replace(/(?<![\d/.\-])\d{4,8}(?![\d/.\-年月日])/g, "[\u9A8C\u8BC1\u7801\u5DF2\u9690\u85CF]");
}

// src/mail/templates/index.ts
var DATE_ONLY = /^\d{4}-\d{2}-\d{2}/;
function dateOf(parsed) {
  const value = parsed.metadata.date ?? "";
  return DATE_ONLY.test(value) ? value.slice(0, 10) : "\u672A\u77E5\u65E5\u671F";
}
function sourceOf(parsed) {
  const from = parsed.metadata.from;
  return (from?.name || from?.address || "\u672A\u77E5\u53D1\u4EF6\u4EBA").trim().slice(0, 60) || "\u672A\u77E5\u53D1\u4EF6\u4EBA";
}
function domainOf(parsed) {
  const address = parsed.metadata.from?.address ?? "";
  const domain = address.split("@")[1] ?? "";
  return domain.replace(/^mail\./i, "");
}
function clamp(text, max) {
  const value = String(text ?? "").replace(/\s+/g, " ").trim();
  return value.length > max ? `${value.slice(0, max).trimEnd()}\u2026` : value;
}
function summary(text, max) {
  const redacted = redactSensitive(text).text.trim();
  if (!redacted) return "";
  const clipped = redacted.slice(0, max).trimEnd();
  return clipped + (redacted.length > max ? "\u2026" : "");
}
function field(label, value) {
  return value && value.trim() ? `- ${label}\uFF1A${value.trim()}` : null;
}
function compose(kind, source, fields, body) {
  const lines = [
    `> ${kind} \xB7 ${source}`,
    ...fields.filter(Boolean)
  ];
  if (body) lines.push("", "## \u6458\u8981", body);
  return lines.join("\n").trim();
}
function pickAmount(text) {
  const match = text.match(/(?:[¥￥$€£]\s?[\d,]+(?:\.\d{1,2})?|(?:金额|total|amount|应付|实付)[:：]?\s*[¥￥$€£]?\s?[\d,]+(?:\.\d{1,2})?)/i);
  return match?.[0].replace(/^(?:金额|total|amount|应付|实付)[:：]?\s*/i, "").trim();
}
function pickOrder(text) {
  const match = text.match(/(?:订单号|订单编号|order\s*(?:#|no\.?|number)|invoice\s*(?:#|no\.?)|交易号)[:：\s#]*([A-Z0-9-]{4,})/i);
  return match?.[1];
}
function pickDue(text) {
  const match = text.match(/(?:到期|还款日|截止|due(?:\s*date)?)[:：\s]*(\d{4}[-/年]\d{1,2}[-/月]\d{1,2})/i);
  return match?.[1]?.replace(/年|月/g, "-").replace(/日/g, "");
}
function pickCardLast4(text) {
  const match = text.match(/(?:\*{4}[ -]?){3}\s?(\d{4})|(?:尾号|ending(?:\s*in)?|last\s*4)[^0-9]{0,8}(\d{4})/i);
  return match?.[1] ?? match?.[2];
}
function pickDateLike(text) {
  const match = text.match(/(\d{4}[-/年]\d{1,2}[-/月]\d{1,2}(?:\s*\d{1,2}[:：]\d{2})?)/);
  return match?.[1];
}
function linkList(text, max = 5) {
  const urls = [
    ...text.matchAll(/https?:\/\/[^\s)<>\]]+/gi)
  ].map((m) => m[0].replace(/[.,;，。；]+$/, ""));
  const cleaned = [];
  for (const raw of urls) {
    try {
      const url = new URL(raw);
      for (const key2 of [
        ...url.searchParams.keys()
      ]) {
        if (/^(utm_|fbclid|gclid|mc_eid|ref|source)/i.test(key2)) {
          url.searchParams.delete(key2);
        }
      }
      const value = url.toString();
      if (!cleaned.includes(value) && !/\.(png|jpe?g|gif|webp)(\?|$)/i.test(value)) {
        cleaned.push(value);
      }
    } catch {
    }
    if (cleaned.length >= max) break;
  }
  return cleaned;
}
function renderBill(parsed) {
  const text = `${parsed.metadata.subject}
${parsed.content}`;
  const merchant = sourceOf(parsed);
  const amount = pickAmount(text);
  const order = pickOrder(text);
  const due = pickDue(text);
  const card = pickCardLast4(text);
  const title = [
    "\u8D26\u5355",
    merchant,
    amount,
    dateOf(parsed)
  ].filter(Boolean).join(" \xB7 ").slice(0, 120);
  const fields = [
    field("\u5546\u6237/\u6765\u6E90", merchant),
    field("\u91D1\u989D", amount),
    field("\u8BA2\u5355\u53F7", order),
    field("\u5230\u671F/\u8FD8\u6B3E\u65E5", due),
    field("\u5361\u53F7", card ? `**** **** **** ${card}` : void 0)
  ];
  return {
    title,
    content: compose("\u8D26\u5355/\u6536\u636E", merchant, fields, summary(text, 500))
  };
}
function renderOtp(parsed) {
  const source = sourceOf(parsed);
  const text = hideOtpDigits(`${parsed.metadata.subject}
${parsed.content}`);
  const purpose = /支付|payment|pay/i.test(text) ? "\u652F\u4ED8" : /注册|sign\s*up|register/i.test(text) ? "\u6CE8\u518C" : /重置|reset/i.test(text) ? "\u91CD\u7F6E\u5BC6\u7801" : "\u767B\u5F55/\u8EAB\u4EFD\u9A8C\u8BC1";
  const validity = text.match(/(\d{1,3})\s*(分钟|秒|小时|minutes?|mins?|seconds?)/i);
  const fields = [
    field("\u7528\u9014", purpose),
    field("\u6709\u6548\u671F", validity ? `${validity[1]} ${validity[2]}` : void 0),
    "\u539F\u6587\u63D0\u793A\uFF1A\u9A8C\u8BC1\u7801\u5DF2\u9690\u85CF\uFF0C\u8BF7\u5728\u539F\u90AE\u4EF6\u4E2D\u67E5\u770B"
  ];
  return {
    title: `\u9A8C\u8BC1\u7801 \xB7 ${source} \xB7 ${dateOf(parsed)}`.slice(0, 120),
    content: compose("\u9A8C\u8BC1\u7801\u90AE\u4EF6", source, fields, summary(text, 300))
  };
}
function renderNotification(parsed) {
  const text = redactSensitive(`${parsed.metadata.subject}
${parsed.content}`).text;
  const source = sourceOf(parsed);
  const action = clamp(redactSensitive(parsed.metadata.subject).text || "\u901A\u77E5", 60);
  const deadline = pickDateLike(text);
  const tracking = text.match(/(?:单号|tracking(?:\s*(?:#|no\.?))?)[:：\s]*([A-Z0-9-]{4,})/i)?.[1];
  const fields = [
    field("\u4E8B\u9879", action),
    field("\u9700\u8981\u505A\u4EC0\u4E48", /无需|不需要|no action/i.test(text) ? "\u65E0\u9700\u64CD\u4F5C" : void 0),
    field("\u622A\u6B62/\u65F6\u95F4", deadline),
    field("\u5355\u53F7/\u5BF9\u8C61", tracking)
  ];
  return {
    title: `\u901A\u77E5 \xB7 ${source} \xB7 ${action} \xB7 ${dateOf(parsed)}`.slice(0, 120),
    content: compose("\u901A\u77E5", source, fields, summary(text, 500))
  };
}
function digestText(text) {
  return text.split("\n").filter((line) => !/退订|取消订阅|unsubscribe|manage preferences/i.test(line) && !/https?:\/\//i.test(line)).join("\n");
}
function renderNewsletter(parsed) {
  const text = redactSensitive(`${parsed.metadata.subject}
${parsed.content}`).text;
  const source = sourceOf(parsed);
  const safeSubject = redactSensitive(parsed.metadata.subject).text;
  const issue = text.match(/issue\s*#?\s*(\d+)/i)?.[1];
  const links = linkList(text, 5);
  const fields = [
    field("\u672C\u671F", issue ? `Issue #${issue}` : safeSubject),
    field("\u4E3B\u9898", clamp(safeSubject, 80))
  ];
  const linkLines = links.length ? [
    "## \u94FE\u63A5",
    ...links.map((url) => `- ${url}`)
  ] : [];
  return {
    title: `\u8BA2\u9605 \xB7 ${clamp(safeSubject || source, 70)} \xB7 ${dateOf(parsed)}`.slice(0, 120),
    content: [
      compose("Newsletter", source, fields, summary(digestText(text), 500)),
      ...linkLines
    ].filter(Boolean).join("\n\n")
  };
}
function renderMarketing(parsed) {
  const text = redactSensitive(`${parsed.metadata.subject}
${parsed.content}`).text;
  const brand = sourceOf(parsed) || domainOf(parsed);
  const links = linkList(text, 1);
  const fields = [
    field("\u4F18\u60E0/\u4E3B\u9898", clamp(redactSensitive(parsed.metadata.subject).text, 80)),
    field("\u6709\u6548\u671F", pickDateLike(text)),
    field("\u4E3B\u94FE\u63A5", links[0])
  ];
  return {
    title: `\u63A8\u5E7F \xB7 ${brand} \xB7 ${dateOf(parsed)}`.slice(0, 120),
    content: compose("\u8425\u9500\u90AE\u4EF6", brand, fields, summary(text, 200))
  };
}
function renderCalendar(parsed) {
  const text = redactSensitive(`${parsed.metadata.subject}
${parsed.content}`).text;
  const source = sourceOf(parsed);
  const start = text.match(/(\d{4}[-/]\d{1,2}[-/]\d{1,2})(?:\s*(\d{1,2}[:：]\d{2}))?/);
  const location = text.match(/地点|location[:：]\s*([^\n]{1,80})/i)?.[1];
  const organizer = text.match(/组织者|organizer[:：]\s*([^\n]{1,60})/i)?.[1];
  const fields = [
    field("\u65F6\u95F4", start ? `${start[1].replace(/\//g, "-")}${start[2] ? ` ${start[2]}` : ""}` : void 0),
    field("\u5730\u70B9", location),
    field("\u7EC4\u7EC7\u8005", organizer),
    field("\u9644\u4EF6", parsed.metadata.attachments.map((a) => a.filename).join("\u3001"))
  ];
  return {
    title: `\u65E5\u7A0B \xB7 ${clamp(redactSensitive(parsed.metadata.subject).text || source, 60)} \xB7 ${start?.[1] ?? dateOf(parsed)}`.slice(0, 120),
    content: compose("\u65E5\u7A0B\u9080\u8BF7", source, fields, summary(text, 400))
  };
}
function renderPersonal(parsed) {
  const source = sourceOf(parsed);
  const text = redactSensitive(parsed.content).text;
  const fields = [
    field("\u53D1\u4EF6\u4EBA", source),
    field("\u6536\u4EF6\u4EBA", parsed.metadata.to.map((item) => item.name || item.address).join("\u3001")),
    field("\u65F6\u95F4", dateOf(parsed)),
    field("\u7EBF\u7A0B", parsed.metadata.in_reply_to ? "\u56DE\u590D" : void 0)
  ];
  return {
    title: parsed.title.slice(0, 120),
    content: compose("\u5F80\u6765", source, fields, summary(text, 800))
  };
}
function renderGeneric(parsed) {
  const source = sourceOf(parsed);
  const text = redactSensitive(parsed.content).text;
  const fields = [
    field("\u53D1\u4EF6\u4EBA", source),
    field("\u4E3B\u9898", redactSensitive(parsed.metadata.subject).text || "(\u65E0\u4E3B\u9898)"),
    field("\u9644\u4EF6", parsed.metadata.attachments.length ? parsed.metadata.attachments.map((a) => a.filename).join("\u3001") : void 0)
  ];
  return {
    title: parsed.title.slice(0, 120),
    content: compose("\u90AE\u4EF6", source, fields, summary(text, 600))
  };
}
var RENDERERS = {
  bill: renderBill,
  otp: renderOtp,
  notification: renderNotification,
  newsletter: renderNewsletter,
  personal: renderPersonal,
  calendar: renderCalendar,
  marketing: renderMarketing,
  other: renderGeneric
};
function renderTemplate(category, parsed) {
  return (RENDERERS[category] ?? renderGeneric)(parsed);
}
function sanitizeEmailSubject(subject, category) {
  if (category === "otp") return "\u9A8C\u8BC1\u7801\u90AE\u4EF6";
  return redactSensitive(subject).text.trim();
}
function sanitizeEmailTitle(title, category) {
  const safe = category === "otp" ? hideOtpDigits(title) : redactSensitive(title).text;
  return safe.trim().slice(0, 120);
}
function renderEmail(parsed) {
  const classification = classifyEmail(parsed);
  const rendered = renderTemplate(classification.category, parsed);
  return {
    ...rendered,
    title: sanitizeEmailTitle(rendered.title, classification.category),
    metadata: {
      ...parsed.metadata,
      subject: sanitizeEmailSubject(parsed.metadata.subject, classification.category),
      category: classification.category,
      category_confidence: classification.confidence
    }
  };
}

// src/imap/uid-snapshot.ts
var SNAPSHOT_HEADER = "# uidvalidity";
function emptySnapshot(uidValidity = "") {
  return {
    uidValidity: String(uidValidity),
    entries: /* @__PURE__ */ new Map()
  };
}
function parseSnapshot(text) {
  const lines = text.split(/\r?\n/);
  let uidValidity = "";
  let headerSeen = false;
  let skipped = 0;
  const entries2 = /* @__PURE__ */ new Map();
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      const match = /^#\s*uidvalidity\s+(.+)$/i.exec(line);
      if (match) {
        uidValidity = match[1].trim();
        headerSeen = true;
      }
      continue;
    }
    const parts = line.split("	");
    if (parts.length !== 2) {
      skipped += 1;
      continue;
    }
    const uid = Number(parts[0]);
    const docId = parts[1].trim();
    if (!Number.isSafeInteger(uid) || uid <= 0 || !docId) {
      skipped += 1;
      continue;
    }
    entries2.set(uid, docId);
  }
  if (!headerSeen || !uidValidity) {
    return {
      status: "invalid",
      snapshot: emptySnapshot(),
      skippedLines: skipped,
      error: "missing-or-invalid-uidvalidity-header"
    };
  }
  return {
    status: skipped > 0 ? "ok" : "ok",
    snapshot: {
      uidValidity,
      entries: entries2
    },
    skippedLines: skipped
  };
}
function formatSnapshot(snapshot) {
  const uids = [
    ...snapshot.entries.keys()
  ].sort((a, b) => a - b);
  const lines = [
    `${SNAPSHOT_HEADER} ${snapshot.uidValidity}`
  ];
  for (const uid of uids) {
    const docId = snapshot.entries.get(uid);
    if (!docId) continue;
    lines.push(`${uid}	${docId}`);
  }
  return `${lines.join("\n")}
`;
}
function removedUids(snapshot, currentUids) {
  const current = /* @__PURE__ */ new Set();
  for (const uid of currentUids) current.add(uid);
  const removed = [];
  for (const uid of snapshot.entries.keys()) {
    if (!current.has(uid)) removed.push(uid);
  }
  return removed.sort((a, b) => a - b);
}
function docIdsForUids(snapshot, uids) {
  const ids = [];
  for (const uid of uids) {
    const docId = snapshot.entries.get(uid);
    if (docId) ids.push(docId);
  }
  return ids;
}
function setSnapshotEntries(snapshot, entries2) {
  const next = new Map(snapshot.entries);
  for (const [uid, docId] of entries2) {
    if (Number.isSafeInteger(uid) && uid > 0 && docId) next.set(uid, docId);
  }
  return {
    uidValidity: snapshot.uidValidity,
    entries: next
  };
}
function removeSnapshotEntries(snapshot, uids) {
  const next = new Map(snapshot.entries);
  for (const uid of uids) next.delete(uid);
  return {
    uidValidity: snapshot.uidValidity,
    entries: next
  };
}
async function sha256Hex(input) {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [
    ...new Uint8Array(digest)
  ].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function snapshotFileName(folder) {
  return `${await sha256Hex(folderKey(folder))}.tsv`;
}
async function snapshotPath(dataDir, folder) {
  return `${dataDir.replace(/[\\/]+$/, "")}/uid/${await snapshotFileName(folder)}`;
}
async function ensureDir(path) {
  await Deno.mkdir(path, {
    recursive: true
  });
}
async function loadSnapshot(dataDir, folder) {
  const path = await snapshotPath(dataDir, folder);
  try {
    const text = await Deno.readTextFile(path);
    return parseSnapshot(text);
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) {
      return {
        status: "missing",
        snapshot: emptySnapshot(),
        skippedLines: 0
      };
    }
    return {
      status: "invalid",
      snapshot: emptySnapshot(),
      skippedLines: 0,
      error: error instanceof Error ? error.message : String(error)
    };
  }
}
async function saveSnapshot(dataDir, folder, snapshot) {
  const path = await snapshotPath(dataDir, folder);
  const dir = path.slice(0, path.lastIndexOf("/"));
  await ensureDir(dir);
  const tmp = `${path}.tmp-${Deno.pid}-${crypto.randomUUID()}`;
  await Deno.writeTextFile(tmp, formatSnapshot(snapshot));
  try {
    await Deno.rename(tmp, path);
  } catch {
    try {
      await Deno.remove(path);
    } catch {
    }
    await Deno.rename(tmp, path);
  }
}
async function resetSnapshot(dataDir, folder, uidValidity) {
  const snapshot = emptySnapshot(uidValidity);
  await saveSnapshot(dataDir, folder, snapshot);
  return snapshot;
}

// src/index.ts
var MAX_RAW_BYTES = 20 * 1024 * 1024;
var DELETE_BATCH = 100;
var MASS_DELETE_RATIO = 0.3;
var MASS_DELETE_MIN = 50;
var SEARCH_DATE_BUDGET = 3650;
var PROVIDER_HOSTS = {
  "163": {
    host: "imap.163.com",
    port: 993
  },
  "126": {
    host: "imap.126.com",
    port: 993
  },
  qq: {
    host: "imap.qq.com",
    port: 993
  },
  gmail: {
    host: "imap.gmail.com",
    port: 993
  },
  icloud: {
    host: "imap.mail.me.com",
    port: 993
  },
  fastmail: {
    host: "imap.fastmail.com",
    port: 993
  }
};
var ImapMailConnector = class extends Connector {
  async *poll() {
    const config = normalizeConfig(this.config);
    const state = normalizeState(this.lastState);
    const signal = this.signal;
    for (const account of config.accounts) {
      signal.throwIfAborted();
      let session;
      try {
        session = await ImapSession.open({
          server: `${account.host}:${account.port}`,
          security: account.security,
          verifyTls: config.verifyTls,
          username: account.username,
          password: account.password,
          appVersion: config.appVersion,
          signal
        });
      } catch (error) {
        throw accountError(account, error);
      }
      try {
        const folders = await session.list();
        const budget = {
          remaining: config.maxMessages
        };
        for (const requested of config.folders) {
          signal.throwIfAborted();
          const folder = resolveFolder(requested, folders);
          if (!folder) {
            throw new Error(`\u627E\u4E0D\u5230\u6587\u4EF6\u5939 "${requested}"\u3002\u670D\u52A1\u5668\u4E0A\u7684\u6587\u4EF6\u5939\uFF1A${folders.map((item) => item.decoded).join("\u3001") || "(\u65E0)"}`);
          }
          const namespace = account.slot === 1 ? folder.wire : `${account.accountId}#${account.slot}#${folder.wire}`;
          console.info(`IMAP: \u8D26\u53F7 ${account.slot} (${account.username}) syncing ${folder.decoded}`);
          yield* this.#syncFolder({
            session,
            state,
            account,
            config,
            budget,
            signal
          }, folder, namespace);
        }
      } catch (error) {
        throw accountError(account, error);
      } finally {
        await session.close();
      }
    }
    console.info(`IMAP: poll done, ${config.accounts.length} account(s), state ${estimateStateBytes(state)} bytes`);
    yield {
      updates: [],
      state
    };
  }
  async *#syncFolder(context, folder, namespace) {
    const { session, state, account, config, budget, signal } = context;
    const wire = folder.wire;
    const key2 = folderKey(namespace);
    const status = await session.examine(wire);
    const validity = status.uidValidity;
    const snapshot = await loadSnapshot(this.dataDir, namespace);
    let folderState = getFolderState(state, namespace);
    let snapshotState = snapshot.status === "ok" ? snapshot.snapshot : null;
    const validityChanged = folderState != null && folderState.uidValidity !== validity;
    const uidNextRolledBack = folderState != null && needsUidNextReset(folderState, status.uidNext);
    if (validityChanged || uidNextRolledBack) {
      const known = snapshotState?.entries ?? /* @__PURE__ */ new Map();
      if (!snapshotState || known.size === 0) {
        console.info(`IMAP: \u8D26\u53F7 ${account.slot} ${folder.decoded} UIDVALIDITY \u53D8\u5316\u4F46\u672C\u5730 UID \u5FEB\u7167\u7F3A\u5931/\u4E3A\u7A7A\uFF0C\u65E7\u6587\u6863\u672A\u80FD\u5220\u9664\uFF1B\u91CD\u5EFA\u540E\u53EF\u80FD\u6709\u6B8B\u7559\uFF0C\u53EF\u5728 Gety \u91CC\u6267\u884C\u300C\u91CD\u5EFA\u7D22\u5F15\u300D`);
      }
      yield* this.#deleteBatches(docIdsForUids({
        uidValidity: folderState?.uidValidity ?? "",
        entries: known
      }, known.keys()));
      snapshotState = await resetSnapshot(this.dataDir, namespace, validity);
      folderState = createFolderState(validity, status.uidNext, config.sinceDays);
      state.folders[key2] = folderState;
      console.info(`IMAP: \u8D26\u53F7 ${account.slot} ${folder.decoded} uidvalidity -> ${validity}, rebuilt`);
    } else if (!folderState) {
      if (snapshotState && snapshotState.uidValidity !== validity) {
        snapshotState = await resetSnapshot(this.dataDir, namespace, validity);
      } else if (!snapshotState) {
        snapshotState = await resetSnapshot(this.dataDir, namespace, validity);
      }
      folderState = createFolderState(validity, status.uidNext, config.sinceDays);
      state.folders[key2] = folderState;
      console.info(`IMAP: \u8D26\u53F7 ${account.slot} ${folder.decoded} first sync from UID ${folderState.lastUid}`);
    } else if (needsUidValidityReset(state, namespace, validity)) {
      snapshotState = await resetSnapshot(this.dataDir, namespace, validity);
      folderState = createFolderState(validity, status.uidNext, config.sinceDays);
      state.folders[key2] = folderState;
    }
    if (!snapshotState) {
      console.info(`IMAP: \u8D26\u53F7 ${account.slot} ${folder.decoded} snapshot ${snapshot.status}, rebuilding`);
      snapshotState = await this.#rebuildSnapshot(session, namespace, validity, account, wire);
    }
    const incremental = filterNewUids(await session.searchUidFrom(folderState.lastUid + 1), folderState.lastUid);
    const batchSize = Math.max(1, context.session.profile.fetchBatch);
    let incrementalIndex = 0;
    while (incrementalIndex < incremental.length && budget.remaining > 0) {
      const take = Math.min(batchSize, budget.remaining);
      const batch = incremental.slice(incrementalIndex, incrementalIndex + take);
      incrementalIndex += batch.length;
      signal.throwIfAborted();
      const built = await this.#fetchAndBuild(session, wire, validity, account, batch);
      if (built.updates.length > 0) yield {
        updates: built.updates
      };
      folderState = advanceIncremental(folderState, batch);
      state.folders[key2] = folderState;
      snapshotState = setSnapshotEntries(snapshotState, built.entries);
      await saveSnapshot(this.dataDir, namespace, snapshotState);
      budget.remaining -= batch.length;
      console.info(`IMAP: \u8D26\u53F7 ${account.slot} ${folder.decoded} new ${batch.length} (${built.missing.length} missing), remaining budget ${budget.remaining}`);
    }
    if (folderState.backfill?.active && budget.remaining > 0) {
      const candidates = filterBackfillUids(await session.searchSince(folderState.backfill.sinceDays), folderState.backfill.beforeUid);
      let backfillIndex = 0;
      while (backfillIndex < candidates.length && budget.remaining > 0) {
        const take = Math.min(batchSize, budget.remaining);
        const batch = candidates.slice(backfillIndex, backfillIndex + take);
        backfillIndex += batch.length;
        signal.throwIfAborted();
        const built = await this.#fetchAndBuild(session, wire, validity, account, batch);
        if (built.updates.length > 0) {
          yield {
            updates: built.updates
          };
        }
        folderState = advanceBackfill(folderState, batch);
        state.folders[key2] = folderState;
        snapshotState = setSnapshotEntries(snapshotState, built.entries);
        await saveSnapshot(this.dataDir, namespace, snapshotState);
        budget.remaining -= batch.length;
        console.info(`IMAP: \u8D26\u53F7 ${account.slot} ${folder.decoded} backfill ${batch.length} (${built.missing.length} missing), remaining budget ${budget.remaining}`);
      }
      if (folderState.backfill?.active && backfillIndex >= candidates.length) {
        folderState = finishBackfill(folderState);
        state.folders[key2] = folderState;
      }
    }
    signal.throwIfAborted();
    folderState = bumpPollCounter(folderState);
    state.folders[key2] = folderState;
    if (isFullScanDue(folderState)) {
      const all = await session.searchAll();
      const removed = removedUids(snapshotState, all);
      const threshold = Math.max(MASS_DELETE_MIN, Math.floor(snapshotState.entries.size * MASS_DELETE_RATIO));
      if (removed.length >= threshold && removed.length > 0) {
        yield* this.#deleteBatches(docIdsForUids(snapshotState, snapshotState.entries.keys()));
        snapshotState = await resetSnapshot(this.dataDir, namespace, validity);
        folderState = createFolderState(validity, status.uidNext, config.sinceDays);
        state.folders[key2] = folderState;
        console.info(`IMAP: \u8D26\u53F7 ${account.slot} ${folder.decoded} ${removed.length} uids vanished, treated as rebuild`);
      } else {
        if (removed.length > 0) {
          yield* this.#deleteBatches(docIdsForUids(snapshotState, removed));
          snapshotState = removeSnapshotEntries(snapshotState, removed);
          await saveSnapshot(this.dataDir, namespace, snapshotState);
          console.info(`IMAP: \u8D26\u53F7 ${account.slot} ${folder.decoded} deleted ${removed.length}`);
        }
        folderState = completeFullScan(folderState);
        state.folders[key2] = folderState;
      }
    }
  }
  async *#deleteBatches(ids) {
    for (let i = 0; i < ids.length; i += DELETE_BATCH) {
      const slice = ids.slice(i, i + DELETE_BATCH);
      if (slice.length === 0) continue;
      yield {
        updates: slice.map((id) => del(id))
      };
    }
  }
  async #rebuildSnapshot(session, namespace, uidValidity, account, folder) {
    const uids = await session.searchAll();
    const snapshot = emptySnapshot(uidValidity);
    const entries2 = [];
    for (const uid of uids) {
      entries2.push([
        uid,
        await docIdFor(account.accountId, folder, uidValidity, uid)
      ]);
    }
    const next = setSnapshotEntries(snapshot, entries2);
    await saveSnapshot(this.dataDir, namespace, next);
    return next;
  }
  async #fetchAndBuild(session, folder, uidValidity, account, uids) {
    const metas = await session.fetchMeta(uids);
    const wanted = new Map(metas.map((meta) => [
      meta.uid,
      meta
    ]));
    const missing = uids.filter((uid) => !wanted.has(uid));
    if (missing.length > 0) {
      console.info(`IMAP: ${folder} ${missing.length} \u5C01\u90AE\u4EF6\u5728\u6293\u53D6\u524D\u5DF2\u88AB\u5220\u9664\uFF0C\u8DF3\u8FC7`);
    }
    const large = metas.filter((meta) => meta.size > MAX_RAW_BYTES);
    const small = metas.filter((meta) => meta.size <= MAX_RAW_BYTES);
    const rawMap = /* @__PURE__ */ new Map();
    for (const item of await session.fetchRaw(small.map((meta) => meta.uid))) {
      rawMap.set(item.uid, item.raw);
    }
    const headerMap = /* @__PURE__ */ new Map();
    if (large.length > 0) {
      for (const item of await session.fetchHeader(large.map((meta) => meta.uid))) {
        headerMap.set(item.uid, item.header);
      }
    }
    const updates = [];
    const entries2 = [];
    for (const uid of uids) {
      const meta = wanted.get(uid);
      if (!meta) continue;
      const id = await docIdFor(account.accountId, folder, uidValidity, uid);
      const doc = await this.#buildDoc({
        id,
        folder,
        uidValidity,
        account,
        meta
      }, rawMap.get(uid), headerMap.get(uid));
      updates.push(upsert(doc));
      entries2.push([
        uid,
        id
      ]);
    }
    return {
      updates,
      entries: entries2,
      missing
    };
  }
  async #buildDoc(context, raw, header) {
    const { id, folder, uidValidity, account, meta } = context;
    const updatedAt = Number.isNaN(meta.internalDate.getTime()) ? (/* @__PURE__ */ new Date()).toISOString() : meta.internalDate.toISOString();
    const baseMetadata = {
      uid: meta.uid,
      uid_validity: uidValidity,
      folder,
      account_id: account.accountId,
      account_slot: account.slot,
      size: meta.size,
      flags: meta.flags
    };
    if (raw) {
      try {
        const parsed = await parseEmail(raw, {
          folder,
          uid: meta.uid,
          uidValidity,
          accountId: account.accountId
        });
        const rendered = renderEmail(parsed);
        return {
          id,
          title: rendered.title,
          content: rendered.content,
          content_format: "markdown",
          doc_updated_at: updatedAt,
          doc_type: "mail:message",
          metadata: asMetadata({
            ...baseMetadata,
            ...rendered.metadata
          })
        };
      } catch (error) {
        const code = error instanceof Error ? error.name : "parse_error";
        console.info(`IMAP: parse failed uid=${meta.uid} (${code})`);
        return stubDoc(id, updatedAt, baseMetadata, {
          reason: "parse_error",
          detail: error instanceof Error ? error.message : String(error)
        });
      }
    }
    if (header) {
      const summary2 = await summariseHeader(header);
      return stubDoc(id, updatedAt, {
        ...baseMetadata,
        ...summary2.metadata
      }, {
        reason: "too_large",
        detail: `\u90AE\u4EF6\u7EA6 ${formatBytes(meta.size)}\uFF0C\u8D85\u8FC7 20MB \u4E0A\u9650`,
        skipped_large: true
      }, summary2.title);
    }
    return stubDoc(id, updatedAt, baseMetadata, {
      reason: "too_large",
      detail: `\u90AE\u4EF6\u7EA6 ${formatBytes(meta.size)}\uFF0C\u8D85\u8FC7 20MB \u4E0A\u9650`,
      skipped_large: true
    });
  }
};
function stubDoc(id, updatedAt, metadata, extra, title) {
  return {
    id,
    title: title ?? "(\u65E0\u6CD5\u89E3\u6790\u7684\u90AE\u4EF6)",
    content: `> \u8FD9\u5C01\u90AE\u4EF6\u672A\u7D22\u5F15\u6B63\u6587\uFF1A${extra.detail}`,
    content_format: "markdown",
    doc_updated_at: updatedAt,
    doc_type: "mail:message",
    metadata: asMetadata({
      ...metadata,
      parse_error: extra.reason,
      ...extra.skipped_large ? {
        skipped_large: true
      } : {}
    })
  };
}
function asMetadata(value) {
  return value;
}
async function summariseHeader(header) {
  try {
    const email = await PostalMime.parse(header, {
      attachmentEncoding: "base64"
    });
    const subject = (email.subject ?? "").trim();
    const safeSubject = sanitizeEmailSubject(subject, "other");
    const from = email.from?.name || email.from?.address || "";
    const date = email.date ? new Date(email.date) : null;
    const validDate = date && !Number.isNaN(date.getTime()) ? date : null;
    const title = [
      safeSubject || "(\u65E0\u4E3B\u9898)",
      from,
      validDate ? formatDate(validDate) : ""
    ].filter(Boolean).join(" \xB7 ");
    return {
      title,
      metadata: {
        ...email.messageId ? {
          message_id: email.messageId
        } : {},
        ...safeSubject ? {
          subject: safeSubject
        } : {},
        ...from ? {
          from
        } : {},
        ...validDate ? {
          date: validDate.toISOString()
        } : {}
      }
    };
  } catch {
    return {
      title: "(\u65E0\u6CD5\u89E3\u6790\u7684\u90AE\u4EF6)",
      metadata: {}
    };
  }
}
function formatDate(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function formatBytes(size) {
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)}MB`;
  if (size >= 1024) return `${(size / 1024).toFixed(1)}KB`;
  return `${size}B`;
}
async function docIdFor(accountId, folder, uidValidity, uid) {
  const input = `${accountId}|${folder}|${uidValidity}|${uid}`;
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  const hex = [
    ...new Uint8Array(digest)
  ].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `mail:${hex.slice(0, 32)}`;
}
function normalizeConfig(config) {
  const folders = parseFolders(config.folders);
  const sinceDays = Math.min(SEARCH_DATE_BUDGET, toSinceDays(config.since_days ?? 90));
  const maxMessages = clamp2(config.max_messages ?? 200, 1, 1e3);
  const verifyTls = config.verify_tls !== false;
  const accounts = [];
  const primary = buildAccount(1, {
    provider: config.provider,
    username: config.username,
    password: config.password,
    server: config.server
  });
  accounts.push(primary);
  for (const slot of [
    2,
    3
  ]) {
    const rawProvider = String(config[`p${slot}_provider`] ?? "").trim();
    const username = String(config[`p${slot}_username`] ?? "").trim();
    if (!username) continue;
    const password = String(config[`p${slot}_password`] ?? "");
    const server = String(config[`p${slot}_server`] ?? "").trim();
    if (!password) {
      throw new Error(`\u8D26\u53F7 ${slot} \u5DF2\u586B\u5199\u90AE\u7BB1\u5730\u5740\uFF0C\u4F46\u7F3A\u5C11\u6388\u6743\u7801 / \u5E94\u7528\u4E13\u7528\u5BC6\u7801\uFF08\u4E0D\u662F\u7F51\u9875\u767B\u5F55\u5BC6\u7801\uFF09`);
    }
    accounts.push(buildAccount(slot, {
      provider: rawProvider,
      username,
      password,
      server
    }));
  }
  const seen = /* @__PURE__ */ new Map();
  for (const account of accounts) {
    const previous = seen.get(account.accountId);
    if (previous) {
      throw new Error(`\u8D26\u53F7 ${account.slot} \u4E0E\u8D26\u53F7 ${previous} \u662F\u540C\u4E00\u4E2A\u90AE\u7BB1\uFF08${account.accountId}\uFF09\uFF0C\u8BF7\u53EA\u4FDD\u7559\u4E00\u4E2A\u69FD\u4F4D`);
    }
    seen.set(account.accountId, account.slot);
  }
  return {
    accounts,
    folders,
    sinceDays,
    maxMessages,
    verifyTls,
    appVersion: "0.2.0"
  };
}
function buildAccount(slot, input) {
  const provider = normalizeProvider(input.provider);
  if (provider === "off") {
    throw new Error(`\u8D26\u53F7 ${slot} \u672A\u542F\u7528`);
  }
  const username = String(input.username ?? "").trim();
  const password = String(input.password ?? "");
  if (!username) {
    throw new Error(`\u8D26\u53F7 ${slot} \u7F3A\u5C11\u90AE\u7BB1\u8D26\u53F7`);
  }
  if (!password) {
    throw new Error(`\u8D26\u53F7 ${slot} \u7F3A\u5C11\u6388\u6743\u7801 / \u5E94\u7528\u4E13\u7528\u5BC6\u7801\uFF08\u4E0D\u662F\u7F51\u9875\u767B\u5F55\u5BC6\u7801\uFF09`);
  }
  let host;
  let port;
  if (provider === "custom") {
    const server = String(input.server ?? "").trim();
    if (!server) {
      throw new Error(`\u8D26\u53F7 ${slot} \u9009\u62E9\u4E86\u300C\u81EA\u5B9A\u4E49\u300D\uFF0C\u8BF7\u5728 IMAP \u670D\u52A1\u5668\u586B\u5199 host:port`);
    }
    const address = parseServer(server);
    host = address.host;
    port = address.port;
  } else {
    const preset = PROVIDER_HOSTS[provider];
    host = preset.host;
    port = preset.port;
  }
  return {
    slot,
    provider,
    host,
    port,
    security: "ssl",
    username,
    password,
    accountId: `${username}@${host}`
  };
}
function normalizeProvider(value) {
  const provider = String(value ?? "").trim().toLowerCase();
  if (!provider) return "custom";
  if (provider === "off") return "off";
  if (provider === "custom") return "custom";
  return Object.hasOwn(PROVIDER_HOSTS, provider) ? provider : "custom";
}
function parseFolders(value) {
  const list = String(value ?? "INBOX").split(/[,，;；\n]/).map((item) => item.trim()).filter(Boolean);
  return list.length > 0 ? [
    ...new Set(list)
  ] : [
    "INBOX"
  ];
}
function accountError(account, error) {
  const message = error instanceof Error ? error.message : String(error);
  const prefix = `\u8D26\u53F7 ${account.slot}\uFF08${account.username}\uFF0C${account.host}\uFF09`;
  if (message.startsWith("\u8D26\u53F7 ")) {
    return error instanceof Error ? error : new Error(message);
  }
  return new Error(`${prefix}\uFF1A${friendlyError(account, message)}`);
}
function friendlyError(account, message) {
  if (/permission denied|网络权限|not granted/i.test(message)) {
    return `Gety \u672A\u6388\u4E88 ${account.host} \u7F51\u7EDC\u6743\u9650\u3002\u8BF7\u91CD\u65B0\u5B89\u88C5/\u66F4\u65B0\u8FDE\u63A5\u5668\uFF1B\u9884\u8BBE\u90AE\u7BB1\u4F7F\u7528\u5185\u7F6E\u767D\u540D\u5355\uFF0C\u81EA\u5EFA\u670D\u52A1\u5668\u9700\u4E0E\u5B89\u88C5\u65F6\u6388\u6743\u7684\u4E3B\u673A\u4E00\u81F4\u3002`;
  }
  if (/证书|certificate|tls handshake|invalid peer/i.test(message)) {
    return "TLS \u8BC1\u4E66\u6821\u9A8C\u5931\u8D25\u3002\u516C\u5171\u90AE\u7BB1\u8BF7\u4FDD\u6301\u6821\u9A8C\u5F00\u542F\uFF1B\u4EC5\u81EA\u5EFA\u6D4B\u8BD5\u670D\u52A1\u5668\u53EF\u4E34\u65F6\u5173\u95ED\u300C\u6821\u9A8C TLS \u8BC1\u4E66\u300D\u3002";
  }
  if (/ECONNREFUSED|ConnectionRefused|连接超时|timed out|无法连接|Connection reset|ECONNRESET/i.test(message)) {
    return `\u65E0\u6CD5\u8FDE\u63A5 ${account.host}:${account.port}\u3002\u8BF7\u68C0\u67E5\u5730\u5740\u3001\u7AEF\u53E3\u548C\u7F51\u7EDC\uFF1B\u4F01\u4E1A\u90AE\u7BB1\u53EF\u80FD\u9700\u8981 VPN\u3002`;
  }
  if (/认证失败|登录失败|AUTHENTICATIONFAILED|invalid credentials|authorization failed/i.test(message)) {
    return "\u8BA4\u8BC1\u5931\u8D25\uFF1A\u6388\u6743\u7801\u4E0D\u6B63\u786E\u6216\u5DF2\u5931\u6548\u3002163/126/QQ \u8BF7\u7528\u7F51\u9875\u7AEF\u751F\u6210\u7684\u6388\u6743\u7801\uFF0C\u4E0D\u662F\u767B\u5F55\u5BC6\u7801\u3002";
  }
  if (/unsafe login/i.test(message)) {
    return "163/126 \u62D2\u7EDD\u4E86\u5BA2\u6237\u7AEF\u8EAB\u4EFD\uFF08Unsafe Login\uFF09\uFF1A\u8BF7\u786E\u8BA4\u4F7F\u7528\u5BA2\u6237\u7AEF\u6388\u6743\u7801\uFF0C\u5E76\u5728\u7F51\u9875\u7AEF\u5F00\u542F IMAP\u3002";
  }
  if (/IMAP.*(未开启|disabled|not enabled)|IMAP service/i.test(message)) {
    return "\u90AE\u7BB1\u672A\u5F00\u542F IMAP \u670D\u52A1\u3002\u8BF7\u5230\u7F51\u9875\u7AEF \u8BBE\u7F6E \u2192 POP3/SMTP/IMAP\uFF08QQ\uFF1A\u8BBE\u7F6E \u2192 \u8D26\u53F7\uFF09\u5F00\u542F\u540E\u91CD\u8BD5\u3002";
  }
  return message;
}
function clamp2(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.min(max, Math.max(min, Math.trunc(number)));
}
var __testing = {
  toUid,
  docIdFor,
  normalizeConfig
};
export {
  __testing,
  ImapMailConnector as default,
  normalizeConfig
};
/**
* @license
* Copyright 2026 Google LLC
*
* Licensed under the Apache License, Version 2.0 (the "License");
* you may not use this file except in compliance with the License.
* You may obtain a copy of the License at
*
*     https://www.apache.org/licenses/LICENSE-2.0
*
* Unless required by applicable law or agreed to in writing, software
* distributed under the License is distributed on an "AS IS" BASIS,
* WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
* See the License for the specific language governing permissions and
* limitations under the License.
*/
/** @license Copyright 2026 Google LLC. SPDX-License-Identifier: Apache-2.0 */
