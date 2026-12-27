// What a person or a program is told when a value they sent cannot be used. Many routes answer 500
// with the message of whatever went wrong; the database's own sentences ("invalid input syntax for
// type uuid") are neither a server's failure nor anything a reader can act on.
const TOO_LONG = /^value too long for type character varying\((\d+)\)/;
export function plainError(message) {
  const m = String(message || '');
  if (/^invalid input syntax for type uuid/.test(m)) return { status: 400, code: 'BAD_ID', error: 'That is not a valid id.' };
  const long = TOO_LONG.exec(m);
  if (long) return { status: 400, code: 'TOO_LONG', error: `One of the texts is too long: this one can have up to ${long[1]} characters.` };
  if (/^(invalid byte sequence for encoding|unsupported Unicode escape sequence)/.test(m)) return { status: 400, code: 'BAD_TEXT', error: 'One of the texts holds a character that cannot be kept.' };
  if (/^(invalid input syntax for type|malformed array literal|date\/time field value out of range|integer out of range|value ".*" is out of range)/.test(m)) return { status: 400, code: 'BAD_VALUE', error: 'One of the values is not of the right kind.' };
  // Our own mistake: its wording says how the server is built and helps nobody.
  if (/^(Cannot (read|set) propert|Cannot use 'in' operator|.* is not (a function|iterable|defined)|Cannot destructure|syntax error at or near|column .* does not exist|relation .* does not exist|null value in column|duplicate key value|insert or update on table)/.test(m)) return { status: 500, error: 'Internal server error' };
  return null;
}
export function plainErrors(req, res, next) {
  const json = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode === 500 && body && typeof body.error === 'string') {
      const plain = plainError(body.error);
      if (plain) {
        console.error(`[${req.method} ${req.originalUrl.split('?')[0]}] ${body.error.slice(0, 300)}`);
        res.status(plain.status);
        return json({ ...body, ...(plain.code ? { code: plain.code } : {}), error: plain.error });
      }
    }
    return json(body);
  };
  next();
}
/** A body that could not be read (express.json): its own status, in words. */
export function bodyError(err) {
  if (err.type === 'entity.too.large') return { status: 413, code: 'TOO_LARGE', error: 'This is too large to send at once.' };
  if (err.type === 'entity.parse.failed') return { status: 400, code: 'BAD_JSON', error: 'The request is not valid JSON.' };
  return Number(err.status) >= 400 && Number(err.status) < 500 && err.type ? { status: Number(err.status), code: 'BAD_REQUEST', error: 'The request could not be read.' } : null;
}
