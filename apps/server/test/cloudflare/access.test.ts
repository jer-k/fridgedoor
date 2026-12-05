import { assert, it } from "@effect/vitest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { authorize, verifyAccess } from "../../src/cloudflare/access.ts";

it("requires a signed, unexpired token for the configured audience and issuer", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256", { extractable: true });
  const keys = createLocalJWKSet({ keys: [await exportJWK(publicKey)] });
  const issuer = "https://test.cloudflareaccess.com";
  const audience = "test-audience";
  const now = Math.floor(Date.now() / 1000);

  const sign = (exp: number) =>
    new SignJWT()
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer(issuer)
      .setAudience(audience)
      .setExpirationTime(exp)
      .sign(privateKey);

  const valid = await sign(now + 60);

  assert.isTrue(await verifyAccess(valid, issuer, audience, keys));
  assert.isFalse(await verifyAccess(valid, issuer, "wrong-audience", keys));
  assert.isFalse(await verifyAccess(valid, "https://wrong.cloudflareaccess.com", audience, keys));
  assert.isFalse(await verifyAccess(await sign(now - 60), issuer, audience, keys));
  assert.isFalse(await verifyAccess(valid, issuer, audience, createLocalJWKSet({ keys: [] })));
  assert.isFalse(await authorize(new Request("https://example.test"), issuer, audience));
});
