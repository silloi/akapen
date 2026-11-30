/**
 * アクセスの計測（Google アナリティクス。Google タグ GTM-N9HSZJDJ、測定 ID は G-1G3R02S5RM）。
 * どの場面が、どこまで使われたかを知るため。
 *
 * 守ること:
 * - 公開先（HOSTS）でだけ動かす。手元や確かめ用の URL では送らない（確かめるときは、開発サーバーで
 *   localStorage の akapen.ga を "1" にする）
 * - QR から開く本番用のカンペ（/k/<ID>、#k=…）では読み込まない。URL を知っている人だけが開ける作りなので、
 *   その URL を Google に送らない（App.vue が、開いたページを見てから start を呼ぶ）
 * - 会話・カンペの中身、入力した文字は送らない。送るのは、場面の ID・回数・件数のような数えるためのものだけ
 * - ページの表示は、Google タグが履歴の変化を見て自分で数える（拡張計測）。ここからは送らない
 */
import { ref } from "vue";

const TAG_ID = "GTM-N9HSZJDJ";
const HOSTS = ["jaws.ni-hongo.workers.dev"];

declare global {
  interface Window {
    dataLayer?: unknown[];
  }
}

/** 計測が動いているか（画面の下の断り書きを出すかどうか） */
export const analyticsOn = ref(false);

function enabledHere(): boolean {
  if (HOSTS.includes(location.hostname)) return true;
  try {
    return import.meta.env.DEV && localStorage.getItem("akapen.ga") === "1";
  } catch {
    return false;
  }
}

// Google タグは、配列ではなく arguments そのものを dataLayer に積む決まり
function gtag(..._args: unknown[]): void {
  // oxlint-disable-next-line prefer-rest-params
  window.dataLayer?.push(arguments);
}

/** 計測を始める。QR のカンペでないと分かってから、1回だけ呼ぶ */
export function startAnalytics(): void {
  if (analyticsOn.value || !enabledHere()) return;
  analyticsOn.value = true;
  window.dataLayer = window.dataLayer || [];
  gtag("js", new Date());
  // 広告のための利用はしない
  gtag("set", { allow_google_signals: false, allow_ad_personalization_signals: false });
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtm.js?id=${TAG_ID}`;
  document.head.append(s);
}

/** 数えるための出来事。値は ID・回数・件数だけ（文章は入れない） */
export type TrackParams = Record<string, string | number | boolean>;
export function track(name: string, params: TrackParams = {}): void {
  if (!analyticsOn.value) return;
  gtag("event", name, params);
}
