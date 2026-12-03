import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parseNetscapeCookies, platformCookieHeader, serializeNetscapeCookies } from "../src/platform-cookies.js";

test("Netscape cookies round-trip without losing HttpOnly or session expiry", () => {
  const source = "# Netscape HTTP Cookie File\n#HttpOnly_.bilibili.com\tTRUE\t/\tTRUE\t0\tSESSDATA\tfixture-session\nxiaohongshu.com\tFALSE\t/\tFALSE\t0\tweb_session\tfixture-note\n";
  const cookies = parseNetscapeCookies(source);
  assert.equal(cookies.length, 2);
  assert.equal(cookies[0].httpOnly, true);
  assert.equal(cookies[0].expires, 0);
  assert.deepEqual(parseNetscapeCookies(serializeNetscapeCookies(cookies)), cookies);
});

test("platform cookie headers are scoped by platform, domain, path and transport", async () => {
  const directory = await mkdtemp(join(tmpdir(), "catalyst-cookies-"));
  const filename = join(directory, "cookies.txt");
  try {
    await writeFile(filename, [
      "# Netscape HTTP Cookie File",
      ".bilibili.com\tTRUE\t/\tTRUE\t0\tSESSDATA\tfixture-bilibili",
      ".bilibili.com\tTRUE\t/video\tFALSE\t0\tpart\tfixture-part",
      ".xiaohongshu.com\tTRUE\t/\tTRUE\t0\tweb_session\tfixture-xiaohongshu",
      ".bilibili.com\tTRUE\t/\tFALSE\t1\texpired\tfixture-expired",
      "bilibili.com\tFALSE\t/\tTRUE\t0\thostonly\tfixture-hostonly",
      ".evil.invalid\tTRUE\t/\tTRUE\t0\tforeign\tfixture-foreign",
      ".com\tTRUE\t/\tTRUE\t0\tbroad\tfixture-broad",
    ].join("\n"));
    const env = { BILIBILI_COOKIES_FILE: filename, XIAOHONGSHU_COOKIES_FILE: filename };
    assert.equal(await platformCookieHeader("bilibili", "https://www.bilibili.com/video/BV1Dg5W69Ecx/", env), "part=fixture-part; SESSDATA=fixture-bilibili");
    assert.equal(await platformCookieHeader("bilibili", "https://evil.invalid/", env), undefined);
    assert.equal(await platformCookieHeader("bilibili", "https://www.bilibili.com:444/", env), undefined);
    assert.equal(await platformCookieHeader("bilibili", "http://www.bilibili.com/video/BV1Dg5W69Ecx/", env), undefined);
    assert.equal(await platformCookieHeader("xiaohongshu", "https://www.xiaohongshu.com/explore/abc", env), "web_session=fixture-xiaohongshu");
    assert.equal(await platformCookieHeader("bilibili", "https://www.bilibili.com/", { BILIBILI_COOKIES_FILE: join(directory, "missing.txt") }), undefined);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
