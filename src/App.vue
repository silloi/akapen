<script setup lang="ts">
import { defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import type { Akapen, Mark, Turn } from "../shared/types.ts";
import KanpeView from "./components/KanpeView.vue";
import LiveKanpe from "./components/LiveKanpe.vue";
import Practice from "./components/Practice.vue";
import Review from "./components/Review.vue";
import SceneList from "./components/SceneList.vue";
import { api, type Health, type SceneWithCando } from "./lib/api.ts";
import { analyticsOn, startAnalytics, track } from "./lib/analytics.ts";
import { SAMPLE_AKAPEN, SAMPLE_SCENE_ID, SAMPLE_TURNS } from "./lib/sample.ts";
import { lang, sceneTr, setLang, t, UI_LANGS, type UiLang } from "./lib/i18n.ts";
import { parseRoute, routePath, type Route } from "./lib/route.ts";
import { loadShared, type SharedKanpe } from "./lib/share.ts";
import type { PartnerStyle } from "../shared/prompts.ts";

type View = "scenes" | "practice" | "review" | "kanpe" | "live" | "gold";
type Fix = Pick<Mark, "quote" | "next">;

/** 評価の正解を確かめる道具（作り手用、/dev/gold）。その URL を開いたときだけ読み込む */
const GoldReview = defineAsyncComponent(() => import("./dev/GoldReview.vue"));

const view = ref<View>("scenes");
// 画面を切り替えたら上から見せる（前の画面のスクロール位置を引きずると、スマホでは赤ペンが下まで送られた状態で開く）
watch(view, () => window.scrollTo({ top: 0 }));
const scenes = ref<SceneWithCando[]>([]);
const health = ref<Health>({ claude: false, stt: false, tts: false });
const scene = ref<SceneWithCando | null>(null);
const turns = ref<Turn[]>([]);
const akapen = ref<Akapen | null>(null);
const fixes = ref<Fix[]>([]);
const isSample = ref(false);
/** 前回の赤ペン（もう一度練習するとき） */
const previous = ref<Mark[]>([]);
const attempt = ref(1);
/** 今回の相手の様子（赤ペンの画面で明かす） */
const style = ref<PartnerStyle>("normal");
/** 相手役が会話を終えた瞬間に裏で始めた赤ペン。会話（key）が同じときだけ使う */
const prefetched = ref<{ key: string; promise: Promise<Akapen> } | null>(null);
const keyOf = (t: Turn[]) => JSON.stringify(t);
function prefetchAkapen(t: Turn[]) {
  if (!scene.value) return;
  const key = keyOf(t);
  if (prefetched.value?.key === key) return;
  track("call_ended", { scene_id: scene.value.id, attempt: attempt.value });
  const promise = api
    .akapen(
      scene.value.id,
      t,
      previous.value.map((m) => ({ quote: m.quote, next: m.next })),
    )
    .then((r) => r.akapen);
  promise.catch(() => {
    if (prefetched.value?.key === key) prefetched.value = null;
  });
  prefetched.value = { key, promise };
}
const loadError = ref("");
/** QR から開いた本番用のカンペ */
const shared = ref<SharedKanpe | null>(null);

// ---- 画面とパス（lib/route.ts）。ブラウザの「戻る」「進む」で画面を行き来する ----

/** 履歴の1件に持たせるもの: 何回目の練習の画面か、どの画面から来たか */
type HistState = { attempt?: number; from?: View } | null;
/** 練習1回ぶんの会話と赤ペン。「戻る」で前の赤ペンに戻れるように、ページを開いている間は持っておく */
type Run = { turns: Turn[]; style: PartnerStyle; akapen: Akapen | null; fixes: Fix[] };
const runs = new Map<string, Run>();
/** 何回目の練習が、どの赤ペンを持って始まったか */
const previousOf = new Map<string, Mark[]>();
const runKey = (sceneId: string, n: number) => `${sceneId}#${n}`;
/** 一覧をどこまで送っていたか（一覧に戻ったときに、同じ所から見せる） */
let listScroll = 0;

/** 一覧を、離れたときの位置に戻す。一覧の高さが決まるまで数フレームかかるので、届くまで少しだけ繰り返す */
function restoreListScroll() {
  const target = listScroll;
  let tries = 0;
  const step = () => {
    if (view.value !== "scenes") return;
    window.scrollTo({ top: target });
    if (Math.abs(window.scrollY - target) > 2 && ++tries < 40) requestAnimationFrame(step);
  };
  step();
}

function push(r: Route, from: View) {
  // 履歴に積む前に、タブの名前をそろえる（計測は、積んだ瞬間のタブの名前をページの名前として読む）
  syncTitle();
  const path = routePath(r);
  const state: HistState = { attempt: attempt.value, from };
  if (location.pathname === path) history.replaceState(state, "", path);
  else history.pushState(state, "", path);
}

/** 見本の赤ペンを画面に出す（履歴は変えない） */
function openSample() {
  scene.value = scenes.value.find((s) => s.id === SAMPLE_SCENE_ID) ?? null;
  turns.value = SAMPLE_TURNS;
  akapen.value = SAMPLE_AKAPEN;
  fixes.value = [];
  isSample.value = true;
  attempt.value = 1;
  previous.value = [];
  view.value = "review";
}

/** 場面の n 回目の練習を、初めから出す（履歴は変えない） */
function openPractice(s: SceneWithCando, n: number) {
  scene.value = s;
  turns.value = [];
  akapen.value = null;
  prefetched.value = null;
  fixes.value = [];
  isSample.value = false;
  attempt.value = n;
  previous.value = previousOf.get(runKey(s.id, n)) ?? [];
  view.value = "practice";
}

/** パスに合わせて画面を出す（「戻る」「進む」と、URL を直接開いたとき） */
async function show(r: Route, state: HistState) {
  if (r.name === "live" || r.name === "gold") {
    // QR のカンペと作り手用の道具は、開き直して読み込む
    location.reload();
    return;
  }
  if (r.name === "scenes" || r.name === "unknown") {
    if (r.name === "unknown") history.replaceState(null, "", "/");
    shared.value = null;
    view.value = "scenes";
    await nextTick();
    restoreListScroll();
    return;
  }
  if (r.name === "sample" || r.name === "sample-kanpe") {
    if (!isSample.value) openSample();
    view.value = scene.value && r.name === "sample-kanpe" ? "kanpe" : "review";
    return;
  }
  const sceneId = r.sceneId;
  const s = scenes.value.find((x) => x.id === sceneId);
  if (!s) {
    history.replaceState(null, "", "/");
    view.value = "scenes";
    return;
  }
  const n = state?.attempt ?? 1;
  const run = runs.get(runKey(s.id, n));
  if (r.name === "practice" || !run) {
    // 赤ペン・カンペのパスでも、会話が残っていなければ（開き直したとき）予行演習から
    if (r.name !== "practice") {
      history.replaceState({ attempt: 1 }, "", routePath({ name: "practice", sceneId: s.id }));
    }
    openPractice(s, r.name === "practice" ? n : 1);
    return;
  }
  scene.value = s;
  isSample.value = false;
  attempt.value = n;
  previous.value = previousOf.get(runKey(s.id, n)) ?? [];
  turns.value = run.turns;
  style.value = run.style;
  akapen.value = run.akapen;
  fixes.value = run.fixes;
  view.value = r.name;
}

function onPopState(e: PopStateEvent) {
  void show(parseRoute(location.pathname), e.state as HistState);
  syncTitle();
}

onMounted(async () => {
  const first = parseRoute(location.pathname);
  if (first.name === "gold") {
    view.value = "gold";
    return;
  }
  // 画面の位置はこちらで決める（一覧は元の位置、ほかは上から）
  history.scrollRestoration = "manual";
  window.addEventListener("popstate", onPopState);
  shared.value = await loadShared();
  if (shared.value) {
    view.value = "live";
    return;
  }
  if (first.name === "live") {
    loadError.value = t("kanpe.gone");
    history.replaceState(null, "", "/");
  }
  try {
    [scenes.value, health.value] = await Promise.all([api.scenes(), api.health()]);
  } catch (e) {
    loadError.value = (e as Error).message;
  }
  // 場面や見本のパスを直接開いたとき
  const r = parseRoute(location.pathname);
  if (r.name !== "scenes") await show(r, history.state as HistState);
  // 計測は、QR のカンペでないと分かり、開く画面とタブの名前が決まってから始める（lib/analytics.ts）
  syncTitle();
  if (first.name !== "live") startAnalytics();
});
onBeforeUnmount(() => window.removeEventListener("popstate", onPopState));

// タブと履歴に、どの場面のどの画面かを出す
const BASE_TITLE = document.title;
function syncTitle() {
  const app = t("app.name");
  const step = { practice: "step.practice", review: "step.review", kanpe: "step.kanpe" } as const;
  if (view.value === "scenes") {
    document.title = lang.value === "ja" ? BASE_TITLE : app;
  } else if (scene.value && view.value in step) {
    const name = sceneTr(scene.value.id)?.title || scene.value.title;
    document.title = `${name} · ${t(step[view.value as keyof typeof step])} — ${app}`;
  } else {
    document.title = app;
  }
}
watch([view, scene, isSample, lang], syncTitle);

function choose(s: SceneWithCando) {
  listScroll = window.scrollY;
  runs.delete(runKey(s.id, 1));
  previousOf.delete(runKey(s.id, 1));
  openPractice(s, 1);
  push({ name: "practice", sceneId: s.id }, "scenes");
  track("scene_select", { scene_id: s.id, channel: s.channel ?? "phone", ui_lang: lang.value });
}

/** 赤ペンを見た後、同じ場面をもう一度練習する。前回の赤ペンを持って行く */
function retry() {
  if (!scene.value) return;
  const n = attempt.value + 1;
  const key = runKey(scene.value.id, n);
  runs.delete(key);
  previousOf.set(key, akapen.value?.marks ?? []);
  openPractice(scene.value, n);
  push({ name: "practice", sceneId: scene.value.id }, "review");
  track("practice_retry", { scene_id: scene.value.id, attempt: n });
}

function showSample() {
  listScroll = window.scrollY;
  openSample();
  push({ name: "sample" }, "scenes");
  track("sample_open", { ui_lang: lang.value });
}

function finishPractice(t: Turn[], s: PartnerStyle) {
  turns.value = t;
  style.value = s;
  akapen.value = null;
  fixes.value = [];
  view.value = "review";
  if (!scene.value) return;
  runs.set(runKey(scene.value.id, attempt.value), { turns: t, style: s, akapen: null, fixes: [] });
  push({ name: "review", sceneId: scene.value.id }, "practice");
  track("practice_finish", {
    scene_id: scene.value.id,
    attempt: attempt.value,
    my_turns: t.filter((x) => x.speaker === "me").length,
  });
}

function setAkapen(a: Akapen) {
  akapen.value = a;
  const run =
    scene.value && !isSample.value ? runs.get(runKey(scene.value.id, attempt.value)) : null;
  if (!run || !scene.value) return;
  if (!run.akapen) {
    track("review_shown", {
      scene_id: scene.value.id,
      attempt: attempt.value,
      marks: a.marks.length,
    });
  }
  run.akapen = a;
}

function toKanpe(f: Fix[]) {
  fixes.value = f;
  view.value = "kanpe";
  if (!scene.value) return;
  if (isSample.value) {
    push({ name: "sample-kanpe" }, "review");
    track("kanpe_open", { scene_id: scene.value.id, sample: true });
    return;
  }
  const run = runs.get(runKey(scene.value.id, attempt.value));
  if (run) run.fixes = f;
  push({ name: "kanpe", sceneId: scene.value.id }, "review");
  track("kanpe_open", { scene_id: scene.value.id, sample: false, fixes: f.length });
}

/** カンペから赤ペンに戻るボタン。赤ペンから来ていれば、履歴を1つ戻る */
function backToReview() {
  if ((history.state as HistState)?.from === "review") {
    history.back();
    return;
  }
  view.value = "review";
  if (isSample.value) push({ name: "sample" }, "kanpe");
  else if (scene.value) push({ name: "review", sceneId: scene.value.id }, "kanpe");
}

/** 予行演習から一覧に戻るボタン。一覧から来ていれば、履歴を1つ戻る（一覧の位置も戻る） */
function backToList() {
  if ((history.state as HistState)?.from === "scenes") history.back();
  else home();
}

function pickLang(l: UiLang) {
  setLang(l);
  track("lang_change", { ui_lang: l });
}

function home() {
  shared.value = null;
  view.value = "scenes";
  syncTitle();
  if (location.pathname !== "/") history.pushState(null, "", "/");
  if (!scenes.value.length) {
    void Promise.all([api.scenes(), api.health()]).then(([s, h]) => {
      scenes.value = s;
      health.value = h;
    });
  }
}
</script>

<template>
  <header class="top no-print">
    <button class="brand" type="button" @click="home">
      <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
        <path d="M7 25 L22 10 L25 13 L10 28 L6 29 Z" fill="var(--red)" />
        <path d="M22 10 L24.5 7.5 L27.5 10.5 L25 13 Z" fill="var(--ink)" />
      </svg>
      <span>{{ t("app.name") }}</span>
    </button>
    <nav v-if="scene && view !== 'scenes'" class="steps" :aria-label="t('nav.progress')">
      <span :class="{ on: view === 'practice' }">{{ t("step.practice") }}</span>
      <span :class="{ on: view === 'review' }">{{ t("step.review") }}</span>
      <span :class="{ on: view === 'kanpe' }">{{ t("step.kanpe") }}</span>
    </nav>
    <label class="langpick small">
      <span class="sr">{{ t("lang.label") }}</span>
      <select
        :value="lang"
        @change="pickLang(($event.target as HTMLSelectElement).value as UiLang)"
      >
        <option v-for="(name, code) in UI_LANGS" :key="code" :value="code">{{ name }}</option>
      </select>
    </label>
  </header>

  <main class="wrap">
    <p v-if="loadError" class="error">{{ loadError }}</p>
    <SceneList
      v-if="view === 'scenes'"
      :scenes="scenes"
      :health="health"
      @choose="choose"
      @sample="showSample"
    />
    <Practice
      v-else-if="view === 'practice' && scene"
      :scene="scene"
      :health="health"
      :previous="previous"
      :key="`${scene.id}#${attempt}`"
      :attempt="attempt"
      @finish="finishPractice"
      @ended="prefetchAkapen"
      @back="backToList"
    />
    <Review
      v-else-if="view === 'review' && scene"
      :scene="scene"
      :turns="turns"
      :initial="akapen"
      :pending="prefetched && prefetched.key === keyOf(turns) ? prefetched.promise : null"
      :is-sample="isSample"
      :previous="previous"
      :attempt="attempt"
      :style-label="isSample ? '' : t(`style.${style}`)"
      @update:akapen="setAkapen"
      @kanpe="toKanpe"
      @retry="retry"
    />
    <LiveKanpe v-else-if="view === 'live' && shared" :data="shared" />
    <GoldReview v-else-if="view === 'gold'" />
    <KanpeView
      v-else-if="view === 'kanpe' && scene"
      :scene="scene"
      :fixes="fixes"
      :is-sample="isSample"
      @back="backToReview"
    />
  </main>

  <footer v-if="view !== 'live'" class="foot no-print">
    <p class="small muted">{{ t("footer.source") }}</p>
    <p v-if="analyticsOn" class="small muted">{{ t("footer.analytics") }}</p>
  </footer>
</template>

<style scoped>
.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px max(16px, env(safe-area-inset-left));
  border-bottom: 1px solid var(--line);
  background: var(--paper);
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 0;
  background: none;
  color: var(--ink);
  font-size: 20px;
  font-weight: 700;
  padding: 0;
}
.steps {
  display: flex;
  gap: 14px;
  font-size: 14px;
  color: var(--muted);
}
.steps .on {
  color: var(--red);
  font-weight: 700;
}
.langpick select {
  font: inherit;
  font-size: 13px;
  line-height: 1.4;
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 3px 26px 3px 10px;
  color: var(--ink);
  /* ブラウザ任せだとキャレットの位置がずれるので、自前の矢印を右端の中央に置く */
  appearance: none;
  background: var(--paper)
    url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'><path d='M2.5 4.5 6 8l3.5-3.5' fill='none' stroke='%235d6872' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/></svg>")
    no-repeat right 9px center;
}
.sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
.wrap {
  max-width: 880px;
  margin: 0 auto;
  padding: 24px max(16px, env(safe-area-inset-left)) 48px;
}
.foot {
  max-width: 880px;
  margin: 0 auto;
  padding: 0 16px 32px;
}
</style>
