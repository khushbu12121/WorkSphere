import jwt from "jsonwebtoken";
import { env } from "../config/env";

export interface AccessClaims {
  sub: string;
  email: string;
  pa: boolean; // platform admin
}

export function signAccessToken(claims: AccessClaims) {
  return jwt.sign(claims, env.JWT_ACCESS_SECRET, { expiresIn: env.JWT_ACCESS_TTL_SECONDS, issuer: "worksphere-api", audience: "worksphere" });
}

export function verifyAccessToken(token: string): AccessClaims {
  return jwt.verify(token, env.JWT_ACCESS_SECRET, { issuer: "worksphere-api", audience: "worksphere" }) as AccessClaims;
}
