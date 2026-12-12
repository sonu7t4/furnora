/* Minimal multipart/form-data reader for single-file admin uploads (no dependencies). The body is buffered in memory
   up to `limit` bytes, which is fine for product photos and models of a few MB. */
const { ApiError } = require("./http");

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"]);
    if (declared > limit) return reject(new ApiError(413, "TOO_LARGE", `That file is too large (limit ${Math.round(limit / 1048576)} MB).`));
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new ApiError(413, "TOO_LARGE", `That file is too large (limit ${Math.round(limit / 1048576)} MB).`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", () => reject(new ApiError(400, "BAD_UPLOAD", "The upload was interrupted.")));
  });
}

/** Returns { name, type, data } for the part called `field`. Throws ApiError for anything malformed. */
async function readSingleFile(req, field, limit) {
  const match = /^multipart\/form-data;\s*boundary=(?:"([^"]+)"|([^;]+))/i.exec(req.headers["content-type"] || "");
  if (!match) throw new ApiError(415, "BAD_UPLOAD", "Send the file as multipart/form-data.");
  const body = await readBody(req, limit + 4096);
  const delimiter = Buffer.from(`--${match[1] || match[2]}`);

  let start = body.indexOf(delimiter);
  while (start !== -1) {
    const headerStart = start + delimiter.length;
    if (body.slice(headerStart, headerStart + 2).toString() === "--") break; // closing delimiter
    const headerEnd = body.indexOf("\r\n\r\n", headerStart);
    if (headerEnd === -1) break;
    const next = body.indexOf(delimiter, headerEnd + 4);
    if (next === -1) break;

    const headers = body.slice(headerStart, headerEnd).toString("utf8");
    const disposition = /content-disposition:[^\r\n]*/i.exec(headers);
    const name = disposition && /\bname="([^"]*)"/i.exec(disposition[0]);
    const filename = disposition && /\bfilename="([^"]*)"/i.exec(disposition[0]);
    if (name && name[1] === field && filename) {
      const type = /content-type:\s*([^\r\n;]+)/i.exec(headers);
      const data = body.slice(headerEnd + 4, next - 2); // drop the CRLF before the next delimiter
      if (!data.length) throw new ApiError(400, "BAD_UPLOAD", "That file is empty.");
      if (data.length > limit) throw new ApiError(413, "TOO_LARGE", `That file is too large (limit ${Math.round(limit / 1048576)} MB).`);
      return { name: filename[1], type: type ? type[1].trim().toLowerCase() : "", data };
    }
    start = next;
  }
  throw new ApiError(400, "BAD_UPLOAD", `Attach a file in the "${field}" field.`);
}

module.exports = { readSingleFile };
