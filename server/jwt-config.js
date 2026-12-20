const secret = process.env.JWT_SECRET;

if (!secret || secret === 'change-me' || secret.trim() !== secret || secret.length < 32) {
  throw new Error('JWT_SECRET must be configured as a unique random value of at least 32 characters.');
}

module.exports = secret;