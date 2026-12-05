import {
  createRemoteJWKSet,
  jwtVerify,
  jwksCache,
  type JWTVerifyGetKey,
  type JWKSCacheInput,
} from "jose";

export const verifyAccess = async (
  token: string | null,
  issuer: string,
  audience: string,
  keys: JWTVerifyGetKey,
) => {
  if (token === null) return false;

  try {
    await jwtVerify(token, keys, {
      issuer,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp"],
    });

    return true;
  } catch {
    return false;
  }
};

let cachedKeys: JWKSCacheInput = {};

let cachedIssuer: string | undefined;

export const authorize = (
  request: { readonly headers: Pick<Headers, "get"> },
  issuer?: string,
  audience?: string,
) => {
  const token = request.headers.get("Cf-Access-Jwt-Assertion");

  if (
    !token ||
    !audience ||
    !issuer ||
    !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer)
  ) {
    return false;
  }

  if (cachedIssuer !== issuer) {
    cachedKeys = {};
    cachedIssuer = issuer;
  }

  const keys = createRemoteJWKSet(new URL("/cdn-cgi/access/certs", issuer), {
    [jwksCache]: cachedKeys,
  });

  return verifyAccess(token, issuer, audience, keys);
};
