import { describe, expect, test } from "vite-plus/test";
import { parseRoute, routePath, type Route } from "./route.ts";

describe("parseRoute", () => {
  test("一覧", () => {
    expect(parseRoute("/")).toEqual({ name: "scenes" });
    expect(parseRoute("")).toEqual({ name: "scenes" });
  });
  test("場面の3つの画面", () => {
    expect(parseRoute("/scenes/sodai-gomi")).toEqual({ name: "practice", sceneId: "sodai-gomi" });
    expect(parseRoute("/scenes/cando-588/review")).toEqual({
      name: "review",
      sceneId: "cando-588",
    });
    expect(parseRoute("/scenes/clinic/kanpe")).toEqual({ name: "kanpe", sceneId: "clinic" });
  });
  test("末尾のスラッシュは無いものとして読む", () => {
    expect(parseRoute("/scenes/taxi/")).toEqual({ name: "practice", sceneId: "taxi" });
    expect(parseRoute("/sample/")).toEqual({ name: "sample" });
  });
  test("見本・QR のカンペ・作り手用", () => {
    expect(parseRoute("/sample")).toEqual({ name: "sample" });
    expect(parseRoute("/sample/kanpe")).toEqual({ name: "sample-kanpe" });
    expect(parseRoute("/k/AbCdEfGhIjKlMnOpQrStUv")).toEqual({ name: "live" });
    expect(parseRoute("/dev/gold")).toEqual({ name: "gold" });
  });
  test("知らないパス", () => {
    expect(parseRoute("/scenes")).toEqual({ name: "unknown" });
    expect(parseRoute("/scenes/a/b/c")).toEqual({ name: "unknown" });
    expect(parseRoute("/scenes/a%20b")).toEqual({ name: "unknown" });
    expect(parseRoute("/about")).toEqual({ name: "unknown" });
  });
});

describe("routePath", () => {
  test("読んだものを書くと元に戻る", () => {
    const routes: Route[] = [
      { name: "scenes" },
      { name: "practice", sceneId: "sodai-gomi" },
      { name: "review", sceneId: "sodai-gomi" },
      { name: "kanpe", sceneId: "cando-77" },
      { name: "sample" },
      { name: "sample-kanpe" },
    ];
    for (const r of routes) expect(parseRoute(routePath(r))).toEqual(r);
  });
});
