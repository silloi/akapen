/**
 * 画面とパスの対応。ブラウザの「戻る」「進む」で画面を行き来できるようにする。
 *
 *   /                        場面の一覧
 *   /scenes/<場面ID>          予行演習
 *   /scenes/<場面ID>/review   赤ペン
 *   /scenes/<場面ID>/kanpe    本番のカンペ
 *   /sample                  見本の赤ペン
 *   /sample/kanpe            見本のカンペ
 *   /k/<ID>                  QR から開く本番用のカンペ（lib/share.ts）
 *   /dev/gold                評価の正解を確かめる道具（作り手用）
 *
 * 会話と赤ペンはブラウザのメモリにしか無い。赤ペン・カンペのパスを開き直したときは、予行演習に戻す（App.vue）。
 */
export type Route =
  | { name: "scenes" }
  | { name: "practice" | "review" | "kanpe"; sceneId: string }
  | { name: "sample" }
  | { name: "sample-kanpe" }
  | { name: "live" }
  | { name: "gold" }
  | { name: "unknown" };

const SCENE = /^\/scenes\/([A-Za-z0-9_-]{1,64})(?:\/(review|kanpe))?$/;

export function parseRoute(pathname: string): Route {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "" || path === "/") return { name: "scenes" };
  if (path === "/sample") return { name: "sample" };
  if (path === "/sample/kanpe") return { name: "sample-kanpe" };
  if (path.startsWith("/k/")) return { name: "live" };
  if (path.startsWith("/dev/gold")) return { name: "gold" };
  const m = SCENE.exec(path);
  if (m) return { name: (m[2] as "review" | "kanpe" | undefined) ?? "practice", sceneId: m[1] };
  return { name: "unknown" };
}

/** 画面のパス。live と gold は、開いた URL のまま扱うので作らない */
export function routePath(r: Route): string {
  switch (r.name) {
    case "practice":
      return `/scenes/${r.sceneId}`;
    case "review":
    case "kanpe":
      return `/scenes/${r.sceneId}/${r.name}`;
    case "sample":
      return "/sample";
    case "sample-kanpe":
      return "/sample/kanpe";
    default:
      return "/";
  }
}
