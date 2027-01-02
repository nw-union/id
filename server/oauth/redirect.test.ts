import { describe, expect, test } from "bun:test";
import { isAllowedRedirectUri } from "./redirect.ts";

describe("isAllowedRedirectUri", () => {
  test.each([
    "https://claude.ai/api/mcp/auth_callback",
    "https://claude.com/api/mcp/auth_callback",
    "https://chatgpt.com/connector_platform_oauth_redirect",
    // Muse は URL の完全一致
    "https://agent.meta.ai/api/hatch/oauth/callback",
    // Gemini は末尾の ID だけが変わる
    "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-52daa21ec0e98956d5f21956",
    "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-123-workflowz_nw-union_net",
    "https://oauth-redirect.googleusercontent.com/a/user_bound_custom-mcp-123-workflowz.nw-union.net",
    "http://localhost:33418/callback",
    "http://127.0.0.1:6274/oauth/callback",
    "http://[::1]:8080/cb",
  ])("許可する: %s", (uri) => {
    expect(isAllowedRedirectUri(uri)).toBe(true);
  });

  test.each([
    // 知らないホスト・似たホスト
    "https://evil.example.com/cb",
    "https://claude.ai.evil.example.com/cb",
    "https://evilclaude.ai/cb",
    // Muse の URL と完全一致しないもの（同じホストの別のパス・前方一致・クエリ・大文字・末尾のスラッシュ）
    "https://agent.meta.ai/",
    "https://agent.meta.ai/other",
    "https://agent.meta.ai/api/hatch/oauth/callback/evil",
    "https://agent.meta.ai/api/hatch/oauth/callback?x=1",
    "https://agent.meta.ai/api/hatch/oauth/callback/",
    "https://AGENT.meta.ai/api/hatch/oauth/callback",
    "http://agent.meta.ai/api/hatch/oauth/callback",
    "https://evil.meta.ai/api/hatch/oauth/callback",
    // Gemini の形と違うもの（同じホストのほかの連携・ID なし・下の階層・クエリ・似たホスト・sandbox）
    "https://oauth-redirect.googleusercontent.com/",
    "https://oauth-redirect.googleusercontent.com/r/other-project",
    "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-",
    "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-123/evil",
    "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-123/../other-project",
    "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-123?x=1",
    "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-123#frag",
    "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-123\\n",
    "https://oauth-redirect.googleusercontent.com:8443/r/user_bound_custom-mcp-123",
    "http://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-123",
    "https://evil.googleusercontent.com/r/user_bound_custom-mcp-123",
    "https://oauth-redirect.googleusercontent.com.evil.example.com/r/user_bound_custom-mcp-123",
    "https://oauth-redirect-sandbox.googleusercontent.com/r/user_bound_custom-mcp-123",
    // 自分のドメインや任意の HTTPS も通さない
    "https://soko.nw-union.net/callback",
    "https://example.com/callback",
    // HTTP の外部ホスト
    "http://claude.ai/api/mcp/auth_callback",
    // ポート付きの HTTPS
    "https://claude.ai:8443/cb",
    // 認証情報・フラグメント
    "https://user:pass@claude.ai/cb",
    "https://claude.ai/cb#frag",
    // 独自スキーム・壊れた URL
    "javascript:alert(1)",
    "myapp://callback",
    "not a url",
  ])("拒否する: %s", (uri) => {
    expect(isAllowedRedirectUri(uri)).toBe(false);
  });
});

describe("isAllowedRedirectUri（自社のサービス）", () => {
  const firstParty = ["https://soko.nw-union.net"];

  test("自社のサービスの origin は, どのパスでも許可する", () => {
    expect(
      isAllowedRedirectUri(
        "https://soko.nw-union.net/auth/callback",
        firstParty,
      ),
    ).toBe(true);
  });

  test.each([
    "https://soko.nw-union.net.evil.com/auth/callback",
    "http://soko.nw-union.net/auth/callback",
    "https://soko.nw-union.net:8443/auth/callback",
    "https://user@soko.nw-union.net/auth/callback",
  ])("origin が違えば拒否する: %s", (uri) => {
    expect(isAllowedRedirectUri(uri, firstParty)).toBe(false);
  });
});
