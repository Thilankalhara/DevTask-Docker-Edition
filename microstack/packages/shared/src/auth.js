import { timingSafeEqual } from 'node:crypto';
import jwt from 'jsonwebtoken';

export function createToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: '1h', issuer: 'microstack-auth' },
  );
}

export function authenticate(request, response, next) {
  const authorization = request.get('authorization') || '';
  const [scheme, token] = authorization.split(' ');
  if (scheme !== 'Bearer' || !token) {
    response.status(401).json({ error: 'Authentication required.' });
    return;
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET, { issuer: 'microstack-auth' });
    if (typeof payload !== 'object' || typeof payload.sub !== 'string') {
      response.status(401).json({ error: 'Invalid access token.' });
      return;
    }
    request.user = { id: payload.sub, email: payload.email };
    next();
  } catch {
    response.status(401).json({ error: 'Invalid or expired access token.' });
  }
}

export function validInternalKey(request) {
  const supplied = Buffer.from(request.get('x-internal-api-key') || '');
  const expected = Buffer.from(process.env.INTERNAL_API_KEY || '');
  return supplied.length === expected.length
    && expected.length > 0
    && timingSafeEqual(supplied, expected);
}
