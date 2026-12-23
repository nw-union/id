import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// bunx を偽物に差し替えて動かす（DB には触らない）。偽物は受け取った引数を記録し、ユーザーを 1 人返す
let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "create-claim-"));
  writeFileSync(
    join(dir, "bunx"),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> "${dir}/calls"\necho '[{"results":[{"id":"u1","name":"n"}]}]'\n`,
  );
  chmodSync(join(dir, "bunx"), 0o755);
});
beforeEach(() => rmSync(join(dir, "calls"), { force: true }));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const run = (...args: string[]) => {
  const { exitCode } = Bun.spawnSync(
    [
      process.execPath,
      new URL("./create-claim.mjs", import.meta.url).pathname,
      ...args,
    ],
    { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` } },
  );
  const calls = join(dir, "calls");
  return {
    exitCode,
    calls: existsSync(calls) ? readFileSync(calls, "utf8") : "",
  };
};

describe("create-claim.mjs の引数", () => {
  it.each([
    [["--user"]],
    [["--user", "--remote"]],
    [["--user", ""]],
    [["--user="]],
    [["--users", "u1"]],
    [["u1"]],
    [["--days"]],
    [["--days", "0"]],
  ])("書き間違いなら, DB に触る前に止まる: %j", (args) => {
    expect(run(...args)).toEqual({ exitCode: 1, calls: "" });
  });

  it.each([[["--user", "u1"]], [["--user=u1"]]])(
    "--user があれば, その人だけを選ぶ: %j",
    (args) => {
      const { exitCode, calls } = run(...args);
      expect(exitCode).toBe(0);
      expect(calls).toContain("AND u.id = 'u1'");
      expect(calls).not.toContain("--remote");
    },
  );

  it("--user がなければ, パスキーのない全員を選ぶ", () => {
    const { exitCode, calls } = run("--remote");
    expect(exitCode).toBe(0);
    expect(calls).not.toContain("AND u.id =");
    expect(calls).toContain("--remote");
  });
});
