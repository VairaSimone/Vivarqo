import type { Request, Response } from "express";
import { describe, expect, it } from "vitest";
import { apiGlobalRateLimit, apiGlobalRateLimitKey } from "../src/middleware/persistent-rate-limit.js";

function request(ip: string): Request {
  return { ip } as unknown as Request;
}

function response(userId?: string): Response {
  return {
    locals: userId ? { auth: { userId } } : {},
  } as unknown as Response;
}

describe("global API rate-limit policy", () => {
  it("isolates authenticated accounts even when they share one public VPN IP", () => {
    const sharedVpnIp = "198.51.100.42";

    const firstAccountKey = apiGlobalRateLimitKey(request(sharedVpnIp), response("account-one"));
    const secondAccountKey = apiGlobalRateLimitKey(request(sharedVpnIp), response("account-two"));

    expect(firstAccountKey).toBe("user:account-one");
    expect(secondAccountKey).toBe("user:account-two");
    expect(firstAccountKey).not.toBe(secondAccountKey);
  });

  it("keeps anonymous traffic grouped by its IP address", () => {
    const clientIp = "198.51.100.42";

    expect(apiGlobalRateLimitKey(request(clientIp), response())).toBe(
      apiGlobalRateLimitKey(request(clientIp), response()),
    );
    expect(apiGlobalRateLimit(request(clientIp), response())).toBe(300);
  });

  it("grants the larger request budget only to authenticated accounts", () => {
    expect(apiGlobalRateLimit(request("198.51.100.42"), response("account-one"))).toBe(3_000);
    expect(apiGlobalRateLimit(request("198.51.100.42"), response())).toBe(300);
  });
});
